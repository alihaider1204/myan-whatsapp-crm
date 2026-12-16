/**
 * Pure, deterministic UAE FTA VAT 201 Return & Accounting ERP Export utilities.
 * - Zero DB coupling; 100% unit-testable.
 * - Supports UAE FTA Quarterly VAT Return (Standard-Rated 5% by Emirate, Zero-Rated Exports 0%,
 *   Tax Credit Note adjustments, Recoverable Expense Input VAT, Net Output & Payable VAT).
 * - Supports clean TallyPrime, QuickBooks Online, and Zoho Books column mappings + CSV injection guard.
 */

export type ErpSystem = 'TALLY' | 'QUICKBOOKS' | 'ZOHO_BOOKS'
export type ErpDataset = 'invoices' | 'payments' | 'expenses' | 'payroll' | 'all'

export const UAE_EMIRATES = [
  'Dubai',
  'Abu Dhabi',
  'Sharjah',
  'Ajman',
  'Umm Al Quwain',
  'Ras Al Khaimah',
  'Fujairah',
] as const

export type UaeEmirate = (typeof UAE_EMIRATES)[number]

const EXPORT_COUNTRIES_RE = /\b(oman|muscat|sohar|salalah|pakistan|karachi|lahore|islamabad|saudi|riyadh|jeddah|dammam|qatar|doha|kuwait|bahrain|manama|export|overseas|outside uae|egypt|jordan|iraq|india|kenya|nigeria)\b/i
const NON_UAE_CURRENCIES = new Set(['OMR', 'PKR', 'SAR', 'QAR', 'KWD', 'BHD', 'USD', 'EUR', 'GBP', 'INR', 'EGP'])
const VAT_EXEMPT_EXPENSE_CATEGORIES = new Set(['SALIK_TOLLS'])

function r2(n: number): number {
  return Number((Number(n) || 0).toFixed(2))
}

export function resolveQuarterRange(yearInput?: number | string, quarterInput?: number | string) {
  const now = new Date()
  const rawYear = Number(yearInput)
  const year = Number.isInteger(rawYear) && rawYear >= 2018 && rawYear <= 2099 ? rawYear : now.getUTCFullYear()
  const rawQ = Number(quarterInput)
  const quarter = (rawQ >= 1 && rawQ <= 4 ? Math.trunc(rawQ) : Math.floor(now.getUTCMonth() / 3) + 1) as 1 | 2 | 3 | 4

  const startMonth = (quarter - 1) * 3 // 0-based
  const endMonth = startMonth + 2
  const fromDt = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0))
  // Day 0 of next month = last day of endMonth
  const toDt = new Date(Date.UTC(year, endMonth + 1, 0, 23, 59, 59, 999))

  const fromDate = fromDt.toISOString().slice(0, 10)
  const toDate = toDt.toISOString().slice(0, 10)
  const months = [0, 1, 2].map(offset => `${year}-${String(startMonth + offset + 1).padStart(2, '0')}`)

  return {
    year,
    quarter,
    label: `Q${quarter} ${year}`,
    fromDate,
    toDate,
    fromDt,
    toDt,
    months,
  }
}

export function detectEmirate(address?: string | null, fallbackAddress?: string | null): UaeEmirate {
  const text = `${address || ''} ${fallbackAddress || ''}`.toLowerCase()
  if (/abu\s*dhabi|al\s*ain|mussafah/.test(text)) return 'Abu Dhabi'
  if (/sharjah|sajaa|hamriyah/.test(text)) return 'Sharjah'
  if (/ajman/.test(text)) return 'Ajman'
  if (/umm\s*al\s*quwain|uaq/.test(text)) return 'Umm Al Quwain'
  if (/ras\s*al\s*khaimah|\brak\b/.test(text)) return 'Ras Al Khaimah'
  if (/fujairah/.test(text)) return 'Fujairah'
  return 'Dubai'
}

export interface VatInvoiceInput {
  id: string
  invoiceNumber: string
  type: string
  status: string
  currency: string
  issueDate: Date | string
  totalExclVat: number
  vatAmount: number
  total: number
  customerName?: string | null
  customerCompany?: string | null
  customerTrn?: string | null
  customerAddress?: string | null
  notes?: string | null
}

export interface VatCreditNoteInput {
  id: string
  creditNoteNumber: string
  invoiceId: string
  invoiceNumber?: string | null
  customerCompany?: string | null
  customerName?: string | null
  customerAddress?: string | null
  currency: string
  issueDate: Date | string
  subtotal: number
  vatRate: number
  vatAmount: number
  total: number
  reason: string
  status: string
}

export interface VatExpenseInput {
  id: string
  claimNumber: string
  category: string
  title: string
  amount: number
  currency: string
  expenseDate: string
  status: string
  employeeName?: string | null
}

export function classifySupplyType(inv: Pick<VatInvoiceInput, 'vatAmount' | 'totalExclVat' | 'currency' | 'customerAddress' | 'notes'>): 'STANDARD_RATED' | 'ZERO_RATED_EXPORT' {
  const vat = Number(inv.vatAmount) || 0
  if (vat > 0.009) return 'STANDARD_RATED'
  const cur = String(inv.currency || 'AED').toUpperCase()
  const hint = `${inv.customerAddress || ''} ${inv.notes || ''}`
  if (NON_UAE_CURRENCIES.has(cur) || EXPORT_COUNTRIES_RE.test(hint)) {
    return 'ZERO_RATED_EXPORT'
  }
  // 0% VAT invoice in UAE machinery trading is treated as Zero-Rated Export / Free-Zone Supply (Box 4)
  return 'ZERO_RATED_EXPORT'
}

export function computeExpenseRecoverableVat(expense: Pick<VatExpenseInput, 'amount' | 'category' | 'status'>): { netAmount: number; inputVat: number; recoverable: boolean } {
  const status = String(expense.status || '').toUpperCase()
  const gross = Math.max(0, Number(expense.amount) || 0)
  if (status !== 'APPROVED' && status !== 'REIMBURSED') {
    return { netAmount: 0, inputVat: 0, recoverable: false }
  }
  const cat = String(expense.category || '').toUpperCase()
  if (VAT_EXEMPT_EXPENSE_CATEGORIES.has(cat)) {
    return { netAmount: r2(gross), inputVat: 0, recoverable: false }
  }
  // UAE VAT-inclusive expense receipt: VAT = gross * (5 / 105)
  const inputVat = r2((gross * 5) / 105)
  const netAmount = r2(gross - inputVat)
  return { netAmount, inputVat, recoverable: true }
}

export function computeUaeVatReturn(params: {
  invoices: VatInvoiceInput[]
  creditNotes: VatCreditNoteInput[]
  expenses?: VatExpenseInput[]
  orgAddress?: string | null
  currency?: string
}) {
  const { invoices = [], creditNotes = [], expenses = [], orgAddress, currency = 'AED' } = params

  const emiratesMap: Record<UaeEmirate, { emirate: UaeEmirate; amount: number; vatAmount: number; adjustment: number; count: number }> = {
    Dubai: { emirate: 'Dubai', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    'Abu Dhabi': { emirate: 'Abu Dhabi', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    Sharjah: { emirate: 'Sharjah', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    Ajman: { emirate: 'Ajman', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    'Umm Al Quwain': { emirate: 'Umm Al Quwain', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    'Ras Al Khaimah': { emirate: 'Ras Al Khaimah', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
    Fujairah: { emirate: 'Fujairah', amount: 0, vatAmount: 0, adjustment: 0, count: 0 },
  }

  let standardRatedAmount = 0
  let standardRatedVat = 0
  let zeroRatedExportAmount = 0

  const standardInvoices: Array<VatInvoiceInput & { emirate: UaeEmirate; isoDate: string }> = []
  const zeroRatedInvoices: Array<VatInvoiceInput & { isoDate: string }> = []

  for (const inv of invoices) {
    if (!inv || inv.status === 'VOID' || inv.type !== 'TAX_INVOICE') continue
    const excl = Math.max(0, Number(inv.totalExclVat) || 0)
    const vat = Math.max(0, Number(inv.vatAmount) || 0)
    const dt = new Date(inv.issueDate)
    const isoDate = Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10)
    const supply = classifySupplyType(inv)

    if (supply === 'STANDARD_RATED') {
      const emirate = detectEmirate(inv.customerAddress, orgAddress)
      standardRatedAmount += excl
      standardRatedVat += vat
      emiratesMap[emirate].amount += excl
      emiratesMap[emirate].vatAmount += vat
      emiratesMap[emirate].count += 1
      standardInvoices.push({ ...inv, emirate, isoDate })
    } else {
      zeroRatedExportAmount += excl
      zeroRatedInvoices.push({ ...inv, isoDate })
    }
  }

  let creditNoteStandardSubtotal = 0
  let creditNoteStandardVat = 0
  let creditNoteZeroSubtotal = 0
  const issuedCreditNotes: Array<VatCreditNoteInput & { isoDate: string }> = []

  for (const cn of creditNotes) {
    if (!cn || cn.status !== 'ISSUED') continue
    const sub = Math.max(0, Number(cn.subtotal) || 0)
    const vat = Math.max(0, Number(cn.vatAmount) || 0)
    const dt = new Date(cn.issueDate)
    const isoDate = Number.isNaN(dt.getTime()) ? '' : dt.toISOString().slice(0, 10)
    if (vat > 0.009) {
      const emirate = detectEmirate(cn.customerAddress, orgAddress)
      creditNoteStandardSubtotal += sub
      creditNoteStandardVat += vat
      emiratesMap[emirate].adjustment -= sub
    } else {
      creditNoteZeroSubtotal += sub
    }
    issuedCreditNotes.push({ ...cn, isoDate })
  }

  let standardRatedExpensesNet = 0
  let recoverableInputVat = 0
  let approvedExpenseCount = 0

  for (const exp of expenses) {
    const calc = computeExpenseRecoverableVat(exp)
    if (calc.netAmount > 0 || calc.inputVat > 0) approvedExpenseCount++
    if (calc.recoverable) {
      standardRatedExpensesNet += calc.netAmount
      recoverableInputVat += calc.inputVat
    }
  }

  const emirateBreakdown = UAE_EMIRATES.map(e => ({
    emirate: e,
    amount: r2(emiratesMap[e].amount),
    vatAmount: r2(emiratesMap[e].vatAmount),
    adjustment: r2(emiratesMap[e].adjustment),
    count: emiratesMap[e].count,
  }))

  const netStandardRatedAmount = r2(standardRatedAmount - creditNoteStandardSubtotal)
  const netZeroRatedAmount = r2(zeroRatedExportAmount - creditNoteZeroSubtotal)
  const netOutputVat = r2(standardRatedVat - creditNoteStandardVat)
  const totalSalesExclVat = r2(netStandardRatedAmount + netZeroRatedAmount)
  const netVatPayable = r2(netOutputVat - recoverableInputVat)

  return {
    currency,
    boxes: {
      box1StandardRatedAmount: r2(standardRatedAmount),
      box1StandardRatedVat: r2(standardRatedVat),
      box1CreditNoteAdjustment: r2(-creditNoteStandardSubtotal),
      box1CreditNoteVatAdjustment: r2(-creditNoteStandardVat),
      box4ZeroRatedExports: r2(zeroRatedExportAmount),
      box4ZeroRatedCreditAdjustment: r2(-creditNoteZeroSubtotal),
      box8TotalOutputAmount: totalSalesExclVat,
      box8NetOutputVat: netOutputVat,
      box9StandardRatedExpenses: r2(standardRatedExpensesNet),
      box9RecoverableInputVat: r2(recoverableInputVat),
      box14NetVatPayable: netVatPayable,
    },
    counts: {
      standardRatedInvoices: standardInvoices.length,
      zeroRatedExports: zeroRatedInvoices.length,
      issuedCreditNotes: issuedCreditNotes.length,
      approvedExpenses: approvedExpenseCount,
    },
    emirateBreakdown,
    registers: {
      standardInvoices,
      zeroRatedInvoices,
      issuedCreditNotes,
    },
  }
}

// ── Accounting ERP Export Mappers (TallyPrime / QuickBooks / Zoho Books) ─────

export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value)
  // Guard against spreadsheet CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function serializeRowsToCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')]
  for (const row of rows) {
    lines.push(headers.map(h => escapeCsvCell(row[h])).join(','))
  }
  // UTF-8 BOM for seamless Arabic / UAE Excel opening
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export interface AccountingExportSheet {
  name: string
  headers: string[]
  rows: Array<Record<string, string | number>>
}

function iso(d: Date | string | null | undefined): string {
  if (!d) return ''
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d).slice(0, 10) : dt.toISOString().slice(0, 10)
}

export function buildInvoicesErpSheet(erp: ErpSystem, invoices: Array<any>): AccountingExportSheet {
  if (erp === 'TALLY') {
    const headers = [
      'Voucher Date', 'Voucher Type', 'Voucher Number', 'Party Ledger Name', 'Customer TRN',
      'Sales Ledger', 'Taxable Value', 'VAT Ledger', 'VAT Amount', 'Invoice Total',
      'Currency', 'Status', 'Narration',
    ]
    const rows = invoices.map(inv => {
      const supply = classifySupplyType(inv)
      return {
        'Voucher Date': iso(inv.issueDate),
        'Voucher Type': inv.type === 'PROFORMA' ? 'Sales Order' : 'Sales',
        'Voucher Number': inv.invoiceNumber,
        'Party Ledger Name': inv.customerCompany || inv.customerName || 'Cash Customer',
        'Customer TRN': inv.customerTrn || '',
        'Sales Ledger': supply === 'STANDARD_RATED' ? 'UAE Sales @ 5%' : 'Export Sales @ 0%',
        'Taxable Value': r2(inv.totalExclVat),
        'VAT Ledger': supply === 'STANDARD_RATED' ? 'Output VAT 5%' : 'Zero-Rated Export',
        'VAT Amount': r2(inv.vatAmount),
        'Invoice Total': r2(inv.total),
        Currency: inv.currency || 'AED',
        Status: inv.status,
        Narration: `${inv.invoiceNumber}${inv.poNumber ? ` | PO ${inv.poNumber}` : ''}`,
      }
    })
    return { name: 'Tally Sales Vouchers', headers, rows }
  }

  if (erp === 'QUICKBOOKS') {
    const headers = [
      '*InvoiceNo', '*Customer', '*InvoiceDate', 'DueDate', 'CustomerTRN',
      'Currency', 'SubTotal', '*TaxCode', 'TaxAmount', 'Total', 'BalanceDue', 'Memo',
    ]
    const rows = invoices.map(inv => {
      const supply = classifySupplyType(inv)
      return {
        '*InvoiceNo': inv.invoiceNumber,
        '*Customer': inv.customerCompany || inv.customerName || 'Customer',
        '*InvoiceDate': iso(inv.issueDate),
        DueDate: iso(inv.dueDate || inv.issueDate),
        CustomerTRN: inv.customerTrn || '',
        Currency: inv.currency || 'AED',
        SubTotal: r2(inv.totalExclVat),
        '*TaxCode': supply === 'STANDARD_RATED' ? 'VAT 5%' : 'Zero-Rated Export 0%',
        TaxAmount: r2(inv.vatAmount),
        Total: r2(inv.total),
        BalanceDue: r2(inv.balanceDue),
        Memo: inv.poNumber ? `PO ${inv.poNumber}` : (inv.notes || ''),
      }
    })
    return { name: 'QuickBooks Invoices', headers, rows }
  }

  // ZOHO_BOOKS
  const headers = [
    'Invoice Date', 'Invoice Number', 'Invoice Status', 'Customer Name', 'Customer TRN',
    'Place of Supply', 'Currency Code', 'SubTotal', 'Tax Name', 'Tax Percentage',
    'Tax Amount', 'Total', 'Balance', 'Reference Number',
  ]
  const rows = invoices.map(inv => {
    const supply = classifySupplyType(inv)
    return {
      'Invoice Date': iso(inv.issueDate),
      'Invoice Number': inv.invoiceNumber,
      'Invoice Status': inv.status,
      'Customer Name': inv.customerCompany || inv.customerName || 'Customer',
      'Customer TRN': inv.customerTrn || '',
      'Place of Supply': supply === 'STANDARD_RATED' ? detectEmirate(inv.customerAddress) : 'Outside UAE (Export)',
      'Currency Code': inv.currency || 'AED',
      SubTotal: r2(inv.totalExclVat),
      'Tax Name': supply === 'STANDARD_RATED' ? 'Standard Rate (5%)' : 'Zero Rate (0%)',
      'Tax Percentage': supply === 'STANDARD_RATED' ? 5 : 0,
      'Tax Amount': r2(inv.vatAmount),
      Total: r2(inv.total),
      Balance: r2(inv.balanceDue),
      'Reference Number': inv.poNumber || '',
    }
  })
  return { name: 'Zoho Books Invoices', headers, rows }
}

export function buildPaymentsErpSheet(erp: ErpSystem, payments: Array<any>): AccountingExportSheet {
  if (erp === 'TALLY') {
    const headers = [
      'Voucher Date', 'Voucher Type', 'Receipt Reference', 'Party Ledger Name',
      'Bank / Cash Ledger', 'Invoice Reference', 'Amount', 'Payment Mode', 'Cheque No', 'Currency', 'Narration',
    ]
    const rows = payments.map(p => ({
      'Voucher Date': iso(p.paidAt),
      'Voucher Type': 'Receipt',
      'Receipt Reference': p.reference || p.id.slice(0, 8).toUpperCase(),
      'Party Ledger Name': p.invoice?.customerCompany || p.invoice?.customerName || 'Customer',
      'Bank / Cash Ledger': p.method === 'CASH' ? 'Cash in Hand' : 'Bank Account',
      'Invoice Reference': p.invoice?.invoiceNumber || '',
      Amount: r2(p.amount),
      'Payment Mode': p.method,
      'Cheque No': p.chequeNumber || '',
      Currency: p.invoice?.currency || 'AED',
      Narration: p.notes || `Payment against ${p.invoice?.invoiceNumber || ''}`,
    }))
    return { name: 'Tally Receipts', headers, rows }
  }

  if (erp === 'QUICKBOOKS') {
    const headers = [
      'PaymentDate', 'Customer', 'InvoiceNo', 'PaymentMethod', 'ReferenceNo', 'Amount', 'Currency', 'Memo',
    ]
    const rows = payments.map(p => ({
      PaymentDate: iso(p.paidAt),
      Customer: p.invoice?.customerCompany || p.invoice?.customerName || 'Customer',
      InvoiceNo: p.invoice?.invoiceNumber || '',
      PaymentMethod: p.method,
      ReferenceNo: p.reference || p.chequeNumber || '',
      Amount: r2(p.amount),
      Currency: p.invoice?.currency || 'AED',
      Memo: p.notes || '',
    }))
    return { name: 'QuickBooks Payments', headers, rows }
  }

  const headers = [
    'Date', 'Customer Name', 'Invoice Number', 'Payment Mode', 'Reference Number',
    'Amount', 'Currency Code', 'Description',
  ]
  const rows = payments.map(p => ({
    Date: iso(p.paidAt),
    'Customer Name': p.invoice?.customerCompany || p.invoice?.customerName || 'Customer',
    'Invoice Number': p.invoice?.invoiceNumber || '',
    'Payment Mode': p.method,
    'Reference Number': p.reference || p.chequeNumber || '',
    Amount: r2(p.amount),
    'Currency Code': p.invoice?.currency || 'AED',
    Description: p.notes || '',
  }))
  return { name: 'Zoho Books Payments', headers, rows }
}

export function buildExpensesErpSheet(erp: ErpSystem, expenses: Array<any>): AccountingExportSheet {
  if (erp === 'TALLY') {
    const headers = [
      'Voucher Date', 'Voucher Type', 'Claim Number', 'Expense Ledger', 'Employee / Payee',
      'Net Expense', 'Input VAT (5%)', 'Gross Amount', 'Currency', 'Status', 'Narration',
    ]
    const rows = expenses.map(e => {
      const calc = computeExpenseRecoverableVat(e)
      return {
        'Voucher Date': e.expenseDate || iso(e.createdAt),
        'Voucher Type': 'Payment',
        'Claim Number': e.claimNumber,
        'Expense Ledger': `Staff Expense — ${String(e.category || 'OTHER').replace(/_/g, ' ')}`,
        'Employee / Payee': e.employeeName || 'Employee',
        'Net Expense': calc.netAmount || r2(e.amount),
        'Input VAT (5%)': calc.inputVat,
        'Gross Amount': r2(e.amount),
        Currency: e.currency || 'AED',
        Status: e.status,
        Narration: e.title || '',
      }
    })
    return { name: 'Tally Expenses', headers, rows }
  }

  if (erp === 'QUICKBOOKS') {
    const headers = [
      'ExpenseDate', 'RefNumber', 'Payee', 'Category', 'Description',
      'NetAmount', 'InputVAT', 'TotalAmount', 'Currency', 'Status',
    ]
    const rows = expenses.map(e => {
      const calc = computeExpenseRecoverableVat(e)
      return {
        ExpenseDate: e.expenseDate || iso(e.createdAt),
        RefNumber: e.claimNumber,
        Payee: e.employeeName || 'Employee',
        Category: String(e.category || 'OTHER').replace(/_/g, ' '),
        Description: e.title || '',
        NetAmount: calc.netAmount || r2(e.amount),
        InputVAT: calc.inputVat,
        TotalAmount: r2(e.amount),
        Currency: e.currency || 'AED',
        Status: e.status,
      }
    })
    return { name: 'QuickBooks Expenses', headers, rows }
  }

  const headers = [
    'Expense Date', 'Reference#', 'Expense Account', 'Paid Through', 'Employee',
    'Taxable Amount', 'Tax Amount', 'Total', 'Currency Code', 'Status', 'Description',
  ]
  const rows = expenses.map(e => {
    const calc = computeExpenseRecoverableVat(e)
    return {
      'Expense Date': e.expenseDate || iso(e.createdAt),
      'Reference#': e.claimNumber,
      'Expense Account': String(e.category || 'OTHER').replace(/_/g, ' '),
      'Paid Through': 'Employee Reimbursement',
      Employee: e.employeeName || 'Employee',
      'Taxable Amount': calc.netAmount || r2(e.amount),
      'Tax Amount': calc.inputVat,
      Total: r2(e.amount),
      'Currency Code': e.currency || 'AED',
      Status: e.status,
      Description: e.title || '',
    }
  })
  return { name: 'Zoho Books Expenses', headers, rows }
}

export function buildPayrollErpSheet(erp: ErpSystem, payrollRows: Array<any>): AccountingExportSheet {
  if (erp === 'TALLY') {
    const headers = [
      'Payroll Month', 'Voucher Type', 'Employee Code', 'Employee Name', 'Designation',
      'Basic Salary (Dr)', 'Allowances (Dr)', 'Expense Reimb. (Dr)', 'Deductions & Loans (Cr)',
      'Net Salary Payable (Cr)', 'Currency', 'Narration',
    ]
    const rows = payrollRows.map(p => ({
      'Payroll Month': p.month,
      'Voucher Type': 'Journal',
      'Employee Code': p.employeeCode || '',
      'Employee Name': p.employeeName || 'Employee',
      Designation: p.designation || '',
      'Basic Salary (Dr)': r2(p.baseSalary),
      'Allowances (Dr)': r2((Number(p.housingAllowance) || 0) + (Number(p.transportAllowance) || 0) + (Number(p.otherAllowance) || 0)),
      'Expense Reimb. (Dr)': r2(p.expenseReimbursement),
      'Deductions & Loans (Cr)': r2((Number(p.totalDeductions) || 0) + (Number(p.loanDeduction) || 0)),
      'Net Salary Payable (Cr)': r2(p.netPayable),
      Currency: p.currency || 'AED',
      Narration: `UAE WPS Payroll ${p.month} — ${p.employeeName || ''}`,
    }))
    return { name: 'Tally Payroll Journal', headers, rows }
  }

  if (erp === 'QUICKBOOKS') {
    const headers = [
      'JournalDate', 'JournalNo', 'EmployeeCode', 'EmployeeName', 'BasicSalary',
      'Allowances', 'Reimbursements', 'Deductions', 'NetPayable', 'Currency', 'Memo',
    ]
    const rows = payrollRows.map(p => ({
      JournalDate: `${p.month}-28`,
      JournalNo: `PAY-${p.month}-${p.employeeCode || 'EMP'}`,
      EmployeeCode: p.employeeCode || '',
      EmployeeName: p.employeeName || 'Employee',
      BasicSalary: r2(p.baseSalary),
      Allowances: r2((Number(p.housingAllowance) || 0) + (Number(p.transportAllowance) || 0) + (Number(p.otherAllowance) || 0)),
      Reimbursements: r2(p.expenseReimbursement),
      Deductions: r2((Number(p.totalDeductions) || 0) + (Number(p.loanDeduction) || 0)),
      NetPayable: r2(p.netPayable),
      Currency: p.currency || 'AED',
      Memo: `Monthly Payroll ${p.month}`,
    }))
    return { name: 'QuickBooks Payroll', headers, rows }
  }

  const headers = [
    'Journal Date', 'Reference Number', 'Employee Code', 'Employee Name', 'Basic Salary',
    'Housing + Transport + Other', 'Expense Reimbursement', 'Total Deductions', 'Net Payable', 'Currency Code', 'Notes',
  ]
  const rows = payrollRows.map(p => ({
    'Journal Date': `${p.month}-28`,
    'Reference Number': `PAY-${p.month}`,
    'Employee Code': p.employeeCode || '',
    'Employee Name': p.employeeName || 'Employee',
    'Basic Salary': r2(p.baseSalary),
    'Housing + Transport + Other': r2((Number(p.housingAllowance) || 0) + (Number(p.transportAllowance) || 0) + (Number(p.otherAllowance) || 0)),
    'Expense Reimbursement': r2(p.expenseReimbursement),
    'Total Deductions': r2((Number(p.totalDeductions) || 0) + (Number(p.loanDeduction) || 0)),
    'Net Payable': r2(p.netPayable),
    'Currency Code': p.currency || 'AED',
    Notes: `UAE WPS Monthly Payroll ${p.month}`,
  }))
  return { name: 'Zoho Books Payroll', headers, rows }
}
