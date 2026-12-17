import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import Stripe from 'stripe'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import {
  buildPeppolPintAeXml,
  computeUaeCorporateTax,
  convertToAed,
  encodeFtaZatcaTlvBase64,
  normalizeCurrency,
  PintAeDocumentInput,
  resolveExchangeRateToAed,
  round2,
  SUPPORTED_COMMERCIAL_CURRENCIES,
  UAE_CBUAE_RATES,
  validateEinvoiceReadiness,
  validateUaeTrn,
} from './uae-einvoice.util'

function safeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null
  const s = String(raw).trim()
  if (!s) return null
  if (s.length > 1000) throw new BadRequestException('Payment link URL is too long')
  try {
    const u = new URL(s)
    if (!['https:', 'http:'].includes(u.protocol)) {
      throw new BadRequestException('Payment link must start with https://')
    }
    return u.href
  } catch (e) {
    if (e instanceof BadRequestException) throw e
    throw new BadRequestException('Please enter a valid payment URL (https://...)')
  }
}

@Injectable()
export class UaeComplianceService {
  private stripe: Stripe | null = null

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {
    const key = process.env.STRIPE_SECRET_KEY
    if (key) {
      try {
        this.stripe = new Stripe(key, { apiVersion: '2024-06-20' })
      } catch {
        this.stripe = null
      }
    }
  }

  getFxRates() {
    return {
      base: 'AED',
      currencies: SUPPORTED_COMMERCIAL_CURRENCIES,
      ratesToAed: UAE_CBUAE_RATES,
      source: 'Central Bank of UAE (Reference Rates)',
    }
  }

  validateTrn(trn?: string) {
    return validateUaeTrn(trn)
  }

  // ── 1. UAE MoF Peppol PINT-AE (UBL 2.1) e-Invoicing ────────────────────────

  private async loadInvoicePintInput(orgId: string, invoiceId: string): Promise<{ inv: any; input: PintAeDocumentInput }> {
    const [inv, org] = await Promise.all([
      this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
    ])
    if (!inv) throw new NotFoundException('Invoice not found')
    const rawItems = Array.isArray(inv.items) ? (inv.items as any[]) : []
    const cur = normalizeCurrency(inv.currency, org?.currency || 'AED')
    const fx = resolveExchangeRateToAed(cur, (inv as any).exchangeRateToAed, org?.exchangeRateToAed)

    const input: PintAeDocumentInput = {
      kind: 'INVOICE',
      documentNumber: inv.invoiceNumber,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      currency: cur,
      exchangeRateToAed: fx,
      poNumber: inv.poNumber,
      note: inv.notes,
      subtotal: Number(inv.subtotal || 0),
      discountAmount: Number(inv.discountAmount || 0),
      totalExclVat: Number(inv.totalExclVat || 0),
      vatAmount: Number(inv.vatAmount || 0),
      total: Number(inv.total || 0),
      seller: {
        name: org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        address: org?.address,
        email: org?.email,
        phone: org?.phone,
        countryCode: 'AE',
      },
      buyer: {
        name: inv.customerCompany || inv.customerName || 'Customer',
        trn: inv.customerTrn,
        address: inv.customerAddress,
        email: inv.customerEmail,
        phone: inv.customerPhone,
        countryCode: 'AE',
      },
      items: rawItems.map(it => ({
        sku: it.sku || null,
        name: String(it.name || 'Equipment'),
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.unitPrice || 0),
        vatRate: Number(it.vatRate ?? org?.vatRate ?? 5),
        vatAmount: Number(it.vatAmount || 0),
        netAmount: Number(it.netAmount ?? Number(it.quantity || 1) * Number(it.unitPrice || 0)),
      })),
    }
    return { inv, input }
  }

  async getInvoiceEinvoiceReadiness(orgId: string, invoiceId: string) {
    const { inv, input } = await this.loadInvoicePintInput(orgId, invoiceId)
    const audit = validateEinvoiceReadiness(input)
    const fx = input.exchangeRateToAed
    const tlvBase64 = encodeFtaZatcaTlvBase64({
      sellerName: input.seller.name,
      sellerTrn: input.seller.trn || '',
      timestampIso: new Date(inv.issueDate).toISOString(),
      totalWithVat: input.currency === 'AED' ? input.total : convertToAed(input.total, fx),
      vatAmount: input.currency === 'AED' ? input.vatAmount : convertToAed(input.vatAmount, fx),
    })
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      standard: 'UAE MoF Peppol PINT-AE (UBL 2.1)',
      currency: input.currency,
      exchangeRateToAed: fx,
      aedVatEquivalent: convertToAed(input.vatAmount, fx),
      aedTotalEquivalent: convertToAed(input.total, fx),
      tlvBase64,
      ...audit,
    }
  }

  async exportInvoicePintAeXml(orgId: string, invoiceId: string) {
    const { inv, input } = await this.loadInvoicePintInput(orgId, invoiceId)
    const xml = buildPeppolPintAeXml(input)
    const safeNum = String(inv.invoiceNumber || 'invoice').replace(/[^A-Za-z0-9_-]/g, '-')
    return {
      xml,
      fileName: `PINT-AE-${safeNum}.xml`,
      buffer: Buffer.from(xml, 'utf8'),
    }
  }

  async exportCreditNotePintAeXml(orgId: string, creditNoteId: string) {
    const [cn, org] = await Promise.all([
      this.prisma.creditNote.findFirst({
        where: { id: creditNoteId, orgId },
        include: { invoice: true, contact: true },
      }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
    ])
    if (!cn) throw new NotFoundException('Credit note not found')
    const cur = normalizeCurrency(cn.currency, org?.currency || 'AED')
    const fx = resolveExchangeRateToAed(cur, (cn.invoice as any)?.exchangeRateToAed, org?.exchangeRateToAed)
    const input: PintAeDocumentInput = {
      kind: 'CREDIT_NOTE',
      documentNumber: cn.creditNoteNumber,
      issueDate: cn.issueDate,
      currency: cur,
      exchangeRateToAed: fx,
      billingReferenceNumber: cn.invoice?.invoiceNumber || null,
      note: cn.notes || `Credit Note (${cn.reason})`,
      subtotal: Number(cn.subtotal || 0),
      discountAmount: 0,
      totalExclVat: Number(cn.subtotal || 0),
      vatAmount: Number(cn.vatAmount || 0),
      total: Number(cn.total || 0),
      seller: {
        name: org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        address: org?.address,
        email: org?.email,
        phone: org?.phone,
        countryCode: 'AE',
      },
      buyer: {
        name: cn.contact?.company || cn.contact?.name || cn.invoice?.customerCompany || 'Customer',
        trn: cn.contact?.trn || cn.invoice?.customerTrn,
        address: cn.contact?.address || cn.invoice?.customerAddress,
        email: cn.contact?.email || cn.invoice?.customerEmail,
        phone: cn.contact?.phone || cn.invoice?.customerPhone,
        countryCode: 'AE',
      },
      items: [
        {
          sku: 'CN-ADJ',
          name: `Credit Adjustment (${cn.reason.replace(/_/g, ' ')}) against ${cn.invoice?.invoiceNumber || 'Invoice'}`,
          quantity: 1,
          unitPrice: Number(cn.subtotal || 0),
          vatRate: Number(cn.vatRate ?? 5),
          vatAmount: Number(cn.vatAmount || 0),
          netAmount: Number(cn.subtotal || 0),
        },
      ],
    }
    const xml = buildPeppolPintAeXml(input)
    const safeNum = String(cn.creditNoteNumber || 'credit-note').replace(/[^A-Za-z0-9_-]/g, '-')
    return {
      xml,
      fileName: `PINT-AE-${safeNum}.xml`,
      buffer: Buffer.from(xml, 'utf8'),
    }
  }

  // ── 2. UAE 9% Corporate Tax P&L Summary (Single Company & Group Rollup) ───

  async getCorporateTaxSummary(
    orgId: string,
    userId: string,
    userRole: string,
    query?: { year?: string; scope?: string },
  ) {
    const now = new Date()
    const parsedYear = Number(query?.year)
    const year = Number.isInteger(parsedYear) && parsedYear >= 2020 && parsedYear <= 2035 ? parsedYear : now.getUTCFullYear()
    const wantAll = String(query?.scope || '').toLowerCase() === 'all'
    if (wantAll && userRole !== 'OWNER') {
      throw new ForbiddenException('All-companies consolidated corporate tax view is restricted to the Group Owner (CEO)')
    }

    const fromDate = new Date(Date.UTC(year, 0, 1, 0, 0, 0))
    const toDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999))
    const elapsedMonths = year < now.getUTCFullYear() ? 12 : year > now.getUTCFullYear() ? 0 : now.getUTCMonth() + 1

    let targetOrgIds = [orgId]
    if (wantAll) {
      const memberships = await this.prisma.membership.findMany({
        where: { userId, status: 'ACTIVE', role: 'OWNER' },
        select: { orgId: true },
      })
      targetOrgIds = Array.from(new Set([orgId, ...memberships.map(m => m.orgId)]))
    }

    // Batched parallel queries — ZERO N+1 across all companies
    const [orgs, invoices, creditNotes, acceptedQuotes, expenses, employees] = await Promise.all([
      this.prisma.organization.findMany({
        where: { id: { in: targetOrgIds } },
        select: { id: true, name: true, currency: true, exchangeRateToAed: true, trn: true, tradeLicenseNumber: true },
      }),
      this.prisma.commercialInvoice.findMany({
        where: {
          orgId: { in: targetOrgIds },
          type: 'TAX_INVOICE',
          status: { not: 'VOID' },
          issueDate: { gte: fromDate, lte: toDate },
        },
        select: { orgId: true, totalExclVat: true, currency: true, exchangeRateToAed: true, quotationId: true },
      }),
      this.prisma.creditNote.findMany({
        where: {
          orgId: { in: targetOrgIds },
          status: 'ISSUED',
          issueDate: { gte: fromDate, lte: toDate },
        },
        select: { orgId: true, subtotal: true, currency: true },
      }),
      this.prisma.quotation.findMany({
        where: {
          orgId: { in: targetOrgIds },
          status: 'ACCEPTED',
          createdAt: { gte: fromDate, lte: toDate },
        },
        select: { orgId: true, totalCost: true, currency: true, exchangeRateToAed: true },
      }),
      this.prisma.expenseClaim.findMany({
        where: {
          orgId: { in: targetOrgIds },
          status: { in: ['APPROVED', 'REIMBURSED'] },
          createdAt: { gte: fromDate, lte: toDate },
        },
        select: { orgId: true, amount: true, currency: true },
      }),
      this.prisma.employeeProfile.findMany({
        where: { orgId: { in: targetOrgIds } },
        select: { orgId: true, baseSalary: true, housingAllowance: true, transportAllowance: true, otherAllowance: true, currency: true },
      }),
    ])

    const orgById = new Map(orgs.map(o => [o.id, o]))
    const byOrg = new Map<
      string,
      { revenueAed: number; creditNotesAed: number; cogsAed: number; payrollAed: number; approvedExpensesAed: number; invoiceCount: number }
    >()
    for (const o of orgs) {
      byOrg.set(o.id, { revenueAed: 0, creditNotesAed: 0, cogsAed: 0, payrollAed: 0, approvedExpensesAed: 0, invoiceCount: 0 })
    }

    for (const inv of invoices) {
      const b = byOrg.get(inv.orgId)
      const org = orgById.get(inv.orgId)
      if (!b || !org) continue
      const fx = resolveExchangeRateToAed(inv.currency || org.currency, (inv as any).exchangeRateToAed, org.exchangeRateToAed)
      b.revenueAed = round2(b.revenueAed + convertToAed(Number(inv.totalExclVat || 0), fx))
      b.invoiceCount++
    }

    for (const cn of creditNotes) {
      const b = byOrg.get(cn.orgId)
      const org = orgById.get(cn.orgId)
      if (!b || !org) continue
      const fx = resolveExchangeRateToAed(cn.currency || org.currency, null, org.exchangeRateToAed)
      b.creditNotesAed = round2(b.creditNotesAed + convertToAed(Number(cn.subtotal || 0), fx))
    }

    for (const q of acceptedQuotes) {
      const b = byOrg.get(q.orgId)
      const org = orgById.get(q.orgId)
      if (!b || !org || !q.totalCost) continue
      const fx = resolveExchangeRateToAed(q.currency || org.currency, (q as any).exchangeRateToAed, org.exchangeRateToAed)
      b.cogsAed = round2(b.cogsAed + convertToAed(Number(q.totalCost || 0), fx))
    }

    for (const ex of expenses) {
      const b = byOrg.get(ex.orgId)
      const org = orgById.get(ex.orgId)
      if (!b || !org) continue
      const fx = resolveExchangeRateToAed(ex.currency || org.currency, null, org.exchangeRateToAed)
      b.approvedExpensesAed = round2(b.approvedExpensesAed + convertToAed(Number(ex.amount || 0), fx))
    }

    for (const emp of employees) {
      const b = byOrg.get(emp.orgId)
      const org = orgById.get(emp.orgId)
      if (!b || !org) continue
      const monthly =
        Number(emp.baseSalary || 0) +
        Number(emp.housingAllowance || 0) +
        Number(emp.transportAllowance || 0) +
        Number(emp.otherAllowance || 0)
      const fx = resolveExchangeRateToAed(emp.currency || org.currency, null, org.exchangeRateToAed)
      b.payrollAed = round2(b.payrollAed + convertToAed(monthly * elapsedMonths, fx))
    }

    const companies = orgs.map(o => {
      const raw = byOrg.get(o.id)!
      return {
        orgId: o.id,
        name: o.name,
        trn: o.trn,
        tradeLicenseNumber: o.tradeLicenseNumber,
        currency: o.currency,
        invoiceCount: raw.invoiceCount,
        ...computeUaeCorporateTax(raw),
      }
    })

    const totalsRaw = companies.reduce(
      (acc, c) => ({
        revenueAed: round2(acc.revenueAed + c.grossRevenueAed),
        creditNotesAed: round2(acc.creditNotesAed + c.creditNotesAed),
        cogsAed: round2(acc.cogsAed + c.cogsAed),
        payrollAed: round2(acc.payrollAed + c.payrollAed),
        approvedExpensesAed: round2(acc.approvedExpensesAed + c.approvedExpensesAed),
      }),
      { revenueAed: 0, creditNotesAed: 0, cogsAed: 0, payrollAed: 0, approvedExpensesAed: 0 },
    )

    return {
      taxYear: year,
      scope: wantAll ? 'all' : 'current',
      elapsedMonths,
      currency: 'AED',
      lawReference: 'UAE Federal Decree-Law No. 47 of 2022 (0% up to AED 375,000; 9% above AED 375,000)',
      summary: computeUaeCorporateTax(totalsRaw),
      companies,
    }
  }

  async renderCorporateTaxPdf(orgId: string, userId: string, userRole: string, query?: { year?: string; scope?: string }) {
    const data = await this.getCorporateTaxSummary(orgId, userId, userRole, query)
    const s = data.summary
    const fmt = (n: number) => `AED ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42 })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const contentW = pageW - 84
      doc.rect(0, 0, pageW, 74).fill('#0F172A')
      doc.rect(0, 74, pageW, 4).fill('#059669')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text('UAE 9% CORPORATE TAX — P&L ESTIMATE', 42, 18)
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.5).text(
        `Tax Year ${data.taxYear}  ·  Scope: ${data.scope === 'all' ? 'All Group Companies (AED Consolidated)' : data.companies[0]?.name || 'Company'}  ·  ${data.elapsedMonths} Month(s) YTD`,
        42,
        40,
      )
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(data.lawReference, 42, 54)

      let y = 96
      const rows: Array<[string, string, boolean?]> = [
        ['Gross Invoiced Revenue (Excl. VAT)', fmt(s.grossRevenueAed)],
        ['Less: UAE FTA Tax Credit Notes', `- ${fmt(s.creditNotesAed)}`],
        ['Net Taxable Revenue', fmt(s.netRevenueAed), true],
        ['Less: Cost of Goods Sold (COGS)', `- ${fmt(s.cogsAed)}`],
        ['Gross Profit', fmt(s.grossProfitAed), true],
        [`Less: Staff Payroll (${data.elapsedMonths} mo YTD)`, `- ${fmt(s.payrollAed)}`],
        ['Less: Approved Operating Expenses', `- ${fmt(s.approvedExpensesAed)}`],
        ['Net Taxable Income (AED)', fmt(s.netTaxableIncomeAed), true],
        ['0% Tax-Free Threshold Band (up to AED 375,000)', fmt(s.zeroRateBandAed)],
        ['Taxable Income Above AED 375,000', fmt(s.taxableAboveThresholdAed)],
        ['Estimated UAE Corporate Tax (9%)', fmt(s.estimatedCorporateTaxAed), true],
        ['Effective Tax Rate', `${s.effectiveTaxRatePercent.toFixed(2)}%`],
        ['Small Business Relief (Revenue <= AED 3M)', s.smallBusinessReliefEligible ? 'Potentially Eligible (verify FTA election)' : 'Not Applicable (> AED 3M)'],
      ]

      for (const [label, val, bold] of rows) {
        if (bold) doc.rect(42, y - 3, contentW, 22).fill('#F8FAFC')
        doc.fillColor(bold ? '#0F172A' : '#334155').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9.5 : 8.5)
          .text(label, 50, y + 2, { width: 320 })
        doc.text(val, 370, y + 2, { width: contentW - 336, align: 'right' })
        doc.moveTo(42, y + 19).lineTo(pageW - 42, y + 19).strokeColor('#E2E8F0').lineWidth(0.5).stroke()
        y += 23
      }

      if (data.companies.length > 1) {
        y += 14
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text('Per-Company Breakdown (AED)', 42, y)
        y += 16
        for (const c of data.companies) {
          doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5).text(c.name, 42, y, { width: 220 })
          doc.font('Helvetica').fontSize(8.2).text(
            `Rev: ${fmt(c.netRevenueAed)}  |  Net: ${fmt(c.netTaxableIncomeAed)}  |  9% Tax: ${fmt(c.estimatedCorporateTaxAed)}`,
            262,
            y,
            { width: contentW - 220, align: 'right' },
          )
          y += 16
        }
      }

      doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
        'Management estimate for UAE Corporate Tax planning. Confirm final filing with your UAE FTA registered tax agent.',
        42,
        doc.page.height - 32,
        { width: contentW, align: 'center' },
      )
      doc.end()
    })

    return { buffer, fileName: `UAE-Corporate-Tax-${data.taxYear}-${data.scope}.pdf` }
  }

  // ── 3. Customer Portal Bank-Slip Proofs & 1-Click Accounts Verification ────

  async listPaymentProofs(orgId: string, query?: { status?: string }) {
    const where: any = { orgId }
    if (query?.status && ['PENDING', 'VERIFIED', 'REJECTED'].includes(query.status.toUpperCase())) {
      where.status = query.status.toUpperCase()
    }
    const data = await this.prisma.portalPaymentProof.findMany({
      where,
      include: {
        quotation: { select: { id: true, quoteNumber: true, total: true, currency: true } },
        invoice: { select: { id: true, invoiceNumber: true, total: true, balanceDue: true, currency: true, status: true } },
        contact: { select: { id: true, name: true, company: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    })
    const pendingCount = data.filter(p => p.status === 'PENDING').length
    const verifiedTotal = round2(data.filter(p => p.status === 'VERIFIED').reduce((s, p) => s + Number(p.amount || 0), 0))
    return { data, summary: { total: data.length, pendingCount, verifiedTotal } }
  }

  async verifyPaymentProof(orgId: string, proofId: string, userId: string, body?: { invoiceId?: string; notes?: string }) {
    const proof = await this.prisma.portalPaymentProof.findFirst({ where: { id: proofId, orgId } })
    if (!proof) throw new NotFoundException('Payment proof not found')
    if (proof.status === 'VERIFIED') throw new BadRequestException('This payment slip is already verified')

    const targetInvoiceId = body?.invoiceId || proof.invoiceId || null

    return this.prisma.$transaction(async tx => {
      let linkedPaymentId: string | null = null
      if (targetInvoiceId) {
        const inv = await tx.commercialInvoice.findFirst({ where: { id: targetInvoiceId, orgId } })
        if (!inv) throw new NotFoundException('Selected invoice not found')
        if (inv.status === 'VOID') throw new BadRequestException('Cannot reconcile payment onto a void invoice')

        const payment = await tx.invoicePayment.create({
          data: {
            orgId,
            invoiceId: inv.id,
            amount: round2(proof.amount),
            method: proof.paymentMethod === 'CHEQUE' ? 'CHEQUE' : proof.paymentMethod === 'ONLINE_LINK' ? 'ONLINE' : 'BANK_TRANSFER',
            reference: proof.transferReference || `SLIP-${proof.id.slice(0, 8).toUpperCase()}`,
            paidAt: proof.transferDate || new Date(),
            notes: body?.notes || `Verified customer bank slip from ${proof.payerName}${proof.bankName ? ` (${proof.bankName})` : ''}`,
            recordedById: userId,
          },
        })
        linkedPaymentId = payment.id

        const newPaid = round2(Number(inv.amountPaid || 0) + round2(proof.amount))
        const newBal = round2(Math.max(0, Number(inv.total || 0) - Number(inv.creditedAmount || 0) - newPaid))
        const newStatus = newBal <= 0.01 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID'
        await tx.commercialInvoice.update({
          where: { id: inv.id },
          data: { amountPaid: newPaid, balanceDue: newBal, status: newStatus },
        })
      }

      const updated = await tx.portalPaymentProof.update({
        where: { id: proof.id },
        data: {
          status: 'VERIFIED',
          invoiceId: targetInvoiceId,
          linkedPaymentId,
          verifiedById: userId,
          verifiedAt: new Date(),
          rejectionReason: null,
        },
      })
      return { ...updated, reconciledToInvoice: Boolean(linkedPaymentId) }
    })
  }

  async rejectPaymentProof(orgId: string, proofId: string, userId: string, reasonRaw?: string) {
    const proof = await this.prisma.portalPaymentProof.findFirst({ where: { id: proofId, orgId } })
    if (!proof) throw new NotFoundException('Payment proof not found')
    if (proof.status === 'VERIFIED') throw new BadRequestException('Verified payment proofs cannot be rejected')
    const reason = String(reasonRaw || '').trim().slice(0, 400) || 'Transfer could not be matched in bank statement'
    return this.prisma.portalPaymentProof.update({
      where: { id: proof.id },
      data: { status: 'REJECTED', rejectionReason: reason, verifiedById: userId, verifiedAt: new Date() },
    })
  }

  // ── 4. Online Payment Links ("Pay Now" — Stripe / Telr / Network / Custom + WhatsApp) ──

  async generateInvoicePaymentLink(
    orgId: string,
    invoiceId: string,
    body?: { provider?: string; customUrl?: string },
  ) {
    const [inv, org] = await Promise.all([
      this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, orgId }, include: { contact: true } }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
    ])
    if (!inv) throw new NotFoundException('Invoice not found')
    if (inv.status === 'VOID') throw new BadRequestException('Cannot generate a payment link for a void invoice')
    if (Number(inv.balanceDue || 0) <= 0) throw new BadRequestException('Invoice is already fully paid')

    let url = safeHttpUrl(body?.customUrl)
    let provider = String(body?.provider || (url ? 'CUSTOM' : this.stripe ? 'STRIPE' : 'PORTAL')).toUpperCase()

    if (!url && provider === 'STRIPE' && this.stripe) {
      const frontend = (process.env.FRONTEND_URL || 'https://myan-whatsapp-crm.vercel.app').replace(/\/$/, '')
      const cur = normalizeCurrency(inv.currency, 'AED').toLowerCase()
      const session = await this.stripe.checkout.sessions.create({
        mode: 'payment',
        currency: cur,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: cur,
              unit_amount: Math.max(100, Math.round(Number(inv.balanceDue) * 100)),
              product_data: {
                name: `${inv.type === 'PROFORMA' ? 'Proforma' : 'Tax Invoice'} ${inv.invoiceNumber}`,
                description: `${org?.name || 'MYAN Group'} — ${inv.customerCompany || inv.customerName || 'Customer'}`,
              },
            },
          },
        ],
        success_url: `${frontend}/quotations?tab=invoices&paid=${encodeURIComponent(inv.invoiceNumber)}`,
        cancel_url: `${frontend}/quotations?tab=invoices`,
        metadata: { orgId, invoiceId: inv.id, invoiceNumber: inv.invoiceNumber },
      })
      url = session.url
    }

    if (!url) {
      // Fallback: if linked quotation has a public portal token, deep-link directly to payment upload section
      const frontend = (process.env.FRONTEND_URL || 'https://myan-whatsapp-crm.vercel.app').replace(/\/$/, '')
      if (inv.quotationId) {
        const q = await this.prisma.quotation.findFirst({ where: { id: inv.quotationId, orgId }, select: { publicToken: true } })
        if (q?.publicToken) {
          url = `${frontend}/q/${q.publicToken}#payment-proof`
          provider = 'PORTAL_BANK_SLIP'
        }
      }
    }

    if (!url) {
      throw new BadRequestException(
        'Enter a Telr / Network International / Wio payment URL, or link the invoice to a shared quotation portal link.',
      )
    }

    await this.prisma.commercialInvoice.update({
      where: { id: inv.id },
      data: { paymentLinkUrl: url },
    })

    const phone = String(inv.customerPhone || inv.contact?.phone || '').replace(/[^0-9]/g, '')
    const msg = `Dear ${inv.customerCompany || inv.customerName || 'Customer'},\n\nPlease use the secure link below to pay ${inv.invoiceNumber} (Balance Due: ${inv.currency} ${Number(inv.balanceDue).toLocaleString('en-US', { minimumFractionDigits: 2 })}):\n${url}\n\nThank you — ${org?.name || 'MYAN Group'}`
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      provider,
      paymentLinkUrl: url,
      whatsappUrl: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`,
    }
  }
}
