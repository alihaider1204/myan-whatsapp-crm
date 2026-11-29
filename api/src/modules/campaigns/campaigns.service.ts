import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common'
import { InjectQueue } from '@nestjs/bullmq'
import { Queue } from 'bullmq'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { WhatsappService } from '../whatsapp/whatsapp.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { requiredString, stringArray } from '../../common/utils/pick.util'
import { templateVariableCount, headerVariableCount } from '../templates/template-render.util'

export const CAMPAIGN_QUEUE = 'campaign-send'
const LEAD_STATUSES = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST']

export function campaignJobId(campaignId: string) {
  return `campaign-${campaignId}`
}

@Injectable()
export class CampaignsService {
  constructor(
    private prisma: PrismaService,
    private whatsapp: WhatsappService,
    @InjectQueue(CAMPAIGN_QUEUE) private sendQueue: Queue,
  ) {}

  async list(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const where: Prisma.CampaignWhereInput = { orgId }
    if (query.status) where.status = String(query.status).toUpperCase() as any
    if (query.search) where.name = { contains: String(query.search), mode: 'insensitive' }
    const [data, total, aggregate] = await Promise.all([
      this.prisma.campaign.findMany({
        where,
        include: { template: { select: { id: true, name: true, status: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.campaign.count({ where }),
      this.prisma.campaign.aggregate({
        where: { orgId },
        _sum: { sentCount: true, deliveredCount: true, readCount: true, repliedCount: true, failedCount: true },
      }),
    ])
    return { ...buildPaginatedResult(data, total, query), totals: aggregate._sum }
  }

  async findOne(orgId: string, id: string) {
    const c = await this.prisma.campaign.findFirst({ where: { id, orgId }, include: { template: true } })
    if (!c) throw new NotFoundException('Campaign not found')
    return c
  }

  private async validateTemplate(orgId: string, templateId: unknown) {
    if (!templateId) throw new BadRequestException('Choose a message template')
    const template = await this.prisma.template.findFirst({ where: { id: String(templateId), orgId } })
    if (!template) throw new BadRequestException('Template not found')
    return template
  }

  private parseVariables(raw: unknown) {
    if (raw === undefined || raw === null) return undefined
    if (Array.isArray(raw)) return raw.slice(0, 20).map(v => String(v ?? '').slice(0, 500))
    if (typeof raw === 'object') {
      const v: any = raw
      return {
        header: Array.isArray(v.header) ? v.header.slice(0, 1).map((x: any) => String(x ?? '').slice(0, 500)) : [],
        body: Array.isArray(v.body) ? v.body.slice(0, 20).map((x: any) => String(x ?? '').slice(0, 500)) : [],
      }
    }
    throw new BadRequestException('Invalid template variables')
  }

  async create(orgId: string, body: any) {
    const template = await this.validateTemplate(orgId, body?.templateId)
    const campaign = await this.prisma.campaign.create({
      data: {
        orgId,
        name: requiredString(body?.name, 'Campaign name', 150),
        templateId: template.id,
        type: 'broadcast',
        variables: this.parseVariables(body?.variables) as any,
      },
    })
    if (body?.audience) await this.addAudience(orgId, campaign.id, body.audience)
    return this.findOne(orgId, campaign.id)
  }

  async update(orgId: string, id: string, body: any) {
    const campaign = await this.findOne(orgId, id)
    if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) throw new BadRequestException('Only draft or scheduled campaigns can be edited')
    const data: Prisma.CampaignUncheckedUpdateInput = {}
    if (body?.name !== undefined) data.name = requiredString(body.name, 'Campaign name', 150)
    if (body?.templateId !== undefined) data.templateId = (await this.validateTemplate(orgId, body.templateId)).id
    if (body?.variables !== undefined) data.variables = this.parseVariables(body.variables) as any
    return this.prisma.campaign.update({ where: { id }, data, include: { template: true } })
  }

  async delete(orgId: string, id: string) {
    const campaign = await this.findOne(orgId, id)
    if (campaign.status === 'RUNNING') throw new BadRequestException('Pause or cancel the campaign before deleting it')
    await this.prisma.campaign.delete({ where: { id } })
    await this.removeJob(id)
    return { message: 'Campaign deleted' }
  }

  /** Adds recipients. Only subscribed contacts with a phone number from this organisation are added. */
  async addAudience(orgId: string, id: string, audience: { contactIds?: string[]; tags?: string[]; leadStatus?: string; all?: boolean }) {
    const campaign = await this.findOne(orgId, id)
    if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) throw new BadRequestException('Recipients can only be changed before sending')

    const or: Prisma.ContactWhereInput[] = []
    const all = !!audience?.all
    const contactIds = Array.isArray(audience?.contactIds) ? audience.contactIds.slice(0, 50_000).map(String) : []
    if (contactIds.length) or.push({ id: { in: contactIds } })
    const tags = stringArray(audience?.tags) || []
    if (tags.length) or.push({ tags: { hasSome: tags } })
    const leadStatus = String(audience?.leadStatus || '').toUpperCase()
    if (leadStatus) {
      if (!LEAD_STATUSES.includes(leadStatus)) throw new BadRequestException('Invalid lead status')
      or.push({ leads: { some: { status: leadStatus as any } } })
    }
    if (!all && !or.length) throw new BadRequestException('Select an audience: all contacts, tags, a lead status or specific contacts')

    const where: Prisma.ContactWhereInput = { orgId, subscribed: true, phone: { not: null }, ...(all ? {} : { OR: or }) }
    let added = 0
    for (let cursor: string | undefined; ; ) {
      const batch = await this.prisma.contact.findMany({
        where,
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 5000,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      })
      if (!batch.length) break
      const res = await this.prisma.campaignContact.createMany({
        data: batch.map(c => ({ campaignId: id, contactId: c.id })),
        skipDuplicates: true,
      })
      added += res.count
      if (batch.length < 5000) break
      cursor = batch[batch.length - 1].id
    }
    const totalCount = await this.prisma.campaignContact.count({ where: { campaignId: id } })
    await this.prisma.campaign.update({ where: { id }, data: { totalCount } })
    return { message: `${added} recipient${added === 1 ? '' : 's'} added`, added, totalCount }
  }

  async clearAudience(orgId: string, id: string) {
    const campaign = await this.findOne(orgId, id)
    if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) throw new BadRequestException('Recipients can only be changed before sending')
    await this.prisma.campaignContact.deleteMany({ where: { campaignId: id } })
    await this.prisma.campaign.update({ where: { id }, data: { totalCount: 0 } })
    return { message: 'Recipients cleared' }
  }

  private async assertReady(orgId: string, campaign: any) {
    if (!campaign.template) throw new BadRequestException('Choose a template before sending')
    if (campaign.template.status !== 'APPROVED') throw new BadRequestException('The template must be approved by WhatsApp before sending')
    const vars: any = campaign.variables || []
    const bodyVals = Array.isArray(vars) ? vars : vars.body || []
    const headerVals = Array.isArray(vars) ? [] : vars.header || []
    const needed = templateVariableCount(campaign.template)
    if (bodyVals.filter((v: string) => String(v || '').trim()).length < needed) {
      throw new BadRequestException(`This template needs ${needed} variable value${needed === 1 ? '' : 's'}`)
    }
    if (headerVariableCount(campaign.template) && !String(headerVals[0] || '').trim()) {
      throw new BadRequestException('This template needs a header variable value')
    }
    const recipients = await this.prisma.campaignContact.count({ where: { campaignId: campaign.id, status: 'SENDING' } })
    if (!recipients) throw new BadRequestException('Add at least one recipient before sending')
    await this.whatsapp.getProviderAndCredentials(orgId) // throws if no number connected
  }

  async schedule(orgId: string, id: string, scheduledAtRaw: string) {
    const scheduledAt = new Date(scheduledAtRaw)
    if (Number.isNaN(scheduledAt.getTime())) throw new BadRequestException('Invalid date')
    if (scheduledAt.getTime() < Date.now() + 60_000) throw new BadRequestException('Schedule at least one minute in the future')
    if (scheduledAt.getTime() > Date.now() + 180 * 86400_000) throw new BadRequestException('Campaigns can be scheduled up to 6 months ahead')
    const campaign = await this.findOne(orgId, id)
    if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) throw new BadRequestException('Only draft campaigns can be scheduled')
    await this.assertReady(orgId, campaign)
    return this.prisma.campaign.update({ where: { id }, data: { scheduledAt, status: 'SCHEDULED' } })
  }

  async unschedule(orgId: string, id: string) {
    const res = await this.prisma.campaign.updateMany({ where: { id, orgId, status: 'SCHEDULED' }, data: { status: 'DRAFT', scheduledAt: null } })
    if (!res.count) throw new BadRequestException('Campaign is not scheduled')
    return this.findOne(orgId, id)
  }

  async send(orgId: string, id: string) {
    const campaign = await this.findOne(orgId, id)
    if (!['DRAFT', 'SCHEDULED'].includes(campaign.status)) throw new BadRequestException('Campaign cannot be sent in its current status')
    await this.assertReady(orgId, campaign)

    // Atomic transition prevents double-sending when clicked twice or raced with the scheduler
    const res = await this.prisma.campaign.updateMany({
      where: { id, orgId, status: { in: ['DRAFT', 'SCHEDULED'] } },
      data: { status: 'RUNNING', startedAt: new Date() },
    })
    if (!res.count) throw new BadRequestException('Campaign is already being sent')
    await this.enqueue(id, orgId)
    return { message: 'Campaign is sending' }
  }

  async pause(orgId: string, id: string) {
    const res = await this.prisma.campaign.updateMany({ where: { id, orgId, status: 'RUNNING' }, data: { status: 'PAUSED' } })
    if (!res.count) throw new BadRequestException('Only running campaigns can be paused')
    return this.findOne(orgId, id)
  }

  async resume(orgId: string, id: string) {
    const res = await this.prisma.campaign.updateMany({ where: { id, orgId, status: 'PAUSED' }, data: { status: 'RUNNING' } })
    if (!res.count) throw new BadRequestException('Only paused campaigns can be resumed')
    await this.enqueue(id, orgId)
    return this.findOne(orgId, id)
  }

  async cancel(orgId: string, id: string) {
    const res = await this.prisma.campaign.updateMany({
      where: { id, orgId, status: { in: ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'] } },
      data: { status: 'CANCELLED', completedAt: new Date() },
    })
    if (!res.count) throw new BadRequestException('This campaign can no longer be cancelled')
    return this.findOne(orgId, id)
  }

  async getStats(orgId: string, id: string) {
    const campaign = await this.findOne(orgId, id)
    const [byStatus, replied, failures] = await Promise.all([
      this.prisma.campaignContact.groupBy({ by: ['status'], where: { campaignId: id }, _count: { status: true } }),
      this.prisma.campaignContact.count({ where: { campaignId: id, repliedAt: { not: null } } }),
      this.prisma.campaignContact.groupBy({
        by: ['errorCode'],
        where: { campaignId: id, status: 'FAILED' },
        _count: { errorCode: true },
      }),
    ])
    return { campaign, byStatus, replied, failures }
  }

  async recipients(orgId: string, id: string, query: any) {
    await this.findOne(orgId, id)
    const { skip, take } = paginate(query)
    const where: Prisma.CampaignContactWhereInput = { campaignId: id }
    if (query.status) where.status = String(query.status).toUpperCase() as any
    const [data, total] = await Promise.all([
      this.prisma.campaignContact.findMany({
        where,
        include: { contact: { select: { id: true, name: true, phone: true } } },
        orderBy: [{ sentAt: { sort: 'desc', nulls: 'last' } }],
        skip,
        take,
      }),
      this.prisma.campaignContact.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async enqueue(campaignId: string, orgId: string) {
    // A fixed job id means a campaign can never have two send jobs at once
    await this.sendQueue.add(
      'send-campaign',
      { campaignId, orgId },
      { jobId: campaignJobId(campaignId), attempts: 3, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: true, removeOnFail: true },
    )
  }

  private async removeJob(campaignId: string) {
    const job = await this.sendQueue.getJob(campaignJobId(campaignId))
    if (job && !(await job.isActive())) await job.remove().catch(() => undefined)
  }

  /** Used by the scheduler — sends without user context. */
  async startScheduled(orgId: string, id: string) {
    try {
      return await this.send(orgId, id)
    } catch (err: any) {
      await this.prisma.campaign.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'FAILED' } })
      throw err
    }
  }
}
