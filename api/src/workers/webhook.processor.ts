import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Job } from 'bullmq'
import { Logger } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { MessagesService } from '../modules/messages/messages.service'
import { NotificationsService } from '../modules/notifications/notifications.service'

const TEMPLATE_STATUSES = ['APPROVED', 'REJECTED', 'PENDING', 'PAUSED', 'DISABLED']

@Processor('webhook-ingest', { drainDelay: 30, stalledInterval: 120_000 })
export class WebhookProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookProcessor.name)

  constructor(
    private prisma: PrismaService,
    private messages: MessagesService,
    private notifications: NotificationsService,
  ) {
    super()
  }

  async process(job: Job) {
    const { eventId, payload, orgId, pageAccountId, wabaAccountId } = job.data
    try {
      const objectType = payload?.object
      if (objectType === 'page' || objectType === 'instagram') {
        await this.processMetaMessaging(orgId, payload, objectType, pageAccountId)
      } else {
        await this.processWhatsApp(orgId, payload, wabaAccountId)
      }
      await this.prisma.webhookEvent.update({ where: { id: eventId }, data: { processed: true, error: null } })
    } catch (error: any) {
      this.logger.error(`Failed to process webhook ${eventId}: ${error.message}`)
      await this.prisma.webhookEvent.update({ where: { id: eventId }, data: { error: String(error.message).slice(0, 1000) } }).catch(() => undefined)
      throw error
    }
  }

  private async processWhatsApp(orgId: string, payload: any, wabaAccountId?: string) {
    for (const entry of payload?.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value
        if (!value) continue

        if (change.field === 'message_template_status_update') {
          await this.updateTemplateStatus(orgId, value)
          continue
        }

        const profiles = new Map<string, string>()
        for (const c of value.contacts || []) if (c?.wa_id) profiles.set(String(c.wa_id), c.profile?.name || '')

        for (const msg of value.messages || []) {
          await this.messages.handleInbound(orgId, msg, {
            wabaAccountId,
            profileName: profiles.get(String(msg.from)) || undefined,
          })
        }

        for (const status of value.statuses || []) {
          await this.messages.updateStatus(status.id, status.status, { timestamp: status.timestamp, errors: status.errors })
        }
      }
    }
  }

  private async updateTemplateStatus(orgId: string, value: any) {
    const status = String(value.event || '').toUpperCase()
    if (!TEMPLATE_STATUSES.includes(status)) return
    const templates = await this.prisma.template.findMany({
      where: {
        orgId,
        OR: [
          { metaTemplateId: String(value.message_template_id || '') },
          { name: String(value.message_template_name || ''), language: String(value.message_template_language || '') },
        ],
      },
    })
    for (const tpl of templates) {
      await this.prisma.template.update({
        where: { id: tpl.id },
        data: { status: status as any, rejectionReason: status === 'REJECTED' ? String(value.reason || 'Rejected by Meta') : null },
      })
      if (status === 'APPROVED' || status === 'REJECTED') {
        const admins = await this.prisma.membership.findMany({ where: { orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } } })
        for (const m of admins) {
          await this.notifications.create(
            orgId,
            m.userId,
            status === 'APPROVED' ? 'TEMPLATE_APPROVED' : 'TEMPLATE_REJECTED',
            `Template "${tpl.name}" ${status.toLowerCase()}`,
            status === 'REJECTED' ? String(value.reason || '') : undefined,
            { templateId: tpl.id },
          )
        }
      }
    }
  }

  private async processMetaMessaging(orgId: string, payload: any, objectType: string, pageAccountId?: string) {
    const channel = objectType === 'instagram' ? 'instagram' : 'messenger'

    for (const entry of payload?.entry || []) {
      for (const event of entry.messaging || []) {
        const senderId = event.sender?.id
        if (!senderId) continue

        if (event.delivery?.mids) {
          for (const mid of event.delivery.mids) await this.messages.updateStatus(mid, 'delivered')
          continue
        }
        if (event.read) {
          await this.markReadUpTo(orgId, channel, String(senderId), event.read.watermark || event.timestamp, event.read.mid)
          continue
        }

        if (event.postback) {
          await this.messages.handleMetaInbound(orgId, {
            channel,
            senderId: String(senderId),
            messageId: event.postback.mid || `postback_${senderId}_${event.timestamp}`,
            text: event.postback.title || event.postback.payload,
            pageAccountId: pageAccountId || null,
            timestamp: event.timestamp,
          })
          continue
        }

        const msg = event.message
        if (!msg || msg.is_echo || msg.is_deleted) continue

        await this.messages.handleMetaInbound(orgId, {
          channel,
          senderId: String(senderId),
          messageId: msg.mid,
          text: msg.text || msg.quick_reply?.payload,
          attachments: (msg.attachments || []).map((a: any) => ({ type: a.type, url: a.payload?.url, payload: a.payload })),
          pageAccountId: pageAccountId || null,
          timestamp: event.timestamp,
        })
      }

      // Instagram may deliver messages through `changes`
      for (const change of entry.changes || []) {
        if (change.field !== 'messages') continue
        const value = change.value
        const senderId = value?.sender?.id || value?.from?.id
        const msg = value?.message
        if (!senderId || !msg?.mid || msg.is_echo) continue
        await this.messages.handleMetaInbound(orgId, {
          channel,
          senderId: String(senderId),
          messageId: msg.mid,
          text: msg.text,
          attachments: (msg.attachments || []).map((a: any) => ({ type: a.type, url: a.payload?.url, payload: a.payload })),
          pageAccountId: pageAccountId || null,
        })
      }
    }
  }

  /** Messenger/Instagram read receipts: mark our messages up to the watermark as read. */
  private async markReadUpTo(orgId: string, channel: string, customerId: string, watermark?: number, mid?: string) {
    if (mid) await this.messages.updateStatus(mid, 'read')
    if (!watermark) return
    const identity = await this.prisma.contactIdentity.findFirst({
      where: { orgId, channel: channel.toUpperCase() as any, externalId: customerId },
    })
    if (!identity) return
    const outbound = await this.prisma.message.findMany({
      where: {
        orgId,
        direction: 'OUTBOUND',
        status: { in: ['SENT', 'DELIVERED'] },
        createdAt: { lte: new Date(Number(watermark)) },
        conversation: { contactId: identity.contactId, channel },
        providerMessageId: { not: null },
      },
      select: { providerMessageId: true },
      take: 200,
    })
    for (const m of outbound) await this.messages.updateStatus(m.providerMessageId, 'read')
  }
}
