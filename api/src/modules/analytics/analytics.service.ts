import { BadRequestException, Injectable } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { localTimeParts, startOfLocalDay } from '../../common/utils/business-hours.util'

const RANGES: Record<string, number> = { today: 1, '7d': 7, '30d': 30, '90d': 90 }

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  private async timezone(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } })
    return org?.timezone || 'UTC'
  }

  /** Start of the range in UTC, aligned to midnight in the organisation's timezone. */
  private rangeStart(days: number, tz: string) {
    const today = localTimeParts(tz).date
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86400_000).toISOString().slice(0, 10)
    return startOfLocalDay(date, tz)
  }

  async getDashboard(orgId: string, rangeKey = '7d') {
    const days = RANGES[rangeKey] || 7
    const tz = await this.timezone(orgId)
    const from = this.rangeStart(days, tz)

    const [
      openConversations, unassignedOpen, newConversations, resolvedInRange,
      sent, received, newContacts, contactsTotal, campaignAgg, campaignsRunning, byChannel,
    ] = await Promise.all([
      this.prisma.conversation.count({ where: { orgId, status: { in: ['OPEN', 'PENDING'] } } }),
      this.prisma.conversation.count({ where: { orgId, status: { in: ['OPEN', 'PENDING'] }, assigneeId: null } }),
      this.prisma.conversation.count({ where: { orgId, createdAt: { gte: from } } }),
      this.prisma.conversationResolution.count({ where: { orgId, resolvedAt: { gte: from } } }),
      this.prisma.message.count({ where: { orgId, direction: 'OUTBOUND', createdAt: { gte: from } } }),
      this.prisma.message.count({ where: { orgId, direction: 'INBOUND', createdAt: { gte: from } } }),
      this.prisma.contact.count({ where: { orgId, createdAt: { gte: from } } }),
      this.prisma.contact.count({ where: { orgId } }),
      this.prisma.campaign.aggregate({
        where: { orgId, startedAt: { gte: from } },
        _sum: { sentCount: true, deliveredCount: true, readCount: true, repliedCount: true, failedCount: true },
        _count: { _all: true },
      }),
      this.prisma.campaign.count({ where: { orgId, status: 'RUNNING' } }),
      this.prisma.conversation.groupBy({ by: ['channel'], where: { orgId, createdAt: { gte: from } }, _count: { _all: true } }),
    ])

    const [daily, topAgents, responseTime, docsExpiring30, incomingOnHold] = await Promise.all([
      this.getDailyMessages(orgId, from, tz),
      this.getTopAgents(orgId, from),
      this.getAvgFirstResponse(orgId, from),
      this.countDocsExpiringWithinDays(orgId, 30),
      this.prisma.incomingLead.count({ where: { orgId, status: 'ON_HOLD' } }).catch(() => 0),
    ])

    return {
      range: rangeKey in RANGES ? rangeKey : '7d',
      timezone: tz,
      kpis: {
        openConversations,
        unassignedOpen,
        newConversations,
        resolvedConversations: resolvedInRange,
        messagesSent: sent,
        messagesReceived: received,
        newContacts,
        contactsTotal,
        campaignsRunning,
        avgFirstResponseMinutes: responseTime,
        documentsExpiring30: docsExpiring30,
        incomingLeadsOnHold: incomingOnHold,
        // Backwards-compatible names
        totalConversations: newConversations,
        messagesToday: sent + received,
        campaignsTotal: campaignAgg._count._all,
      },
      campaigns: { count: campaignAgg._count._all, ...campaignAgg._sum },
      channels: byChannel.map(c => ({ channel: c.channel, count: c._count._all })),
      dailyMessages: daily,
      topAgents,
    }
  }

  private async getDailyMessages(orgId: string, from: Date, tz: string) {
    const rows = await this.prisma.$queryRaw<Array<{ day: Date; direction: string; count: bigint }>>`
      SELECT date_trunc('day', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) AS day, "direction", COUNT(*) AS count
      FROM "messages"
      WHERE "orgId" = ${orgId} AND "createdAt" >= ${from}
      GROUP BY 1, 2
      ORDER BY 1`
    const byDay = new Map<string, { sent: number; received: number }>()
    for (const r of rows) {
      const key = new Date(r.day).toISOString().slice(0, 10)
      const entry = byDay.get(key) || { sent: 0, received: 0 }
      if (r.direction === 'OUTBOUND') entry.sent += Number(r.count)
      else entry.received += Number(r.count)
      byDay.set(key, entry)
    }
    const result: Array<{ date: string; day: string; sent: number; received: number }> = []
    const startKey = localTimeParts(tz, from).date
    const start = new Date(`${startKey}T00:00:00Z`)
    const today = new Date(`${localTimeParts(tz).date}T00:00:00Z`)
    for (let d = start; d <= today; d = new Date(d.getTime() + 86400_000)) {
      const key = d.toISOString().slice(0, 10)
      const v = byDay.get(key) || { sent: 0, received: 0 }
      result.push({ date: key, day: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), ...v })
    }
    return result
  }

  private async getTopAgents(orgId: string, from: Date) {
    const [messageCounts, resolved] = await Promise.all([
      this.prisma.message.groupBy({
        by: ['senderId'],
        where: { orgId, direction: 'OUTBOUND', senderId: { not: null }, createdAt: { gte: from } },
        _count: { _all: true },
      }),
      this.prisma.conversationResolution.groupBy({
        by: ['assigneeId'],
        where: { orgId, assigneeId: { not: null }, resolvedAt: { gte: from } },
        _count: { _all: true },
      }),
    ])
    const members = await this.prisma.membership.findMany({
      where: { orgId, status: 'ACTIVE' },
      include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true, email: true } } },
    })
    return members
      .map(m => ({
        ...m,
        messagesSent: messageCounts.find(c => c.senderId === m.userId)?._count._all || 0,
        resolved: resolved.find(c => c.assigneeId === m.userId)?._count._all || 0,
      }))
      .sort((a, b) => b.messagesSent + b.resolved * 5 - (a.messagesSent + a.resolved * 5))
      .slice(0, 5)
  }

  /** Average minutes between a conversation's first customer message and the first human reply. */
  private async getAvgFirstResponse(orgId: string, from: Date): Promise<number | null> {
    const rows = await this.prisma.$queryRaw<Array<{ avg: number | null }>>`
      SELECT AVG(EXTRACT(EPOCH FROM (r.first_reply - i.first_in)) / 60)::float AS avg
      FROM (
        SELECT "conversationId", MIN("createdAt") AS first_in FROM "messages"
        WHERE "orgId" = ${orgId} AND "direction" = 'INBOUND' AND "createdAt" >= ${from}
        GROUP BY "conversationId"
      ) i
      JOIN LATERAL (
        SELECT MIN(m."createdAt") AS first_reply FROM "messages" m
        WHERE m."conversationId" = i."conversationId" AND m."direction" = 'OUTBOUND'
          AND m."senderId" IS NOT NULL AND m."createdAt" > i.first_in
      ) r ON r.first_reply IS NOT NULL`
    const avg = rows[0]?.avg
    return avg === null || avg === undefined ? null : Math.round(avg * 10) / 10
  }

  async getMessageStats(orgId: string, from?: string, to?: string) {
    const fromDate = from && !Number.isNaN(Date.parse(from)) ? new Date(from) : new Date(Date.now() - 30 * 86400_000)
    const toDate = to && !Number.isNaN(Date.parse(to)) ? new Date(to) : new Date()
    return this.prisma.message.groupBy({
      by: ['direction'],
      where: { orgId, createdAt: { gte: fromDate, lte: toDate } },
      _count: { direction: true },
    })
  }

  async getCampaignStats(orgId: string, rangeKey = '30d') {
    const from = this.rangeStart(RANGES[rangeKey] || 30, await this.timezone(orgId))
    return this.prisma.campaign.groupBy({
      by: ['status'],
      where: { orgId, startedAt: { gte: from } },
      _count: { status: true },
      _sum: { sentCount: true, deliveredCount: true, readCount: true, failedCount: true, repliedCount: true },
    })
  }

  async getConversationStats(orgId: string, rangeKey = '30d') {
    const from = this.rangeStart(RANGES[rangeKey] || 30, await this.timezone(orgId))
    return this.prisma.conversation.groupBy({ by: ['status'], where: { orgId, createdAt: { gte: from } }, _count: { status: true } })
  }

  async report(orgId: string, fromRaw: string, toRaw: string) {
    const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
    if (!valid(fromRaw) || !valid(toRaw)) throw new BadRequestException('Choose valid start and end dates (YYYY-MM-DD)')
    const from = new Date(`${fromRaw}T00:00:00Z`)
    const to = new Date(new Date(`${toRaw}T00:00:00Z`).getTime() + 86400_000)
    if (from >= to || to.getTime() - from.getTime() > 366 * 86400_000) throw new BadRequestException('Choose a date range of at most 366 days')
    const rows = await this.prisma.$queryRaw<Array<{ day: Date; sent: bigint; received: bigint; resolved: bigint }>>`
      WITH activity AS (
        SELECT "createdAt"::date AS day,
          CASE WHEN direction = 'OUTBOUND' THEN 1 ELSE 0 END AS sent,
          CASE WHEN direction = 'INBOUND' THEN 1 ELSE 0 END AS received, 0 AS resolved
        FROM messages WHERE "orgId" = ${orgId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
        UNION ALL
        SELECT "resolvedAt"::date AS day, 0 AS sent, 0 AS received, 1 AS resolved
        FROM conversation_resolutions WHERE "orgId" = ${orgId} AND "resolvedAt" >= ${from} AND "resolvedAt" < ${to}
      ) SELECT day, SUM(sent)::bigint AS sent, SUM(received)::bigint AS received, SUM(resolved)::bigint AS resolved
        FROM activity GROUP BY day ORDER BY day`
    const byDay = new Map(rows.map(r => [new Date(r.day).toISOString().slice(0, 10), r]))
    const data = []
    for (let date = from; date < to; date = new Date(date.getTime() + 86400_000)) {
      const key = date.toISOString().slice(0, 10)
      const row = byDay.get(key)
      data.push({ date: key, sent: Number(row?.sent || 0), received: Number(row?.received || 0), resolved: Number(row?.resolved || 0) })
    }
    return { timezone: 'UTC', from: fromRaw, to: toRaw, data }
  }

  /**
   * Management monitoring metrics for a single company (used by Branch Managers and aggregated for the CEO).
   * Tracks response times, missed leads (SLA transfers), follow-up tasks, quotations, and closed sales.
   */
  async getCompanyMetrics(orgId: string, rangeKey = '7d') {
    const days = RANGES[rangeKey] || 7
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, slug: true, timezone: true, currency: true },
    })
    const tz = org?.timezone || 'UTC'
    const from = this.rangeStart(days, tz)
    const now = new Date()

    const [
      openConversations,
      newConversations,
      avgFirstResponseMinutes,
      missedLeads,
      openFollowUps,
      overdueFollowUps,
      quotationsAgg,
      pendingApprovals,
      closedDealsAgg,
      salesmenMembers,
    ] = await Promise.all([
      this.prisma.conversation.count({ where: { orgId, status: { in: ['OPEN', 'PENDING'] } } }),
      this.prisma.conversation.count({ where: { orgId, createdAt: { gte: from } } }),
      this.getAvgFirstResponse(orgId, from).catch(() => null),
      this.prisma.slaTransferLog.count({ where: { orgId, transferredAt: { gte: from } } }),
      this.prisma.task.count({ where: { orgId, isDone: false } }),
      this.prisma.task.count({ where: { orgId, isDone: false, dueAt: { lt: now } } }),
      this.prisma.quotation.aggregate({
        where: { orgId, createdAt: { gte: from } },
        _count: { _all: true },
        _sum: { total: true },
      }),
      this.prisma.quotation.count({ where: { orgId, status: 'PENDING_APPROVAL' } }),
      this.prisma.deal.aggregate({
        where: { orgId, stage: 'won', closedAt: { gte: from } },
        _count: { _all: true },
        _sum: { value: true },
      }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE', role: 'AGENT' },
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ])

    const salesmen = await Promise.all(
      salesmenMembers.map(async m => {
        const [openChats, missedSlas, quotes, wonDeals] = await Promise.all([
          this.prisma.conversation.count({ where: { orgId, assigneeId: m.userId, status: { in: ['OPEN', 'PENDING'] } } }),
          this.prisma.slaTransferLog.count({ where: { orgId, fromAssigneeId: m.userId, transferredAt: { gte: from } } }),
          this.prisma.quotation.count({ where: { orgId, createdById: m.userId, createdAt: { gte: from } } }),
          this.prisma.deal.aggregate({
            where: { orgId, stage: 'won', closedAt: { gte: from }, lead: { assigneeId: m.userId } },
            _count: { _all: true },
            _sum: { value: true },
          }),
        ])
        return {
          userId: m.userId,
          name: `${m.user.firstName} ${m.user.lastName}`.trim(),
          openChats,
          missedSlas,
          quotations: quotes,
          closedSalesCount: wonDeals._count._all,
          closedSalesValue: Number((wonDeals._sum.value || 0).toFixed(2)),
        }
      }),
    )

    return {
      orgId,
      companyName: org?.name || 'Company',
      slug: org?.slug || '',
      currency: org?.currency || 'AED',
      timezone: tz,
      range: rangeKey in RANGES ? rangeKey : '7d',
      metrics: {
        openConversations,
        newConversations,
        avgFirstResponseMinutes,
        missedLeads,
        openFollowUps,
        overdueFollowUps,
        quotationsCount: quotationsAgg._count._all,
        quotationsValue: Number((quotationsAgg._sum.total || 0).toFixed(2)),
        pendingApprovals,
        closedSalesCount: closedDealsAgg._count._all,
        closedSalesValue: Number((closedDealsAgg._sum.value || 0).toFixed(2)),
      },
      salesmen,
    }
  }

  /** Consolidated CEO monitoring overview across all companies owned by the CEO. */
  async getCeoOverview(ceoUserId: string, fallbackOrgId: string, rangeKey = '7d') {
    const owned = await this.prisma.membership.findMany({
      where: { userId: ceoUserId, role: 'OWNER', status: 'ACTIVE' },
      select: { orgId: true },
      orderBy: { createdAt: 'asc' },
    })
    const orgIds = owned.length ? [...new Set(owned.map(m => m.orgId))] : [fallbackOrgId]
    const companies = await Promise.all(orgIds.map(id => this.getCompanyMetrics(id, rangeKey)))

    const responseTimes = companies
      .map(c => c.metrics.avgFirstResponseMinutes)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))

    const closedSalesByCurrency: Record<string, number> = {}
    const quotationsByCurrency: Record<string, number> = {}
    for (const c of companies) {
      closedSalesByCurrency[c.currency] = Number(((closedSalesByCurrency[c.currency] || 0) + c.metrics.closedSalesValue).toFixed(2))
      quotationsByCurrency[c.currency] = Number(((quotationsByCurrency[c.currency] || 0) + c.metrics.quotationsValue).toFixed(2))
    }

    return {
      range: rangeKey in RANGES ? rangeKey : '7d',
      companyCount: companies.length,
      consolidated: {
        openConversations: companies.reduce((s, c) => s + c.metrics.openConversations, 0),
        newConversations: companies.reduce((s, c) => s + c.metrics.newConversations, 0),
        avgFirstResponseMinutes: responseTimes.length
          ? Math.round((responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) * 10) / 10
          : null,
        missedLeads: companies.reduce((s, c) => s + c.metrics.missedLeads, 0),
        openFollowUps: companies.reduce((s, c) => s + c.metrics.openFollowUps, 0),
        overdueFollowUps: companies.reduce((s, c) => s + c.metrics.overdueFollowUps, 0),
        quotationsCount: companies.reduce((s, c) => s + c.metrics.quotationsCount, 0),
        pendingApprovals: companies.reduce((s, c) => s + c.metrics.pendingApprovals, 0),
        closedSalesCount: companies.reduce((s, c) => s + c.metrics.closedSalesCount, 0),
        closedSalesByCurrency,
        quotationsByCurrency,
      },
      companies,
    }
  }

  /** Respond.io-style Lifecycle Journey Funnel & Sales Agent Leaderboard. */
  async getLifecycleFunnel(orgId: string) {
    const STAGES = [
      { stage: 'NEW_LEAD', label: 'New Lead' },
      { stage: 'HOT_LEAD', label: 'Hot Lead' },
      { stage: 'PAYMENT', label: 'Payment' },
      { stage: 'CUSTOMER', label: 'Customer (Won)' },
    ]

    const [contacts, members, resolvedConvs, quotes, wonDeals] = await Promise.all([
      this.prisma.contact.findMany({ where: { orgId }, select: { lifecycleStage: true } }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE' },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      this.prisma.conversation.findMany({
        where: { orgId, status: 'RESOLVED', assigneeId: { not: null } },
        select: { assigneeId: true },
      }),
      this.prisma.quotation.findMany({
        where: { orgId },
        select: { createdById: true, total: true },
      }),
      this.prisma.deal.findMany({
        where: { orgId, stage: 'won' },
        select: { value: true, lead: { select: { assigneeId: true } } },
      }),
    ])

    const countByStage = new Map<string, number>()
    for (const c of contacts) {
      const k = c.lifecycleStage || 'NEW_LEAD'
      countByStage.set(k, (countByStage.get(k) || 0) + 1)
    }
    const totalContacts = contacts.length
    const stages = STAGES.map(s => {
      const count = countByStage.get(s.stage) || 0
      const percent = totalContacts > 0 ? Number(((count / totalContacts) * 100).toFixed(1)) : 0
      return { ...s, count, percent }
    })

    const customerCount = countByStage.get('CUSTOMER') || 0
    const conversionRate = totalContacts > 0 ? Number(((customerCount / totalContacts) * 100).toFixed(1)) : 0
    const dropOffRate = totalContacts > 0 ? Number((((totalContacts - customerCount) / totalContacts) * 100).toFixed(1)) : 0

    const resolvedMap = new Map<string, number>()
    for (const r of resolvedConvs) {
      if (r.assigneeId) resolvedMap.set(r.assigneeId, (resolvedMap.get(r.assigneeId) || 0) + 1)
    }
    const quotesMap = new Map<string, { count: number; value: number }>()
    for (const q of quotes) {
      const cur = quotesMap.get(q.createdById) || { count: 0, value: 0 }
      cur.count += 1
      cur.value = Number((cur.value + Number(q.total || 0)).toFixed(2))
      quotesMap.set(q.createdById, cur)
    }
    const wonMap = new Map<string, { count: number; value: number }>()
    for (const d of wonDeals) {
      const aid = d.lead?.assigneeId
      if (!aid) continue
      const cur = wonMap.get(aid) || { count: 0, value: 0 }
      cur.count += 1
      cur.value = Number((cur.value + Number(d.value || 0)).toFixed(2))
      wonMap.set(aid, cur)
    }

    const leaderboard = members
      .map(m => {
        const resolved = resolvedMap.get(m.userId) || 0
        const qStat = quotesMap.get(m.userId) || { count: 0, value: 0 }
        const wStat = wonMap.get(m.userId) || { count: 0, value: 0 }
        return {
          userId: m.userId,
          name: `${m.user.firstName} ${m.user.lastName}`.trim() || m.user.email,
          role: m.role,
          resolvedConversations: resolved,
          quotationsCount: qStat.count,
          quotationsValue: qStat.value,
          wonDealsCount: wStat.count,
          wonDealsValue: wStat.value,
          score: wStat.count * 10 + qStat.count * 3 + resolved,
        }
      })
      .sort((a, b) => b.score - a.score)

    return {
      totalContacts,
      conversionRate,
      dropOffRate,
      stages,
      leaderboard,
    }
  }

  private async countDocsExpiringWithinDays(orgId: string, days: number): Promise<number> {
    try {
      const cutoff = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
      return await this.prisma.employeeDocument.count({ where: { orgId, expiryDate: { lte: cutoff } } })
    } catch {
      return 0
    }
  }

  /** Sales Insights: Biggest Deals Won, Why Deals Were Lost, Avg First Response Time (org & per agent) */
  async getSalesInsights(orgId: string, fromStr?: string, toStr?: string) {
    const tz = await this.timezone(orgId)
    const today = localTimeParts(tz).date
    const defaultFrom = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10)
    const fKey = fromStr && /^\d{4}-\d{2}-\d{2}$/.test(fromStr) ? fromStr : defaultFrom
    const tKey = toStr && /^\d{4}-\d{2}-\d{2}$/.test(toStr) ? toStr : today
    const from = startOfLocalDay(fKey, tz)
    const to = new Date(startOfLocalDay(tKey, tz).getTime() + 86_400_000)

    const [org, wonDeals, lostDeals, avgFirstResponseMinutes, agentRespRows, docsExpiring30, incomingOnHold] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } }),
      this.prisma.deal.findMany({
        where: {
          orgId,
          stage: 'won',
          OR: [{ closedAt: { gte: from, lt: to } }, { closedAt: null, updatedAt: { gte: from, lt: to } }],
        },
        include: {
          lead: {
            select: {
              assigneeId: true,
              contact: { select: { name: true, company: true, phone: true } },
            },
          },
        },
        orderBy: [{ value: 'desc' }, { updatedAt: 'desc' }],
        take: 25,
      }),
      this.prisma.deal.findMany({
        where: {
          orgId,
          stage: 'lost',
          OR: [{ closedAt: { gte: from, lt: to } }, { closedAt: null, updatedAt: { gte: from, lt: to } }],
        },
        select: { id: true, value: true, lostReason: true },
      }),
      this.getAvgFirstResponse(orgId, from),
      this.prisma.$queryRaw<Array<{ senderId: string; avg_min: number; replies: bigint }>>`
        WITH first_in AS (
          SELECT "conversationId", MIN("createdAt") AS t_in
          FROM "messages"
          WHERE "orgId" = ${orgId} AND "direction" = 'INBOUND' AND "createdAt" >= ${from} AND "createdAt" < ${to}
          GROUP BY "conversationId"
        ),
        first_out AS (
          SELECT m."conversationId", m."senderId", MIN(m."createdAt") AS t_out
          FROM "messages" m
          JOIN first_in fi ON fi."conversationId" = m."conversationId"
          WHERE m."orgId" = ${orgId} AND m."direction" = 'OUTBOUND' AND m."senderId" IS NOT NULL AND m."createdAt" > fi.t_in
          GROUP BY m."conversationId", m."senderId"
        )
        SELECT fo."senderId",
               ROUND(AVG(EXTRACT(EPOCH FROM (fo.t_out - fi.t_in)) / 60.0)::numeric, 1)::float AS avg_min,
               COUNT(*) AS replies
        FROM first_out fo
        JOIN first_in fi ON fi."conversationId" = fo."conversationId"
        GROUP BY fo."senderId"
      `.catch(() => []),
      this.countDocsExpiringWithinDays(orgId, 30),
      this.prisma.incomingLead.count({ where: { orgId, status: 'ON_HOLD' } }).catch(() => 0),
    ])

    const ownerIds = [...new Set(wonDeals.map(d => d.lead?.assigneeId).filter(Boolean) as string[])]
    const owners = ownerIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, firstName: true, lastName: true, email: true } })
      : []
    const ownerMap = new Map(owners.map(u => [u.id, `${u.firstName} ${u.lastName}`.trim() || u.email]))

    const biggestDealsWon = wonDeals.map(d => {
      const closed = d.closedAt || d.updatedAt
      const daysToWin = Math.max(0, Math.round((closed.getTime() - d.createdAt.getTime()) / 86_400_000))
      return {
        id: d.id,
        title: d.title,
        customer: d.lead?.contact?.company || d.lead?.contact?.name || d.lead?.contact?.phone || d.title,
        owner: (d.lead?.assigneeId && ownerMap.get(d.lead.assigneeId)) || 'Unassigned',
        value: Number(d.value || 0),
        daysToWin,
        closedAt: closed.toISOString(),
      }
    })

    const REASON_LABELS: Record<string, string> = {
      PRICE: 'Price / Budget',
      NOT_INTERESTED: 'Not interested',
      COMPETITOR: 'Went with a competitor',
      NO_RESPONSE: 'No response',
      NOT_ELIGIBLE: 'Not eligible',
      WRONG_CONTACT: 'Wrong contact details',
      DELIVERY_TIME: 'Delivery / stock timing',
      OTHER: 'Other / Unspecified',
    }
    const reasonAgg = new Map<string, { count: number; lostValue: number }>()
    for (const d of lostDeals) {
      const key = d.lostReason && REASON_LABELS[d.lostReason] ? d.lostReason : d.lostReason || 'OTHER'
      const cur = reasonAgg.get(key) || { count: 0, lostValue: 0 }
      cur.count += 1
      cur.lostValue = Number((cur.lostValue + Number(d.value || 0)).toFixed(2))
      reasonAgg.set(key, cur)
    }
    const totalLost = lostDeals.length
    const lostReasons = [...reasonAgg.entries()]
      .map(([reason, stat]) => ({
        reason,
        label: REASON_LABELS[reason] || reason.replace(/_/g, ' '),
        count: stat.count,
        sharePercent: totalLost > 0 ? Math.round((stat.count / totalLost) * 100) : 0,
        lostValue: stat.lostValue,
      }))
      .sort((a, b) => b.count - a.count)

    const agentResponseTimes: Record<string, { avgMinutes: number; replies: number }> = {}
    for (const r of agentRespRows) {
      if (r.senderId) {
        agentResponseTimes[r.senderId] = { avgMinutes: Number(r.avg_min) || 0, replies: Number(r.replies) || 0 }
      }
    }

    return {
      from: fKey,
      to: tKey,
      currency: org?.currency || 'AED',
      avgFirstResponseMinutes,
      totalWonDeals: wonDeals.length,
      totalWonValue: Number(wonDeals.reduce((s, d) => s + Number(d.value || 0), 0).toFixed(2)),
      totalLostDeals: totalLost,
      documentsExpiring30: docsExpiring30,
      incomingLeadsOnHold: incomingOnHold,
      biggestDealsWon,
      lostReasons,
      agentResponseTimes,
    }
  }
}
