/**
 * Pure, deterministic financial ledger helpers for:
 * - Accounts Receivable (AR) Aging Buckets (0-30, 31-60, 61-90, 90+ days)
 * - Customer Statement of Account (SOA) Opening Balance, Running Balance & Closing Balance
 * - UAE FTA Tax Credit Note Totals
 * - Customer Credit Limit Enforcement with CEO Override
 * - Post-Dated Cheque (PDC) Maturity Urgency Classification
 */

export interface AgingInvoiceInput {
  status: string
  balanceDue: number
  issueDate: Date | string
  dueDate?: Date | string | null
}

export interface AgingBuckets {
  days0to30: number
  days31to60: number
  days61to90: number
  days90plus: number
  totalOutstanding: number
}

export function computeAgingBuckets(invoices: AgingInvoiceInput[], asOf = new Date()): AgingBuckets {
  const refMs = asOf instanceof Date && !Number.isNaN(asOf.getTime()) ? asOf.getTime() : Date.now()
  let days0to30 = 0
  let days31to60 = 0
  let days61to90 = 0
  let days90plus = 0

  for (const inv of invoices || []) {
    if (!inv || inv.status === 'VOID') continue
    const bal = Number(inv.balanceDue) || 0
    if (bal <= 0.009) continue
    const anchorRaw = inv.dueDate || inv.issueDate
    const anchorMs = new Date(anchorRaw).getTime()
    const ageDays = Number.isFinite(anchorMs) ? Math.max(0, Math.floor((refMs - anchorMs) / 86_400_000)) : 0
    if (ageDays <= 30) days0to30 += bal
    else if (ageDays <= 60) days31to60 += bal
    else if (ageDays <= 90) days61to90 += bal
    else days90plus += bal
  }

  const r0 = Number(days0to30.toFixed(2))
  const r31 = Number(days31to60.toFixed(2))
  const r61 = Number(days61to90.toFixed(2))
  const r90 = Number(days90plus.toFixed(2))
  return {
    days0to30: r0,
    days31to60: r31,
    days61to90: r61,
    days90plus: r90,
    totalOutstanding: Number((r0 + r31 + r61 + r90).toFixed(2)),
  }
}

export interface StatementLedgerEntry {
  date: Date | string
  reference: string
  type: 'INVOICE' | 'PAYMENT' | 'CREDIT_NOTE'
  description: string
  debit: number
  credit: number
}

export interface StatementLedgerRow extends StatementLedgerEntry {
  isoDate: string
  runningBalance: number
}

export function buildCustomerStatement(
  rawEntries: StatementLedgerEntry[],
  fromDate?: Date | string | null,
  toDate?: Date | string | null,
) {
  const fromMs = fromDate && !Number.isNaN(new Date(fromDate).getTime()) ? new Date(fromDate).getTime() : null
  const toMs = toDate && !Number.isNaN(new Date(toDate).getTime()) ? new Date(toDate).getTime() : null

  const normalized = (rawEntries || [])
    .map(e => {
      const dt = new Date(e.date)
      const ms = dt.getTime()
      return {
        ...e,
        ms: Number.isFinite(ms) ? ms : 0,
        isoDate: Number.isFinite(ms) ? dt.toISOString().slice(0, 10) : '',
        debit: Number(Math.max(0, Number(e.debit) || 0).toFixed(2)),
        credit: Number(Math.max(0, Number(e.credit) || 0).toFixed(2)),
      }
    })
    .sort((a, b) => a.ms - b.ms || (a.type === 'INVOICE' ? -1 : 1))

  let openingBalance = 0
  let totalDebits = 0
  let totalCredits = 0
  const rows: StatementLedgerRow[] = []

  for (const e of normalized) {
    if (toMs !== null && e.ms > toMs) continue
    if (fromMs !== null && e.ms < fromMs) {
      openingBalance = Number((openingBalance + e.debit - e.credit).toFixed(2))
      continue
    }
    totalDebits = Number((totalDebits + e.debit).toFixed(2))
    totalCredits = Number((totalCredits + e.credit).toFixed(2))
    rows.push({
      date: e.date,
      isoDate: e.isoDate,
      reference: e.reference,
      type: e.type,
      description: e.description,
      debit: e.debit,
      credit: e.credit,
      runningBalance: 0,
    })
  }

  let running = openingBalance
  for (const row of rows) {
    running = Number((running + row.debit - row.credit).toFixed(2))
    row.runningBalance = running
  }

  return {
    openingBalance: Number(openingBalance.toFixed(2)),
    totalDebits,
    totalCredits,
    closingBalance: Number(running.toFixed(2)),
    rows,
  }
}

export function computeCreditNoteTotals(subtotalInput: number, vatRateInput = 5) {
  const subtotal = Number(Math.max(0, Number(subtotalInput) || 0).toFixed(2))
  const vatRate = Number(Math.min(100, Math.max(0, Number(vatRateInput) || 0)).toFixed(2))
  const vatAmount = Number(((subtotal * vatRate) / 100).toFixed(2))
  const total = Number((subtotal + vatAmount).toFixed(2))
  return { subtotal, vatRate, vatAmount, total }
}

export function evaluateCreditLimit(
  creditLimitInput: number,
  currentOutstandingInput: number,
  newInvoiceTotalInput: number,
  isOwner = false,
  overrideRequested = false,
) {
  const creditLimit = Number(Math.max(0, Number(creditLimitInput) || 0).toFixed(2))
  const currentOutstanding = Number(Math.max(0, Number(currentOutstandingInput) || 0).toFixed(2))
  const newInvoiceTotal = Number(Math.max(0, Number(newInvoiceTotalInput) || 0).toFixed(2))
  const projectedBalance = Number((currentOutstanding + newInvoiceTotal).toFixed(2))

  if (creditLimit <= 0) {
    return { allowed: true, creditLimit: 0, projectedBalance, excessAmount: 0, requiresCeoOverride: false }
  }
  const excessAmount = Number(Math.max(0, projectedBalance - creditLimit).toFixed(2))
  if (excessAmount <= 0.01) {
    return { allowed: true, creditLimit, projectedBalance, excessAmount: 0, requiresCeoOverride: false }
  }
  const allowed = Boolean(isOwner && overrideRequested)
  return {
    allowed,
    creditLimit,
    projectedBalance,
    excessAmount,
    requiresCeoOverride: !allowed,
  }
}

export function classifyPdcUrgency(
  maturityDate: Date | string,
  status: string,
  now = new Date(),
): 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' | 'SETTLED' {
  const st = String(status || '').toUpperCase()
  if (['CLEARED', 'CANCELLED'].includes(st)) return 'SETTLED'
  if (st === 'BOUNCED') return 'OVERDUE'
  const matMs = new Date(maturityDate).getTime()
  const nowMs = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : Date.now()
  if (!Number.isFinite(matMs)) return 'UPCOMING'
  const daysUntil = Math.ceil((matMs - nowMs) / 86_400_000)
  if (daysUntil < 0) return 'OVERDUE'
  if (daysUntil <= 3) return 'DUE_SOON'
  return 'UPCOMING'
}
