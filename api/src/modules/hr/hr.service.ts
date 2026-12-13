import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common'
import { LeaveType, AttendanceStatus } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { CheckInOutDto, CreateLeaveRequestDto, ReviewLeaveDto, UpdateEmployeeProfileDto } from './dto/hr.dto'

const USER_SELECT = { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } as const

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

export function computeLateMinutes(checkIn: Date, shiftStartHHmm: string, graceMinutes = 15, timeZone?: string): number {
  if (!(checkIn instanceof Date) || Number.isNaN(checkIn.getTime())) return 0
  const [hStr, mStr] = String(shiftStartHHmm || '09:00').split(':')
  const shiftH = Number(hStr)
  const shiftM = Number(mStr)
  if (!Number.isFinite(shiftH) || !Number.isFinite(shiftM)) return 0
  let actualH = checkIn.getHours()
  let actualM = checkIn.getMinutes()
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(checkIn)
      const ph = Number(parts.find(p => p.type === 'hour')?.value)
      const pm = Number(parts.find(p => p.type === 'minute')?.value)
      if (Number.isFinite(ph) && Number.isFinite(pm)) {
        actualH = ph === 24 ? 0 : ph
        actualM = pm
      }
    } catch {
      // fallback to server local clock if timezone string is invalid
    }
  }
  const actualMins = actualH * 60 + actualM
  const allowedMins = shiftH * 60 + shiftM + Math.max(0, Number(graceMinutes) || 0)
  return Math.max(0, actualMins - allowedMins)
}

export function computeLeaveDays(startDate: string, endDate: string): number {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/
  if (!dateRe.test(String(startDate || '')) || !dateRe.test(String(endDate || ''))) {
    throw new BadRequestException('Invalid leave dates (use YYYY-MM-DD)')
  }
  const s = new Date(`${startDate}T00:00:00Z`)
  const e = new Date(`${endDate}T00:00:00Z`)
  if (
    Number.isNaN(s.getTime()) ||
    Number.isNaN(e.getTime()) ||
    s.toISOString().slice(0, 10) !== startDate ||
    e.toISOString().slice(0, 10) !== endDate
  ) {
    throw new BadRequestException('Invalid leave dates (use YYYY-MM-DD)')
  }
  if (e.getTime() < s.getTime()) {
    throw new BadRequestException('End date cannot be before start date')
  }
  const days = Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1
  if (days > 60) throw new BadRequestException('Leave request cannot exceed 60 days')
  return days
}

export function listDateRange(startDate: string, endDate: string): string[] {
  const out: string[] = []
  const cur = new Date(`${startDate}T00:00:00Z`)
  const end = new Date(`${endDate}T00:00:00Z`)
  while (cur.getTime() <= end.getTime()) {
    out.push(cur.toISOString().slice(0, 10))
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return out
}

export function computePayrollLine(input: {
  baseSalary: number
  workingDays?: number
  presentDays: number
  lateDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
}) {
  const workingDays = Math.max(1, Number(input.workingDays) || 26)
  const baseSalary = Math.max(0, Number(input.baseSalary) || 0)
  const unpaidLeaveDays = Math.max(0, Number(input.unpaidLeaveDays) || 0)
  const lateDays = Math.max(0, Number(input.lateDays) || 0)
  const dailyRate = workingDays > 0 ? baseSalary / workingDays : 0
  const unpaidDeduction = Number((unpaidLeaveDays * dailyRate).toFixed(2))
  // Standard policy: every 3 late arrivals = 0.5 day deduction
  const latePenaltyDays = Math.floor(lateDays / 3) * 0.5
  const lateDeduction = Number((latePenaltyDays * dailyRate).toFixed(2))
  const totalDeductions = Number((unpaidDeduction + lateDeduction).toFixed(2))
  const netPayable = Number(Math.max(0, baseSalary - totalDeductions).toFixed(2))
  return {
    baseSalary,
    workingDays,
    dailyRate: Number(dailyRate.toFixed(2)),
    presentDays: input.presentDays,
    lateDays: input.lateDays,
    paidLeaveDays: input.paidLeaveDays,
    unpaidLeaveDays: input.unpaidLeaveDays,
    unpaidDeduction,
    lateDeduction,
    totalDeductions,
    netPayable,
  }
}

export function computeUaeGratuity(baseSalary: number, joiningDate: Date | null | undefined, asOf = new Date()) {
  const basic = Math.max(0, Number(baseSalary) || 0)
  if (!joiningDate || basic <= 0) {
    return { yearsOfService: 0, dailyBasic: Number((basic / 30).toFixed(2)), gratuityAmount: 0, capped: false, eligible: false }
  }
  const joinTime = new Date(joiningDate).getTime()
  const asOfTime = asOf instanceof Date ? asOf.getTime() : NaN
  if (!Number.isFinite(joinTime) || !Number.isFinite(asOfTime)) {
    return { yearsOfService: 0, dailyBasic: Number((basic / 30).toFixed(2)), gratuityAmount: 0, capped: false, eligible: false }
  }
  const ms = Math.max(0, asOfTime - joinTime)
  const years = ms / (365.25 * 86400_000)
  const dailyBasic = basic / 30
  if (years < 1) {
    return { yearsOfService: Number(years.toFixed(2)), dailyBasic: Number(dailyBasic.toFixed(2)), gratuityAmount: 0, capped: false, eligible: false }
  }
  const firstFive = Math.min(years, 5)
  const extraYears = Math.max(0, years - 5)
  const raw = dailyBasic * (21 * firstFive + 30 * extraYears)
  const cap = basic * 24
  const gratuityAmount = Number(Math.min(raw, cap).toFixed(2))
  return {
    yearsOfService: Number(years.toFixed(2)),
    dailyBasic: Number(dailyBasic.toFixed(2)),
    gratuityAmount,
    capped: raw > cap,
    eligible: true,
  }
}

export function todayIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10)
}

@Injectable()
export class HrService {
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

  private async getOrCreateProfile(orgId: string, userId: string) {
    let profile = await this.prisma.employeeProfile.findUnique({
      where: { orgId_userId: { orgId, userId } },
    })
    if (!profile) {
      const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } })
      profile = await this.prisma.employeeProfile.create({
        data: {
          orgId,
          userId,
          currency: org?.currency || 'AED',
        },
      })
    }
    return profile
  }

  private async computeLeaveBalances(orgId: string, userId: string, profile: { annualLeaveQuota: number; sickLeaveQuota: number; casualLeaveQuota: number }) {
    const year = String(new Date().getUTCFullYear())
    const approved = await this.prisma.leaveRequest.findMany({
      where: { orgId, userId, status: 'APPROVED', startDate: { startsWith: year } },
      select: { type: true, days: true },
    })
    const used = { ANNUAL: 0, SICK: 0, CASUAL: 0, UNPAID: 0 }
    for (const r of approved) used[r.type] = (used[r.type] || 0) + r.days
    return {
      annual: { quota: profile.annualLeaveQuota, used: used.ANNUAL, remaining: Math.max(0, profile.annualLeaveQuota - used.ANNUAL) },
      sick: { quota: profile.sickLeaveQuota, used: used.SICK, remaining: Math.max(0, profile.sickLeaveQuota - used.SICK) },
      casual: { quota: profile.casualLeaveQuota, used: used.CASUAL, remaining: Math.max(0, profile.casualLeaveQuota - used.CASUAL) },
      unpaidUsed: used.UNPAID,
    }
  }

  async getMyDashboard(orgId: string, userId: string) {
    const profile = await this.getOrCreateProfile(orgId, userId)
    const today = todayIsoDate()
    const [todayAttendance, balances] = await Promise.all([
      this.prisma.attendanceRecord.findUnique({ where: { orgId_userId_date: { orgId, userId, date: today } } }),
      this.computeLeaveBalances(orgId, userId, profile),
    ])
    return { profile, today, todayAttendance, balances }
  }

  async checkIn(orgId: string, userId: string, dto: CheckInOutDto) {
    const profile = await this.getOrCreateProfile(orgId, userId)
    const now = new Date()
    const date = todayIsoDate(now)

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { orgId_userId_date: { orgId, userId, date } },
    })
    if (existing?.checkInAt) {
      throw new BadRequestException('You have already checked in today')
    }

    const org = this.prisma.organization?.findUnique
      ? await this.prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } })
      : null
    const lateMinutes = computeLateMinutes(now, profile.shiftStart, profile.graceMinutes, org?.timezone || undefined)
    let distanceM: number | null = null
    let isFieldVisit = Boolean(dto.isFieldVisit)
    if (dto.lat != null && dto.lng != null && profile.officeLat != null && profile.officeLng != null) {
      distanceM = haversineMeters(dto.lat, dto.lng, profile.officeLat, profile.officeLng)
      if (distanceM > profile.geofenceMeters) isFieldVisit = true
    }

    const status: AttendanceStatus = lateMinutes > 0 ? 'LATE' : 'PRESENT'

    const record = await this.prisma.attendanceRecord.upsert({
      where: { orgId_userId_date: { orgId, userId, date } },
      create: {
        orgId,
        userId,
        date,
        checkInAt: now,
        checkInLat: dto.lat ?? null,
        checkInLng: dto.lng ?? null,
        checkInAddress: dto.address?.trim() || null,
        checkInNote: dto.note?.trim() || null,
        checkInDistanceM: distanceM,
        isFieldVisit,
        lateMinutes,
        status,
      },
      update: {
        checkInAt: now,
        checkInLat: dto.lat ?? null,
        checkInLng: dto.lng ?? null,
        checkInAddress: dto.address?.trim() || null,
        checkInNote: dto.note?.trim() || null,
        checkInDistanceM: distanceM,
        isFieldVisit,
        lateMinutes,
        status,
      },
      include: { user: USER_SELECT },
    })

    return record
  }

  async checkOut(orgId: string, userId: string, dto: CheckInOutDto) {
    const now = new Date()
    const date = todayIsoDate(now)

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { orgId_userId_date: { orgId, userId, date } },
    })
    if (!existing?.checkInAt) {
      throw new BadRequestException('Please check in before checking out')
    }
    if (existing.checkOutAt) {
      throw new BadRequestException('You have already checked out today')
    }

    const workMinutes = Math.max(0, Math.round((now.getTime() - existing.checkInAt.getTime()) / 60_000))
    return this.prisma.attendanceRecord.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        checkOutLat: dto.lat ?? null,
        checkOutLng: dto.lng ?? null,
        checkOutAddress: dto.address?.trim() || null,
        checkOutNote: dto.note?.trim() || null,
        workMinutes,
      },
      include: { user: USER_SELECT },
    })
  }

  async listAttendance(orgId: string, user: any, query: { date?: string; month?: string; scope?: string; userId?: string }) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const orgIds = await this.resolveOrgScope(orgId, user, query?.scope)
    const month = query?.month || todayIsoDate().slice(0, 7)

    return this.prisma.attendanceRecord.findMany({
      where: {
        orgId: { in: orgIds },
        ...(isManager ? (query?.userId ? { userId: query.userId } : {}) : { userId: user.id }),
        ...(query?.date ? { date: query.date } : { date: { startsWith: month } }),
      },
      include: {
        user: USER_SELECT,
        org: { select: { id: true, name: true } },
      },
      orderBy: [{ date: 'desc' }, { checkInAt: 'desc' }],
      take: 200,
    })
  }

  async listEmployees(orgId: string, user: any, scope?: string) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const canViewAllSalaries = ['OWNER', 'ADMIN'].includes(user?.role)
    const orgIds = await this.resolveOrgScope(orgId, user, scope)

    const members = await this.prisma.membership.findMany({
      where: {
        orgId: { in: orgIds },
        status: 'ACTIVE',
        ...(!isManager ? { userId: user.id } : {}),
      },
      include: {
        user: USER_SELECT,
        org: { select: { id: true, name: true, currency: true } },
      },
      orderBy: { createdAt: 'asc' },
    })

    const profiles = await this.prisma.employeeProfile.findMany({
      where: { orgId: { in: orgIds } },
    })
    const byKey = new Map(profiles.map(p => [`${p.orgId}:${p.userId}`, p]))

    return members.map(m => {
      const p = byKey.get(`${m.orgId}:${m.userId}`)
      const isOwnerMember = m.role === 'OWNER'
      const showSalary = !isOwnerMember && (canViewAllSalaries || m.userId === user.id)
      return {
        orgId: m.orgId,
        orgName: m.org.name,
        userId: m.userId,
        role: m.role,
        user: m.user,
        employeeCode: p?.employeeCode || null,
        department: p?.department || null,
        designation: p?.designation || null,
        shiftStart: p?.shiftStart || '09:00',
        shiftEnd: p?.shiftEnd || '18:00',
        graceMinutes: p?.graceMinutes ?? 15,
        currency: p?.currency || m.org.currency || 'AED',
        joiningDate: p?.joiningDate ? p.joiningDate.toISOString().slice(0, 10) : null,
        ...(showSalary
          ? {
              baseSalary: p?.baseSalary ?? 0,
              gratuity: computeUaeGratuity(p?.baseSalary ?? 0, p?.joiningDate),
            }
          : {}),
        annualLeaveQuota: p?.annualLeaveQuota ?? 24,
        sickLeaveQuota: p?.sickLeaveQuota ?? 12,
        casualLeaveQuota: p?.casualLeaveQuota ?? 6,
        officeLat: p?.officeLat ?? null,
        officeLng: p?.officeLng ?? null,
        geofenceMeters: p?.geofenceMeters ?? 500,
      }
    })
  }

  async updateEmployeeProfile(orgId: string, targetUserId: string, dto: UpdateEmployeeProfileDto) {
    const member = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId: targetUserId, orgId } },
      include: { org: { select: { currency: true } } },
    })
    if (!member) throw new NotFoundException('Employee not found in this workspace')

    const previous = await this.prisma.employeeProfile.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    })
    // Preserve historical payslips BEFORE mutating baseSalary so past months never change retroactively
    if (previous && dto.baseSalary !== undefined && dto.baseSalary !== previous.baseSalary) {
      await this.snapshotPriorMonthsForEmployee(orgId, targetUserId, previous, member.org.currency || 'AED')
    }

    return this.prisma.employeeProfile.upsert({
      where: { orgId_userId: { orgId, userId: targetUserId } },
      create: {
        orgId,
        userId: targetUserId,
        currency: member.org.currency || 'AED',
        employeeCode: dto.employeeCode?.trim() || null,
        department: dto.department?.trim() || null,
        designation: dto.designation?.trim() || null,
        shiftStart: dto.shiftStart || '09:00',
        shiftEnd: dto.shiftEnd || '18:00',
        graceMinutes: dto.graceMinutes ?? 15,
        baseSalary: dto.baseSalary ?? 0,
        joiningDate: dto.joiningDate ? new Date(`${dto.joiningDate}T00:00:00Z`) : null,
        annualLeaveQuota: dto.annualLeaveQuota ?? 24,
        sickLeaveQuota: dto.sickLeaveQuota ?? 12,
        casualLeaveQuota: dto.casualLeaveQuota ?? 6,
        officeLat: dto.officeLat ?? null,
        officeLng: dto.officeLng ?? null,
        geofenceMeters: dto.geofenceMeters ?? 500,
      },
      update: {
        ...(dto.employeeCode !== undefined ? { employeeCode: dto.employeeCode?.trim() || null } : {}),
        ...(dto.department !== undefined ? { department: dto.department?.trim() || null } : {}),
        ...(dto.designation !== undefined ? { designation: dto.designation?.trim() || null } : {}),
        ...(dto.shiftStart !== undefined ? { shiftStart: dto.shiftStart } : {}),
        ...(dto.shiftEnd !== undefined ? { shiftEnd: dto.shiftEnd } : {}),
        ...(dto.graceMinutes !== undefined ? { graceMinutes: dto.graceMinutes } : {}),
        ...(dto.baseSalary !== undefined ? { baseSalary: dto.baseSalary } : {}),
        ...(dto.joiningDate !== undefined ? { joiningDate: dto.joiningDate ? new Date(`${dto.joiningDate}T00:00:00Z`) : null } : {}),
        ...(dto.annualLeaveQuota !== undefined ? { annualLeaveQuota: dto.annualLeaveQuota } : {}),
        ...(dto.sickLeaveQuota !== undefined ? { sickLeaveQuota: dto.sickLeaveQuota } : {}),
        ...(dto.casualLeaveQuota !== undefined ? { casualLeaveQuota: dto.casualLeaveQuota } : {}),
        ...(dto.officeLat !== undefined ? { officeLat: dto.officeLat } : {}),
        ...(dto.officeLng !== undefined ? { officeLng: dto.officeLng } : {}),
        ...(dto.geofenceMeters !== undefined ? { geofenceMeters: dto.geofenceMeters } : {}),
      },
    })
  }

  async listLeaves(orgId: string, user: any, query: { status?: string; scope?: string }) {
    const isManager = ['OWNER', 'ADMIN', 'MANAGER'].includes(user?.role)
    const orgIds = await this.resolveOrgScope(orgId, user, query?.scope)

    return this.prisma.leaveRequest.findMany({
      where: {
        orgId: { in: orgIds },
        ...(!isManager ? { userId: user.id } : {}),
        ...(query?.status ? { status: query.status as any } : {}),
      },
      include: {
        user: USER_SELECT,
        org: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
  }

  async createLeave(orgId: string, userId: string, dto: CreateLeaveRequestDto) {
    const days = computeLeaveDays(dto.startDate, dto.endDate)
    const profile = await this.getOrCreateProfile(orgId, userId)
    const balances = await this.computeLeaveBalances(orgId, userId, profile)

    if (dto.type === 'ANNUAL' && days > balances.annual.remaining) {
      throw new BadRequestException(`Insufficient annual leave balance (${balances.annual.remaining} day(s) remaining)`)
    }
    if (dto.type === 'SICK' && days > balances.sick.remaining) {
      throw new BadRequestException(`Insufficient sick leave balance (${balances.sick.remaining} day(s) remaining)`)
    }
    if (dto.type === 'CASUAL' && days > balances.casual.remaining) {
      throw new BadRequestException(`Insufficient casual leave balance (${balances.casual.remaining} day(s) remaining)`)
    }

    const req = await this.prisma.leaveRequest.create({
      data: {
        orgId,
        userId,
        type: dto.type,
        startDate: dto.startDate,
        endDate: dto.endDate,
        days,
        reason: dto.reason?.trim() || null,
        status: 'PENDING',
      },
      include: { user: USER_SELECT },
    })

    // Notify Branch Managers & CEO
    const reviewers = await this.prisma.membership.findMany({
      where: { orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, userId: { not: userId } },
      select: { userId: true },
    })
    const empName = `${req.user.firstName} ${req.user.lastName}`.trim()
    for (const r of reviewers) {
      await this.notifications.create(
        orgId,
        r.userId,
        'SYSTEM',
        `Leave request from ${empName}`,
        `${empName} requested ${days} day(s) of ${dto.type.toLowerCase()} leave (${dto.startDate} to ${dto.endDate}).`,
        { leaveRequestId: req.id },
      )
    }

    return req
  }

  async reviewLeave(orgId: string, id: string, reviewer: any, dto: ReviewLeaveDto) {
    const action = String(dto?.action || '').toUpperCase()
    if (!['APPROVE', 'REJECT'].includes(action)) {
      throw new BadRequestException('Action must be APPROVE or REJECT')
    }
    const req = await this.prisma.leaveRequest.findUnique({ where: { id } })
    if (!req) throw new NotFoundException('Leave request not found')

    if (req.orgId !== orgId) {
      const owns =
        reviewer?.role === 'OWNER' &&
        (await this.prisma.membership.findFirst({ where: { userId: reviewer.id, orgId: req.orgId, role: 'OWNER', status: 'ACTIVE' } }))
      if (!owns) throw new ForbiddenException('You cannot review leave requests for another company')
    }
    if (req.status !== 'PENDING') {
      throw new BadRequestException(`Leave request is already ${req.status.toLowerCase()}`)
    }

    const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED'
    const updated = await this.prisma.leaveRequest.update({
      where: { id },
      data: {
        status: nextStatus,
        reviewedById: reviewer.id,
        reviewedAt: new Date(),
        reviewNote: dto.note?.trim() || null,
      },
      include: { user: USER_SELECT },
    })

    if (nextStatus === 'APPROVED') {
      for (const d of listDateRange(req.startDate, req.endDate)) {
        await this.prisma.attendanceRecord.upsert({
          where: { orgId_userId_date: { orgId: req.orgId, userId: req.userId, date: d } },
          create: { orgId: req.orgId, userId: req.userId, date: d, status: 'ON_LEAVE' },
          update: { status: 'ON_LEAVE' },
        })
      }
    }

    await this.notifications.create(
      req.orgId,
      req.userId,
      'SYSTEM',
      `Leave request ${nextStatus.toLowerCase()}`,
      `Your ${req.days}-day ${req.type.toLowerCase()} leave (${req.startDate} – ${req.endDate}) was ${nextStatus.toLowerCase()}.${dto.note ? ` Note: ${dto.note}` : ''}`,
      { leaveRequestId: req.id },
    )

    return updated
  }

  async cancelLeave(orgId: string, id: string, userId: string) {
    const req = await this.prisma.leaveRequest.findFirst({ where: { id, orgId, userId } })
    if (!req) throw new NotFoundException('Leave request not found')
    if (req.status !== 'PENDING') throw new BadRequestException('Only pending leave requests can be cancelled')
    return this.prisma.leaveRequest.update({ where: { id }, data: { status: 'CANCELLED' } })
  }

  private async snapshotPriorMonthsForEmployee(orgId: string, userId: string, prevProfile: any, fallbackCurrency: string) {
    const currentMonth = todayIsoDate().slice(0, 7)
    const [attDates, leaveDates, existingSnaps] = await Promise.all([
      this.prisma.attendanceRecord.findMany({ where: { orgId, userId }, select: { date: true } }),
      this.prisma.leaveRequest.findMany({ where: { orgId, userId, status: 'APPROVED' }, select: { startDate: true } }),
      this.prisma.payrollSnapshot.findMany({ where: { orgId, userId }, select: { month: true } }),
    ])
    const lockedMonths = new Set(existingSnaps.map(s => s.month))
    const months = new Set<string>()
    for (const a of attDates) {
      const m = a.date.slice(0, 7)
      if (m < currentMonth && !lockedMonths.has(m)) months.add(m)
    }
    for (const l of leaveDates) {
      const m = l.startDate.slice(0, 7)
      if (m < currentMonth && !lockedMonths.has(m)) months.add(m)
    }
    for (const month of months) {
      const [att, empLeaves] = await Promise.all([
        this.prisma.attendanceRecord.findMany({ where: { orgId, userId, date: { startsWith: month } } }),
        this.prisma.leaveRequest.findMany({ where: { orgId, userId, status: 'APPROVED', startDate: { startsWith: month } } }),
      ])
      const presentDays = att.filter(a => a.status === 'PRESENT' || a.status === 'LATE').length
      const lateDays = att.filter(a => a.status === 'LATE').length
      const unpaidLeaveDays = empLeaves.filter(l => l.type === 'UNPAID').reduce((s, l) => s + l.days, 0)
      const paidLeaveDays = empLeaves.filter(l => l.type !== 'UNPAID').reduce((s, l) => s + l.days, 0)
      const calc = computePayrollLine({
        baseSalary: prevProfile.baseSalary ?? 0,
        presentDays,
        lateDays,
        paidLeaveDays,
        unpaidLeaveDays,
      })
      await this.prisma.payrollSnapshot.upsert({
        where: { orgId_userId_month: { orgId, userId, month } },
        create: {
          orgId,
          userId,
          month,
          employeeCode: prevProfile.employeeCode || null,
          designation: prevProfile.designation || null,
          currency: prevProfile.currency || fallbackCurrency,
          ...calc,
        },
        update: {},
      })
    }
  }

  async lockPayrollMonth(orgId: string, user: any, query: { month?: string; scope?: string }) {
    const summary = await this.getPayrollSummary(orgId, user, query)
    for (const line of summary.lines) {
      await this.prisma.payrollSnapshot.upsert({
        where: { orgId_userId_month: { orgId: line.orgId, userId: line.userId, month: summary.month } },
        create: {
          orgId: line.orgId,
          userId: line.userId,
          month: summary.month,
          employeeCode: line.employeeCode,
          designation: line.designation,
          currency: line.currency,
          baseSalary: line.baseSalary,
          workingDays: line.workingDays,
          presentDays: line.presentDays,
          lateDays: line.lateDays,
          paidLeaveDays: line.paidLeaveDays,
          unpaidLeaveDays: line.unpaidLeaveDays,
          unpaidDeduction: line.unpaidDeduction,
          lateDeduction: line.lateDeduction,
          totalDeductions: line.totalDeductions,
          netPayable: line.netPayable,
        },
        update: {},
      })
    }
    return { month: summary.month, lockedCount: summary.lines.length }
  }

  async getPayrollSummary(orgId: string, user: any, query: { month?: string; scope?: string }) {
    const month = query?.month || todayIsoDate().slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Month must be YYYY-MM')

    const canViewAllPayroll = ['OWNER', 'ADMIN'].includes(user?.role)
    const orgIds = canViewAllPayroll ? await this.resolveOrgScope(orgId, user, query?.scope) : [orgId]

    const members = await this.prisma.membership.findMany({
      where: {
        orgId: { in: orgIds },
        status: 'ACTIVE',
        // CEO / Owner is not a salaried employee on staff payroll
        role: { not: 'OWNER' },
        ...(!canViewAllPayroll ? { userId: user.id } : {}),
      },
      include: {
        user: USER_SELECT,
        org: { select: { id: true, name: true, currency: true } },
      },
      orderBy: { createdAt: 'asc' },
    })

    const [profiles, attendance, leaves, snapshots] = await Promise.all([
      this.prisma.employeeProfile.findMany({ where: { orgId: { in: orgIds } } }),
      this.prisma.attendanceRecord.findMany({ where: { orgId: { in: orgIds }, date: { startsWith: month } } }),
      this.prisma.leaveRequest.findMany({
        where: { orgId: { in: orgIds }, status: 'APPROVED', startDate: { startsWith: month } },
      }),
      this.prisma.payrollSnapshot
        ? this.prisma.payrollSnapshot.findMany({ where: { orgId: { in: orgIds }, month } })
        : Promise.resolve([]),
    ])

    const profileMap = new Map(profiles.map(p => [`${p.orgId}:${p.userId}`, p]))
    const snapMap = new Map((snapshots as any[]).map(s => [`${s.orgId}:${s.userId}`, s]))

    const lines = members.map(m => {
      const snap = snapMap.get(`${m.orgId}:${m.userId}`)
      if (snap) {
        return {
          orgId: m.orgId,
          orgName: m.org.name,
          userId: m.userId,
          role: m.role,
          user: m.user,
          employeeCode: snap.employeeCode || null,
          designation: snap.designation || null,
          currency: snap.currency || m.org.currency || 'AED',
          baseSalary: snap.baseSalary,
          workingDays: snap.workingDays,
          presentDays: snap.presentDays,
          lateDays: snap.lateDays,
          paidLeaveDays: snap.paidLeaveDays,
          unpaidLeaveDays: snap.unpaidLeaveDays,
          unpaidDeduction: snap.unpaidDeduction,
          lateDeduction: snap.lateDeduction,
          totalDeductions: snap.totalDeductions,
          netPayable: snap.netPayable,
          locked: true,
        }
      }

      const p = profileMap.get(`${m.orgId}:${m.userId}`)
      const att = attendance.filter(a => a.orgId === m.orgId && a.userId === m.userId)
      const presentDays = att.filter(a => a.status === 'PRESENT' || a.status === 'LATE').length
      const lateDays = att.filter(a => a.status === 'LATE').length
      const empLeaves = leaves.filter(l => l.orgId === m.orgId && l.userId === m.userId)
      const unpaidLeaveDays = empLeaves.filter(l => l.type === 'UNPAID').reduce((s, l) => s + l.days, 0)
      const paidLeaveDays = empLeaves.filter(l => l.type !== 'UNPAID').reduce((s, l) => s + l.days, 0)

      const calc = computePayrollLine({
        baseSalary: p?.baseSalary ?? 0,
        presentDays,
        lateDays,
        paidLeaveDays,
        unpaidLeaveDays,
      })

      return {
        orgId: m.orgId,
        orgName: m.org.name,
        userId: m.userId,
        role: m.role,
        user: m.user,
        employeeCode: p?.employeeCode || null,
        designation: p?.designation || null,
        currency: p?.currency || m.org.currency || 'AED',
        ...calc,
        locked: false,
      }
    })

    return { month, count: lines.length, lines }
  }

  /** Exports UAE WPS (Wage Protection System) standard .SIF file (EDR rows + SCR summary footer). */
  async generateWpsSif(orgId: string, user: any, query: { month?: string; scope?: string }) {
    const summary = await this.getPayrollSummary(orgId, user, query)
    const [yearStr, monthStr] = summary.month.split('-')
    const year = Number(yearStr)
    const monthIdx = Number(monthStr)
    const lastDay = new Date(Date.UTC(year, monthIdx, 0)).getUTCDate()
    const payStart = `${summary.month}-01`
    const payEnd = `${summary.month}-${String(lastDay).padStart(2, '0')}`
    const now = new Date()
    const createdDate = now.toISOString().slice(0, 10)
    const createdTime = now.toISOString().slice(11, 16).replace(':', '')

    const rows: string[] = []
    let totalNet = 0
    for (const line of summary.lines) {
      const empId = (line.employeeCode || line.userId.slice(0, 14)).replace(/,/g, '').padStart(14, '0').slice(0, 14)
      const routingCode = '000000000'
      const iban = 'AE000000000000000000000'
      const fixedIncome = Number(line.netPayable || 0).toFixed(2)
      const variableIncome = '0.00'
      const unpaidDays = Math.round(Number(line.unpaidLeaveDays || 0))
      totalNet += Number(line.netPayable || 0)
      rows.push(['EDR', empId, routingCode, iban, payStart, payEnd, String(line.workingDays || 26), fixedIncome, variableIncome, String(unpaidDays)].join(','))
    }

    const employerId = orgId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 13).padEnd(13, '0')
    const bankCode = '000000000'
    const currency = summary.lines[0]?.currency || 'AED'
    rows.push(['SCR', employerId, bankCode, createdDate, createdTime, `${monthStr}${yearStr}`, String(summary.lines.length), totalNet.toFixed(2), currency].join(','))

    return {
      fileName: `WPS-${summary.month}.SIF`,
      content: rows.join('\r\n') + '\r\n',
      count: summary.lines.length,
      totalNet: Number(totalNet.toFixed(2)),
    }
  }
}
