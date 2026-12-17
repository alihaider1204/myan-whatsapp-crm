import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { HrLetterPdfService } from './hr-letter-pdf.service'
import {
  COMPLIANCE_CATEGORIES,
  COMPLIANCE_STATUSES,
  DEFAULT_UAE_SHIFTS,
  HR_LETTER_TYPES,
  HrLetterType,
  NOC_PURPOSES,
  SHIFT_TYPES,
  classifyComplianceExpiry,
  computeAirTicketEligibility,
  computeUaeAnnualLeaveAccrual,
  isValidHHmm,
  isValidIsoDate,
  round2,
  validateComplianceAttachment,
} from './hr-parity.util'

const USER_MINI = { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } as const

function mondayOfWeek(isoDate?: string): string {
  const base = isoDate && isValidIsoDate(isoDate) ? new Date(`${isoDate}T00:00:00Z`) : new Date()
  const utc = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()))
  const dow = utc.getUTCDay() // 0=Sun, 1=Mon
  const offset = dow === 0 ? -6 : 1 - dow
  utc.setUTCDate(utc.getUTCDate() + offset)
  return utc.toISOString().slice(0, 10)
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function parseSalaryFromRange(range?: string | null): number {
  if (!range) return 0
  const nums = String(range).replace(/,/g, '').match(/\d+(?:\.\d+)?/g)
  if (!nums?.length) return 0
  const parsed = nums.map(Number).filter(n => Number.isFinite(n) && n > 0)
  if (!parsed.length) return 0
  return parsed.length >= 2 ? round2((parsed[0] + parsed[1]) / 2) : parsed[0]
}

@Injectable()
export class HrParityService {
  private readonly logger = new Logger(HrParityService.name)

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private letterPdf: HrLetterPdfService,
  ) {}

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. 1-CLICK UAE HR LETTER GENERATOR (Salary Cert, NOC, Offer, Experience, Termination)
  // ═══════════════════════════════════════════════════════════════════════════

  private async nextLetterNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const prefix = `LTR-${year}-`
    const latest = await this.prisma.hrLetter.findFirst({
      where: { orgId, letterNumber: { startsWith: prefix } },
      orderBy: { letterNumber: 'desc' },
      select: { letterNumber: true },
    })
    const seq = latest ? Number(latest.letterNumber.slice(prefix.length)) + 1 : 1
    return `${prefix}${String(Number.isFinite(seq) && seq > 0 ? seq : 1).padStart(4, '0')}`
  }

  async listLetters(orgId: string, query: { type?: string; userId?: string; search?: string }) {
    const where: any = { orgId }
    if (query.type && HR_LETTER_TYPES.includes(query.type.toUpperCase() as HrLetterType)) {
      where.type = query.type.toUpperCase()
    }
    if (query.userId) where.userId = query.userId
    if (query.search?.trim()) {
      const s = query.search.trim().slice(0, 80)
      where.OR = [
        { recipientName: { contains: s, mode: 'insensitive' } },
        { letterNumber: { contains: s, mode: 'insensitive' } },
        { addressedTo: { contains: s, mode: 'insensitive' } },
        { designation: { contains: s, mode: 'insensitive' } },
      ]
    }
    const items = await this.prisma.hrLetter.findMany({
      where,
      include: {
        user: USER_MINI,
        candidate: { select: { id: true, name: true, stage: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 120,
    })
    return { data: items }
  }

  async createLetter(orgId: string, createdById: string, body: any) {
    const type = String(body?.type || 'SALARY_CERTIFICATE').toUpperCase() as HrLetterType
    if (!HR_LETTER_TYPES.includes(type)) {
      throw new BadRequestException(`Invalid letter type. Must be one of: ${HR_LETTER_TYPES.join(', ')}`)
    }
    const language = String(body?.language || 'EN').toUpperCase() === 'EN_AR' ? 'EN_AR' : 'EN'
    const nocPurpose = body?.nocPurpose
      ? String(body.nocPurpose).toUpperCase()
      : null
    if (nocPurpose && !NOC_PURPOSES.includes(nocPurpose as any)) {
      throw new BadRequestException(`Invalid NOC purpose: ${nocPurpose}`)
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { currency: true },
    })

    let recipientName = String(body?.recipientName || '').trim()
    let recipientEmail = body?.recipientEmail ? String(body.recipientEmail).trim() : null
    let designation = body?.designation ? String(body.designation).trim() : null
    let department = body?.department ? String(body.department).trim() : null
    let basicSalary = Number(body?.basicSalary ?? 0) || 0
    let housingAllowance = Number(body?.housingAllowance ?? 0) || 0
    let transportAllowance = Number(body?.transportAllowance ?? 0) || 0
    let otherAllowance = Number(body?.otherAllowance ?? 0) || 0
    let monthlySalary = Number(body?.monthlySalary ?? 0) || 0
    let joiningDate = body?.joiningDate ? String(body.joiningDate).trim() : null
    let passportNumber = body?.passportNumber ? String(body.passportNumber).trim() : null
    let emiratesIdNumber = body?.emiratesIdNumber ? String(body.emiratesIdNumber).trim() : null
    let nationality = body?.nationality ? String(body.nationality).trim() : null
    const userId = body?.userId ? String(body.userId) : null
    const candidateId = body?.candidateId ? String(body.candidateId) : null

    if (userId) {
      const [member, profile] = await Promise.all([
        this.prisma.membership.findUnique({
          where: { userId_orgId: { userId, orgId } },
          include: { user: USER_MINI },
        }),
        this.prisma.employeeProfile.findUnique({ where: { orgId_userId: { orgId, userId } } }),
      ])
      if (!member) throw new NotFoundException('Employee not found in this organization')
      if (!recipientName) recipientName = `${member.user.firstName} ${member.user.lastName}`.trim()
      if (!recipientEmail) recipientEmail = member.user.email
      if (!designation) designation = profile?.designation || 'Staff'
      if (!department) department = profile?.department || null
      if (!basicSalary && profile?.baseSalary) basicSalary = profile.baseSalary
      if (!housingAllowance && profile?.housingAllowance) housingAllowance = profile.housingAllowance
      if (!transportAllowance && profile?.transportAllowance) transportAllowance = profile.transportAllowance
      if (!otherAllowance && profile?.otherAllowance) otherAllowance = profile.otherAllowance
      if (!joiningDate && profile?.joiningDate) joiningDate = profile.joiningDate.toISOString().slice(0, 10)
      if (!passportNumber && profile?.passportNumber) passportNumber = profile.passportNumber
      if (!emiratesIdNumber && profile?.emiratesIdNumber) emiratesIdNumber = profile.emiratesIdNumber
      if (!nationality && profile?.nationality) nationality = profile.nationality
    }

    if (!recipientName) throw new BadRequestException('Recipient / Employee name is required')
    const sumComp = round2(basicSalary + housingAllowance + transportAllowance + otherAllowance)
    if (monthlySalary <= 0) monthlySalary = sumComp
    if (basicSalary <= 0 && monthlySalary > 0) basicSalary = monthlySalary

    const currency = String(body?.currency || org?.currency || 'AED').toUpperCase().slice(0, 6)
    const lastWorkingDate = body?.lastWorkingDate ? String(body.lastWorkingDate).trim() : null
    const probationMonths = Math.max(0, Math.min(6, Number(body?.probationMonths ?? 6) || 0))
    const addressedTo = body?.addressedTo ? String(body.addressedTo).trim().slice(0, 180) : null
    const customBody = body?.customBody ? String(body.customBody).trim().slice(0, 2000) : null

    for (let attempt = 0; attempt < 3; attempt++) {
      const letterNumber = await this.nextLetterNumber(orgId)
      try {
        return await this.prisma.hrLetter.create({
          data: {
            orgId,
            letterNumber,
            type,
            language,
            userId,
            candidateId,
            recipientName: recipientName.slice(0, 140),
            recipientEmail,
            addressedTo,
            nocPurpose,
            designation: designation?.slice(0, 120) || null,
            department: department?.slice(0, 100) || null,
            basicSalary: round2(basicSalary),
            housingAllowance: round2(housingAllowance),
            transportAllowance: round2(transportAllowance),
            otherAllowance: round2(otherAllowance),
            monthlySalary: round2(monthlySalary),
            currency,
            joiningDate,
            lastWorkingDate,
            probationMonths,
            passportNumber: passportNumber?.slice(0, 60) || null,
            emiratesIdNumber: emiratesIdNumber?.slice(0, 60) || null,
            nationality: nationality?.slice(0, 60) || null,
            customBody,
            createdById,
          },
          include: {
            user: USER_MINI,
            candidate: { select: { id: true, name: true, stage: true } },
          },
        })
      } catch (e: any) {
        if (e?.code === 'P2002' && attempt < 2) continue
        throw e
      }
    }
    throw new BadRequestException('Could not allocate letter number, please retry')
  }

  async createOfferLetterFromCandidate(orgId: string, candidateId: string, createdById: string, body: any = {}) {
    const candidate = await this.prisma.candidate.findFirst({
      where: { id: candidateId, orgId },
      include: { job: true },
    })
    if (!candidate) throw new NotFoundException('Candidate not found')

    const parsedSalary = Number(body?.monthlySalary) || parseSalaryFromRange(candidate.job?.salaryRange) || 6000
    const basicSalary = Number(body?.basicSalary) || round2(parsedSalary * 0.6)
    const housingAllowance = Number(body?.housingAllowance) || round2(parsedSalary * 0.25)
    const transportAllowance = Number(body?.transportAllowance) || round2(parsedSalary - basicSalary - housingAllowance)

    const letter = await this.createLetter(orgId, createdById, {
      type: 'OFFER_LETTER',
      language: body?.language || 'EN',
      candidateId: candidate.id,
      recipientName: candidate.name,
      recipientEmail: candidate.email,
      designation: body?.designation || candidate.job?.title || 'Specialist',
      department: body?.department || candidate.job?.department || 'Operations',
      basicSalary,
      housingAllowance,
      transportAllowance,
      otherAllowance: Number(body?.otherAllowance) || 0,
      monthlySalary: parsedSalary,
      currency: body?.currency || 'AED',
      joiningDate: body?.joiningDate || addDaysIso(new Date().toISOString().slice(0, 10), 14),
      probationMonths: body?.probationMonths ?? 6,
      customBody: body?.customBody || null,
    })

    // Promote candidate to OFFER stage if currently earlier in pipeline
    if (['NEW', 'SCREENING', 'INTERVIEW', 'ASSESSMENT'].includes(candidate.stage)) {
      await this.prisma.candidate.update({
        where: { id: candidate.id },
        data: { stage: 'OFFER' },
      })
    }
    return letter
  }

  async renderLetterPdf(orgId: string, id: string, langOverride?: string) {
    const [letter, org, tpl] = await Promise.all([
      this.prisma.hrLetter.findFirst({ where: { id, orgId } }),
      this.prisma.organization.findUnique({
        where: { id: orgId },
        select: { name: true, tradeLicenseNumber: true, trn: true, address: true, phone: true, email: true },
      }),
      this.prisma.quotationTemplate.findUnique({
        where: { orgId },
        select: { primaryColor: true, accentColor: true },
      }),
    ])
    if (!letter || !org) throw new NotFoundException('HR letter not found')

    const lang: 'EN' | 'EN_AR' = langOverride
      ? (langOverride.toUpperCase() === 'EN_AR' ? 'EN_AR' : 'EN')
      : (letter.language === 'EN_AR' ? 'EN_AR' : 'EN')

    const buffer = await this.letterPdf.render({
      letterNumber: letter.letterNumber,
      type: letter.type as HrLetterType,
      language: lang,
      issuedAt: letter.issuedAt,
      org: {
        name: org.name,
        tradeLicenseNumber: org.tradeLicenseNumber,
        trn: org.trn,
        address: org.address,
        phone: org.phone,
        email: org.email,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      recipientName: letter.recipientName,
      recipientEmail: letter.recipientEmail,
      addressedTo: letter.addressedTo,
      nocPurpose: letter.nocPurpose,
      designation: letter.designation,
      department: letter.department,
      basicSalary: letter.basicSalary,
      housingAllowance: letter.housingAllowance,
      transportAllowance: letter.transportAllowance,
      otherAllowance: letter.otherAllowance,
      monthlySalary: letter.monthlySalary,
      currency: letter.currency,
      joiningDate: letter.joiningDate,
      lastWorkingDate: letter.lastWorkingDate,
      probationMonths: letter.probationMonths,
      passportNumber: letter.passportNumber,
      emiratesIdNumber: letter.emiratesIdNumber,
      nationality: letter.nationality,
      customBody: letter.customBody,
    })

    const safeSlug = letter.recipientName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40)
    return {
      buffer,
      fileName: `${letter.letterNumber}_${letter.type}_${safeSlug}_${lang}.pdf`,
      letterNumber: letter.letterNumber,
    }
  }

  async deleteLetter(orgId: string, id: string) {
    const existing = await this.prisma.hrLetter.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('HR letter not found')
    await this.prisma.hrLetter.delete({ where: { id } })
    return { deleted: true }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. 30-DAY UAE LEAVE ACCRUAL & ANNUAL/BIENNIAL AIR TICKET TRACKER
  // ═══════════════════════════════════════════════════════════════════════════

  async getLeaveAndTicketTracker(orgId: string) {
    const currentYear = String(new Date().getUTCFullYear())
    // Zero-N+1: 4 parallel batched queries
    const [members, profiles, annualLeaves, ticketRecords] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE' },
        include: { user: USER_MINI },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.employeeProfile.findMany({ where: { orgId } }),
      this.prisma.leaveRequest.findMany({
        where: { orgId, type: 'ANNUAL', status: 'APPROVED', startDate: { startsWith: currentYear } },
        select: { userId: true, days: true },
      }),
      this.prisma.airTicketRecord.findMany({
        where: { orgId },
        include: { user: USER_MINI },
        orderBy: { issuedAt: 'desc' },
        take: 100,
      }),
    ])

    const profileByUser = new Map(profiles.map(p => [p.userId, p]))
    const takenByUser = new Map<string, number>()
    for (const l of annualLeaves) {
      takenByUser.set(l.userId, (takenByUser.get(l.userId) || 0) + l.days)
    }

    const employees = members.map(m => {
      const p = profileByUser.get(m.userId)
      const takenDays = takenByUser.get(m.userId) || 0
      const leave = computeUaeAnnualLeaveAccrual({
        joiningDate: p?.joiningDate || m.createdAt,
        annualLeaveQuota: p?.annualLeaveQuota ?? 30,
        carryForwardDays: p?.leaveCarryForwardDays ?? 0,
        takenDays,
        encashedDays: p?.leaveEncashedDays ?? 0,
        baseSalary: p?.baseSalary ?? 0,
      })
      const airTicket = computeAirTicketEligibility({
        eligible: p?.airTicketEligible ?? true,
        frequencyMonths: p?.airTicketFrequencyMonths ?? 12,
        allowance: p?.airTicketAllowance ?? 1500,
        joiningDate: p?.joiningDate || m.createdAt,
        lastIssuedAt: p?.airTicketLastIssuedAt ?? null,
      })

      return {
        userId: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`.trim(),
        email: m.user.email,
        role: m.role,
        designation: p?.designation || m.role,
        department: p?.department || null,
        joiningDate: (p?.joiningDate || m.createdAt).toISOString().slice(0, 10),
        currency: p?.currency || 'AED',
        baseSalary: p?.baseSalary ?? 0,
        nationality: p?.nationality || null,
        passportNumber: p?.passportNumber || null,
        emiratesIdNumber: p?.emiratesIdNumber || null,
        airTicketLastIssuedAt: p?.airTicketLastIssuedAt?.toISOString().slice(0, 10) || null,
        leave,
        airTicket,
      }
    })

    const summary = {
      employeeCount: employees.length,
      totalAvailableLeaveDays: round2(employees.reduce((s, e) => s + e.leave.availableDays, 0)),
      totalLeaveLiabilityAed: round2(employees.reduce((s, e) => s + e.leave.encashmentValue, 0)),
      eligibleAirTicketsNow: employees.filter(e => e.airTicket.status === 'ELIGIBLE_NOW').length,
      dueSoonAirTickets: employees.filter(e => e.airTicket.status === 'DUE_SOON').length,
      totalAccruedTicketLiabilityAed: round2(employees.reduce((s, e) => s + e.airTicket.accruedAllowance, 0)),
    }

    return { summary, employees, ticketHistory: ticketRecords }
  }

  async updateEmployeeBenefits(orgId: string, userId: string, body: any) {
    const member = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
    })
    if (!member) throw new NotFoundException('Employee not found in this organization')

    const data: Record<string, any> = {}
    if (body?.annualLeaveQuota !== undefined) data.annualLeaveQuota = Math.max(0, Math.min(60, Number(body.annualLeaveQuota) || 30))
    if (body?.leaveCarryForwardDays !== undefined) data.leaveCarryForwardDays = Math.max(0, Math.min(60, round2(Number(body.leaveCarryForwardDays) || 0)))
    if (body?.airTicketEligible !== undefined) data.airTicketEligible = Boolean(body.airTicketEligible)
    if (body?.airTicketFrequencyMonths !== undefined) data.airTicketFrequencyMonths = Number(body.airTicketFrequencyMonths) === 24 ? 24 : 12
    if (body?.airTicketAllowance !== undefined) data.airTicketAllowance = Math.max(0, round2(Number(body.airTicketAllowance) || 0))
    if (body?.nationality !== undefined) data.nationality = body.nationality ? String(body.nationality).trim().slice(0, 60) : null
    if (body?.passportNumber !== undefined) data.passportNumber = body.passportNumber ? String(body.passportNumber).trim().slice(0, 60) : null
    if (body?.emiratesIdNumber !== undefined) data.emiratesIdNumber = body.emiratesIdNumber ? String(body.emiratesIdNumber).trim().slice(0, 60) : null
    if (body?.joiningDate && isValidIsoDate(body.joiningDate)) data.joiningDate = new Date(`${body.joiningDate}T00:00:00Z`)

    return this.prisma.employeeProfile.upsert({
      where: { orgId_userId: { orgId, userId } },
      create: { orgId, userId, ...data },
      update: data,
    })
  }

  async recordLeaveEncashment(orgId: string, userId: string, body: { days: number; note?: string }) {
    const days = round2(Number(body?.days))
    if (!Number.isFinite(days) || days <= 0 || days > 60) {
      throw new BadRequestException('Encashment days must be between 0.5 and 60')
    }

    const currentYear = String(new Date().getUTCFullYear())
    const [profile, approved] = await Promise.all([
      this.prisma.employeeProfile.findUnique({ where: { orgId_userId: { orgId, userId } } }),
      this.prisma.leaveRequest.findMany({
        where: { orgId, userId, type: 'ANNUAL', status: 'APPROVED', startDate: { startsWith: currentYear } },
        select: { days: true },
      }),
    ])
    if (!profile) throw new NotFoundException('Employee profile not found')

    const taken = approved.reduce((s, r) => s + r.days, 0)
    const accrual = computeUaeAnnualLeaveAccrual({
      joiningDate: profile.joiningDate,
      annualLeaveQuota: profile.annualLeaveQuota,
      carryForwardDays: profile.leaveCarryForwardDays,
      takenDays: taken,
      encashedDays: profile.leaveEncashedDays,
      baseSalary: profile.baseSalary,
    })
    if (days > accrual.availableDays) {
      throw new BadRequestException(`Cannot encash ${days} days — only ${accrual.availableDays} annual leave days available`)
    }

    const payoutAmount = round2(days * accrual.dailyBasicRate)
    const updated = await this.prisma.employeeProfile.update({
      where: { orgId_userId: { orgId, userId } },
      data: { leaveEncashedDays: round2((profile.leaveEncashedDays || 0) + days) },
    })

    return {
      profile: updated,
      encashedDays: days,
      dailyBasicRate: accrual.dailyBasicRate,
      payoutAmount,
      currency: profile.currency || 'AED',
      remainingDays: round2(accrual.availableDays - days),
    }
  }

  async issueAirTicket(orgId: string, approvedById: string, body: any) {
    const userId = String(body?.userId || '')
    if (!userId) throw new BadRequestException('Employee is required')
    const member = await this.prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } })
    if (!member) throw new NotFoundException('Employee not found')

    const profile = await this.prisma.employeeProfile.findUnique({ where: { orgId_userId: { orgId, userId } } })
    const amount = round2(Number(body?.amount ?? profile?.airTicketAllowance ?? 1500))
    if (amount < 0 || amount > 50000) throw new BadRequestException('Ticket allowance amount must be between 0 and 50,000')

    const payoutMode = String(body?.payoutMode || 'TICKET_BOOKED').toUpperCase() === 'CASH_ALLOWANCE'
      ? 'CASH_ALLOWANCE'
      : 'TICKET_BOOKED'
    const entitlementType = (profile?.airTicketFrequencyMonths ?? 12) === 24 ? 'BIENNIAL' : 'ANNUAL'
    const cycleYear = Number(body?.cycleYear) || new Date().getUTCFullYear()
    const issuedAt = body?.travelDate && isValidIsoDate(body.travelDate)
      ? new Date(`${body.travelDate}T00:00:00Z`)
      : new Date()

    const [record] = await this.prisma.$transaction([
      this.prisma.airTicketRecord.create({
        data: {
          orgId,
          userId,
          cycleYear,
          entitlementType,
          amount,
          currency: String(body?.currency || profile?.currency || 'AED').toUpperCase().slice(0, 6),
          payoutMode,
          destination: body?.destination ? String(body.destination).trim().slice(0, 100) : null,
          travelDate: body?.travelDate && isValidIsoDate(body.travelDate) ? body.travelDate : null,
          bookingRef: body?.bookingRef ? String(body.bookingRef).trim().slice(0, 80) : null,
          status: 'ISSUED',
          notes: body?.notes ? String(body.notes).trim().slice(0, 400) : null,
          issuedAt,
          approvedById,
        },
        include: { user: USER_MINI },
      }),
      this.prisma.employeeProfile.upsert({
        where: { orgId_userId: { orgId, userId } },
        create: { orgId, userId, airTicketLastIssuedAt: issuedAt },
        update: { airTicketLastIssuedAt: issuedAt },
      }),
    ])
    return record
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. COMPANY-LEVEL PRO & LICENSE COMPLIANCE VAULT
  // ═══════════════════════════════════════════════════════════════════════════

  async listCompanyDocs(orgId: string, query: { category?: string; bucket?: string; search?: string }) {
    const where: any = { orgId }
    if (query.category && COMPLIANCE_CATEGORIES.includes(query.category.toUpperCase() as any)) {
      where.category = query.category.toUpperCase()
    }
    if (query.search?.trim()) {
      const s = query.search.trim().slice(0, 80)
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { documentNumber: { contains: s, mode: 'insensitive' } },
        { issuingAuthority: { contains: s, mode: 'insensitive' } },
        { branchLocation: { contains: s, mode: 'insensitive' } },
      ]
    }

    const docs = await this.prisma.companyComplianceDoc.findMany({
      where,
      select: {
        id: true,
        orgId: true,
        category: true,
        title: true,
        documentNumber: true,
        issuingAuthority: true,
        branchLocation: true,
        issueDate: true,
        expiryDate: true,
        renewalCost: true,
        currency: true,
        status: true,
        fileName: true,
        notes: true,
        reminderSentAt: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { expiryDate: 'asc' },
      take: 250,
    })

    const now = new Date()
    let enriched = docs.map(d => {
      const expiry = classifyComplianceExpiry(d.expiryDate, now)
      return {
        ...d,
        hasAttachment: Boolean(d.fileName),
        daysRemaining: expiry.daysRemaining,
        bucket: expiry.bucket,
      }
    })

    const summary = {
      total: enriched.length,
      expired: enriched.filter(d => d.bucket === 'EXPIRED' && d.status !== 'ARCHIVED').length,
      critical30: enriched.filter(d => d.bucket === 'CRITICAL_30' && d.status !== 'ARCHIVED').length,
      expiring60: enriched.filter(d => (d.bucket === 'CRITICAL_30' || d.bucket === 'EXPIRING_60') && d.status !== 'ARCHIVED').length,
      totalAnnualRenewalCost: round2(enriched.filter(d => d.status !== 'ARCHIVED').reduce((s, d) => s + (d.renewalCost || 0), 0)),
    }

    if (query.bucket) {
      const b = query.bucket.toUpperCase()
      if (b === 'EXPIRING_60') {
        enriched = enriched.filter(d => d.bucket === 'EXPIRED' || d.bucket === 'CRITICAL_30' || d.bucket === 'EXPIRING_60')
      } else {
        enriched = enriched.filter(d => d.bucket === b)
      }
    }

    return { summary, data: enriched }
  }

  async createCompanyDoc(orgId: string, createdById: string, body: any) {
    const category = String(body?.category || 'TRADE_LICENSE').toUpperCase()
    if (!COMPLIANCE_CATEGORIES.includes(category as any)) {
      throw new BadRequestException(`Invalid compliance category: ${category}`)
    }
    const title = String(body?.title || '').trim()
    if (!title) throw new BadRequestException('Document title is required')
    const expiryDate = String(body?.expiryDate || '').trim()
    if (!isValidIsoDate(expiryDate)) throw new BadRequestException('Valid expiry date (YYYY-MM-DD) is required')
    const issueDate = body?.issueDate && isValidIsoDate(body.issueDate) ? body.issueDate : null
    const renewalCost = Math.max(0, round2(Number(body?.renewalCost ?? 0)))
    const status = body?.status && COMPLIANCE_STATUSES.includes(String(body.status).toUpperCase() as any)
      ? String(body.status).toUpperCase()
      : 'ACTIVE'
    const attachment = validateComplianceAttachment(body?.fileDataUrl, body?.fileName)

    const doc = await this.prisma.companyComplianceDoc.create({
      data: {
        orgId,
        category,
        title: title.slice(0, 150),
        documentNumber: body?.documentNumber ? String(body.documentNumber).trim().slice(0, 80) : null,
        issuingAuthority: body?.issuingAuthority ? String(body.issuingAuthority).trim().slice(0, 120) : null,
        branchLocation: body?.branchLocation ? String(body.branchLocation).trim().slice(0, 120) : null,
        issueDate,
        expiryDate,
        renewalCost,
        currency: String(body?.currency || 'AED').toUpperCase().slice(0, 6),
        status,
        fileDataUrl: attachment.fileDataUrl,
        fileName: attachment.fileName,
        notes: body?.notes ? String(body.notes).trim().slice(0, 600) : null,
        createdById,
      },
    })
    return { ...doc, fileDataUrl: undefined, hasAttachment: Boolean(doc.fileName) }
  }

  async updateCompanyDoc(orgId: string, id: string, body: any) {
    const existing = await this.prisma.companyComplianceDoc.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Company compliance document not found')

    const data: Record<string, any> = {}
    if (body?.category && COMPLIANCE_CATEGORIES.includes(String(body.category).toUpperCase() as any)) {
      data.category = String(body.category).toUpperCase()
    }
    if (body?.title !== undefined) {
      const t = String(body.title).trim()
      if (!t) throw new BadRequestException('Title cannot be empty')
      data.title = t.slice(0, 150)
    }
    if (body?.documentNumber !== undefined) data.documentNumber = body.documentNumber ? String(body.documentNumber).trim().slice(0, 80) : null
    if (body?.issuingAuthority !== undefined) data.issuingAuthority = body.issuingAuthority ? String(body.issuingAuthority).trim().slice(0, 120) : null
    if (body?.branchLocation !== undefined) data.branchLocation = body.branchLocation ? String(body.branchLocation).trim().slice(0, 120) : null
    if (body?.issueDate !== undefined) data.issueDate = body.issueDate && isValidIsoDate(body.issueDate) ? body.issueDate : null
    if (body?.expiryDate !== undefined) {
      if (!isValidIsoDate(body.expiryDate)) throw new BadRequestException('Invalid expiry date (YYYY-MM-DD)')
      data.expiryDate = body.expiryDate
    }
    if (body?.renewalCost !== undefined) data.renewalCost = Math.max(0, round2(Number(body.renewalCost) || 0))
    if (body?.status && COMPLIANCE_STATUSES.includes(String(body.status).toUpperCase() as any)) {
      data.status = String(body.status).toUpperCase()
    }
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 600) : null
    if (body?.fileDataUrl) {
      const att = validateComplianceAttachment(body.fileDataUrl, body.fileName)
      data.fileDataUrl = att.fileDataUrl
      data.fileName = att.fileName
    }

    const updated = await this.prisma.companyComplianceDoc.update({ where: { id }, data })
    return { ...updated, fileDataUrl: undefined, hasAttachment: Boolean(updated.fileName) }
  }

  async getCompanyDocAttachment(orgId: string, id: string) {
    const doc = await this.prisma.companyComplianceDoc.findFirst({
      where: { id, orgId },
      select: { fileDataUrl: true, fileName: true, title: true },
    })
    if (!doc?.fileDataUrl) throw new NotFoundException('No attachment uploaded for this compliance document')
    const match = doc.fileDataUrl.match(/^data:([^;]+);base64,(.+)$/)
    if (!match) throw new BadRequestException('Stored attachment is malformed')
    return {
      mimeType: match[1],
      fileName: doc.fileName || `${doc.title.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`,
      buffer: Buffer.from(match[2], 'base64'),
    }
  }

  async deleteCompanyDoc(orgId: string, id: string) {
    const existing = await this.prisma.companyComplianceDoc.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Company compliance document not found')
    await this.prisma.companyComplianceDoc.delete({ where: { id } })
    return { deleted: true }
  }

  async sendCompanyDocReminders(orgId: string) {
    const [docs, admins] = await Promise.all([
      this.prisma.companyComplianceDoc.findMany({
        where: { orgId, status: { not: 'ARCHIVED' } },
        select: { id: true, title: true, category: true, expiryDate: true, renewalCost: true, currency: true },
      }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
        select: { userId: true },
      }),
    ])
    const now = new Date()
    const urgent = docs
      .map(d => ({ ...d, ...classifyComplianceExpiry(d.expiryDate, now) }))
      .filter(d => d.bucket === 'EXPIRED' || d.bucket === 'CRITICAL_30' || d.bucket === 'EXPIRING_60')

    if (!urgent.length || !admins.length) {
      return { checked: docs.length, alertedDocs: 0, notificationsSent: 0 }
    }

    const preview = urgent.slice(0, 4).map(d => `${d.title} (${d.daysRemaining < 0 ? 'Expired' : `${d.daysRemaining}d left`})`).join(' · ')
    await Promise.all(
      admins.map(a =>
        this.notifications
          .create(
            orgId,
            a.userId,
            'SYSTEM',
            `PRO Vault Alert: ${urgent.length} company document(s) require renewal`,
            preview,
            { link: '/hr?tab=parity&sub=pro-vault', alertedCount: urgent.length },
          )
          .catch(() => undefined),
      ),
    )

    await this.prisma.companyComplianceDoc.updateMany({
      where: { id: { in: urgent.map(u => u.id) } },
      data: { reminderSentAt: now },
    })

    return { checked: docs.length, alertedDocs: urgent.length, notificationsSent: admins.length }
  }

  @Cron('0 5 * * *') // Daily 09:00 UAE (05:00 UTC)
  async dailyCompanyComplianceCheck() {
    try {
      const orgs = await this.prisma.companyComplianceDoc.findMany({
        where: { status: { not: 'ARCHIVED' } },
        distinct: ['orgId'],
        select: { orgId: true },
      })
      for (const { orgId } of orgs) {
        await this.sendCompanyDocReminders(orgId).catch(err =>
          this.logger.warn(`PRO reminder failed for org ${orgId}: ${err?.message}`),
        )
      }
    } catch (err: any) {
      this.logger.warn(`Daily PRO vault cron skipped: ${err?.message}`)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. SHIFT & TECHNICIAN ROSTER PLANNER (Showroom / Warehouse / REMACH Field)
  // ═══════════════════════════════════════════════════════════════════════════

  async listShiftTemplates(orgId: string) {
    const items = await this.prisma.shiftTemplate.findMany({
      where: { orgId, isActive: true },
      orderBy: [{ shiftType: 'asc' }, { startTime: 'asc' }],
    })
    return { data: items }
  }

  async seedDefaultUaeShifts(orgId: string) {
    const existing = await this.prisma.shiftTemplate.findMany({
      where: { orgId, isActive: true },
      select: { name: true },
    })
    const existingNames = new Set(existing.map(e => e.name.toLowerCase()))
    const toCreate = DEFAULT_UAE_SHIFTS.filter(s => !existingNames.has(s.name.toLowerCase()))
    if (toCreate.length) {
      await this.prisma.shiftTemplate.createMany({
        data: toCreate.map(s => ({
          orgId,
          name: s.name,
          shiftType: s.shiftType,
          department: s.department,
          startTime: s.startTime,
          endTime: s.endTime,
          splitStartTime: s.splitStartTime || null,
          splitEndTime: s.splitEndTime || null,
          graceMinutes: s.graceMinutes,
          color: s.color,
        })),
      })
    }
    const all = await this.listShiftTemplates(orgId)
    return { created: toCreate.length, data: all.data }
  }

  async createShiftTemplate(orgId: string, body: any) {
    const name = String(body?.name || '').trim()
    if (!name) throw new BadRequestException('Shift name is required')
    const shiftType = String(body?.shiftType || 'MORNING').toUpperCase()
    if (!SHIFT_TYPES.includes(shiftType as any)) {
      throw new BadRequestException(`Invalid shiftType. Must be: ${SHIFT_TYPES.join(', ')}`)
    }
    const startTime = String(body?.startTime || '09:00').trim()
    const endTime = String(body?.endTime || '18:00').trim()
    if (!isValidHHmm(startTime) || !isValidHHmm(endTime)) {
      throw new BadRequestException('Shift start and end time must use HH:mm format (e.g. 09:00)')
    }
    const splitStartTime = body?.splitStartTime ? String(body.splitStartTime).trim() : null
    const splitEndTime = body?.splitEndTime ? String(body.splitEndTime).trim() : null
    if (shiftType === 'SPLIT' && (!isValidHHmm(splitStartTime) || !isValidHHmm(splitEndTime))) {
      throw new BadRequestException('Split shift requires valid splitStartTime and splitEndTime (HH:mm)')
    }
    const graceMinutes = Math.max(0, Math.min(120, Number(body?.graceMinutes ?? 15) || 0))
    const color = body?.color && /^#[0-9a-fA-F]{6}$/.test(String(body.color).trim())
      ? String(body.color).trim()
      : '#059669'

    return this.prisma.shiftTemplate.create({
      data: {
        orgId,
        name: name.slice(0, 80),
        shiftType,
        department: body?.department ? String(body.department).trim().slice(0, 80) : null,
        startTime,
        endTime,
        splitStartTime,
        splitEndTime,
        graceMinutes,
        color,
      },
    })
  }

  async deleteShiftTemplate(orgId: string, id: string) {
    const existing = await this.prisma.shiftTemplate.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Shift template not found')
    await this.prisma.shiftTemplate.delete({ where: { id } })
    return { deleted: true }
  }

  async getWeeklyRoster(orgId: string, weekStartParam?: string) {
    const weekStart = mondayOfWeek(weekStartParam)
    const weekDays = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i))
    const weekEnd = weekDays[6]

    // Zero-N+1: 4 parallel queries
    const [templates, members, profiles, assignments] = await Promise.all([
      this.prisma.shiftTemplate.findMany({
        where: { orgId, isActive: true },
        orderBy: [{ shiftType: 'asc' }, { startTime: 'asc' }],
      }),
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE' },
        include: { user: USER_MINI },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.employeeProfile.findMany({
        where: { orgId },
        select: { userId: true, designation: true, department: true, shiftStart: true, shiftEnd: true },
      }),
      this.prisma.shiftRosterAssignment.findMany({
        where: { orgId, date: { gte: weekStart, lte: weekEnd } },
        include: { shiftTemplate: true },
        orderBy: [{ date: 'asc' }],
      }),
    ])

    const profileMap = new Map(profiles.map(p => [p.userId, p]))
    const employees = members.map(m => {
      const p = profileMap.get(m.userId)
      return {
        userId: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`.trim(),
        email: m.user.email,
        role: m.role,
        designation: p?.designation || m.role,
        department: p?.department || null,
        defaultShift: `${p?.shiftStart || '09:00'}–${p?.shiftEnd || '18:00'}`,
      }
    })

    return { weekStart, weekEnd, weekDays, templates, employees, assignments }
  }

  async assignRosterBulk(orgId: string, createdById: string, body: any) {
    const userIds: string[] = Array.isArray(body?.userIds)
      ? body.userIds.map(String)
      : body?.userId
        ? [String(body.userId)]
        : []
    const dates: string[] = Array.isArray(body?.dates)
      ? body.dates.map(String)
      : body?.date
        ? [String(body.date)]
        : []
    const shiftTemplateId = String(body?.shiftTemplateId || '')

    if (!userIds.length) throw new BadRequestException('Select at least one employee')
    if (!dates.length || dates.length > 31) throw new BadRequestException('Select between 1 and 31 roster dates')
    for (const d of dates) {
      if (!isValidIsoDate(d)) throw new BadRequestException(`Invalid roster date: ${d}`)
    }
    if (!shiftTemplateId) throw new BadRequestException('Shift template is required')

    const [tpl, validMembers] = await Promise.all([
      this.prisma.shiftTemplate.findFirst({ where: { id: shiftTemplateId, orgId } }),
      this.prisma.membership.findMany({
        where: { orgId, userId: { in: userIds }, status: 'ACTIVE' },
        select: { userId: true },
      }),
    ])
    if (!tpl) throw new NotFoundException('Shift template not found')
    const validSet = new Set(validMembers.map(m => m.userId))
    const validUsers = userIds.filter(id => validSet.has(id))
    if (!validUsers.length) throw new NotFoundException('No active employees found for selection')

    const locationNote = body?.locationNote ? String(body.locationNote).trim().slice(0, 120) : null
    const notes = body?.notes ? String(body.notes).trim().slice(0, 300) : null

    const ops = []
    for (const uid of validUsers) {
      for (const date of dates) {
        ops.push(
          this.prisma.shiftRosterAssignment.upsert({
            where: { orgId_userId_date: { orgId, userId: uid, date } },
            create: { orgId, userId: uid, shiftTemplateId, date, locationNote, notes, createdById },
            update: { shiftTemplateId, locationNote, notes, createdById },
            include: { shiftTemplate: true },
          }),
        )
      }
    }

    const saved = await this.prisma.$transaction(ops)
    return { assigned: saved.length, data: saved }
  }

  async deleteRosterAssignment(orgId: string, id: string) {
    const existing = await this.prisma.shiftRosterAssignment.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Roster assignment not found')
    await this.prisma.shiftRosterAssignment.delete({ where: { id } })
    return { deleted: true }
  }
}
