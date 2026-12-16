import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'

const USER_SELECT = { select: { id: true, firstName: true, lastName: true, email: true } } as const
const PAYOUT_STATUSES = ['PENDING', 'APPROVED', 'PAID'] as const
const BASIS_VALUES = ['EXCL_VAT', 'GRAND_TOTAL'] as const

export interface CommissionCalcInput {
  acceptedSales: number
  targetAmount: number
  baseRatePercent: number
  targetBonusRatePercent: number
  targetBonusFlat: number
}

export function computeSalesCommission(input: CommissionCalcInput) {
  const acceptedSales = Number(Math.max(0, Number(input.acceptedSales) || 0).toFixed(2))
  const targetAmount = Number(Math.max(0, Number(input.targetAmount) || 0).toFixed(2))
  const baseRate = Math.min(50, Math.max(0, Number(input.baseRatePercent) || 0))
  const bonusRate = Math.min(50, Math.max(0, Number(input.targetBonusRatePercent) || 0))
  const bonusFlat = Math.min(1_000_000, Math.max(0, Number(input.targetBonusFlat) || 0))

  const targetAchieved = targetAmount > 0 && acceptedSales >= targetAmount
  const achievementPercent = targetAmount > 0 ? Math.min(999, Math.round((acceptedSales / targetAmount) * 100)) : 0
  const baseCommission = Number(((acceptedSales * baseRate) / 100).toFixed(2))
  const bonusCommission = targetAchieved
    ? Number((((acceptedSales * bonusRate) / 100) + bonusFlat).toFixed(2))
    : 0
  const totalCommission = Number((baseCommission + bonusCommission).toFixed(2))

  return {
    acceptedSales,
    targetAmount,
    targetAchieved,
    achievementPercent,
    baseRatePercent: baseRate,
    targetBonusRatePercent: bonusRate,
    targetBonusFlat: bonusFlat,
    baseCommission,
    bonusCommission,
    totalCommission,
  }
}

function monthRangeUtc(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0))
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0))
  return { start, end }
}

@Injectable()
export class CommissionsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  /** Single batched Promise.all — ZERO N+1 queries and ZERO purchaseCost / profitMargin exposure. */
  async getMonthlySummary(orgId: string, user: any, monthInput?: string) {
    const month = monthInput || new Date().toISOString().slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Month must be YYYY-MM')

    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const { start, end } = monthRangeUtc(month)

    const [org, members, rules, targets, acceptedQuotes, payouts] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, currency: true } }),
      this.prisma.membership.findMany({
        where: {
          orgId,
          status: 'ACTIVE',
          role: { not: 'OWNER' },
          ...(!isManager ? { userId: user.id } : {}),
        },
        include: { user: USER_SELECT },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.commissionRule.findMany({ where: { orgId } }),
      this.prisma.salesTarget.findMany({ where: { orgId, month } }),
      this.prisma.quotation.findMany({
        where: {
          orgId,
          status: 'ACCEPTED',
          OR: [
            { acceptedAt: { gte: start, lt: end } },
            { acceptedAt: null, updatedAt: { gte: start, lt: end } },
          ],
          ...(!isManager ? { createdById: user.id } : {}),
        },
        select: { createdById: true, totalExclVat: true, total: true },
      }),
      this.prisma.commissionPayout.findMany({
        where: { orgId, month, ...(!isManager ? { userId: user.id } : {}) },
      }),
    ])

    const currency = org?.currency || 'AED'
    const defaultRule = rules.find(r => !r.userId) || {
      baseRatePercent: 2,
      targetBonusRatePercent: 1,
      targetBonusFlat: 0,
      basis: 'EXCL_VAT',
    }
    const ruleByUser = new Map(rules.filter(r => r.userId).map(r => [r.userId as string, r]))
    const targetByUser = new Map(targets.map(t => [t.userId, t]))
    const payoutByUser = new Map(payouts.map(p => [p.userId, p]))

    const salesByUser = new Map<string, { exclVat: number; grandTotal: number; count: number }>()
    for (const q of acceptedQuotes) {
      const cur = salesByUser.get(q.createdById) || { exclVat: 0, grandTotal: 0, count: 0 }
      cur.exclVat += Number(q.totalExclVat || q.total || 0)
      cur.grandTotal += Number(q.total || 0)
      cur.count += 1
      salesByUser.set(q.createdById, cur)
    }

    let totalSales = 0
    let totalEarned = 0
    let totalPaid = 0

    const lines = members.map(m => {
      const r = ruleByUser.get(m.userId) || defaultRule
      const t = targetByUser.get(m.userId)
      const s = salesByUser.get(m.userId) || { exclVat: 0, grandTotal: 0, count: 0 }
      const payout = payoutByUser.get(m.userId) || null
      const basis = r.basis === 'GRAND_TOTAL' ? 'GRAND_TOTAL' : 'EXCL_VAT'
      const basisSales = basis === 'GRAND_TOTAL' ? s.grandTotal : s.exclVat

      const calc = computeSalesCommission({
        acceptedSales: basisSales,
        targetAmount: t?.targetAmount ?? 0,
        baseRatePercent: r.baseRatePercent,
        targetBonusRatePercent: r.targetBonusRatePercent,
        targetBonusFlat: r.targetBonusFlat,
      })

      totalSales += calc.acceptedSales
      totalEarned += calc.totalCommission
      if (payout?.status === 'PAID') totalPaid += payout.totalCommission

      return {
        userId: m.userId,
        role: m.role,
        user: m.user,
        currency,
        basis,
        hasCustomRule: ruleByUser.has(m.userId),
        acceptedCount: s.count,
        ...calc,
        payout: payout
          ? {
              id: payout.id,
              status: payout.status,
              totalCommission: payout.totalCommission,
              paidAt: payout.paidAt,
              reference: payout.reference,
              notes: payout.notes,
            }
          : null,
      }
    })

    return {
      month,
      currency,
      defaultRule: {
        baseRatePercent: defaultRule.baseRatePercent,
        targetBonusRatePercent: defaultRule.targetBonusRatePercent,
        targetBonusFlat: defaultRule.targetBonusFlat,
        basis: defaultRule.basis,
      },
      summary: {
        repCount: lines.length,
        totalSales: Number(totalSales.toFixed(2)),
        totalEarned: Number(totalEarned.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        totalPending: Number(Math.max(0, totalEarned - totalPaid).toFixed(2)),
      },
      lines,
    }
  }

  async upsertRule(orgId: string, body: any) {
    const userId = body?.userId ? String(body.userId).trim() : null
    const baseRatePercent = Number(body?.baseRatePercent)
    const targetBonusRatePercent = Number(body?.targetBonusRatePercent ?? 0)
    const targetBonusFlat = Number(body?.targetBonusFlat ?? 0)
    const rawBasis = String(body?.basis || 'EXCL_VAT').toUpperCase()
    const basis = BASIS_VALUES.includes(rawBasis as any) ? rawBasis : 'EXCL_VAT'

    if (!Number.isFinite(baseRatePercent) || baseRatePercent < 0 || baseRatePercent > 50) {
      throw new BadRequestException('Base commission rate must be between 0% and 50%')
    }
    if (!Number.isFinite(targetBonusRatePercent) || targetBonusRatePercent < 0 || targetBonusRatePercent > 50) {
      throw new BadRequestException('Target bonus rate must be between 0% and 50%')
    }
    if (!Number.isFinite(targetBonusFlat) || targetBonusFlat < 0 || targetBonusFlat > 1_000_000) {
      throw new BadRequestException('Flat target bonus must be between 0 and 1,000,000')
    }

    if (userId) {
      const mem = await this.prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } }, select: { id: true } })
      if (!mem) throw new NotFoundException('Salesman not found in this workspace')
    }

    // Prisma unique constraint with nullable userId: findFirst + update/create is portable across Postgres NULL semantics
    const existing = await this.prisma.commissionRule.findFirst({
      where: { orgId, userId },
    })
    if (existing) {
      return this.prisma.commissionRule.update({
        where: { id: existing.id },
        data: { baseRatePercent, targetBonusRatePercent, targetBonusFlat, basis },
      })
    }
    return this.prisma.commissionRule.create({
      data: { orgId, userId, baseRatePercent, targetBonusRatePercent, targetBonusFlat, basis },
    })
  }

  async upsertPayout(orgId: string, reviewer: any, body: any) {
    const userId = String(body?.userId || '').trim()
    const month = String(body?.month || new Date().toISOString().slice(0, 7)).trim()
    if (!userId) throw new BadRequestException('Salesman userId is required')
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Month must be YYYY-MM')

    const status = String(body?.status || 'APPROVED').toUpperCase()
    if (!PAYOUT_STATUSES.includes(status as any)) {
      throw new BadRequestException('Status must be PENDING, APPROVED, or PAID')
    }

    const summary = await this.getMonthlySummary(orgId, { id: reviewer.id, role: 'ADMIN' }, month)
    const line = summary.lines.find(l => l.userId === userId)
    if (!line) throw new NotFoundException('Salesman not found in monthly commission summary')

    const payout = await this.prisma.commissionPayout.upsert({
      where: { orgId_userId_month: { orgId, userId, month } },
      create: {
        orgId,
        userId,
        month,
        acceptedSales: line.acceptedSales,
        acceptedCount: line.acceptedCount,
        targetAmount: line.targetAmount,
        targetAchieved: line.targetAchieved,
        baseCommission: line.baseCommission,
        bonusCommission: line.bonusCommission,
        totalCommission: line.totalCommission,
        currency: line.currency,
        status,
        paidAt: status === 'PAID' ? new Date() : null,
        reference: body?.reference ? String(body.reference).trim().slice(0, 80) : null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
        approvedById: reviewer.id,
      },
      update: {
        acceptedSales: line.acceptedSales,
        acceptedCount: line.acceptedCount,
        targetAmount: line.targetAmount,
        targetAchieved: line.targetAchieved,
        baseCommission: line.baseCommission,
        bonusCommission: line.bonusCommission,
        totalCommission: line.totalCommission,
        status,
        paidAt: status === 'PAID' ? new Date() : null,
        ...(body?.reference !== undefined ? { reference: body.reference ? String(body.reference).trim().slice(0, 80) : null } : {}),
        ...(body?.notes !== undefined ? { notes: body.notes ? String(body.notes).trim().slice(0, 500) : null } : {}),
        approvedById: reviewer.id,
      },
    })

    await this.notifications.create(
      orgId,
      userId,
      'SYSTEM',
      `Sales Commission ${status} (${month})`,
      `Your ${month} commission of ${line.currency} ${line.totalCommission.toLocaleString('en-US', { minimumFractionDigits: 2 })} has been marked ${status}.`,
    ).catch(() => undefined)

    return payout
  }
}
