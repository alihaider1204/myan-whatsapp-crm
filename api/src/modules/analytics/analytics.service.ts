import { BadRequestException, Injectable } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { localTimeParts, startOfLocalDay } from '../../common/utils/business-hours.util'
import { BoundedTtlCache } from '../../common/utils/ttl-cache.util'

const RANGES: Record<string, number> = { today: 1, '7d': 7, '30d': 30, '90d': 90 }

@Injectable()
export class AnalyticsService {
  private readonly cache = new BoundedTtlCache<any>(30_000, 500)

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
    const normalizedRange = rangeKey in RANGES ? rangeKey : '7d'
    return this.cache.getOrSet(`dash:${orgId}:${normalizedRange}`, async () => {
      const days = RANGES[normalizedRange] || 7
      const tz = await this.timezone(orgId)
      const from = this.rangeStart(days, tz)
      const now = new Date()

      // Single flattened parallel wave (eliminates 2-stage waterfall)
      const [
        openConversations, unassignedOpen, newConversations, resolvedInRange,
        sent, received, newContacts, contactsTotal, campaignAgg, campaignsRunning, byChannel,
        daily, topAgents, responseTime, docsExpiring30, incomingOnHold, activeAmcContracts,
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
        this.getDailyMessages(orgId, from, tz),
        this.getTopAgents(orgId, from),
        this.getAvgFirstResponse(orgId, from),
        this.countDocsExpiringWithinDays(orgId, 30),
        this.prisma.incomingLead.count({ where: { orgId, status: 'ON_HOLD' } }).catch(() => 0),
        this.prisma.amcContract?.count
          ? this.prisma.amcContract.count({ where: { orgId, status: 'ACTIVE', endDate: { gte: now } } }).catch(() => 0)
          : Promise.resolve(0),
      ])

      return {
        range: normalizedRange,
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
          activeAmcContracts,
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
    }, 30_000)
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

    // O(1) batched aggregation across all salesmen (eliminates 4xN N+1 loop queries)
    const salesmanIds = salesmenMembers.map(m => m.userId)
    const [openChatsByAgent, slaByAgent, quotesByAgent, wonDealsList] = salesmanIds.length
      ? await Promise.all([
          this.prisma.conversation.groupBy({
            by: ['assigneeId'],
            where: { orgId, assigneeId: { in: salesmanIds }, status: { in: ['OPEN', 'PENDING'] } },
            _count: { _all: true },
          }),
          this.prisma.slaTransferLog.groupBy({
            by: ['fromAssigneeId'],
            where: { orgId, fromAssigneeId: { in: salesmanIds }, transferredAt: { gte: from } },
            _count: { _all: true },
          }),
          this.prisma.quotation.groupBy({
            by: ['createdById'],
            where: { orgId, createdById: { in: salesmanIds }, createdAt: { gte: from } },
            _count: { _all: true },
          }),
          this.prisma.deal.findMany({
            where: { orgId, stage: 'won', closedAt: { gte: from }, lead: { assigneeId: { in: salesmanIds } } },
            select: { value: true, lead: { select: { assigneeId: true } } },
          }),
        ])
      : [[], [], [], []]

    const openMap = new Map(openChatsByAgent.map(r => [r.assigneeId, r._count._all]))
    const slaMap = new Map(slaByAgent.map(r => [r.fromAssigneeId, r._count._all]))
    const quoteMap = new Map(quotesByAgent.map(r => [r.createdById, r._count._all]))
    const wonMap = new Map<string, { count: number; value: number }>()
    for (const d of wonDealsList) {
      const aid = d.lead?.assigneeId
      if (!aid) continue
      const cur = wonMap.get(aid) || { count: 0, value: 0 }
      cur.count += 1
      cur.value += Number(d.value || 0)
      wonMap.set(aid, cur)
    }

    const salesmen = salesmenMembers.map(m => {
      const won = wonMap.get(m.userId) || { count: 0, value: 0 }
      return {
        userId: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`.trim(),
        openChats: openMap.get(m.userId) || 0,
        missedSlas: slaMap.get(m.userId) || 0,
        quotations: quoteMap.get(m.userId) || 0,
        closedSalesCount: won.count,
        closedSalesValue: Number(won.value.toFixed(2)),
      }
    })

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

  /**
   * Executive Commercial Rollup (Single Company OR All Owned Companies converted to AED).
   * Returns Accepted Sales, Total Quotation Value, Profit on Accepted (permission-gated),
   * Conversion Rate %, Pending Approvals, Open/Overdue Tasks, SLA breaches, and 6-Month Bar Chart.
   */
  async getExecutiveSummary(orgId: string, userId?: string, role?: string, requestedScope: 'current' | 'all' = 'current') {
    const scope: 'current' | 'all' = requestedScope === 'all' && role === 'OWNER' && userId ? 'all' : 'current'
    const cacheKey = `exec:${orgId}:${userId || 'anon'}:${role || 'none'}:${scope}`
    return this.cache.getOrSet(cacheKey, () => this.computeExecutiveSummary(orgId, userId, role, scope), 30_000)
  }

  private async computeExecutiveSummary(orgId: string, userId: string | undefined, role: string | undefined, scope: 'current' | 'all') {
    let orgs: Array<{ id: string; name: string; currency: string; exchangeRateToAed: number }> = []

    if (scope === 'all' && userId) {
      const memberships = await this.prisma.membership.findMany({
        where: { userId, role: 'OWNER', status: 'ACTIVE' },
        include: { org: { select: { id: true, name: true, currency: true, exchangeRateToAed: true } } },
      })
      orgs = memberships.map(m => m.org)
    }
    if (!orgs.length) {
      const current = await this.prisma.organization.findUnique({
        where: { id: orgId },
        select: { id: true, name: true, currency: true, exchangeRateToAed: true },
      })
      if (current) orgs = [current]
    }
    const orgIds = orgs.map(o => o.id)
    const orgMap = new Map(orgs.map(o => [o.id, o]))

    // Check permission for profit visibility
    let canViewProfit = role === 'OWNER' || role === 'ADMIN'
    if (userId && this.prisma.membership?.findUnique) {
      const mem = await this.prisma.membership.findUnique({
        where: { userId_orgId: { userId, orgId } },
        select: { canViewProfitMargin: true },
      })
      if (mem?.canViewProfitMargin !== null && mem?.canViewProfitMargin !== undefined) {
        canViewProfit = mem.canViewProfitMargin
      }
    }

    const now = new Date()
    const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1))

    const [quotations, leadsCount, openTasks, overdueTasks, slaTransfers, recentAudit] = await Promise.all([
      this.prisma.quotation.findMany({
        where: { orgId: { in: orgIds } },
        select: {
          id: true,
          orgId: true,
          status: true,
          currency: true,
          total: true,
          totalExclVat: true,
          profitMargin: true,
          acceptedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.lead.count({ where: { orgId: { in: orgIds } } }),
      this.prisma.task.count({ where: { orgId: { in: orgIds }, isDone: false } }),
      this.prisma.task.count({ where: { orgId: { in: orgIds }, isDone: false, dueAt: { lt: now } } }),
      this.prisma.slaTransferLog.count({ where: { orgId: { in: orgIds }, transferredAt: { gte: sixMonthsAgo } } }),
      this.prisma.auditLog?.findMany
        ? this.prisma.auditLog.findMany({
            where: { orgId: { in: orgIds } },
            select: {
              id: true,
              action: true,
              entity: true,
              createdAt: true,
              user: { select: { firstName: true, lastName: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 6,
          }).catch(() => [])
        : Promise.resolve([]),
    ])

    // Convert any currency to AED when scope === 'all' (respects both q.currency and org.exchangeRateToAed)
    const fallbackPerAed: Record<string, number> = {
      AED: 1,
      OMR: 0.1048,
      PKR: 76.0,
      SAR: 1.02,
      USD: 1 / 3.6725,
      EUR: 0.25,
      GBP: 0.215,
      QAR: 0.991,
      KWD: 0.0835,
      BHD: 0.1026,
    }
    const toDisplayAmount = (amount: number, qOrgId: string, qCurrency?: string | null): number => {
      if (scope !== 'all') return amount
      const o = orgMap.get(qOrgId)
      const cur = (qCurrency || o?.currency || 'AED').toUpperCase()
      if (cur === 'AED') return amount
      if (o && cur === (o.currency || '').toUpperCase()) {
        const configured = Number(o.exchangeRateToAed || 1)
        if (configured > 0 && configured !== 1) return amount / configured
      }
      const rate = fallbackPerAed[cur] || 1
      return amount / rate
    }

    const displayCurrency = scope === 'all' ? 'AED' : (orgs[0]?.currency || 'AED')

    // Build 6-month bucket map
    const monthBuckets: Array<{ key: string; label: string; amount: number; count: number }> = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      const label = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
      monthBuckets.push({ key, label, amount: 0, count: 0 })
    }
    const bucketMap = new Map(monthBuckets.map(b => [b.key, b]))

    let acceptedSales = 0
    let acceptedCount = 0
    let draftCount = 0
    let declinedCount = 0
    let sentCount = 0
    let totalQuotationValue = 0
    let openQuotations = 0
    let pendingApprovals = 0
    let profitOnAccepted = 0

    const perCompany = new Map<string, { acceptedSales: number; acceptedCount: number; quotationValue: number; quotationCount: number; profit: number }>()
    for (const o of orgs) perCompany.set(o.id, { acceptedSales: 0, acceptedCount: 0, quotationValue: 0, quotationCount: 0, profit: 0 })

    for (const q of quotations) {
      const val = toDisplayAmount(Number(q.total || 0), q.orgId, q.currency)
      const prof = q.profitMargin != null ? toDisplayAmount(Number(q.profitMargin), q.orgId, q.currency) : 0
      totalQuotationValue += val
      const cStat = perCompany.get(q.orgId)
      if (cStat) {
        cStat.quotationValue += val
        cStat.quotationCount += 1
      }
      if (q.status === 'DRAFT') draftCount += 1
      if (q.status === 'PENDING_APPROVAL') pendingApprovals += 1
      if (q.status === 'DRAFT' || q.status === 'APPROVED' || q.status === 'SENT' || q.status === 'PENDING_APPROVAL') {
        openQuotations += 1
      }
      if (q.status === 'SENT') sentCount += 1
      if (q.status === 'DECLINED') declinedCount += 1
      if (q.status === 'ACCEPTED') {
        acceptedCount += 1
        acceptedSales += val
        profitOnAccepted += prof
        if (cStat) {
          cStat.acceptedSales += val
          cStat.acceptedCount += 1
          cStat.profit += prof
        }
        const dt = q.acceptedAt || q.createdAt
        const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
        const b = bucketMap.get(key)
        if (b) {
          b.amount = Number((b.amount + val).toFixed(2))
          b.count += 1
        }
      }
    }

    const decidedBase = acceptedCount + declinedCount + sentCount
    const conversionRate = decidedBase > 0 ? Math.round((acceptedCount / decidedBase) * 100) : 0
    const avgDealValue = acceptedCount > 0 ? Number((acceptedSales / acceptedCount).toFixed(2)) : 0
    const totalCountSafe = Math.max(1, quotations.length)
    const statusBreakdown = {
      draft: draftCount,
      sent: sentCount,
      accepted: acceptedCount,
      pending: pendingApprovals,
      declined: declinedCount,
      draftPct: Math.round((draftCount / totalCountSafe) * 100),
      sentPct: Math.round((sentCount / totalCountSafe) * 100),
      acceptedPct: Math.round((acceptedCount / totalCountSafe) * 100),
    }

    const companies = orgs.map(o => {
      const st = perCompany.get(o.id)!
      return {
        id: o.id,
        name: o.name,
        currency: o.currency,
        exchangeRateToAed: o.exchangeRateToAed,
        acceptedSales: Number(st.acceptedSales.toFixed(2)),
        acceptedCount: st.acceptedCount,
        quotationValue: Number(st.quotationValue.toFixed(2)),
        quotationCount: st.quotationCount,
        ...(canViewProfit ? { profitOnAccepted: Number(st.profit.toFixed(2)) } : {}),
      }
    })

    return {
      scope,
      canUseAllCompanies: role === 'OWNER' && orgs.length >= 1,
      currency: displayCurrency,
      acceptedSales: Number(acceptedSales.toFixed(2)),
      acceptedCount,
      totalQuotationValue: Number(totalQuotationValue.toFixed(2)),
      totalQuotationCount: quotations.length,
      openQuotations,
      pendingApprovals,
      conversionRate,
      avgDealValue,
      statusBreakdown,
      recentActivity: (recentAudit || []).map((a: any) => ({
        id: a.id,
        action: a.action,
        entity: a.entity,
        actor: a.user ? `${a.user.firstName} ${a.user.lastName}`.trim() : 'System',
        createdAt: a.createdAt,
      })),
      ...(canViewProfit ? { profitOnAccepted: Number(profitOnAccepted.toFixed(2)) } : {}),
      canViewProfit,
      totalLeads: leadsCount,
      openTasks,
      overdueTasks,
      slaTransfers,
      monthlyAcceptedSales: monthBuckets,
      companies,
    }
  }
}
