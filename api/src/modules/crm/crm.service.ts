import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'
import { NotificationsService } from '../notifications/notifications.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { optionalString, optionalNumber, optionalDate, oneOf, requiredString, clampInt } from '../../common/utils/pick.util'

const LEAD_STATUSES = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST'] as const
export const DEAL_STAGES = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']

@Injectable()
export class CrmService {
  constructor(
    private prisma: PrismaService,
    @Optional() private automation?: AutomationEngineService,
    @Optional() private outbound?: OutboundWebhookService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  // ── validation helpers ─────────────────────────

  private async assertContact(orgId: string, contactId: unknown, scopedAgentId?: string) {
    if (contactId === undefined) return undefined
    if (!contactId) return null
    const c = await this.prisma.contact.findFirst({
      where: {
        id: String(contactId),
        orgId,
        ...(scopedAgentId
          ? {
              OR: [
                { conversations: { some: { assigneeId: scopedAgentId } } },
                { leads: { some: { assigneeId: scopedAgentId } } },
              ],
            }
          : {}),
      },
      select: { id: true },
    })
    if (!c) throw new BadRequestException('Contact not found')
    return c.id
  }

  private async assertLead(orgId: string, leadId: unknown, scopedAgentId?: string) {
    if (leadId === undefined) return undefined
    if (!leadId) return null
    const l = await this.prisma.lead.findFirst({
      where: { id: String(leadId), orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      select: { id: true },
    })
    if (!l) throw new BadRequestException('Lead not found')
    return l.id
  }

  private async assertMember(orgId: string, userId: unknown) {
    if (userId === undefined) return undefined
    if (!userId) return null
    const m = await this.prisma.membership.findFirst({ where: { orgId, userId: String(userId), status: 'ACTIVE' } })
    if (!m) throw new BadRequestException('Assignee is not an active team member')
    return String(userId)
  }

  private money(value: unknown) {
    const n = optionalNumber(value)
    if (n !== undefined && n !== null && n < 0) throw new BadRequestException('Value cannot be negative')
    return n
  }

  // ── Leads ─────────────────────────────────────

  async listLeads(orgId: string, query: any, scopedAgentId?: string) {
    const { skip, take } = paginate(query)
    const where: Prisma.LeadWhereInput = { orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) }
    const status = oneOf(query.status, LEAD_STATUSES)
    if (status) where.status = status
    if (query.search) where.title = { contains: String(query.search), mode: 'insensitive' }
    const [data, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        include: { contact: { select: { id: true, name: true, company: true, email: true, phone: true } }, _count: { select: { deals: true, tasks: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.lead.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async findLead(orgId: string, id: string, scopedAgentId?: string) {
    const l = await this.prisma.lead.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      include: { contact: true, deals: true, tasks: true },
    })
    if (!l) throw new NotFoundException('Lead not found')
    return l
  }

  async createLead(orgId: string, body: any, scopedAgentId?: string) {
    const lead = await this.prisma.lead.create({
      data: {
        orgId,
        title: requiredString(body?.title, 'Title', 200),
        status: oneOf(body?.status, LEAD_STATUSES) || 'NEW',
        value: this.money(body?.value) ?? null,
        notes: optionalString(body?.notes, 5000) ?? null,
        contactId: (await this.assertContact(orgId, body?.contactId, scopedAgentId)) ?? null,
        assigneeId: scopedAgentId ?? ((await this.assertMember(orgId, body?.assigneeId)) ?? null),
      },
      include: { contact: { select: { id: true, name: true, phone: true } } },
    })
    this.outbound?.emit(orgId, 'lead.created', { leadId: lead.id, title: lead.title, status: lead.status }).catch(() => undefined)
    return lead
  }

  async updateLead(orgId: string, id: string, body: any, scopedAgentId?: string) {
    const before = await this.findLead(orgId, id, scopedAgentId)
    const data: Prisma.LeadUncheckedUpdateInput = {}
    if (body?.title !== undefined) data.title = requiredString(body.title, 'Title', 200)
    if (body?.status !== undefined) {
      const status = oneOf(body.status, LEAD_STATUSES)
      if (!status) throw new BadRequestException('Invalid lead status')
      data.status = status
    }
    if (body?.value !== undefined) data.value = this.money(body.value)
    if (body?.notes !== undefined) data.notes = optionalString(body.notes, 5000)
    const contactId = await this.assertContact(orgId, body?.contactId, scopedAgentId)
    if (contactId !== undefined) data.contactId = contactId
    if (!scopedAgentId) {
      const assigneeId = await this.assertMember(orgId, body?.assigneeId)
      if (assigneeId !== undefined) data.assigneeId = assigneeId
    }

    const lead = await this.prisma.lead.update({
      where: { id },
      data,
      include: { contact: { select: { id: true, name: true, phone: true } } },
    })
    if (data.status && data.status !== before.status && this.automation) {
      this.automation
        .evaluate({ type: 'LEAD_STATUS_CHANGED', orgId, leadId: id, leadStatus: String(data.status), contactId: lead.contactId || undefined })
        .catch(() => undefined)
    }
    return lead
  }

  async deleteLead(orgId: string, id: string) {
    const result = await this.prisma.lead.deleteMany({ where: { id, orgId } })
    if (!result.count) throw new NotFoundException('Lead not found')
    return { message: 'Lead deleted' }
  }

  // ── Deals ─────────────────────────────────────

  async listDeals(orgId: string, query: any, scopedAgentId?: string) {
    const take = clampInt(query.limit ?? 200, 1, 500, 200)
    const where: Prisma.DealWhereInput = {
      orgId,
      ...(scopedAgentId ? { lead: { assigneeId: scopedAgentId } } : {}),
    }
    if (query.stage) where.stage = String(query.stage).toLowerCase()
    const [data, total, totals] = await Promise.all([
      this.prisma.deal.findMany({
        where,
        include: { lead: { select: { id: true, title: true, contact: { select: { id: true, name: true, phone: true } } } } },
        orderBy: { updatedAt: 'desc' },
        take,
      }),
      this.prisma.deal.count({ where }),
      this.prisma.deal.groupBy({
        by: ['stage'],
        where: { orgId, ...(scopedAgentId ? { lead: { assigneeId: scopedAgentId } } : {}) },
        _sum: { value: true },
        _count: { _all: true },
      }),
    ])
    return {
      data,
      total,
      page: 1,
      limit: take,
      totalPages: 1,
      stageTotals: totals.map(t => ({ stage: t.stage, count: t._count._all, value: t._sum.value || 0 })),
    }
  }

  private parseStage(value: unknown) {
    const stage = String(value || '').toLowerCase()
    if (!DEAL_STAGES.includes(stage)) throw new BadRequestException(`Stage must be one of: ${DEAL_STAGES.join(', ')}`)
    return stage
  }

  async createDeal(orgId: string, body: any, scopedAgentId?: string) {
    const stage = body?.stage ? this.parseStage(body.stage) : 'new'
    const leadId = (await this.assertLead(orgId, body?.leadId, scopedAgentId)) ?? null
    if (scopedAgentId && !leadId) throw new BadRequestException('Select one of your assigned leads for this deal')
    return this.prisma.deal.create({
      data: {
        orgId,
        title: requiredString(body?.title, 'Title', 200),
        value: this.money(body?.value) ?? null,
        stage,
        leadId,
        closedAt: ['won', 'lost'].includes(stage) ? new Date() : null,
      },
    })
  }

  async updateDeal(orgId: string, id: string, body: any, scopedAgentId?: string) {
    const before = await this.prisma.deal.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { lead: { assigneeId: scopedAgentId } } : {}) },
    })
    if (!before) throw new NotFoundException('Deal not found')
    const data: Prisma.DealUncheckedUpdateInput = {}
    if (body?.title !== undefined) data.title = requiredString(body.title, 'Title', 200)
    if (body?.value !== undefined) data.value = this.money(body.value)
    if (body?.stage !== undefined) {
      data.stage = this.parseStage(body.stage)
      data.closedAt = ['won', 'lost'].includes(data.stage as string) ? before.closedAt || new Date() : null
    }
    const leadId = await this.assertLead(orgId, body?.leadId, scopedAgentId)
    if (leadId !== undefined) {
      if (scopedAgentId && !leadId) throw new BadRequestException('Deal must remain linked to one of your assigned leads')
      data.leadId = leadId
    }

    const eventId = randomUUID()
    const deal = await this.prisma.$transaction(async tx => {
      const updated = await tx.deal.update({ where: { id }, data })
      if (data.stage && data.stage !== before.stage) await this.automation?.persistWaitSignal(tx, {
        type: 'DEAL_STAGE_CHANGED', orgId, dealId: id, dealStage: String(data.stage), leadId: updated.leadId || undefined, eventId,
      })
      return updated
    })
    if (data.stage && data.stage !== before.stage && this.automation) {
      this.automation
        .evaluate({ type: 'DEAL_STAGE_CHANGED', orgId, dealId: id, dealStage: String(data.stage), leadId: deal.leadId || undefined, eventId })
        .catch(() => undefined)
    }
    return deal
  }

  async deleteDeal(orgId: string, id: string) {
    const result = await this.prisma.deal.deleteMany({ where: { id, orgId } })
    if (!result.count) throw new NotFoundException('Deal not found')
    return { message: 'Deal deleted' }
  }

  // ── Tasks ─────────────────────────────────────

  async listTasks(orgId: string, query: any, userId?: string, scopedAgentId?: string) {
    const pagination = { ...query, limit: query.limit || 100 }
    const { skip, take } = paginate(pagination)
    const where: Prisma.TaskWhereInput = { orgId }
    if (query.status === 'open') where.isDone = false
    if (query.status === 'done') where.isDone = true
    if (scopedAgentId) where.assigneeId = scopedAgentId
    else if (query.assigneeId === 'me' && userId) where.assigneeId = userId
    else if (query.assigneeId) where.assigneeId = String(query.assigneeId)
    if (query.leadId) where.leadId = String(query.leadId)
    const [data, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: { lead: { select: { id: true, title: true } } },
        orderBy: [{ isDone: 'asc' }, { dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.task.count({ where }),
    ])
    return buildPaginatedResult(data, total, pagination)
  }

  async createTask(orgId: string, body: any, creatorId?: string, scopedAgentId?: string) {
    const assigneeId = scopedAgentId ?? ((await this.assertMember(orgId, body?.assigneeId === undefined ? creatorId : body.assigneeId)) ?? null)
    const task = await this.prisma.task.create({
      data: {
        orgId,
        title: requiredString(body?.title, 'Title', 300),
        dueAt: optionalDate(body?.dueAt) ?? null,
        leadId: (await this.assertLead(orgId, body?.leadId, scopedAgentId)) ?? null,
        assigneeId,
        createdById: creatorId ?? null,
      },
    })
    if (assigneeId && assigneeId !== creatorId && this.notifications) {
      await this.notifications.create(orgId, assigneeId, 'SYSTEM', 'New task assigned to you', task.title, { taskId: task.id })
    }
    return task
  }

  async updateTask(orgId: string, id: string, body: any, scopedAgentId?: string, actorId?: string) {
    const before = await this.prisma.task.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
    })
    if (!before) throw new NotFoundException('Task not found')
    const data: Prisma.TaskUncheckedUpdateInput = {}
    if (body?.title !== undefined) data.title = requiredString(body.title, 'Title', 300)
    if (body?.isDone !== undefined) data.isDone = !!body.isDone
    if (body?.dueAt !== undefined) {
      data.dueAt = optionalDate(body.dueAt)
      data.remindedAt = null
    }
    const leadId = await this.assertLead(orgId, body?.leadId, scopedAgentId)
    if (leadId !== undefined) data.leadId = leadId
    if (!scopedAgentId) {
      const assigneeId = await this.assertMember(orgId, body?.assigneeId)
      if (assigneeId !== undefined) {
        data.assigneeId = assigneeId
        data.remindedAt = null
      }
    }
    const updated = await this.prisma.task.update({ where: { id }, data, include: { lead: { select: { id: true, title: true } } } })

    // Notify task assigner (or org owner fallback) when an assigned task is marked completed
    if (!before.isDone && updated.isDone && this.notifications) {
      let targetUserId = before.createdById || null
      if (!targetUserId) {
        const owner = await this.prisma.membership.findFirst({
          where: { orgId, role: 'OWNER', status: 'ACTIVE' },
          select: { userId: true },
        })
        targetUserId = owner?.userId || null
      }
      if (targetUserId && targetUserId !== actorId) {
        const actor = actorId
          ? await this.prisma.user.findUnique({ where: { id: actorId }, select: { firstName: true, lastName: true, email: true } })
          : null
        const actorName = actor ? `${actor.firstName} ${actor.lastName}`.trim() || actor.email : 'A team member'
        await this.notifications
          .create(orgId, targetUserId, 'SYSTEM', `Task completed: ${updated.title}`, `${actorName} marked "${updated.title}" as completed.`, {
            taskId: updated.id,
          })
          .catch(() => undefined)
      }
    }
    return updated
  }

  async deleteTask(orgId: string, id: string) {
    const result = await this.prisma.task.deleteMany({ where: { id, orgId } })
    if (!result.count) throw new NotFoundException('Task not found')
    return { message: 'Task deleted' }
  }
}
