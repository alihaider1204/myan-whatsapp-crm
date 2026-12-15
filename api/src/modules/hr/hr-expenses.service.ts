import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'

export const EXPENSE_CATEGORIES = ['FUEL', 'SALIK_TOLLS', 'TRAVEL', 'SPARE_PARTS', 'CLIENT_MEAL', 'OFFICE', 'OTHER'] as const
export const EXPENSE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'REIMBURSED'] as const
export const ADVANCE_STATUSES = ['PENDING', 'ACTIVE', 'SETTLED', 'REJECTED'] as const
const MAX_RECEIPT_LEN = 380_000

const USER_SELECT = { select: { id: true, firstName: true, lastName: true, email: true } } as const

export function sanitizeReceiptUrl(raw?: string | null): string | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (!s) return null
  if (s.length > MAX_RECEIPT_LEN) throw new BadRequestException('Receipt attachment exceeds size limit')
  if (/^https?:\/\//i.test(s)) return s.slice(0, 600)
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) return s
  throw new BadRequestException('Receipt must be an http(s) URL or PNG/JPEG/WEBP image')
}

export function validateExpenseDate(raw: unknown): string {
  const s = String(raw || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException('Expense date must be YYYY-MM-DD')
  const d = new Date(`${s}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw new BadRequestException('Invalid calendar expense date')
  }
  return s
}

@Injectable()
export class HrExpensesService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  private async resolveOrgScope(orgId: string, user: any, scope?: string): Promise<string[]> {
    if (scope === 'all' && user?.role === 'OWNER') {
      const owned = await this.prisma.membership.findMany({
        where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
        select: { orgId: true },
      })
      const ids = owned.map(m => m.orgId)
      return ids.length ? ids : [orgId]
    }
    return [orgId]
  }

  private async nextClaimNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.expenseClaim.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const c = `EXP-${year}-${String(count + i).padStart(4, '0')}`
      const ex = await this.prisma.expenseClaim.findUnique({ where: { orgId_claimNumber: { orgId, claimNumber: c } }, select: { id: true } })
      if (!ex) return c
    }
    return `EXP-${year}-${Date.now().toString().slice(-6)}`
  }

  private async nextAdvanceNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.salaryAdvance.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const c = `ADV-${year}-${String(count + i).padStart(4, '0')}`
      const ex = await this.prisma.salaryAdvance.findUnique({ where: { orgId_advanceNumber: { orgId, advanceNumber: c } }, select: { id: true } })
      if (!ex) return c
    }
    return `ADV-${year}-${Date.now().toString().slice(-6)}`
  }

  // ── Expense Claims ────────────────────────────────────────────────────────

  async listExpenses(orgId: string, user: any, query: { status?: string; scope?: string }) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const orgIds = isManager ? await this.resolveOrgScope(orgId, user, query?.scope) : [orgId]
    const where: any = { orgId: { in: orgIds } }
    if (!isManager) where.userId = user.id
    if (query?.status && EXPENSE_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    const data = await this.prisma.expenseClaim.findMany({
      where,
      include: { user: USER_SELECT, org: { select: { id: true, name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    })
    return { data }
  }

  async createExpense(orgId: string, userId: string, body: any) {
    const title = String(body?.title || '').trim().slice(0, 160)
    if (!title) throw new BadRequestException('Expense description / title is required')
    const amount = Number(body?.amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      throw new BadRequestException('Amount must be greater than 0')
    }
    const rawCat = String(body?.category || 'OTHER').toUpperCase()
    const category = EXPENSE_CATEGORIES.includes(rawCat as any) ? rawCat : 'OTHER'
    const expenseDate = validateExpenseDate(body?.expenseDate || new Date().toISOString().slice(0, 10))
    const receiptUrl = sanitizeReceiptUrl(body?.receiptUrl)
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } })
    const claimNumber = await this.nextClaimNumber(orgId)

    const created = await this.prisma.expenseClaim.create({
      data: {
        orgId,
        userId,
        claimNumber,
        category,
        title,
        amount: Number(amount.toFixed(2)),
        currency: String(body?.currency || org?.currency || 'AED').toUpperCase().slice(0, 6),
        expenseDate,
        receiptUrl,
        notes: body?.notes ? String(body.notes).trim().slice(0, 800) : null,
        status: 'PENDING',
      },
      include: { user: USER_SELECT },
    })

    // Notify managers/admins
    const reviewers = await this.prisma.membership.findMany({
      where: { orgId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, status: 'ACTIVE', userId: { not: userId } },
      select: { userId: true },
    })
    for (const r of reviewers) {
      await this.notifications.create(
        orgId, r.userId, 'SYSTEM',
        `New Expense Claim ${claimNumber}`,
        `${created.user.firstName} submitted ${created.currency} ${created.amount} (${category.replace('_', ' ')}): ${title}`,
      ).catch(() => undefined)
    }

    return created
  }

  async reviewExpense(orgId: string, id: string, reviewer: any, body: any) {
    const orgIds = await this.resolveOrgScope(orgId, reviewer, 'all')
    const claim = await this.prisma.expenseClaim.findFirst({ where: { id, orgId: { in: orgIds } } })
    if (!claim) throw new NotFoundException('Expense claim not found')
    if (claim.status !== 'PENDING') throw new BadRequestException('Only pending expense claims can be reviewed')

    const decision = String(body?.decision || '').toUpperCase()
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new BadRequestException('Decision must be APPROVED or REJECTED')
    }
    const payrollMonth = decision === 'APPROVED'
      ? (body?.payrollMonth && /^\d{4}-\d{2}$/.test(String(body.payrollMonth)) ? String(body.payrollMonth) : claim.expenseDate.slice(0, 7))
      : null

    const updated = await this.prisma.expenseClaim.update({
      where: { id: claim.id },
      data: {
        status: decision,
        payrollMonth,
        reviewedById: reviewer.id,
        reviewedAt: new Date(),
        reviewNote: body?.note ? String(body.note).trim().slice(0, 500) : null,
      },
      include: { user: USER_SELECT },
    })

    await this.notifications.create(
      claim.orgId, claim.userId, 'SYSTEM',
      `Expense Claim ${claim.claimNumber} ${decision}`,
      decision === 'APPROVED'
        ? `Approved for reimbursement (${claim.currency} ${claim.amount}) in ${payrollMonth} payroll.`
        : `Rejected${body?.note ? `: ${body.note}` : '.'}`,
    ).catch(() => undefined)

    return updated
  }

  async deleteExpense(orgId: string, id: string, user: any) {
    const claim = await this.prisma.expenseClaim.findFirst({ where: { id, orgId } })
    if (!claim) throw new NotFoundException('Expense claim not found')
    const isAdmin = ['OWNER', 'ADMIN'].includes(user?.role)
    if (!isAdmin && (claim.userId !== user.id || claim.status !== 'PENDING')) {
      throw new ForbiddenException('You can only delete your own pending expense claims')
    }
    await this.prisma.expenseClaim.delete({ where: { id: claim.id } })
    return { message: 'Expense claim deleted' }
  }

  // ── Salary Advances / Employee Loans ─────────────────────────────────────

  async listAdvances(orgId: string, user: any, query: { status?: string; scope?: string }) {
    const isAdmin = ['OWNER', 'ADMIN'].includes(user?.role)
    const orgIds = isAdmin ? await this.resolveOrgScope(orgId, user, query?.scope) : [orgId]
    const where: any = { orgId: { in: orgIds } }
    if (!isAdmin) where.userId = user.id
    if (query?.status && ADVANCE_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    const data = await this.prisma.salaryAdvance.findMany({
      where,
      include: { user: USER_SELECT, org: { select: { id: true, name: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    })
    return { data }
  }

  async createAdvance(orgId: string, userId: string, body: any) {
    const amount = Number(body?.amount)
    const monthlyInstallment = Number(body?.monthlyInstallment)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      throw new BadRequestException('Advance amount must be greater than 0')
    }
    if (!Number.isFinite(monthlyInstallment) || monthlyInstallment <= 0 || monthlyInstallment > amount) {
      throw new BadRequestException('Monthly installment must be between 1 and total advance amount')
    }
    const startMonth = String(body?.startMonth || new Date().toISOString().slice(0, 7)).trim()
    if (!/^\d{4}-\d{2}$/.test(startMonth)) throw new BadRequestException('Start month must be YYYY-MM')

    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } })
    const advanceNumber = await this.nextAdvanceNumber(orgId)

    return this.prisma.salaryAdvance.create({
      data: {
        orgId,
        userId,
        advanceNumber,
        amount: Number(amount.toFixed(2)),
        monthlyInstallment: Number(monthlyInstallment.toFixed(2)),
        totalRepaid: 0,
        remainingBalance: Number(amount.toFixed(2)),
        currency: String(body?.currency || org?.currency || 'AED').toUpperCase().slice(0, 6),
        startMonth,
        reason: body?.reason ? String(body.reason).trim().slice(0, 800) : null,
        status: 'PENDING',
      },
      include: { user: USER_SELECT },
    })
  }

  async reviewAdvance(orgId: string, id: string, reviewer: any, body: any) {
    const orgIds = await this.resolveOrgScope(orgId, reviewer, 'all')
    const adv = await this.prisma.salaryAdvance.findFirst({ where: { id, orgId: { in: orgIds } } })
    if (!adv) throw new NotFoundException('Salary advance request not found')
    if (adv.status !== 'PENDING') throw new BadRequestException('Only pending advance requests can be reviewed')

    const decision = String(body?.decision || '').toUpperCase()
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new BadRequestException('Decision must be APPROVED or REJECTED')
    }
    const nextStatus = decision === 'APPROVED' ? 'ACTIVE' : 'REJECTED'

    const updated = await this.prisma.salaryAdvance.update({
      where: { id: adv.id },
      data: {
        status: nextStatus,
        reviewedById: reviewer.id,
        reviewedAt: new Date(),
        reviewNote: body?.note ? String(body.note).trim().slice(0, 500) : null,
      },
      include: { user: USER_SELECT },
    })

    await this.notifications.create(
      adv.orgId, adv.userId, 'SYSTEM',
      `Salary Advance ${adv.advanceNumber} ${decision}`,
      decision === 'APPROVED'
        ? `Approved (${adv.currency} ${adv.amount}) — ${adv.currency} ${adv.monthlyInstallment}/mo starting ${adv.startMonth}.`
        : `Rejected${body?.note ? `: ${body.note}` : '.'}`,
    ).catch(() => undefined)

    return updated
  }

  async deleteAdvance(orgId: string, id: string, user: any) {
    const adv = await this.prisma.salaryAdvance.findFirst({ where: { id, orgId } })
    if (!adv) throw new NotFoundException('Salary advance not found')
    const isAdmin = ['OWNER', 'ADMIN'].includes(user?.role)
    if (!isAdmin && (adv.userId !== user.id || adv.status !== 'PENDING')) {
      throw new ForbiddenException('You can only delete your own pending advance requests')
    }
    if (adv.totalRepaid > 0) {
      throw new BadRequestException('Cannot delete an advance with recorded payroll repayments')
    }
    await this.prisma.salaryAdvance.delete({ where: { id: adv.id } })
    return { message: 'Salary advance deleted' }
  }
}
