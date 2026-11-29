import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { NotificationsService } from '../notifications/notifications.service'
import { EmailService } from '../email/email.service'
import { optionalString, clampInt } from '../../common/utils/pick.util'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { escapeHtml } from '../../common/utils/html.util'

const STRATEGIES = ['ROUND_ROBIN', 'LEAST_OPEN', 'SPECIFIC_USER']
const MAX_AUTO_TRANSFERS = 3

@Injectable()
export class AssignmentService {
  private readonly logger = new Logger(AssignmentService.name)

  constructor(
    private prisma: PrismaService,
    @Optional() private gateway?: ChatGateway,
    @Optional() private notifications?: NotificationsService,
    @Optional() private email?: EmailService,
  ) {}

  async listRules(orgId: string) {
    return this.prisma.assignmentRule.findMany({ where: { orgId }, orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }] })
  }

  async upsertRule(orgId: string, body: any) {
    const strategy = String(body?.strategy || 'ROUND_ROBIN').toUpperCase()
    if (!STRATEGIES.includes(strategy)) throw new BadRequestException('Invalid strategy')
    let userId: string | null = null
    if (strategy === 'SPECIFIC_USER') {
      if (!body?.userId) throw new BadRequestException('Choose the team member to assign to')
      const m = await this.prisma.membership.findFirst({ where: { orgId, userId: String(body.userId), status: 'ACTIVE' } })
      if (!m) throw new BadRequestException('That person is not an active team member')
      userId = String(body.userId)
    }
    const data = {
      name: optionalString(body?.name, 100) || 'Assignment rule',
      priority: clampInt(body?.priority, 0, 1000, 0),
      strategy,
      userId,
      onlineOnly: body?.onlineOnly !== false,
      slaMinutes: clampInt(body?.slaMinutes, 0, 1440, 0),
      enabled: body?.enabled !== false,
    }
    if (body?.id) {
      const res = await this.prisma.assignmentRule.updateMany({ where: { id: String(body.id), orgId }, data })
      if (!res.count) throw new NotFoundException('Rule not found')
      return this.prisma.assignmentRule.findUnique({ where: { id: String(body.id) } })
    }
    return this.prisma.assignmentRule.create({ data: { orgId, ...data } })
  }

  async deleteRule(orgId: string, id: string) {
    const res = await this.prisma.assignmentRule.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Rule not found')
    return { message: 'Rule deleted' }
  }

  /**
   * Returns active assignable members for an org.
   * Prefers AGENT (salesman) members when present so managers/CEOs do not get salesman leads;
   * falls back to all active members in single-owner workspaces with no AGENTs.
   */
  private async eligibleMembers(orgId: string, onlineOnly: boolean, excludeUserId?: string) {
    const all = await this.prisma.membership.findMany({
      where: {
        orgId,
        status: 'ACTIVE',
        ...(onlineOnly ? { presence: 'ONLINE' } : {}),
        ...(excludeUserId ? { userId: { not: excludeUserId } } : {}),
      },
      select: { userId: true, role: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
    })
    const agents = all.filter(m => m.role === 'AGENT')
    return agents.length ? agents : all
  }

  /** Picks an assignee using the highest-priority enabled rule. Returns null when no rule applies. */
  async pickAssignee(orgId: string, excludeUserId?: string): Promise<string | null> {
    const rule = await this.prisma.assignmentRule.findFirst({
      where: { orgId, enabled: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    })
    if (!rule) return null // auto-assignment is opt-in

    if (rule.strategy === 'SPECIFIC_USER' && rule.userId && !excludeUserId) {
      const m = await this.prisma.membership.findFirst({
        where: { orgId, userId: rule.userId, status: 'ACTIVE', ...(rule.onlineOnly ? { presence: 'ONLINE' } : {}) },
      })
      return m ? rule.userId : null
    }

    const members = await this.eligibleMembers(orgId, rule.onlineOnly, excludeUserId)
    if (!members.length) return null

    if (rule.strategy === 'LEAST_OPEN') {
      const counts = await this.prisma.conversation.groupBy({
        by: ['assigneeId'],
        where: { orgId, status: { in: ['OPEN', 'PENDING'] }, assigneeId: { in: members.map(m => m.userId) } },
        _count: { _all: true },
      })
      const load = new Map(counts.map(c => [c.assigneeId, c._count._all]))
      return [...members].sort((a, b) => (load.get(a.userId) || 0) - (load.get(b.userId) || 0))[0].userId
    }

    // ROUND_ROBIN: strictly alternate by least-recent assignment timestamp (assignedAt, fallback createdAt)
    const lastAssigned = await Promise.all(
      members.map(async (m, idx) => {
        const last = await this.prisma.conversation.findFirst({
          where: { orgId, assigneeId: m.userId },
          orderBy: [{ assignedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
          select: { assignedAt: true, createdAt: true },
        })
        const at = last?.assignedAt?.getTime() ?? last?.createdAt?.getTime() ?? 0
        return { userId: m.userId, at, idx }
      }),
    )
    return lastAssigned.sort((a, b) => a.at - b.at || a.idx - b.idx)[0].userId
  }

  async autoAssign(orgId: string, conversationId: string): Promise<string | null> {
    const conv = await this.prisma.conversation.findFirst({ where: { id: conversationId, orgId } })
    if (!conv) return null
    if (conv.assigneeId) return conv.assigneeId

    const assigneeId = await this.pickAssignee(orgId)
    if (!assigneeId) return null

    const now = new Date()
    const res = await this.prisma.conversation.updateMany({
      where: { id: conversationId, assigneeId: null },
      data: { assigneeId, assignedAt: now },
    })
    if (!res.count) return (await this.prisma.conversation.findUnique({ where: { id: conversationId } }))?.assigneeId ?? null
    if (this.gateway?.emitToConversationMembers) this.gateway.emitToConversationMembers(orgId, assigneeId, 'conversation:updated', { id: conversationId, assigneeId })
    else this.gateway?.emitToOrg(orgId, 'conversation:updated', { id: conversationId, assigneeId })
    return assigneeId
  }

  async assignTo(orgId: string, conversationId: string, userId: string) {
    const m = await this.prisma.membership.findFirst({ where: { orgId, userId, status: 'ACTIVE' } })
    if (!m) return null
    const res = await this.prisma.conversation.updateMany({
      where: { id: conversationId, orgId },
      data: { assigneeId: userId, assignedAt: new Date() },
    })
    if (!res.count) return null
    if (this.gateway?.emitToConversationMembers) this.gateway.emitToConversationMembers(orgId, userId, 'conversation:updated', { id: conversationId, assigneeId: userId })
    else this.gateway?.emitToOrg(orgId, 'conversation:updated', { id: conversationId, assigneeId: userId })
    await this.notifications?.create(orgId, userId, 'ASSIGNED', 'Conversation assigned to you', 'Assigned by an automation', { conversationId })
    return userId
  }

  /**
   * Arms the human-reply SLA timer on an assigned open conversation if the org has an enabled rule with slaMinutes > 0.
   * Does not overwrite an already-armed deadline so repeated customer messages never push back the original 15m SLA.
   */
  async armSla(orgId: string, conversationId: string, now = new Date()): Promise<Date | null> {
    const rule = await this.prisma.assignmentRule.findFirst({
      where: { orgId, enabled: true, slaMinutes: { gt: 0 } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      select: { slaMinutes: true },
    })
    if (!rule || rule.slaMinutes <= 0) return null
    const dueAt = new Date(now.getTime() + rule.slaMinutes * 60_000)
    const updated = await this.prisma.conversation.updateMany({
      where: {
        id: conversationId,
        orgId,
        status: { in: ['OPEN', 'PENDING'] },
        assigneeId: { not: null },
        slaDueAt: null,
      },
      data: { slaDueAt: dueAt },
    })
    return updated.count ? dueAt : null
  }

  /** Sweeps overdue SLA conversations every 30 seconds and auto-transfers them to the next salesman. */
  @Cron('*/30 * * * * *')
  async processOverdueSlas(now = new Date()): Promise<number> {
    let count = 0
    await withAdvisoryLock(this.prisma, 'sla-auto-transfer', async () => {
      const overdue = await this.prisma.conversation.findMany({
        where: {
          status: { in: ['OPEN', 'PENDING'] },
          assigneeId: { not: null },
          slaDueAt: { lte: now },
        },
        select: { id: true, orgId: true },
        orderBy: { slaDueAt: 'asc' },
        take: 50,
      })
      for (const item of overdue) {
        try {
          const ok = await this.escalateConversation(item.orgId, item.id, now)
          if (ok) count++
        } catch (err: any) {
          this.logger.warn(`SLA escalation failed for conversation ${item.id}: ${err?.message || err}`)
        }
      }
    })
    return count
  }

  /** Atomically transfers an overdue conversation to another salesman and notifies Branch Manager & CEO. */
  async escalateConversation(orgId: string, conversationId: string, now = new Date()): Promise<boolean> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, orgId, status: { in: ['OPEN', 'PENDING'] }, assigneeId: { not: null }, slaDueAt: { lte: now } },
      include: {
        contact: { select: { name: true, phone: true } },
        org: { select: { name: true } },
      },
    })
    if (!conv || !conv.assigneeId || !conv.slaDueAt) return false

    const fromAssigneeId = conv.assigneeId
    const rule = await this.prisma.assignmentRule.findFirst({
      where: { orgId, enabled: true, slaMinutes: { gt: 0 } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      select: { slaMinutes: true },
    })
    const slaMinutes = rule?.slaMinutes || 15
    const toAssigneeId = await this.pickAssignee(orgId, fromAssigneeId)
    const nextBreachCount = (conv.slaBreachCount || 0) + 1
    const nextDueAt = toAssigneeId && nextBreachCount < MAX_AUTO_TRANSFERS ? new Date(now.getTime() + slaMinutes * 60_000) : null

    const committed = await this.prisma.$transaction(async tx => {
      const res = await tx.conversation.updateMany({
        where: {
          id: conversationId,
          orgId,
          assigneeId: fromAssigneeId,
          status: { in: ['OPEN', 'PENDING'] },
          slaDueAt: { lte: now },
        },
        data: {
          ...(toAssigneeId ? { assigneeId: toAssigneeId, assignedAt: now } : {}),
          slaBreachCount: { increment: 1 },
          slaDueAt: nextDueAt,
        },
      })
      if (!res.count) return false
      await tx.slaTransferLog.create({
        data: {
          orgId,
          conversationId,
          fromAssigneeId,
          toAssigneeId,
          reason: 'NO_HUMAN_REPLY',
          slaMinutes,
          dueAt: conv.slaDueAt!,
          transferredAt: now,
        },
      })
      return true
    })
    if (!committed) return false

    // Real-time inbox updates: add to new salesman & managers, remove from old salesman
    const activeAssignee = toAssigneeId || fromAssigneeId
    if (this.gateway?.emitToConversationMembers) {
      this.gateway.emitToConversationMembers(orgId, activeAssignee, 'conversation:updated', {
        id: conversationId,
        assigneeId: activeAssignee,
        slaDueAt: nextDueAt,
      })
    } else {
      this.gateway?.emitToOrg(orgId, 'conversation:updated', { id: conversationId, assigneeId: activeAssignee })
    }
    if (toAssigneeId && toAssigneeId !== fromAssigneeId) {
      this.gateway?.emitToUser(fromAssigneeId, 'conversation:updated', { id: conversationId, assigneeId: toAssigneeId })
    }

    await this.notifySlaTransfer(orgId, conv, fromAssigneeId, toAssigneeId, slaMinutes)
    return true
  }

  private async notifySlaTransfer(
    orgId: string,
    conv: { id: string; contact?: { name: string | null; phone: string | null } | null; org?: { name: string } | null },
    fromAssigneeId: string,
    toAssigneeId: string | null,
    slaMinutes: number,
  ) {
    const customerLabel = conv.contact?.name || conv.contact?.phone || 'Customer'
    const companyName = conv.org?.name || 'Workspace'
    const [involvedUsers, leadership] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: [fromAssigneeId, ...(toAssigneeId ? [toAssigneeId] : [])] } },
        select: { id: true, firstName: true, lastName: true },
      }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE', role: { in: ['MANAGER', 'ADMIN', 'OWNER'] } },
        include: { user: { select: { id: true, email: true } } },
      }),
    ])
    const nameOf = (id: string | null) => {
      const u = involvedUsers.find(x => x.id === id)
      return u ? `${u.firstName} ${u.lastName}`.trim() : 'Salesman'
    }
    const fromName = nameOf(fromAssigneeId)
    const toName = toAssigneeId ? nameOf(toAssigneeId) : null

    if (toAssigneeId && this.notifications) {
      await this.notifications.create(
        orgId,
        toAssigneeId,
        'ASSIGNED',
        `Lead transferred to you (${slaMinutes}m SLA)`,
        `${customerLabel} was transferred from ${fromName} after no human reply within ${slaMinutes} minutes.`,
        { conversationId: conv.id, fromAssigneeId, slaMinutes },
      )
    }

    const title = toName
      ? `Missed ${slaMinutes}m reply: lead transferred`
      : `Missed ${slaMinutes}m reply alert`
    const body = toName
      ? `[${companyName}] ${fromName} did not reply to ${customerLabel} within ${slaMinutes}m. Auto-transferred to ${toName}.`
      : `[${companyName}] ${fromName} did not reply to ${customerLabel} within ${slaMinutes}m (no alternate salesman available).`

    for (const leader of leadership) {
      if (this.notifications) {
        await this.notifications.create(orgId, leader.userId, 'SYSTEM', title, body, {
          conversationId: conv.id,
          fromAssigneeId,
          toAssigneeId,
          slaMinutes,
        })
      }
      if (this.email?.isConfigured && leader.user?.email) {
        const html = `<p>${escapeHtml(body)}</p>`
        this.email.send(leader.user.email, title, html).catch(err =>
          this.logger.warn(`Failed to send SLA alert email to ${leader.user.email}: ${err?.message || err}`),
        )
      }
    }
  }

  async listSlaTransfers(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const [rows, total] = await Promise.all([
      this.prisma.slaTransferLog.findMany({
        where: { orgId },
        include: {
          conversation: {
            select: {
              id: true,
              contact: { select: { id: true, name: true, phone: true } },
            },
          },
        },
        orderBy: { transferredAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.slaTransferLog.count({ where: { orgId } }),
    ])
    const userIds = [...new Set(rows.flatMap(r => [r.fromAssigneeId, r.toAssigneeId].filter(Boolean) as string[]))]
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
      : []
    const userMap = new Map(users.map(u => [u.id, `${u.firstName} ${u.lastName}`.trim()]))
    const data = rows.map(r => ({
      ...r,
      fromAssigneeName: userMap.get(r.fromAssigneeId) || 'Former member',
      toAssigneeName: r.toAssigneeId ? (userMap.get(r.toAssigneeId) || 'Former member') : null,
    }))
    return buildPaginatedResult(data, total, query)
  }
}
