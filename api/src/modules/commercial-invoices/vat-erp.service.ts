import { Injectable, BadRequestException } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import * as ExcelJS from 'exceljs'
import { PrismaService } from '../../prisma/prisma.service'
import { registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'
import {
  AccountingExportSheet,
  ErpDataset,
  ErpSystem,
  buildExpensesErpSheet,
  buildInvoicesErpSheet,
  buildPaymentsErpSheet,
  buildPayrollErpSheet,
  computeUaeVatReturn,
  resolveQuarterRange,
  serializeRowsToCsv,
} from './vat-erp.util'

const VALID_ERPS: ErpSystem[] = ['TALLY', 'QUICKBOOKS', 'ZOHO_BOOKS']
const VALID_DATASETS: ErpDataset[] = ['invoices', 'payments', 'expenses', 'payroll', 'all']

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

function parseDateWindow(from?: string, to?: string) {
  const now = new Date()
  const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3, 1)).toISOString().slice(0, 10)
  const defaultTo = now.toISOString().slice(0, 10)
  const fromStr = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : defaultFrom
  const toStr = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : defaultTo
  const fromDt = new Date(`${fromStr}T00:00:00Z`)
  const toDt = new Date(`${toStr}T23:59:59.999Z`)
  if (Number.isNaN(fromDt.getTime()) || Number.isNaN(toDt.getTime()) || toDt < fromDt) {
    throw new BadRequestException('End date cannot be before start date')
  }
  return { fromStr, toStr, fromDt, toDt }
}

@Injectable()
export class VatErpService {
  constructor(private prisma: PrismaService) {}

  // ── 1. UAE FTA Quarterly VAT Return (JSON) ────────────────────────────────

  async getVatReturn(orgId: string, query?: { year?: string | number; quarter?: string | number }) {
    const period = resolveQuarterRange(query?.year, query?.quarter)

    // Single batched Promise.all — ZERO N+1 queries
    const [org, tpl, invoices, creditNotes, expenses] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({
        where: { orgId },
        select: { companyDisplayName: true, primaryColor: true, accentColor: true },
      }),
      this.prisma.commercialInvoice.findMany({
        where: {
          orgId,
          type: 'TAX_INVOICE',
          status: { not: 'VOID' },
          issueDate: { gte: period.fromDt, lte: period.toDt },
        },
        orderBy: { issueDate: 'asc' },
      }),
      this.prisma.creditNote.findMany({
        where: {
          orgId,
          status: 'ISSUED',
          issueDate: { gte: period.fromDt, lte: period.toDt },
        },
        include: {
          invoice: { select: { invoiceNumber: true, customerCompany: true, customerName: true, customerAddress: true } },
        },
        orderBy: { issueDate: 'asc' },
      }),
      this.prisma.expenseClaim.findMany({
        where: {
          orgId,
          status: { in: ['APPROVED', 'REIMBURSED'] },
          expenseDate: { gte: period.fromDate, lte: period.toDate },
        },
        include: { user: { select: { firstName: true, lastName: true, email: true } } },
        orderBy: { expenseDate: 'asc' },
      }),
    ])

    const currency = invoices[0]?.currency || org?.currency || 'AED'
    const computed = computeUaeVatReturn({
      invoices,
      creditNotes: creditNotes.map(cn => ({
        id: cn.id,
        creditNoteNumber: cn.creditNoteNumber,
        invoiceId: cn.invoiceId,
        invoiceNumber: cn.invoice?.invoiceNumber,
        customerCompany: cn.invoice?.customerCompany,
        customerName: cn.invoice?.customerName,
        customerAddress: cn.invoice?.customerAddress,
        currency: cn.currency,
        issueDate: cn.issueDate,
        subtotal: cn.subtotal,
        vatRate: cn.vatRate,
        vatAmount: cn.vatAmount,
        total: cn.total,
        reason: cn.reason,
        status: cn.status,
      })),
      expenses: expenses.map(e => ({
        id: e.id,
        claimNumber: e.claimNumber,
        category: e.category,
        title: e.title,
        amount: e.amount,
        currency: e.currency,
        expenseDate: e.expenseDate,
        status: e.status,
        employeeName: e.user ? `${e.user.firstName || ''} ${e.user.lastName || ''}`.trim() || e.user.email : 'Employee',
      })),
      orgAddress: org?.address,
      currency,
    })

    return {
      period: {
        year: period.year,
        quarter: period.quarter,
        label: period.label,
        fromDate: period.fromDate,
        toDate: period.toDate,
        months: period.months,
      },
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn || null,
        tradeLicenseNumber: org?.tradeLicenseNumber || null,
        address: org?.address || null,
        primaryColor: tpl?.primaryColor || null,
        accentColor: tpl?.accentColor || null,
      },
      ...computed,
    }
  }

  // ── 2. UAE FTA Quarterly VAT Return PDF (EN & Bilingual EN/AR) ────────────

  async renderVatReturnPdf(orgId: string, query?: { year?: string | number; quarter?: string | number }, lang: 'EN' | 'EN_AR' = 'EN') {
    const data = await this.getVatReturn(orgId, query)
    const buffer = await this.buildVatPdfBuffer(data, lang)
    return {
      buffer,
      fileName: `UAE-FTA-VAT-${data.period.year}-Q${data.period.quarter}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`,
    }
  }

  buildVatPdfBuffer(data: Awaited<ReturnType<VatErpService['getVatReturn']>>, lang: 'EN' | 'EN_AR' = 'EN'): Promise<Buffer> {
    const primary = safeHex(data.org.primaryColor, '#0F172A')
    const accent = safeHex(data.org.accentColor, '#059669')
    const cur = data.currency || 'AED'

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const bilingual = lang === 'EN_AR' && registerArabicFonts(doc)
      const pw = doc.page.width - 80

      // Top Header Banner
      doc.rect(0, 0, doc.page.width, 84).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(data.org.name, 40, 22, { width: 320 })
      doc.font('Helvetica').fontSize(8.5).fillColor('#CBD5E1')
      const metaParts = [
        data.org.trn ? `Tax Registration No (TRN): ${data.org.trn}` : 'TRN: Not configured',
        data.org.tradeLicenseNumber ? `License: ${data.org.tradeLicenseNumber}` : '',
      ].filter(Boolean)
      doc.text(metaParts.join('  •  '), 40, 44, { width: 340 })
      if (data.org.address) doc.text(data.org.address, 40, 58, { width: 340 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text('UAE FTA VAT 201 SUMMARY', 360, 22, { width: pw - 320, align: 'right' })
      if (bilingual) {
        doc.font('Arabic-Bold').fontSize(11).fillColor('#E2E8F0')
          .text(shapeArabicForPdf('ملخص إقرار ضريبة القيمة المضافة'), 360, 40, { width: pw - 320, align: 'right' })
      }
      doc.font('Helvetica').fontSize(9).fillColor('#CBD5E1')
        .text(`${data.period.label} (${data.period.fromDate} – ${data.period.toDate})`, 360, bilingual ? 58 : 42, { width: pw - 320, align: 'right' })

      let y = 102

      // 4 KPI Summary Tiles
      const kpis = [
        { label: 'Standard-Rated (5%)', val: fmtMoney(data.boxes.box1StandardRatedAmount, cur), sub: `Output VAT ${fmtMoney(data.boxes.box1StandardRatedVat, cur)}` },
        { label: 'Zero-Rated Exports', val: fmtMoney(data.boxes.box4ZeroRatedExports, cur), sub: `${data.counts.zeroRatedExports} export invoice(s)` },
        { label: 'Credit Note Adj.', val: fmtMoney(data.boxes.box1CreditNoteVatAdjustment, cur), sub: `${data.counts.issuedCreditNotes} credit note(s)` },
        { label: 'Net Output VAT', val: fmtMoney(data.boxes.box8NetOutputVat, cur), sub: `Payable ${fmtMoney(data.boxes.box14NetVatPayable, cur)}` },
      ]
      const tileW = (pw - 18) / 4
      kpis.forEach((k, idx) => {
        const x = 40 + idx * (tileW + 6)
        doc.roundedRect(x, y, tileW, 54, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text(k.label.toUpperCase(), x + 8, y + 8, { width: tileW - 16 })
        doc.fillColor(idx === 3 ? accent : '#0F172A').font('Helvetica-Bold').fontSize(10.5).text(k.val, x + 8, y + 22, { width: tileW - 16 })
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(k.sub, x + 8, y + 38, { width: tileW - 16 })
      })
      y += 70

      // Official FTA VAT 201 Boxes Table
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text('VAT on Sales & Outputs (UAE FTA Form 201)', 40, y)
      if (bilingual) {
        doc.font('Arabic-Bold').fontSize(9.5).fillColor('#475569')
          .text(shapeArabicForPdf('ضريبة المخرجات والمبيعات'), 40, y, { width: pw, align: 'right' })
      }
      y += 18

      doc.rect(40, y, pw, 22).fill('#0F172A')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8)
      doc.text('FTA Box', 48, y + 7, { width: 58 })
      doc.text('Description', 110, y + 7, { width: 220 })
      doc.text('Amount (Excl. VAT)', 332, y + 7, { width: 92, align: 'right' })
      doc.text('VAT Amount', 428, y + 7, { width: 65, align: 'right' })
      doc.text('Adjustment', 495, y + 7, { width: 55, align: 'right' })
      y += 22

      const ftaRows: Array<{ box: string; desc: string; amt: number; vat: number; adj: number; bold?: boolean }> = []
      data.emirateBreakdown.forEach((eb, i) => {
        if (eb.amount > 0 || eb.adjustment !== 0 || i === 0) {
          ftaRows.push({
            box: `1${String.fromCharCode(97 + i)}`,
            desc: `Standard-Rated Supplies — ${eb.emirate} (5%)`,
            amt: eb.amount,
            vat: eb.vatAmount,
            adj: eb.adjustment,
          })
        }
      })
      ftaRows.push(
        { box: 'Box 4', desc: 'Zero-Rated Supplies / Exports (0% GCC & Overseas)', amt: data.boxes.box4ZeroRatedExports, vat: 0, adj: data.boxes.box4ZeroRatedCreditAdjustment },
        { box: 'Box 8', desc: 'Total Output Sales & Net Output VAT Due', amt: data.boxes.box8TotalOutputAmount, vat: data.boxes.box8NetOutputVat, adj: data.boxes.box1CreditNoteVatAdjustment, bold: true },
        { box: 'Box 9', desc: 'Standard-Rated Expenses (Recoverable Input VAT)', amt: data.boxes.box9StandardRatedExpenses, vat: data.boxes.box9RecoverableInputVat, adj: 0 },
        { box: 'Box 14', desc: 'Net VAT Payable / (Refundable) for Period', amt: data.boxes.box8TotalOutputAmount, vat: data.boxes.box14NetVatPayable, adj: 0, bold: true },
      )

      ftaRows.forEach((row, idx) => {
        const bg = row.bold ? '#ECFDF5' : idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'
        doc.rect(40, y, pw, 20).fill(bg)
        doc.strokeColor('#E2E8F0').moveTo(40, y + 20).lineTo(40 + pw, y + 20).stroke()
        const font = row.bold ? 'Helvetica-Bold' : 'Helvetica'
        doc.fillColor('#0F172A').font(font).fontSize(8.2)
        doc.text(row.box, 48, y + 6, { width: 58 })
        doc.text(row.desc, 110, y + 6, { width: 220 })
        doc.text(fmtMoney(row.amt, cur), 332, y + 6, { width: 92, align: 'right' })
        doc.fillColor(row.bold ? accent : '#0F172A').text(fmtMoney(row.vat, cur), 428, y + 6, { width: 65, align: 'right' })
        doc.fillColor('#64748B').text(row.adj !== 0 ? fmtMoney(row.adj, cur) : '—', 495, y + 6, { width: 55, align: 'right' })
        y += 20
      })

      // Tax Invoices Schedule
      const allInvoices = [
        ...data.registers.standardInvoices.map(i => ({ ...i, supplyLabel: `5% (${i.emirate})` })),
        ...data.registers.zeroRatedInvoices.map(i => ({ ...i, supplyLabel: '0% Export' })),
      ]

      y += 18
      if (y > doc.page.height - 130) {
        doc.addPage()
        y = 44
      }
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(`Tax Invoice Register (${allInvoices.length})`, 40, y)
      y += 16

      doc.rect(40, y, pw, 20).fill('#1E293B')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5)
      doc.text('Date', 46, y + 6, { width: 56 })
      doc.text('Invoice #', 104, y + 6, { width: 82 })
      doc.text('Customer', 188, y + 6, { width: 136 })
      doc.text('Supply', 326, y + 6, { width: 68 })
      doc.text('Excl. VAT', 396, y + 6, { width: 74, align: 'right' })
      doc.text('VAT', 474, y + 6, { width: 76, align: 'right' })
      y += 20

      if (!allInvoices.length) {
        doc.fillColor('#64748B').font('Helvetica').fontSize(8.5).text('No tax invoices recorded in this quarter.', 46, y + 8)
        y += 24
      } else {
        for (let i = 0; i < allInvoices.length; i++) {
          if (y > doc.page.height - 70) {
            doc.addPage()
            y = 44
          }
          const inv = allInvoices[i]
          if (i % 2 === 1) doc.rect(40, y, pw, 18).fill('#F8FAFC')
          doc.fillColor('#0F172A').font('Helvetica').fontSize(7.8)
          doc.text(inv.isoDate, 46, y + 5, { width: 56 })
          doc.text(inv.invoiceNumber, 104, y + 5, { width: 82 })
          doc.text((inv.customerCompany || inv.customerName || 'Customer').slice(0, 30), 188, y + 5, { width: 136 })
          doc.text(inv.supplyLabel, 326, y + 5, { width: 68 })
          doc.text(fmtMoney(inv.totalExclVat, inv.currency), 396, y + 5, { width: 74, align: 'right' })
          doc.text(fmtMoney(inv.vatAmount, inv.currency), 474, y + 5, { width: 76, align: 'right' })
          y += 18
        }
      }

      // Footer
      const range = doc.bufferedPageRange()
      for (let p = 0; p < range.count; p++) {
        doc.switchToPage(p)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `Prepared for UAE Federal Tax Authority (FTA) VAT 201 filing • ${data.org.name} • Page ${p + 1} of ${range.count}`,
          40,
          doc.page.height - 32,
          { width: pw, align: 'center' },
        )
      }

      doc.end()
    })
  }

  // ── 3. UAE FTA Quarterly VAT Return Excel Workbook (.xlsx) ────────────────

  async renderVatReturnExcel(orgId: string, query?: { year?: string | number; quarter?: string | number }) {
    const data = await this.getVatReturn(orgId, query)
    const buffer = await this.buildVatExcelBuffer(data)
    return {
      buffer,
      fileName: `UAE-FTA-VAT-${data.period.year}-Q${data.period.quarter}.xlsx`,
    }
  }

  async buildVatExcelBuffer(data: Awaited<ReturnType<VatErpService['getVatReturn']>>): Promise<Buffer> {
    const wb = new ExcelJS.Workbook()
    wb.creator = data.org.name
    wb.created = new Date()

    const summary = wb.addWorksheet('FTA VAT 201 Summary')
    summary.columns = [
      { header: 'FTA Box', key: 'box', width: 14 },
      { header: 'Description', key: 'desc', width: 46 },
      { header: `Taxable Amount (${data.currency})`, key: 'amount', width: 22 },
      { header: `VAT Amount (${data.currency})`, key: 'vat', width: 20 },
      { header: `Adjustment (${data.currency})`, key: 'adj', width: 20 },
    ]
    summary.insertRow(1, [`UAE FTA VAT 201 Quarterly Return — ${data.org.name}`])
    summary.insertRow(2, [`TRN: ${data.org.trn || 'N/A'}`, `Period: ${data.period.label} (${data.period.fromDate} to ${data.period.toDate})`])
    summary.insertRow(3, [])
    summary.getRow(1).font = { bold: true, size: 13 }
    summary.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    summary.getRow(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }

    data.emirateBreakdown.forEach((e, idx) => {
      summary.addRow({
        box: `1${String.fromCharCode(97 + idx)}`,
        desc: `Standard-Rated Supplies — ${e.emirate} (5%)`,
        amount: e.amount,
        vat: e.vatAmount,
        adj: e.adjustment,
      })
    })
    summary.addRow({ box: 'Box 4', desc: 'Zero-Rated Supplies / Exports (0%)', amount: data.boxes.box4ZeroRatedExports, vat: 0, adj: data.boxes.box4ZeroRatedCreditAdjustment })
    summary.addRow({ box: 'Box 8', desc: 'Total Output Sales & Net Output VAT Due', amount: data.boxes.box8TotalOutputAmount, vat: data.boxes.box8NetOutputVat, adj: data.boxes.box1CreditNoteVatAdjustment })
    summary.addRow({ box: 'Box 9', desc: 'Standard-Rated Expenses (Recoverable Input VAT)', amount: data.boxes.box9StandardRatedExpenses, vat: data.boxes.box9RecoverableInputVat, adj: 0 })
    const finalRow = summary.addRow({ box: 'Box 14', desc: 'Net VAT Payable / (Refundable)', amount: data.boxes.box8TotalOutputAmount, vat: data.boxes.box14NetVatPayable, adj: 0 })
    finalRow.font = { bold: true }

    this.addSheetToWorkbook(wb, {
      name: 'Standard-Rated (5%)',
      headers: ['Date', 'Invoice #', 'Customer', 'Customer TRN', 'Emirate', 'Currency', 'Excl. VAT', 'VAT (5%)', 'Total'],
      rows: data.registers.standardInvoices.map(i => ({
        Date: i.isoDate,
        'Invoice #': i.invoiceNumber,
        Customer: i.customerCompany || i.customerName || 'Customer',
        'Customer TRN': i.customerTrn || '',
        Emirate: i.emirate,
        Currency: i.currency,
        'Excl. VAT': i.totalExclVat,
        'VAT (5%)': i.vatAmount,
        Total: i.total,
      })),
    })

    this.addSheetToWorkbook(wb, {
      name: 'Zero-Rated Exports (0%)',
      headers: ['Date', 'Invoice #', 'Customer', 'Destination / Address', 'Currency', 'Export Value', 'VAT (0%)', 'Total'],
      rows: data.registers.zeroRatedInvoices.map(i => ({
        Date: i.isoDate,
        'Invoice #': i.invoiceNumber,
        Customer: i.customerCompany || i.customerName || 'Customer',
        'Destination / Address': i.customerAddress || 'Outside UAE',
        Currency: i.currency,
        'Export Value': i.totalExclVat,
        'VAT (0%)': 0,
        Total: i.total,
      })),
    })

    this.addSheetToWorkbook(wb, {
      name: 'Tax Credit Notes',
      headers: ['Date', 'Credit Note #', 'Original Invoice #', 'Customer', 'Reason', 'Currency', 'Subtotal', 'VAT Adjusted', 'Total Credit'],
      rows: data.registers.issuedCreditNotes.map(cn => ({
        Date: cn.isoDate,
        'Credit Note #': cn.creditNoteNumber,
        'Original Invoice #': cn.invoiceNumber || '',
        Customer: cn.customerCompany || cn.customerName || 'Customer',
        Reason: cn.reason,
        Currency: cn.currency,
        Subtotal: cn.subtotal,
        'VAT Adjusted': cn.vatAmount,
        'Total Credit': cn.total,
      })),
    })

    const out = await wb.xlsx.writeBuffer()
    return Buffer.from(out)
  }

  // ── 4. 1-Click Accounting ERP Export (Tally / QuickBooks / Zoho Books) ────

  async exportAccounting(
    orgId: string,
    query?: { erp?: string; dataset?: string; format?: string; from?: string; to?: string; month?: string },
  ) {
    const rawErp = String(query?.erp || 'TALLY').toUpperCase() as ErpSystem
    const erp: ErpSystem = VALID_ERPS.includes(rawErp) ? rawErp : 'TALLY'
    const rawDataset = String(query?.dataset || 'all').toLowerCase() as ErpDataset
    const dataset: ErpDataset = VALID_DATASETS.includes(rawDataset) ? rawDataset : 'all'
    const format = String(query?.format || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx'

    if (format === 'csv' && dataset === 'all') {
      throw new BadRequestException('CSV export supports a single dataset at a time; use Excel (.xlsx) for the complete 4-sheet bundle')
    }

    const { fromStr, toStr, fromDt, toDt } = parseDateWindow(query?.from, query?.to)
    const payrollMonth = query?.month && /^\d{4}-\d{2}$/.test(query.month) ? query.month : toStr.slice(0, 7)

    const needInv = dataset === 'invoices' || dataset === 'all'
    const needPay = dataset === 'payments' || dataset === 'all'
    const needExp = dataset === 'expenses' || dataset === 'all'
    const needPr = dataset === 'payroll' || dataset === 'all'

    // Single batched Promise.all — ZERO N+1 queries
    const [invoices, payments, expenses, payrollSnapshots, profiles] = await Promise.all([
      needInv
        ? this.prisma.commercialInvoice.findMany({
            where: { orgId, status: { not: 'VOID' }, issueDate: { gte: fromDt, lte: toDt } },
            orderBy: { issueDate: 'asc' },
            take: 2000,
          })
        : Promise.resolve([]),
      needPay
        ? this.prisma.invoicePayment.findMany({
            where: { orgId, paidAt: { gte: fromDt, lte: toDt } },
            include: { invoice: { select: { invoiceNumber: true, customerCompany: true, customerName: true, currency: true } } },
            orderBy: { paidAt: 'asc' },
            take: 2000,
          })
        : Promise.resolve([]),
      needExp
        ? this.prisma.expenseClaim.findMany({
            where: { orgId, status: { in: ['APPROVED', 'REIMBURSED'] }, expenseDate: { gte: fromStr, lte: toStr } },
            include: { user: { select: { firstName: true, lastName: true, email: true } } },
            orderBy: { expenseDate: 'asc' },
            take: 2000,
          })
        : Promise.resolve([]),
      needPr
        ? this.prisma.payrollSnapshot.findMany({
            where: { orgId, month: payrollMonth },
            orderBy: { employeeCode: 'asc' },
          })
        : Promise.resolve([]),
      needPr
        ? this.prisma.employeeProfile.findMany({
            where: { orgId },
            include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
            orderBy: { employeeCode: 'asc' },
          })
        : Promise.resolve([]),
    ])

    const nameByUserId = new Map<string, string>()
    for (const prof of profiles) {
      const n = prof.user ? `${prof.user.firstName || ''} ${prof.user.lastName || ''}`.trim() || prof.user.email : 'Employee'
      nameByUserId.set(prof.userId, n)
    }

    const normalizedExpenses = expenses.map(e => ({
      ...e,
      employeeName: e.user ? `${e.user.firstName || ''} ${e.user.lastName || ''}`.trim() || e.user.email : 'Employee',
    }))

    const payrollRows = payrollSnapshots.length
      ? payrollSnapshots.map(s => ({
          ...s,
          employeeName: nameByUserId.get(s.userId) || s.employeeCode || 'Employee',
        }))
      : profiles.map(p => {
          const allowances = (p.housingAllowance || 0) + (p.transportAllowance || 0) + (p.otherAllowance || 0)
          return {
            month: payrollMonth,
            employeeCode: p.employeeCode,
            employeeName: nameByUserId.get(p.userId) || 'Employee',
            designation: p.designation,
            currency: p.currency || 'AED',
            baseSalary: p.baseSalary || 0,
            housingAllowance: p.housingAllowance || 0,
            transportAllowance: p.transportAllowance || 0,
            otherAllowance: p.otherAllowance || 0,
            expenseReimbursement: 0,
            totalDeductions: 0,
            loanDeduction: 0,
            netPayable: Number(((p.baseSalary || 0) + allowances).toFixed(2)),
          }
        })

    const sheets: AccountingExportSheet[] = []
    if (needInv) sheets.push(buildInvoicesErpSheet(erp, invoices))
    if (needPay) sheets.push(buildPaymentsErpSheet(erp, payments))
    if (needExp) sheets.push(buildExpensesErpSheet(erp, normalizedExpenses))
    if (needPr) sheets.push(buildPayrollErpSheet(erp, payrollRows))

    const erpSlug = erp.toLowerCase().replace(/_/g, '-')
    if (format === 'csv') {
      const sheet = sheets[0]
      const csv = serializeRowsToCsv(sheet.headers, sheet.rows)
      return {
        buffer: Buffer.from(csv, 'utf8'),
        contentType: 'text/csv; charset=utf-8',
        fileName: `${erpSlug}-${dataset}-${fromStr}-to-${toStr}.csv`,
        rowCount: sheet.rows.length,
      }
    }

    const wb = new ExcelJS.Workbook()
    wb.creator = 'MYAN Group CRM'
    wb.created = new Date()
    for (const s of sheets) {
      this.addSheetToWorkbook(wb, s)
    }
    const buf = Buffer.from(await wb.xlsx.writeBuffer())
    return {
      buffer: buf,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `${erpSlug}-${dataset}-${fromStr}-to-${toStr}.xlsx`,
      rowCount: sheets.reduce((sum, s) => sum + s.rows.length, 0),
    }
  }

  private addSheetToWorkbook(wb: ExcelJS.Workbook, sheet: AccountingExportSheet) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31))
    ws.columns = sheet.headers.map(h => ({
      header: h,
      key: h,
      width: Math.max(14, Math.min(34, h.length + 6)),
    }))
    const hdr = ws.getRow(1)
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }
    for (const r of sheet.rows) {
      ws.addRow(r)
    }
    ws.views = [{ state: 'frozen', ySplit: 1 }]
  }
}
