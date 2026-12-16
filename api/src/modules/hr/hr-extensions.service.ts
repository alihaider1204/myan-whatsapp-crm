import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { HrEosbPdfService } from './hr-eosb-pdf.service'
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  HOLIDAY_COUNTRIES,
  computeEndOfServiceSettlement,
  computeOvertimePay,
  getPresetHolidays,
  normalizeAssetTag,
} from './hr-extensions.util'

const USER_SELECT = { select: { id: true, firstName: true, lastName: true, email: true } }

@Injectable()
export class HrExtensionsService {
  constructor(
    private prisma: PrismaService,
    private eosbPdf: HrEosbPdfService,
  ) {}

  // ── 1. End-of-Service Final Settlement (EOSB) ─────────────────────────────

  async calculateFinalSettlement(
    orgId: string,
    userId: string,
    query?: {
      lastWorkingDate?: string
      workedDays?: string | number
      unusedLeaveDays?: string | number
      otherAdditions?: string | number
      otherDeductions?: string | number
    },
  ) {
    const lwdStr =
      query?.lastWorkingDate && /^\d{4}-\d{2}-\d{2}$/.test(query.lastWorkingDate)
        ? query.lastWorkingDate
        : new Date().toISOString().slice(0, 10)
    const lwdDt = new Date(`${lwdStr}T00:00:00Z`)
    if (Number.isNaN(lwdDt.getTime())) throw new BadRequestException('Invalid last working date')

    const yearStr = lwdStr.slice(0, 4)

    // Single batched Promise.all — ZERO N+1 queries
    const [org, tpl, membership, profile, approvedAnnualLeaves, activeAdvances, unreturnedAssets] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({
        where: { orgId },
        select: { companyDisplayName: true, primaryColor: true, accentColor: true },
      }),
      this.prisma.membership.findFirst({
        where: { orgId, userId, status: 'ACTIVE' },
        include: { user: USER_SELECT },
      }),
      this.prisma.employeeProfile.findUnique({ where: { orgId_userId: { orgId, userId } } }),
      this.prisma.leaveRequest.findMany({
        where: { orgId, userId, type: 'ANNUAL', status: 'APPROVED', startDate: { startsWith: yearStr } },
        select: { days: true },
      }),
      this.prisma.salaryAdvance.findMany({
        where: { orgId, userId, status: 'ACTIVE' },
        select: { id: true, advanceNumber: true, remainingBalance: true },
      }),
      this.prisma.companyAsset.findMany({
        where: { orgId, assignedToUserId: userId, status: 'ASSIGNED' },
        orderBy: { assetTag: 'asc' },
      }),
    ])

    if (!membership) throw new NotFoundException('Employee not found in this workspace')

    const usedAnnual = approvedAnnualLeaves.reduce((s, l) => s + Number(l.days || 0), 0)
    const autoUnusedLeave = Math.max(0, Number(profile?.annualLeaveQuota ?? 24) - usedAnnual)
    const autoWorkedDays = Math.min(30, lwdDt.getUTCDate())
    const outstandingAdvances = Number(
      activeAdvances.reduce((s, a) => s + Math.max(0, Number(a.remainingBalance || 0)), 0).toFixed(2),
    )

    const workedDays = query?.workedDays !== undefined && query.workedDays !== '' ? Number(query.workedDays) : autoWorkedDays
    const unusedLeaveDays =
      query?.unusedLeaveDays !== undefined && query.unusedLeaveDays !== ''
        ? Number(query.unusedLeaveDays)
        : autoUnusedLeave

    const settlement = computeEndOfServiceSettlement({
      baseSalary: profile?.baseSalary ?? 0,
      housingAllowance: profile?.housingAllowance ?? 0,
      transportAllowance: profile?.transportAllowance ?? 0,
      otherAllowance: profile?.otherAllowance ?? 0,
      joiningDate: profile?.joiningDate ?? null,
      lastWorkingDate: lwdStr,
      workedDaysInLastMonth: workedDays,
      unusedAnnualLeaveDays: unusedLeaveDays,
      outstandingAdvances,
      otherAdditions: Number(query?.otherAdditions || 0),
      otherDeductions: Number(query?.otherDeductions || 0),
      unreturnedAssetsCount: unreturnedAssets.length,
    })

    const currency = profile?.currency || org?.currency || 'AED'
    const empName = `${membership.user.firstName || ''} ${membership.user.lastName || ''}`.trim() || membership.user.email

    return {
      lastWorkingDate: lwdStr,
      currency,
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        address: org?.address,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      employee: {
        id: userId,
        name: empName,
        email: membership.user.email,
        employeeCode: profile?.employeeCode || null,
        designation: profile?.designation || null,
        department: profile?.department || null,
        joiningDate: profile?.joiningDate ? profile.joiningDate.toISOString().slice(0, 10) : null,
        laborCardNumber: profile?.laborCardNumber || null,
        bankIban: profile?.bankIban || null,
      },
      settlement,
      activeAdvances,
      unreturnedAssets: unreturnedAssets.map(a => ({
        id: a.id,
        assetTag: a.assetTag,
        category: a.category,
        name: a.name,
        serialNumber: a.serialNumber,
      })),
    }
  }

  async renderFinalSettlementPdf(
    orgId: string,
    userId: string,
    query?: {
      lastWorkingDate?: string
      workedDays?: string | number
      unusedLeaveDays?: string | number
      otherAdditions?: string | number
      otherDeductions?: string | number
    },
    lang: 'EN' | 'EN_AR' = 'EN',
  ) {
    const data = await this.calculateFinalSettlement(orgId, userId, query)
    const buffer = await this.eosbPdf.render({
      language: lang,
      currency: data.currency,
      lastWorkingDate: data.lastWorkingDate,
      org: data.org,
      employee: data.employee,
      settlement: data.settlement,
      unreturnedAssets: data.unreturnedAssets,
    })
    const safeSlug = (data.employee.employeeCode || data.employee.name).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 30)
    return {
      buffer,
      fileName: `EOSB-Final-Settlement-${safeSlug}-${data.lastWorkingDate}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`,
    }
  }

  // ── 2. Company Asset Register (Vehicles, Laptops, SIMs, Fuel Cards, Tool Kits) ──

  async listAssets(orgId: string, user: any, query?: { category?: string; status?: string; userId?: string }) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const where: any = { orgId }
    if (!isManager) {
      where.assignedToUserId = user.id
    } else if (query?.userId) {
      where.assignedToUserId = query.userId
    }
    if (query?.category && ASSET_CATEGORIES.includes(query.category.toUpperCase() as any)) {
      where.category = query.category.toUpperCase()
    }
    if (query?.status && ASSET_STATUSES.includes(query.status.toUpperCase() as any)) {
      where.status = query.status.toUpperCase()
    }

    const data = await this.prisma.companyAsset.findMany({
      where,
      include: { assignedTo: USER_SELECT },
      orderBy: [{ status: 'asc' }, { assetTag: 'asc' }],
      take: 300,
    })

    const assignedCount = data.filter(a => a.status === 'ASSIGNED').length
    const availableCount = data.filter(a => a.status === 'AVAILABLE').length
    const totalValue = Number(data.reduce((s, a) => s + Number(a.purchaseValue || 0), 0).toFixed(2))

    return { data, summary: { totalCount: data.length, assignedCount, availableCount, totalValue } }
  }

  async createAsset(orgId: string, body: any) {
    const name = String(body?.name || '').trim().slice(0, 140)
    if (name.length < 2) throw new BadRequestException('Asset name must be at least 2 characters')
    const rawCat = String(body?.category || 'OTHER').toUpperCase()
    const category = ASSET_CATEGORIES.includes(rawCat as any) ? rawCat : 'OTHER'
    const purchaseValue = Math.max(0, Number(body?.purchaseValue) || 0)
    const currency = String(body?.currency || 'AED').trim().toUpperCase().slice(0, 6)

    const baseTag = normalizeAssetTag(category, body?.assetTag)
    let assetTag = baseTag
    for (let i = 1; i <= 20; i++) {
      const exists = await this.prisma.companyAsset.findUnique({ where: { orgId_assetTag: { orgId, assetTag } }, select: { id: true } })
      if (!exists) break
      assetTag = `${baseTag.slice(0, 20)}-${i}`
    }

    let assignedToUserId: string | null = body?.assignedToUserId ? String(body.assignedToUserId).trim() : null
    if (assignedToUserId) {
      const m = await this.prisma.membership.findFirst({ where: { orgId, userId: assignedToUserId, status: 'ACTIVE' }, select: { id: true } })
      if (!m) throw new NotFoundException('Assigned employee not found in this workspace')
    }

    return this.prisma.companyAsset.create({
      data: {
        orgId,
        assetTag,
        category,
        name,
        serialNumber: body?.serialNumber ? String(body.serialNumber).trim().slice(0, 100) : null,
        purchaseValue: Number(purchaseValue.toFixed(2)),
        currency,
        status: assignedToUserId ? 'ASSIGNED' : 'AVAILABLE',
        assignedToUserId,
        assignedAt: assignedToUserId ? new Date() : null,
        conditionNotes: body?.conditionNotes ? String(body.conditionNotes).trim().slice(0, 400) : null,
      },
      include: { assignedTo: USER_SELECT },
    })
  }

  async assignAsset(orgId: string, id: string, userId: string, conditionNotes?: string) {
    const asset = await this.prisma.companyAsset.findFirst({ where: { id, orgId } })
    if (!asset) throw new NotFoundException('Company asset not found')
    const member = await this.prisma.membership.findFirst({ where: { orgId, userId, status: 'ACTIVE' }, select: { id: true } })
    if (!member) throw new NotFoundException('Employee not found in this workspace')

    return this.prisma.companyAsset.update({
      where: { id: asset.id },
      data: {
        status: 'ASSIGNED',
        assignedToUserId: userId,
        assignedAt: new Date(),
        returnedAt: null,
        ...(conditionNotes !== undefined ? { conditionNotes: conditionNotes ? String(conditionNotes).trim().slice(0, 400) : null } : {}),
      },
      include: { assignedTo: USER_SELECT },
    })
  }

  async returnAsset(orgId: string, id: string, conditionNotes?: string) {
    const asset = await this.prisma.companyAsset.findFirst({ where: { id, orgId } })
    if (!asset) throw new NotFoundException('Company asset not found')
    return this.prisma.companyAsset.update({
      where: { id: asset.id },
      data: {
        status: 'AVAILABLE',
        assignedToUserId: null,
        returnedAt: new Date(),
        ...(conditionNotes !== undefined ? { conditionNotes: conditionNotes ? String(conditionNotes).trim().slice(0, 400) : null } : {}),
      },
      include: { assignedTo: USER_SELECT },
    })
  }

  async deleteAsset(orgId: string, id: string) {
    const asset = await this.prisma.companyAsset.findFirst({ where: { id, orgId } })
    if (!asset) throw new NotFoundException('Company asset not found')
    if (asset.status === 'ASSIGNED') {
      throw new BadRequestException('Return the asset from the employee before deleting it')
    }
    await this.prisma.companyAsset.delete({ where: { id: asset.id } })
    return { deleted: true, message: 'Company asset deleted' }
  }

  // ── 3. UAE / Oman / Pakistan Public Holidays ──────────────────────────────

  async listHolidays(orgId: string, year?: string) {
    const where: any = { orgId }
    if (year && /^\d{4}$/.test(year)) where.date = { startsWith: year }
    const data = await this.prisma.publicHoliday.findMany({
      where,
      orderBy: { date: 'asc' },
      take: 200,
    })
    return { data }
  }

  async createHoliday(orgId: string, body: any) {
    const name = String(body?.name || '').trim().slice(0, 120)
    const date = String(body?.date || '').trim()
    if (name.length < 2) throw new BadRequestException('Holiday name is required')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Holiday date must be YYYY-MM-DD')
    const rawCountry = String(body?.country || 'UAE').toUpperCase()
    const country = HOLIDAY_COUNTRIES.includes(rawCountry as any) ? rawCountry : 'UAE'

    return this.prisma.publicHoliday.upsert({
      where: { orgId_date_name: { orgId, date, name } },
      create: { orgId, name, date, country, isPaid: body?.isPaid !== false },
      update: { country, isPaid: body?.isPaid !== false },
    })
  }

  async seedPresetHolidays(orgId: string, countryInput: string, yearInput?: number) {
    const presets = getPresetHolidays(countryInput, yearInput)
    if (typeof (this.prisma.publicHoliday as any).createMany === 'function') {
      await this.prisma.publicHoliday.createMany({
        data: presets.map(h => ({ orgId, name: h.name, date: h.date, country: h.country, isPaid: true })),
        skipDuplicates: true,
      })
    } else {
      await Promise.all(
        presets.map(h =>
          this.prisma.publicHoliday.upsert({
            where: { orgId_date_name: { orgId, date: h.date, name: h.name } },
            create: { orgId, name: h.name, date: h.date, country: h.country, isPaid: true },
            update: {},
          }),
        ),
      )
    }
    return { seeded: presets.length, country: presets[0]?.country || 'UAE', year: yearInput || new Date().getUTCFullYear() }
  }

  async deleteHoliday(orgId: string, id: string) {
    const h = await this.prisma.publicHoliday.findFirst({ where: { id, orgId } })
    if (!h) throw new NotFoundException('Holiday not found')
    await this.prisma.publicHoliday.delete({ where: { id: h.id } })
    return { deleted: true }
  }

  // ── 4. Overtime Rules (1.25x Normal / 1.5x Night or Public Holiday) ───────

  async listOvertime(orgId: string, user: any, query?: { month?: string; status?: string }) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const where: any = { orgId }
    if (!isManager) where.userId = user.id
    if (query?.month && /^\d{4}-\d{2}$/.test(query.month)) where.month = query.month
    if (query?.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(query.status.toUpperCase())) {
      where.status = query.status.toUpperCase()
    }

    const data = await this.prisma.overtimeEntry.findMany({
      where,
      include: { user: USER_SELECT },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    })

    const approvedHours = Number(data.filter(o => o.status === 'APPROVED').reduce((s, o) => s + o.hours, 0).toFixed(2))
    const approvedPay = Number(data.filter(o => o.status === 'APPROVED').reduce((s, o) => s + o.amount, 0).toFixed(2))
    const pendingCount = data.filter(o => o.status === 'PENDING').length

    return { data, summary: { approvedHours, approvedPay, pendingCount, totalCount: data.length } }
  }

  async createOvertime(orgId: string, actor: any, body: any) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(actor?.role)
    const targetUserId = isManager && body?.userId ? String(body.userId).trim() : actor.id

    const date = String(body?.date || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Overtime date must be YYYY-MM-DD')
    const rawHours = Number(body?.hours)
    if (!Number.isFinite(rawHours) || rawHours <= 0 || rawHours > 24) {
      throw new BadRequestException('Overtime hours must be between 0.25 and 24')
    }

    const [profile, holiday, org] = await Promise.all([
      this.prisma.employeeProfile.findUnique({ where: { orgId_userId: { orgId, userId: targetUserId } } }),
      this.prisma.publicHoliday.findFirst({ where: { orgId, date }, select: { id: true, name: true } }),
      this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } }),
    ])

    const calc = computeOvertimePay({
      baseSalary: profile?.baseSalary ?? 0,
      hours: rawHours,
      rateType: body?.rateType,
      isPublicHoliday: Boolean(holiday),
    })

    return this.prisma.overtimeEntry.create({
      data: {
        orgId,
        userId: targetUserId,
        date,
        month: date.slice(0, 7),
        hours: calc.hours,
        rateType: calc.rateType,
        multiplier: calc.multiplier,
        hourlyBaseRate: calc.hourlyBaseRate,
        amount: calc.amount,
        currency: profile?.currency || org?.currency || 'AED',
        reason: body?.reason
          ? String(body.reason).trim().slice(0, 400)
          : holiday
            ? `Public holiday duty (${holiday.name})`
            : null,
        status: isManager && body?.autoApprove ? 'APPROVED' : 'PENDING',
        ...(isManager && body?.autoApprove ? { reviewedById: actor.id, reviewedAt: new Date() } : {}),
      },
      include: { user: USER_SELECT },
    })
  }

  async reviewOvertime(orgId: string, id: string, reviewerId: string, body: { action: string; note?: string }) {
    const action = String(body?.action || '').toUpperCase()
    if (!['APPROVE', 'REJECT'].includes(action)) throw new BadRequestException('Action must be APPROVE or REJECT')
    const entry = await this.prisma.overtimeEntry.findFirst({ where: { id, orgId } })
    if (!entry) throw new NotFoundException('Overtime entry not found')
    if (entry.status !== 'PENDING') throw new BadRequestException(`Overtime entry is already ${entry.status.toLowerCase()}`)

    return this.prisma.overtimeEntry.update({
      where: { id: entry.id },
      data: {
        status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        reviewNote: body?.note ? String(body.note).trim().slice(0, 300) : null,
      },
      include: { user: USER_SELECT },
    })
  }

  async deleteOvertime(orgId: string, id: string) {
    const entry = await this.prisma.overtimeEntry.findFirst({ where: { id, orgId } })
    if (!entry) throw new NotFoundException('Overtime entry not found')
    await this.prisma.overtimeEntry.delete({ where: { id: entry.id } })
    return { deleted: true }
  }
}
