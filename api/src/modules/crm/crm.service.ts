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

  private parseLostReason(value: unknown): string | null {
    if (value == null || value === '') return null
    const clean = String(value).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').slice(0, 60)
    return clean || null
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
        lostReason: stage === 'lost' ? this.parseLostReason(body?.lostReason) : null,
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
      if (data.stage !== 'lost') data.lostReason = null
    }
    if (body?.lostReason !== undefined) {
      const effectiveStage = (data.stage as string) || before.stage
      data.lostReason = effectiveStage === 'lost' ? this.parseLostReason(body.lostReason) : null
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

  private parseTaskType(v: unknown): string {
    const s = String(v || 'CALL').toUpperCase()
    return ['CALL', 'WHATSAPP', 'MEETING', 'EMAIL', 'FOLLOW_UP'].includes(s) ? s : 'CALL'
  }

  private parseTaskPriority(v: unknown): string {
    const s = String(v || 'MEDIUM').toUpperCase()
    return ['HIGH', 'MEDIUM', 'LOW'].includes(s) ? s : 'MEDIUM'
  }

  async listTasks(orgId: string, query: any, userId?: string, scopedAgentId?: string) {
    const pagination = { ...query, limit: query.limit || 100 }
    const { skip, take } = paginate(pagination)
    const where: Prisma.TaskWhereInput = { orgId }
    const now = new Date()
    if (query.status === 'open' || query.status === 'pending') where.isDone = false
    else if (query.status === 'done' || query.status === 'completed') where.isDone = true
    else if (query.status === 'overdue') {
      where.isDone = false
      where.dueAt = { lt: now }
    }
    if (query.taskType) where.taskType = String(query.taskType).toUpperCase()
    if (query.priority) where.priority = String(query.priority).toUpperCase()
    if (query.search) {
      const s = String(query.search).slice(0, 100)
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
        { contact: { name: { contains: s, mode: 'insensitive' } } },
        { contact: { company: { contains: s, mode: 'insensitive' } } },
      ]
    }
    if (scopedAgentId) where.assigneeId = scopedAgentId
    else if (query.assigneeId === 'me' && userId) where.assigneeId = userId
    else if (query.assigneeId) where.assigneeId = String(query.assigneeId)
    if (query.leadId) where.leadId = String(query.leadId)
    if (query.contactId) where.contactId = String(query.contactId)
    if (query.quotationId) where.quotationId = String(query.quotationId)

    const [rows, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: {
          lead: { select: { id: true, title: true } },
          contact: { select: { id: true, name: true, company: true, phone: true } },
          quotation: { select: { id: true, quoteNumber: true, total: true, currency: true } },
        },
        orderBy: [{ isDone: 'asc' }, { dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.task.count({ where }),
    ])

    const assigneeIds = [...new Set(rows.map(r => r.assigneeId).filter(Boolean) as string[])]
    const assignees = assigneeIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, firstName: true, lastName: true, email: true } })
      : []
    const assigneeMap = new Map(assignees.map(u => [u.id, { id: u.id, name: `${u.firstName} ${u.lastName}`.trim() || u.email, email: u.email }]))

    const data = rows.map(r => {
      const overdue = !r.isDone && !!r.dueAt && r.dueAt.getTime() < now.getTime()
      return {
        ...r,
        status: r.isDone ? 'COMPLETED' : overdue ? 'OVERDUE' : 'PENDING',
        isOverdue: overdue,
        assignee: r.assigneeId ? assigneeMap.get(r.assigneeId) || null : null,
      }
    })
    return buildPaginatedResult(data, total, pagination)
  }

  async createTask(orgId: string, body: any, creatorId?: string, scopedAgentId?: string) {
    const assigneeId = scopedAgentId ?? ((await this.assertMember(orgId, body?.assigneeId === undefined ? creatorId : body.assigneeId)) ?? null)
    const contactId = body?.contactId ? (await this.assertContact(orgId, body.contactId, scopedAgentId)) ?? null : null
    let quotationId: string | null = null
    if (body?.quotationId) {
      const q = await this.prisma.quotation.findFirst({ where: { id: String(body.quotationId), orgId }, select: { id: true } })
      if (!q) throw new BadRequestException('Quotation not found')
      quotationId = q.id
    }
    const task = await this.prisma.task.create({
      data: {
        orgId,
        title: requiredString(body?.title, 'Title', 300),
        taskType: this.parseTaskType(body?.taskType),
        priority: this.parseTaskPriority(body?.priority),
        status: 'PENDING',
        description: optionalString(body?.description, 2000) ?? null,
        dueAt: optionalDate(body?.dueAt) ?? null,
        reminderAt: optionalDate(body?.reminderAt) ?? null,
        leadId: (await this.assertLead(orgId, body?.leadId, scopedAgentId)) ?? null,
        contactId,
        quotationId,
        assigneeId,
        createdById: creatorId ?? null,
      },
      include: {
        lead: { select: { id: true, title: true } },
        contact: { select: { id: true, name: true, company: true, phone: true } },
        quotation: { select: { id: true, quoteNumber: true, total: true, currency: true } },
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
    if (body?.taskType !== undefined) data.taskType = this.parseTaskType(body.taskType)
    if (body?.priority !== undefined) data.priority = this.parseTaskPriority(body.priority)
    if (body?.description !== undefined) data.description = optionalString(body.description, 2000) ?? null
    if (body?.completionNotes !== undefined) data.completionNotes = optionalString(body.completionNotes, 2000) ?? null
    if (body?.isDone !== undefined) {
      data.isDone = !!body.isDone
      data.status = body.isDone ? 'COMPLETED' : 'PENDING'
    } else if (body?.status !== undefined) {
      const st = String(body.status).toUpperCase()
      if (st === 'COMPLETED') {
        data.isDone = true
        data.status = 'COMPLETED'
      } else if (['PENDING', 'OVERDUE'].includes(st)) {
        data.isDone = false
        data.status = 'PENDING'
      }
    }
    if (body?.dueAt !== undefined) {
      data.dueAt = optionalDate(body.dueAt)
      data.remindedAt = null
    }
    if (body?.reminderAt !== undefined) {
      data.reminderAt = optionalDate(body.reminderAt)
    }
    const leadId = await this.assertLead(orgId, body?.leadId, scopedAgentId)
    if (leadId !== undefined) data.leadId = leadId
    if (body?.contactId !== undefined) {
      data.contactId = body.contactId ? (await this.assertContact(orgId, body.contactId, scopedAgentId)) ?? null : null
    }
    if (body?.quotationId !== undefined) {
      if (!body.quotationId) {
        data.quotationId = null
      } else {
        const q = await this.prisma.quotation.findFirst({ where: { id: String(body.quotationId), orgId }, select: { id: true } })
        if (!q) throw new BadRequestException('Quotation not found')
        data.quotationId = q.id
      }
    }
    if (!scopedAgentId) {
      const assigneeId = await this.assertMember(orgId, body?.assigneeId)
      if (assigneeId !== undefined) {
        data.assigneeId = assigneeId
        data.remindedAt = null
      }
    }
    const updated = await this.prisma.task.update({
      where: { id },
      data,
      include: {
        lead: { select: { id: true, title: true } },
        contact: { select: { id: true, name: true, company: true, phone: true } },
        quotation: { select: { id: true, quoteNumber: true, total: true, currency: true } },
      },
    })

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

  // ── Monthly Sales Targets ─────────────────────

  async listSalesTargets(orgId: string, rawMonth?: string, scopedAgentId?: string) {
    const month = rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : new Date().toISOString().slice(0, 7)
    const monthStart = new Date(`${month}-01T00:00:00Z`)
    const nextMonth = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1))

    const [org, members, targets, wonDeals] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, name: true } }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE', ...(scopedAgentId ? { userId: scopedAgentId } : {}) },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } },
        orderBy: { role: 'asc' },
      }),
      this.prisma.salesTarget.findMany({ where: { orgId, month, ...(scopedAgentId ? { userId: scopedAgentId } : {}) } }),
      this.prisma.deal.findMany({
        where: {
          orgId,
          stage: 'won',
          OR: [
            { closedAt: { gte: monthStart, lt: nextMonth } },
            { closedAt: null, updatedAt: { gte: monthStart, lt: nextMonth } },
          ],
        },
        include: { lead: { select: { assigneeId: true } } },
      }),
    ])

    const targetMap = new Map(targets.map(t => [t.userId, t]))
    const rows = members
      .filter(m => m.role !== 'OWNER' || targetMap.has(m.userId))
      .map(m => {
        const t = targetMap.get(m.userId)
        const myWon = wonDeals.filter(d => d.lead?.assigneeId === m.userId)
        const wonAmount = myWon.reduce((sum, d) => sum + (Number(d.value) || 0), 0)
        const wonDealsCount = myWon.length
        const targetAmount = t?.targetAmount || 0
        const targetDeals = t?.targetDeals || 0
        const progressPercent = targetAmount > 0 ? Math.min(200, Math.round((wonAmount / targetAmount) * 100)) : 0
        return {
          userId: m.userId,
          name: `${m.user.firstName} ${m.user.lastName}`.trim() || m.user.email,
          email: m.user.email,
          role: m.role,
          month,
          currency: org?.currency || 'AED',
          targetAmount,
          targetDeals,
          wonAmount,
          wonDeals: wonDealsCount,
          progressPercent,
        }
      })

    const totalTarget = rows.reduce((s, r) => s + r.targetAmount, 0)
    const totalWon = rows.reduce((s, r) => s + r.wonAmount, 0)
    return {
      month,
      currency: org?.currency || 'AED',
      summary: {
        totalTarget,
        totalWon,
        overallProgress: totalTarget > 0 ? Math.min(200, Math.round((totalWon / totalTarget) * 100)) : 0,
      },
      data: rows,
    }
  }

  async upsertSalesTarget(orgId: string, body: any) {
    const userId = String(body?.userId || '').trim()
    if (!userId) throw new BadRequestException('Select a team member')
    const member = await this.prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } })
    if (!member || member.status !== 'ACTIVE') throw new BadRequestException('Selected user is not an active company member')
    const month = body?.month && /^\d{4}-\d{2}$/.test(String(body.month)) ? String(body.month) : new Date().toISOString().slice(0, 7)
    const targetAmount = Math.max(0, Number(body?.targetAmount) || 0)
    const targetDeals = Math.max(0, Math.floor(Number(body?.targetDeals) || 0))
    return this.prisma.salesTarget.upsert({
      where: { orgId_userId_month: { orgId, userId, month } },
      create: { orgId, userId, month, targetAmount, targetDeals },
      update: { targetAmount, targetDeals },
    })
  }
}
