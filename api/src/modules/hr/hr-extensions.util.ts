/**
 * Pure, deterministic Enterprise UAE HR calculators (Bayzat / ZenHR / Yomly parity):
 * - UAE Labor Law Art. 19 Overtime (1.25x Normal / 1.50x Night, Rest Day, or Public Holiday)
 * - UAE Labor Law Federal Decree-Law No. 33 of 2021 End-of-Service Final Settlement (EOSB)
 * - UAE / Oman / Pakistan Official Public Holiday Presets
 * - Company Asset Tag normalization
 */
import { computeUaeGratuity } from './hr.service'

export const ASSET_CATEGORIES = [
  'VEHICLE',
  'LAPTOP',
  'PHONE_SIM',
  'FUEL_CARD',
  'TOOL_KIT',
  'ACCESS_CARD',
  'OTHER',
] as const

export const ASSET_STATUSES = ['AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'RETIRED'] as const
export const HOLIDAY_COUNTRIES = ['UAE', 'OMAN', 'PAKISTAN', 'OTHER'] as const
export const OVERTIME_RATE_TYPES = ['NORMAL_125', 'NIGHT_OR_HOLIDAY_150'] as const

function r2(n: number): number {
  return Number((Number(n) || 0).toFixed(2))
}

export function normalizeAssetTag(category: string, rawTag?: string | null): string {
  const cleaned = String(rawTag || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24)
  if (cleaned.length >= 2) return cleaned
  const prefix = String(category || 'AST').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'AST'
  return `AST-${prefix}-${Date.now().toString().slice(-4)}`
}

/**
 * UAE Labor Law Art. 19 Overtime Calculation:
 * - Hourly Basic Rate = Basic Monthly Salary / 30 / 8
 * - Normal Overtime = 1.25x Hourly Basic
 * - Night (10 PM–4 AM), Rest Day, or Public Holiday = 1.50x Hourly Basic
 */
export function computeOvertimePay(params: {
  baseSalary: number
  hours: number
  rateType?: string | null
  isPublicHoliday?: boolean
}) {
  const baseSalary = Math.max(0, Number(params.baseSalary) || 0)
  const hours = r2(Math.max(0, Math.min(24, Number(params.hours) || 0)))
  const rawType = String(params.rateType || 'NORMAL_125').toUpperCase()
  const is150 = Boolean(params.isPublicHoliday) || rawType === 'NIGHT_OR_HOLIDAY_150'
  const rateType: 'NORMAL_125' | 'NIGHT_OR_HOLIDAY_150' = is150 ? 'NIGHT_OR_HOLIDAY_150' : 'NORMAL_125'
  const multiplier = is150 ? 1.5 : 1.25
  const hourlyBaseRate = r2(baseSalary / 30 / 8)
  const amount = r2((baseSalary / 30 / 8) * hours * multiplier)
  return {
    hours,
    rateType,
    multiplier,
    hourlyBaseRate,
    amount,
  }
}

export interface EosbSettlementInput {
  baseSalary: number
  housingAllowance?: number
  transportAllowance?: number
  otherAllowance?: number
  joiningDate?: Date | string | null
  lastWorkingDate: Date | string
  workedDaysInLastMonth: number
  unusedAnnualLeaveDays: number
  outstandingAdvances: number
  otherAdditions?: number
  otherDeductions?: number
  unreturnedAssetsCount?: number
}

/**
 * 1-Click UAE End-of-Service Final Settlement (EOSB) Calculator:
 *  + Last-Month Pro-Rated Salary (Gross / 30 * workedDays)
 *  + Unused Annual Leave Encashment (Gross / 30 * unusedLeaveDays)
 *  + UAE Statutory Gratuity on Basic Salary ONLY (21d/yr first 5y, 30d/yr after, max 24m Basic)
 *  + Other Additions (e.g., repatriation ticket / approved expenses)
 *  - Outstanding Salary Advances / Loans
 *  - Other Deductions
 */
export function computeEndOfServiceSettlement(input: EosbSettlementInput) {
  const baseSalary = r2(Math.max(0, Number(input.baseSalary) || 0))
  const housing = r2(Math.max(0, Number(input.housingAllowance) || 0))
  const transport = r2(Math.max(0, Number(input.transportAllowance) || 0))
  const otherAllow = r2(Math.max(0, Number(input.otherAllowance) || 0))
  const grossSalary = r2(baseSalary + housing + transport + otherAllow)

  const workedDays = Math.max(0, Math.min(31, Number(input.workedDaysInLastMonth) || 0))
  const unusedLeaveDays = Math.max(0, Math.min(180, Number(input.unusedAnnualLeaveDays) || 0))
  const outstandingAdvances = r2(Math.max(0, Number(input.outstandingAdvances) || 0))
  const otherAdditions = r2(Math.max(0, Number(input.otherAdditions) || 0))
  const otherDeductions = r2(Math.max(0, Number(input.otherDeductions) || 0))

  const dailyGross = grossSalary / 30
  const proratedSalary = r2(dailyGross * workedDays)
  const leaveEncashment = r2(dailyGross * unusedLeaveDays)

  const lwd = new Date(input.lastWorkingDate)
  const asOf = Number.isNaN(lwd.getTime()) ? new Date() : lwd
  const joinDt = input.joiningDate ? new Date(input.joiningDate) : null
  const gratuity = computeUaeGratuity(baseSalary, joinDt && !Number.isNaN(joinDt.getTime()) ? joinDt : null, asOf)

  const totalEarnings = r2(proratedSalary + leaveEncashment + gratuity.gratuityAmount + otherAdditions)
  const totalDeductions = r2(outstandingAdvances + otherDeductions)
  const netFinalSettlement = r2(totalEarnings - totalDeductions)
  const unreturnedAssetsCount = Math.max(0, Math.round(Number(input.unreturnedAssetsCount) || 0))

  return {
    baseSalary,
    grossSalary,
    workedDaysInLastMonth: workedDays,
    unusedAnnualLeaveDays: unusedLeaveDays,
    proratedSalary,
    leaveEncashment,
    gratuity,
    otherAdditions,
    outstandingAdvances,
    otherDeductions,
    totalEarnings,
    totalDeductions,
    netFinalSettlement,
    unreturnedAssetsCount,
    clearanceBlocked: unreturnedAssetsCount > 0,
  }
}

/**
 * Curated UAE / Oman / Pakistan annual public holiday presets (1-click calendar loader).
 * Islamic Hijri holidays use standard calendar dates for the given year (editable after loading).
 */
export function getPresetHolidays(countryInput: string, yearInput?: number) {
  const country = String(countryInput || 'UAE').toUpperCase()
  const year = Number.isInteger(Number(yearInput)) && Number(yearInput) >= 2020 && Number(yearInput) <= 2099
    ? Number(yearInput)
    : new Date().getUTCFullYear()

  if (country === 'OMAN') {
    return [
      { name: 'Accession Day (Oman)', date: `${year}-01-11`, country: 'OMAN' },
      { name: 'Isra & Miraj', date: `${year}-01-27`, country: 'OMAN' },
      { name: 'Eid Al Fitr (Day 1)', date: `${year}-03-20`, country: 'OMAN' },
      { name: 'Eid Al Fitr (Day 2)', date: `${year}-03-21`, country: 'OMAN' },
      { name: 'Eid Al Adha (Day 1)', date: `${year}-05-27`, country: 'OMAN' },
      { name: 'Eid Al Adha (Day 2)', date: `${year}-05-28`, country: 'OMAN' },
      { name: 'Islamic New Year', date: `${year}-06-16`, country: 'OMAN' },
      { name: "Prophet's Birthday (Mawlid)", date: `${year}-08-25`, country: 'OMAN' },
      { name: 'Oman National Day (Day 1)', date: `${year}-11-18`, country: 'OMAN' },
      { name: 'Oman National Day (Day 2)', date: `${year}-11-19`, country: 'OMAN' },
    ]
  }

  if (country === 'PAKISTAN') {
    return [
      { name: 'Kashmir Solidarity Day', date: `${year}-02-05`, country: 'PAKISTAN' },
      { name: 'Pakistan Day', date: `${year}-03-23`, country: 'PAKISTAN' },
      { name: 'Eid ul-Fitr (Day 1)', date: `${year}-03-20`, country: 'PAKISTAN' },
      { name: 'Eid ul-Fitr (Day 2)', date: `${year}-03-21`, country: 'PAKISTAN' },
      { name: 'Labour Day', date: `${year}-05-01`, country: 'PAKISTAN' },
      { name: 'Eid ul-Adha (Day 1)', date: `${year}-05-27`, country: 'PAKISTAN' },
      { name: 'Eid ul-Adha (Day 2)', date: `${year}-05-28`, country: 'PAKISTAN' },
      { name: 'Ashura (9th & 10th Muharram)', date: `${year}-06-25`, country: 'PAKISTAN' },
      { name: 'Independence Day (Pakistan)', date: `${year}-08-14`, country: 'PAKISTAN' },
      { name: 'Iqbal Day', date: `${year}-11-09`, country: 'PAKISTAN' },
      { name: 'Quaid-e-Azam Day', date: `${year}-12-25`, country: 'PAKISTAN' },
    ]
  }

  // Default: UAE Official Public Holidays
  return [
    { name: "New Year's Day", date: `${year}-01-01`, country: 'UAE' },
    { name: 'Eid Al Fitr (Day 1)', date: `${year}-03-20`, country: 'UAE' },
    { name: 'Eid Al Fitr (Day 2)', date: `${year}-03-21`, country: 'UAE' },
    { name: 'Eid Al Fitr (Day 3)', date: `${year}-03-22`, country: 'UAE' },
    { name: 'Arafat Day', date: `${year}-05-26`, country: 'UAE' },
    { name: 'Eid Al Adha (Day 1)', date: `${year}-05-27`, country: 'UAE' },
    { name: 'Eid Al Adha (Day 2)', date: `${year}-05-28`, country: 'UAE' },
    { name: 'Eid Al Adha (Day 3)', date: `${year}-05-29`, country: 'UAE' },
    { name: 'Islamic New Year (Hijri)', date: `${year}-06-16`, country: 'UAE' },
    { name: "Prophet's Birthday (Mawlid)", date: `${year}-08-25`, country: 'UAE' },
    { name: 'UAE National Day (Eid Al Etihad Day 1)', date: `${year}-12-02`, country: 'UAE' },
    { name: 'UAE National Day (Eid Al Etihad Day 2)', date: `${year}-12-03`, country: 'UAE' },
  ]
}
