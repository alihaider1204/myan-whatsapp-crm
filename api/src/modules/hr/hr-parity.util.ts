import { BadRequestException } from '@nestjs/common'
import { computeLateMinutes } from './hr.service'

export const HR_LETTER_TYPES = [
  'SALARY_CERTIFICATE',
  'NOC',
  'OFFER_LETTER',
  'EXPERIENCE_LETTER',
  'TERMINATION_LETTER',
] as const
export type HrLetterType = (typeof HR_LETTER_TYPES)[number]

export const NOC_PURPOSES = [
  'DRIVING_LICENSE',
  'FAMILY_VISA',
  'TRAVEL',
  'BANK_ACCOUNT',
  'TENANCY',
  'PART_TIME',
  'OTHER',
] as const
export type NocPurpose = (typeof NOC_PURPOSES)[number]

export const COMPLIANCE_CATEGORIES = [
  'TRADE_LICENSE',
  'EJARI_TENANCY',
  'ESTABLISHMENT_CARD',
  'CHAMBER_OF_COMMERCE',
  'CIVIL_DEFENSE',
  'FLEET_MULKIYA',
  'FLEET_INSURANCE',
  'MOHRE_QUOTA',
  'OTHER',
] as const
export type ComplianceCategory = (typeof COMPLIANCE_CATEGORIES)[number]

export const COMPLIANCE_STATUSES = [
  'ACTIVE',
  'RENEWAL_IN_PROGRESS',
  'EXPIRED',
  'ARCHIVED',
] as const

export const SHIFT_TYPES = ['MORNING', 'EVENING', 'SPLIT', 'ON_CALL'] as const
export type ShiftType = (typeof SHIFT_TYPES)[number]

export const DEFAULT_UAE_SHIFTS: Array<{
  name: string
  shiftType: ShiftType
  department: string
  startTime: string
  endTime: string
  splitStartTime?: string
  splitEndTime?: string
  graceMinutes: number
  color: string
}> = [
  {
    name: 'Showroom Morning',
    shiftType: 'MORNING',
    department: 'Sales & Showroom',
    startTime: '09:00',
    endTime: '18:00',
    graceMinutes: 15,
    color: '#059669',
  },
  {
    name: 'Warehouse Operations',
    shiftType: 'MORNING',
    department: 'Warehouse & Logistics',
    startTime: '08:00',
    endTime: '17:00',
    graceMinutes: 15,
    color: '#2563EB',
  },
  {
    name: 'Evening Support',
    shiftType: 'EVENING',
    department: 'Sales & Support',
    startTime: '14:00',
    endTime: '23:00',
    graceMinutes: 15,
    color: '#7C3AED',
  },
  {
    name: 'Split Showroom',
    shiftType: 'SPLIT',
    department: 'Showroom',
    startTime: '09:00',
    endTime: '13:00',
    splitStartTime: '16:00',
    splitEndTime: '20:00',
    graceMinutes: 15,
    color: '#D97706',
  },
  {
    name: 'REMACH Field On-Call',
    shiftType: 'ON_CALL',
    department: 'REMACH Service',
    startTime: '08:00',
    endTime: '20:00',
    graceMinutes: 30,
    color: '#DC2626',
  },
]

export const UAE_BANK_PRESETS = [
  'Emirates NBD Bank',
  'Abu Dhabi Commercial Bank (ADCB)',
  'First Abu Dhabi Bank (FAB)',
  'Wio Bank PJSC',
  'Dubai Islamic Bank (DIB)',
  'Mashreq Bank',
  'Roads & Transport Authority (RTA Dubai)',
  'GDRFA Dubai (Amer / Residency)',
  'Embassy / Consulate General',
  'To Whom It May Concern',
] as const

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100
}

export function isValidIsoDate(d: string | null | undefined): boolean {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const parsed = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d
}

export function isValidHHmm(t: string | null | undefined): boolean {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return false
  const [h, m] = t.split(':').map(Number)
  return h >= 0 && h <= 23 && m >= 0 && m <= 59
}

/**
 * UAE Federal Decree-Law No. 33 of 2021 (Article 29) — Annual Leave Accrual:
 * - Service < 6 months: 0 days entitled during probation/initial period
 * - Service 6 to < 12 months: 2.0 days per completed month of service
 * - Service >= 12 months: 30 calendar days per year (2.5 days/month accrued monthly)
 * Includes Carry-Forward from prior year, subtracts Approved Annual Leaves & Encashed days,
 * and computes Encashment AED value on Basic Salary (Art. 29(9)).
 */
export function computeUaeAnnualLeaveAccrual(input: {
  joiningDate?: Date | string | null
  annualLeaveQuota?: number
  carryForwardDays?: number
  takenDays?: number
  encashedDays?: number
  baseSalary?: number
  asOfDate?: Date
}) {
  const now = input.asOfDate instanceof Date && !Number.isNaN(input.asOfDate.getTime())
    ? input.asOfDate
    : new Date()
  const annualQuota = Math.max(0, Math.min(60, Number(input.annualLeaveQuota ?? 30) || 30))
  const carryForward = Math.max(0, round2(Number(input.carryForwardDays ?? 0)))
  const taken = Math.max(0, round2(Number(input.takenDays ?? 0)))
  const encashed = Math.max(0, round2(Number(input.encashedDays ?? 0)))
  const baseSalary = Math.max(0, Number(input.baseSalary ?? 0))

  let serviceMonths = 12
  let monthsInCurrentYear = now.getUTCMonth() + 1

  if (input.joiningDate) {
    const jd = input.joiningDate instanceof Date ? input.joiningDate : new Date(input.joiningDate)
    if (!Number.isNaN(jd.getTime())) {
      const diffMs = Math.max(0, now.getTime() - jd.getTime())
      serviceMonths = round2(diffMs / (30.4375 * 86_400_000))
      if (jd.getUTCFullYear() === now.getUTCFullYear()) {
        monthsInCurrentYear = Math.max(0, now.getUTCMonth() - jd.getUTCMonth() + (now.getUTCDate() >= jd.getUTCDate() ? 1 : 0))
      } else if (jd.getTime() > now.getTime()) {
        serviceMonths = 0
        monthsInCurrentYear = 0
      }
    }
  }

  let monthlyRate = 0
  let accruedThisYear = 0
  let tier: 'PRE_6_MONTHS' | 'SIX_TO_TWELVE_MONTHS' | 'FULL_30_DAY_UAE' = 'FULL_30_DAY_UAE'

  if (serviceMonths < 6) {
    tier = 'PRE_6_MONTHS'
    monthlyRate = 0
    accruedThisYear = 0
  } else if (serviceMonths < 12) {
    tier = 'SIX_TO_TWELVE_MONTHS'
    monthlyRate = 2
    accruedThisYear = round2(Math.min(annualQuota, Math.floor(serviceMonths) * 2))
  } else {
    tier = 'FULL_30_DAY_UAE'
    monthlyRate = round2(annualQuota / 12)
    accruedThisYear = round2(Math.min(annualQuota, monthsInCurrentYear * monthlyRate))
  }

  const totalEntitled = round2(accruedThisYear + carryForward)
  const availableDays = round2(Math.max(0, totalEntitled - taken - encashed))
  const dailyBasicRate = round2(baseSalary / 30)
  const encashmentValue = round2(availableDays * dailyBasicRate)

  return {
    tier,
    serviceMonths,
    annualQuota,
    monthlyRate,
    monthsInCurrentYear,
    accruedThisYear,
    carryForward,
    taken,
    encashed,
    totalEntitled,
    availableDays,
    dailyBasicRate,
    encashmentValue,
  }
}

/**
 * Computes UAE Annual / Biennial Air Ticket eligibility & pro-rata accrued liability.
 */
export function computeAirTicketEligibility(input: {
  eligible?: boolean
  frequencyMonths?: number
  allowance?: number
  joiningDate?: Date | string | null
  lastIssuedAt?: Date | string | null
  asOfDate?: Date
}) {
  const now = input.asOfDate instanceof Date && !Number.isNaN(input.asOfDate.getTime())
    ? input.asOfDate
    : new Date()
  const eligible = input.eligible !== false
  const frequencyMonths = Number(input.frequencyMonths) === 24 ? 24 : 12
  const entitlementType: 'ANNUAL' | 'BIENNIAL' = frequencyMonths === 24 ? 'BIENNIAL' : 'ANNUAL'
  const allowance = Math.max(0, round2(Number(input.allowance ?? 1500)))

  if (!eligible) {
    return {
      eligible: false,
      entitlementType,
      frequencyMonths,
      allowance,
      status: 'NOT_ELIGIBLE' as const,
      isEligibleNow: false,
      nextEligibleDate: null as string | null,
      daysUntilEligible: null as number | null,
      accruedAllowance: 0,
      progressPct: 0,
    }
  }

  const anchorRaw = input.lastIssuedAt || input.joiningDate
  const anchor = anchorRaw ? (anchorRaw instanceof Date ? anchorRaw : new Date(anchorRaw)) : null

  if (!anchor || Number.isNaN(anchor.getTime())) {
    return {
      eligible: true,
      entitlementType,
      frequencyMonths,
      allowance,
      status: 'ELIGIBLE_NOW' as const,
      isEligibleNow: true,
      nextEligibleDate: now.toISOString().slice(0, 10),
      daysUntilEligible: 0,
      accruedAllowance: allowance,
      progressPct: 100,
    }
  }

  const next = new Date(anchor.getTime())
  next.setUTCMonth(next.getUTCMonth() + frequencyMonths)
  const totalCycleMs = Math.max(1, next.getTime() - anchor.getTime())
  const elapsedMs = Math.max(0, now.getTime() - anchor.getTime())
  const ratio = Math.min(1, elapsedMs / totalCycleMs)
  const daysUntil = Math.ceil((next.getTime() - now.getTime()) / 86_400_000)
  const isEligibleNow = daysUntil <= 0
  const status = isEligibleNow
    ? ('ELIGIBLE_NOW' as const)
    : daysUntil <= 60
      ? ('DUE_SOON' as const)
      : ('ACCRUING' as const)

  return {
    eligible: true,
    entitlementType,
    frequencyMonths,
    allowance,
    status,
    isEligibleNow,
    nextEligibleDate: next.toISOString().slice(0, 10),
    daysUntilEligible: Math.max(0, daysUntil),
    accruedAllowance: round2(allowance * ratio),
    progressPct: Math.round(ratio * 100),
  }
}

/**
 * Classifies Company PRO / Compliance Document expiry status.
 */
export function classifyComplianceExpiry(expiryDate: string, asOfDate = new Date()) {
  if (!isValidIsoDate(expiryDate)) {
    return { daysRemaining: 0, bucket: 'EXPIRED' as const, isExpired: true }
  }
  const todayUtc = Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate())
  const expUtc = new Date(`${expiryDate}T00:00:00Z`).getTime()
  const daysRemaining = Math.round((expUtc - todayUtc) / 86_400_000)

  if (daysRemaining < 0) return { daysRemaining, bucket: 'EXPIRED' as const, isExpired: true }
  if (daysRemaining <= 30) return { daysRemaining, bucket: 'CRITICAL_30' as const, isExpired: false }
  if (daysRemaining <= 60) return { daysRemaining, bucket: 'EXPIRING_60' as const, isExpired: false }
  if (daysRemaining <= 90) return { daysRemaining, bucket: 'EXPIRING_90' as const, isExpired: false }
  return { daysRemaining, bucket: 'VALID' as const, isExpired: false }
}

/**
 * Calculates attendance late minutes using an assigned ShiftTemplate (Morning, Evening, Split, On-Call).
 */
export function computeShiftLateMinutes(
  checkIn: Date,
  shift: {
    shiftType?: string | null
    startTime: string
    endTime?: string | null
    splitStartTime?: string | null
    graceMinutes?: number | null
  },
  timeZone?: string,
): number {
  const type = String(shift.shiftType || 'MORNING').toUpperCase()
  const grace = Math.max(0, Number(shift.graceMinutes ?? 15))

  // ON_CALL field service technicians dispatch flexibly without late penalty
  if (type === 'ON_CALL') return 0

  if (type === 'SPLIT' && shift.splitStartTime && isValidHHmm(shift.splitStartTime)) {
    const firstLegLate = computeLateMinutes(checkIn, shift.startTime, grace, timeZone)
    const secondLegLate = computeLateMinutes(checkIn, shift.splitStartTime, grace, timeZone)
    // If checking in near or after split start time (e.g. afternoon half), evaluate against split leg
    if (firstLegLate >= 180) return secondLegLate
    return firstLegLate
  }

  return computeLateMinutes(checkIn, shift.startTime, grace, timeZone)
}

/**
 * Strict attachment validation for Company PRO Compliance Vault (PDF / PNG / JPG / WebP only, <= 3.5MB).
 */
export function validateComplianceAttachment(dataUrl?: string | null, fileName?: string | null) {
  if (!dataUrl) return { fileDataUrl: null, fileName: null }
  const trimmed = String(dataUrl).trim()
  if (!/^data:(application\/pdf|image\/png|image\/jpeg|image\/webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new BadRequestException('Only PDF, PNG, JPG, or WebP document uploads are permitted')
  }
  if (trimmed.length > 4_800_000) {
    throw new BadRequestException('Document file exceeds 3.5 MB maximum upload size')
  }
  const safeName = String(fileName || 'compliance-document')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim()
    .slice(0, 120)
  return { fileDataUrl: trimmed, fileName: safeName || 'compliance-document' }
}

/**
 * Generates UAE HR Letter copy (EN + Arabic bilingual summary) for all 5 official letter types.
 */
export function buildHrLetterContent(input: {
  type: HrLetterType
  orgName: string
  recipientName: string
  addressedTo?: string | null
  nocPurpose?: string | null
  designation?: string | null
  department?: string | null
  monthlySalary: number
  basicSalary?: number
  currency: string
  joiningDate?: string | null
  lastWorkingDate?: string | null
  probationMonths?: number
  passportNumber?: string | null
  emiratesIdNumber?: string | null
  nationality?: string | null
  customBody?: string | null
}) {
  const cur = input.currency || 'AED'
  const fmtAmt = (n: number) => `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const role = input.designation || 'Employee'
  const dept = input.department ? ` in the ${input.department} department` : ''
  const joined = input.joiningDate || 'the date of commencement'
  const addressee = input.addressedTo?.trim() || 'To Whom It May Concern'
  const idParts = [
    input.nationality ? `Nationality: ${input.nationality}` : '',
    input.passportNumber ? `Passport No.: ${input.passportNumber}` : '',
    input.emiratesIdNumber ? `Emirates ID: ${input.emiratesIdNumber}` : '',
  ].filter(Boolean)
  const idLine = idParts.length ? ` (${idParts.join(' | ')})` : ''

  const nocPurposeMap: Record<string, { en: string; ar: string }> = {
    DRIVING_LICENSE: { en: 'applying for a UAE Driving License with the Roads & Transport Authority (RTA)', ar: 'استخراج رخصة قيادة في دولة الإمارات' },
    FAMILY_VISA: { en: 'sponsoring family members for UAE Residence Visa through GDRFA / ICP', ar: 'كفالة أفراد العائلة لإقامة دولة الإمارات' },
    TRAVEL: { en: 'international business / personal travel and embassy visa application', ar: 'السفر وطلب تأشيرة السفارة' },
    BANK_ACCOUNT: { en: 'opening a personal bank account / credit facility', ar: 'فتح حساب بنكي أو تسهيلات مصرفية' },
    TENANCY: { en: 'registering a residential tenancy contract (Ejari / Tawtheeq)', ar: 'تسجيل عقد إيجار سكني' },
    PART_TIME: { en: 'undertaking approved part-time engagement outside official working hours', ar: 'العمل الجزئي المصرح به' },
    OTHER: { en: 'official personal administrative requirements', ar: 'أغراض رسمية وشخصية' },
  }

  switch (input.type) {
    case 'SALARY_CERTIFICATE':
      return {
        titleEn: 'SALARY CERTIFICATE',
        titleAr: 'شهادة راتب',
        subjectEn: `Salary Certificate — ${input.recipientName}`,
        subjectAr: 'شهادة إثبات راتب للموظف',
        addressee,
        paragraphs: [
          `This is to certify that Mr./Ms. ${input.recipientName}${idLine} is a bonafide full-time employee of ${input.orgName}, currently serving as ${role}${dept}, having joined the company on ${joined}.`,
          `His/Her current total monthly remuneration is ${fmtAmt(input.monthlySalary)} (as detailed in the compensation schedule below), credited monthly via the UAE Wages Protection System (WPS).`,
          input.customBody?.trim() ||
            `This certificate is issued upon the employee's request for submission to ${addressee}, without any financial liability or guarantee on the part of ${input.orgName}.`,
        ],
        arabicSummary: `تشهد شركة ${input.orgName} بأن السيد/السيدة يعمل لديها بوظيفة ${role} براتب شهري إجمالي قدره ${fmtAmt(input.monthlySalary)}، وقد أصدرت هذه الشهادة بناءً على طلبه دون أدنى مسؤولية مالية على الشركة.`,
        showSalaryTable: true,
      }

    case 'NOC': {
      const purposeKey = String(input.nocPurpose || 'OTHER').toUpperCase()
      const purpose = nocPurposeMap[purposeKey] || nocPurposeMap.OTHER
      return {
        titleEn: 'NO OBJECTION CERTIFICATE (NOC)',
        titleAr: 'شهادة عدم ممانعة',
        subjectEn: `No Objection Certificate — ${input.recipientName}`,
        subjectAr: `شهادة عدم ممانعة لغرض ${purpose.ar}`,
        addressee,
        paragraphs: [
          `This is to confirm that Mr./Ms. ${input.recipientName}${idLine} is employed full-time with ${input.orgName} as ${role}${dept} since ${joined}, earning a monthly salary of ${fmtAmt(input.monthlySalary)}.`,
          `${input.orgName} has no objection to the above-named employee ${purpose.en}.`,
          input.customBody?.trim() ||
            `This No Objection Certificate is issued upon the employee's request and carries no financial obligation on the part of the company.`,
        ],
        arabicSummary: `تفيد شركة ${input.orgName} بعدم ممانعتها للموظف المذكور أعلاه لغرض ${purpose.ar}، وقد أصدرت هذه الشهادة بناءً على طلبه دون أي التزام مالي على الشركة.`,
        showSalaryTable: false,
      }
    }

    case 'OFFER_LETTER':
      return {
        titleEn: 'OFFER OF EMPLOYMENT',
        titleAr: 'عرض عمل رسمي',
        subjectEn: `Formal Offer of Employment — ${role}`,
        subjectAr: 'عرض عمل وتعيين وظيفي',
        addressee: `Mr./Ms. ${input.recipientName}`,
        paragraphs: [
          `We are pleased to offer you full-time employment with ${input.orgName} in the capacity of ${role}${dept}, subject to the terms of UAE Federal Decree-Law No. 33 of 2021 (UAE Labour Law) and standard MOHRE work permit approval.`,
          `Your commencement date is scheduled for ${joined}, subject to a probation period of ${Math.max(0, Math.min(6, Number(input.probationMonths ?? 6)))} month(s). You will be entitled to 30 calendar days of paid annual leave upon completing one year of service, UAE statutory medical insurance, and end-of-service gratuity in accordance with UAE law.`,
          input.customBody?.trim() ||
            `Please sign and return a copy of this offer letter within 5 business days to confirm your acceptance and initiate UAE residence visa / MOHRE onboarding.`,
        ],
        arabicSummary: `يسر شركة ${input.orgName} تقديم عرض عمل رسمي للتعيين براتب شهري إجمالي قدره ${fmtAmt(input.monthlySalary)} وفقاً لأحكام قانون العمل الإماراتي الاتحادي رقم 33 لسنة 2021.`,
        showSalaryTable: true,
      }

    case 'EXPERIENCE_LETTER':
      return {
        titleEn: 'EXPERIENCE & SERVICE CERTIFICATE',
        titleAr: 'شهادة خبرة وخدمة',
        subjectEn: `Certificate of Employment & Experience — ${input.recipientName}`,
        subjectAr: 'شهادة خبرة مهنية',
        addressee,
        paragraphs: [
          `This is to certify that Mr./Ms. ${input.recipientName}${idLine} was employed with ${input.orgName} from ${joined} until ${input.lastWorkingDate || 'present'}, holding the position of ${role}${dept}.`,
          input.customBody?.trim() ||
            `During his/her tenure with ${input.orgName}, he/she demonstrated strong professionalism, technical competence, and dedication to our clients and team objectives. We wish him/her every success in future endeavours.`,
        ],
        arabicSummary: `تشهد شركة ${input.orgName} بأن الموظف المذكور أعلاه قد عمل لديها خلال الفترة المحددة وأدى مهامه بكفاءة والتزام مهني، ونتمنى له دوام التوفيق والنجاح.`,
        showSalaryTable: false,
      }

    case 'TERMINATION_LETTER':
    default:
      return {
        titleEn: 'NOTICE OF EMPLOYMENT TERMINATION',
        titleAr: 'إشعار إنهاء خدمة',
        subjectEn: `Formal Notice of Termination — ${input.recipientName}`,
        subjectAr: 'إشعار رسمي بإنهاء عقد العمل',
        addressee: `Mr./Ms. ${input.recipientName}`,
        paragraphs: [
          `This letter serves as formal written notice that your employment as ${role}${dept} with ${input.orgName} will conclude on ${input.lastWorkingDate || new Date().toISOString().slice(0, 10)}, in accordance with the notice provisions of your employment contract and UAE Federal Decree-Law No. 33 of 2021.`,
          input.customBody?.trim() ||
            `Kindly complete company asset handover (IT equipment, vehicle, SIM, keys, and tools) with HR prior to your last working date. Your End-of-Service Final Settlement (pro-rated salary, accrued annual leave encashment, and UAE statutory gratuity) will be settled upon clearance completion and MOHRE visa cancellation.`,
        ],
        arabicSummary: `يرجى العلم بأنه تقرر إنهاء خدمة الموظف المذكور أعلاه اعتباراً من تاريخ آخر يوم عمل الموضح، وسيتم صرف كافة المستحقات النهائية ومكافأة نهاية الخدمة فور إتمام إخلاء الطرف وفقاً لقانون العمل الإماراتي.`,
        showSalaryTable: false,
      }
  }
}
