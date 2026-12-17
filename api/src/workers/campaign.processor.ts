import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Job } from 'bullmq'
import { Logger } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { MessagesService } from '../modules/messages/messages.service'
import { NotificationsService } from '../modules/notifications/notifications.service'
import { OutboundWebhookService } from '../modules/webhooks/outbound-webhook.service'

const BATCH_SIZE = 100
/** Messages per second. Meta Cloud API supports up to 80/s per number; stay well below by default. */
const RATE_PER_SECOND = Math.max(1, Math.min(50, Number(process.env.CAMPAIGN_RATE_PER_SECOND) || 10))

@Processor('campaign-send', { lockDuration: 120_000, drainDelay: 30, stalledInterval: 120_000 })
export class CampaignProcessor extends WorkerHost {
  private readonly logger = new Logger(CampaignProcessor.name)

  constructor(
    private prisma: PrismaService,
    private messages: MessagesService,
    private notifications: NotificationsService,
    private outbound: OutboundWebhookService,
  ) {
    super()
  }

  async process(job: Job) {
    const { campaignId, orgId } = job.data
    const campaign = await this.prisma.campaign.findFirst({ where: { id: campaignId, orgId }, include: { template: true } })
    if (!campaign || campaign.status !== 'RUNNING') return
    if (!campaign.template || campaign.template.status !== 'APPROVED') {
      await this.fail(campaign.id, orgId, campaign.name, 'Template is missing or no longer approved')
      return
    }

    this.logger.log(`Sending campaign ${campaignId}`)
    const delayMs = Math.ceil(1000 / RATE_PER_SECOND)

    while (true) {
      const status = await this.prisma.campaign.findUnique({ where: { id: campaignId }, select: { status: true } })
      if (status?.status !== 'RUNNING') {
        this.logger.log(`Campaign ${campaignId} is ${status?.status ?? 'deleted'}; stopping`)
        return
      }

      const batch = await this.prisma.campaignContact.findMany({
        where: { campaignId, status: 'SENDING' },
        include: { contact: true },
        take: BATCH_SIZE,
        orderBy: { id: 'asc' },
      })
      if (!batch.length) break

      for (const cc of batch) {
        // A pause/cancel must take effect before the next recipient, rather
        // than after the entire rate-limited batch has been sent.
        const current = await this.prisma.campaign.findUnique({ where: { id: campaignId }, select: { status: true } })
        if (current?.status !== 'RUNNING') return
        const started = Date.now()
        await this.sendOne(orgId, campaign, cc)
        await job.updateProgress({ lastContact: cc.id })
        const wait = delayMs - (Date.now() - started)
        if (wait > 0) await new Promise(r => setTimeout(r, wait))
      }
    }

    // Finish only if still running (it may have been paused/cancelled at the very end)
    const done = await this.prisma.campaign.updateMany({
      where: { id: campaignId, status: 'RUNNING' },
      data: { status: 'COMPLETED', completedAt: new Date() },
    })
    if (done.count) await this.announceCompletion(orgId, campaignId)
  }

  private async sendOne(orgId: string, campaign: any, cc: any) {
    const markFailed = async (code: string) => {
      await this.prisma.campaignContact.update({ where: { id: cc.id }, data: { status: 'FAILED', errorCode: code.slice(0, 190), failedAt: new Date() } })
      await this.prisma.campaign.update({ where: { id: campaign.id }, data: { failedCount: { increment: 1 } } })
    }

    if (!cc.contact?.phone) return markFailed('NO_PHONE')
    if (!cc.contact.subscribed) return markFailed('UNSUBSCRIBED')

    try {
      const { conv } = await this.messages.findOrCreateConversation(orgId, {
        channel: 'whatsapp',
        externalId: cc.contact.phone,
        initialStatus: 'RESOLVED',
      })
      const message = await this.messages.sendTemplate(orgId, conv.id, campaign.templateId, campaign.variables, null, {
        campaignId: campaign.id,
      })
      await this.prisma.campaignContact.update({
        where: { id: cc.id },
        data: { status: 'SENT', waMessageId: message.waMessageId, sentAt: new Date() },
      })
      await this.prisma.campaign.update({ where: { id: campaign.id }, data: { sentCount: { increment: 1 } } })
    } catch (error: any) {
      this.logger.warn(`Campaign ${campaign.id} → contact ${cc.contactId} failed: ${error?.message}`)
      await markFailed(String(error?.message || 'SEND_ERROR'))
    }
  }

  private async fail(campaignId: string, orgId: string, name: string, reason: string) {
    await this.prisma.campaign.update({ where: { id: campaignId }, data: { status: 'FAILED', completedAt: new Date() } })
    await this.notifyManagers(orgId, 'Campaign failed', `${name}: ${reason}`, campaignId)
  }

  private async announceCompletion(orgId: string, campaignId: string) {
    const c = await this.prisma.campaign.findUnique({ where: { id: campaignId } })
    if (!c) return
    this.logger.log(`Campaign ${campaignId} completed (${c.sentCount} sent, ${c.failedCount} failed)`)
    this.outbound.emit(orgId, 'campaign.completed', { campaignId, name: c.name, sent: c.sentCount, failed: c.failedCount }).catch(() => undefined)
    await this.notifyManagers(orgId, 'Campaign completed', `${c.name}: ${c.sentCount} sent, ${c.failedCount} failed`, campaignId)
  }

  private async notifyManagers(orgId: string, title: string, body: string, campaignId: string) {
    const members = await this.prisma.membership.findMany({ where: { orgId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, status: 'ACTIVE' } })
    for (const m of members) {
      await this.notifications.create(orgId, m.userId, 'CAMPAIGN_DONE', title, body, { campaignId }).catch(() => undefined)
    }
  }
}
