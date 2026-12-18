import { Injectable, BadRequestException, NotFoundException, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { CommercialInvoicePdfService } from './commercial-invoice-pdf.service'
import { evaluateCreditLimit } from './finance-ledger.util'
import { normalizeCurrency, resolveExchangeRateToAed } from './uae-einvoice.util'

export const INVOICE_TYPES = ['PROFORMA', 'TAX_INVOICE'] as const
export const INVOICE_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'] as const
export const PAYMENT_METHODS = ['BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD', 'ONLINE'] as const

export function computeInvoiceStatus(total: number, amountPaid: number, currentStatus?: string): string {
  if (currentStatus === 'VOID') return 'VOID'
  const safeTotal = Math.max(0, Number(total) || 0)
  const safePaid = Math.max(0, Number(amountPaid) || 0)
  if (safeTotal <= 0 || safePaid >= safeTotal - 0.01) return 'PAID'
  if (safePaid > 0.009) return 'PARTIAL'
  return 'UNPAID'
}

export function computeInvoiceTotals(
  rawItems: Array<{ sku?: string | null; name: string; quantity: number; unitPrice: number; vatRate?: number }>,
  discountAmount = 0,
) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new BadRequestException('At least one line item is required')
  }
  const items = rawItems.map(it => {
    const name = String(it?.name || '').trim().slice(0, 200)
    if (!name) throw new BadRequestException('Every line item requires a name')
    const quantity = Number(it.quantity)
    const unitPrice = Number(it.unitPrice)
    const vatRate = Math.max(0, Math.min(100, Number(it.vatRate ?? 0) || 0))
    if (!Number.isFinite(quantity) || quantity <= 0) throw new BadRequestException(`Invalid quantity for "${name}"`)
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new BadRequestException(`Invalid unit price for "${name}"`)
    const lineSub = Number((quantity * unitPrice).toFixed(2))
    const vatAmount = Number(((lineSub * vatRate) / 100).toFixed(2))
    const netAmount = Number((lineSub + vatAmount).toFixed(2))
    return {
      sku: it.sku ? String(it.sku).trim().slice(0, 64) : null,
      name,
      quantity,
      unitPrice,
      vatRate,
      vatAmount,
      netAmount,
    }
  })

  const subtotal = Number(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0).toFixed(2))
  const safeDiscount = Math.max(0, Math.min(subtotal, Number(discountAmount) || 0))
  const discountRatio = subtotal > 0 ? (subtotal - safeDiscount) / subtotal : 1
  const totalExclVat = Number(Math.max(0, subtotal - safeDiscount).toFixed(2))
  const rawVat = items.reduce((s, i) => s + i.vatAmount, 0)
  const vatAmount = Number((rawVat * discountRatio).toFixed(2))
  const total = Number((totalExclVat + vatAmount).toFixed(2))

  return { items, subtotal, discountAmount: safeDiscount, totalExclVat, vatAmount, total }
}

@Injectable()
export class CommercialInvoicesService {
  constructor(
    private prisma: PrismaService,
    private pdf: CommercialInvoicePdfService,
    @Optional() private moduleRef?: ModuleRef,
  ) {}

  private async nextNumber(orgId: string, type: 'PROFORMA' | 'TAX_INVOICE'): Promise<string> {
    const prefix = type === 'PROFORMA' ? 'PI' : 'INV'
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.commercialInvoice.count({ where: { orgId, type } })
    for (let attempt = 1; attempt <= 25; attempt++) {
      const candidate = `${prefix}-${year}-${String(count + attempt).padStart(4, '0')}`
      const clash = await this.prisma.commercialInvoice.findUnique({
        where: { orgId_invoiceNumber: { orgId, invoiceNumber: candidate } },
        select: { id: true },
      })
      if (!clash) return candidate
    }
    return `${prefix}-${year}-${Date.now().toString().slice(-6)}`
  }

  async list(orgId: string, query: { status?: string; type?: string; contactId?: string; search?: string }) {
    const where: any = { orgId }
    if (query.status && INVOICE_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    if (query.type && INVOICE_TYPES.includes(String(query.type).toUpperCase() as any)) {
      where.type = String(query.type).toUpperCase()
    }
    if (query.contactId) where.contactId = query.contactId
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { invoiceNumber: { contains: s, mode: 'insensitive' } },
        { customerCompany: { contains: s, mode: 'insensitive' } },
        { customerName: { contains: s, mode: 'insensitive' } },
        { poNumber: { contains: s, mode: 'insensitive' } },
      ]
    }

    const [rows, allForSummary] = await Promise.all([
      this.prisma.commercialInvoice.findMany({
        where,
        include: {
          payments: { orderBy: { paidAt: 'desc' } },
          quotation: { select: { id: true, quoteNumber: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 250,
      }),
      this.prisma.commercialInvoice.findMany({
        where: { orgId, status: { not: 'VOID' } },
        select: { total: true, amountPaid: true, balanceDue: true, status: true, dueDate: true },
      }),
    ])

    const now = Date.now()
    let totalInvoiced = 0
    let totalCollected = 0
    let totalOutstanding = 0
    let overdueCount = 0
    for (const inv of allForSummary) {
      totalInvoiced += Number(inv.total || 0)
      totalCollected += Number(inv.amountPaid || 0)
      totalOutstanding += Number(inv.balanceDue || 0)
      if (inv.status !== 'PAID' && inv.dueDate && new Date(inv.dueDate).getTime() < now) {
        overdueCount++
      }
    }

    return {
      data: rows,
      summary: {
        totalInvoiced: Number(totalInvoiced.toFixed(2)),
        totalCollected: Number(totalCollected.toFixed(2)),
        totalOutstanding: Number(totalOutstanding.toFixed(2)),
        overdueCount,
        totalCount: allForSummary.length,
      },
    }
  }

  async getPartyBalances(orgId: string) {
    const invoices = await this.prisma.commercialInvoice.findMany({
      where: { orgId, status: { not: 'VOID' }, contactId: { not: null } },
      select: { contactId: true, total: true, amountPaid: true, balanceDue: true, currency: true },
    })
    const map: Record<string, { totalInvoiced: number; totalPaid: number; balanceDue: number; invoiceCount: number; currency: string }> = {}
    for (const inv of invoices) {
      if (!inv.contactId) continue
      const cur = map[inv.contactId] || { totalInvoiced: 0, totalPaid: 0, balanceDue: 0, invoiceCount: 0, currency: inv.currency }
      cur.totalInvoiced = Number((cur.totalInvoiced + Number(inv.total || 0)).toFixed(2))
      cur.totalPaid = Number((cur.totalPaid + Number(inv.amountPaid || 0)).toFixed(2))
      cur.balanceDue = Number((cur.balanceDue + Number(inv.balanceDue || 0)).toFixed(2))
      cur.invoiceCount += 1
      map[inv.contactId] = cur
    }
    return map
  }

  private async assertCreditLimit(
    orgId: string,
    contactId: string | null | undefined,
    newInvoiceTotal: number,
    userRole?: string,
    overrideRequested = false,
  ) {
    if (!contactId || newInvoiceTotal <= 0) return
    const [contact, agg] = await Promise.all([
      this.prisma.contact.findFirst({ where: { id: contactId, orgId }, select: { creditLimit: true, company: true, name: true } }),
      this.prisma.commercialInvoice.aggregate({
        where: { orgId, contactId, status: { not: 'VOID' } },
        _sum: { balanceDue: true },
      }),
    ])
    const limit = Number((contact as any)?.creditLimit || 0)
    if (limit <= 0) return
    const currentBalance = Number(agg?._sum?.balanceDue || 0)
    const check = evaluateCreditLimit(limit, currentBalance, newInvoiceTotal, userRole === 'OWNER', Boolean(overrideRequested))
    if (!check.allowed) {
      const custName = contact?.company || contact?.name || 'Customer'
      throw new BadRequestException(
        `${custName} exceeds credit limit (${limit.toLocaleString('en-US', { minimumFractionDigits: 2 })}). Projected AR balance: ${check.projectedBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}. CEO override is required.`,
      )
    }
  }

  async convertFromQuotation(orgId: string, quotationId: string, body: any, userId: string, userRole?: string) {
    const quote = await this.prisma.quotation.findFirst({
      where: { id: quotationId, orgId },
      include: { contact: true },
    })
    if (!quote) throw new NotFoundException('Quotation not found')
    if (quote.status === 'PENDING_APPROVAL' || quote.status === 'REJECTED') {
      throw new BadRequestException('Approve the quotation before converting it to an invoice')
    }

    const rawType = String(body?.type || 'TAX_INVOICE').toUpperCase()
    const type: 'PROFORMA' | 'TAX_INVOICE' = rawType === 'PROFORMA' ? 'PROFORMA' : 'TAX_INVOICE'
    if (type === 'TAX_INVOICE') {
      await this.assertCreditLimit(orgId, quote.contactId, Number(quote.total || 0), userRole, Boolean(body?.overrideCreditLimit))
    }
    const invoiceNumber = await this.nextNumber(orgId, type)

    const rawItems = Array.isArray(quote.items) ? (quote.items as any[]) : []
    const items = rawItems.map(i => {
      const qty = Number(i.quantity || 1)
      const up = Number(i.unitPrice || 0)
      const vatRate = Number(i.vatRate || 0)
      const sub = qty * up
      const vatAmount = i.vatAmount != null ? Number(i.vatAmount) : Number(((sub * vatRate) / 100).toFixed(2))
      const netAmount = i.netAmount != null ? Number(i.netAmount) : Number((sub + vatAmount).toFixed(2))
      return { sku: i.sku || null, name: i.name || 'Item', quantity: qty, unitPrice: up, vatRate, vatAmount, netAmount }
    })

    const dueDate = body?.dueDate
      ? new Date(body.dueDate)
      : new Date(Date.now() + 14 * 86_400_000)

    const total = Number(quote.total || 0)
    const status = computeInvoiceStatus(total, 0)

    const currency = normalizeCurrency(body?.currency || quote.currency, 'AED')
    const exchangeRateToAed = resolveExchangeRateToAed(currency, body?.exchangeRateToAed ?? (quote as any).exchangeRateToAed)
    const created = await this.prisma.commercialInvoice.create({
      data: {
        orgId,
        quotationId: quote.id,
        salesOrderId: body?.salesOrderId || null,
        contactId: quote.contactId,
        invoiceNumber,
        type,
        status,
        currency,
        exchangeRateToAed,
        language: body?.language === 'EN_AR' || quote.language === 'EN_AR' ? 'EN_AR' : 'EN',
        subtotal: Number(quote.subtotal || 0),
        discountAmount: Number(quote.discountAmount || 0),
        totalExclVat: Number(quote.totalExclVat || Math.max(0, Number(quote.subtotal || 0) - Number(quote.discountAmount || 0))),
        vatAmount: Number(quote.vatAmount || 0),
        total,
        amountPaid: 0,
        balanceDue: total,
        dueDate: Number.isNaN(dueDate.getTime()) ? null : dueDate,
        poNumber: body?.poNumber ? String(body.poNumber).trim().slice(0, 80) : quote.signedPoNumber || null,
        paymentTerms: body?.paymentTerms ? String(body.paymentTerms).trim().slice(0, 200) : quote.paymentTerms || null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 1000) : quote.notes || null,
        customerName: quote.contact?.name || null,
        customerCompany: quote.customerCompany || quote.contact?.company || null,
        customerPhone: quote.contact?.phone || null,
        customerEmail: quote.contact?.email || null,
        customerTrn: quote.customerTrn || quote.contact?.trn || null,
        customerAddress: quote.customerAddress || quote.contact?.address || null,
        items,
        createdById: userId,
      },
      include: { payments: true, quotation: { select: { id: true, quoteNumber: true } } },
    })

    // Mark quotation ACCEPTED if it was still SENT/APPROVED/DRAFT when converted to Tax Invoice
    if (type === 'TAX_INVOICE' && quote.status !== 'ACCEPTED') {
      await this.prisma.quotation.update({
        where: { id: quote.id },
        data: { status: 'ACCEPTED', acceptedAt: quote.acceptedAt || new Date() },
      })
    }

    return created
  }

  async createDirect(orgId: string, body: any, userId: string, userRole?: string) {
    const rawType = String(body?.type || 'TAX_INVOICE').toUpperCase()
    const type: 'PROFORMA' | 'TAX_INVOICE' = rawType === 'PROFORMA' ? 'PROFORMA' : 'TAX_INVOICE'
    const calc = computeInvoiceTotals(body?.items, body?.discountAmount)
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, exchangeRateToAed: true } })
    const currency = normalizeCurrency(body?.currency, org?.currency || 'AED')
    const exchangeRateToAed = resolveExchangeRateToAed(currency, body?.exchangeRateToAed, org?.exchangeRateToAed)
    const invoiceNumber = await this.nextNumber(orgId, type)
    const dueDate = body?.dueDate ? new Date(body.dueDate) : new Date(Date.now() + 14 * 86_400_000)

    if (body?.contactId) {
      const c = await this.prisma.contact.findFirst({ where: { id: body.contactId, orgId }, select: { id: true } })
      if (!c) throw new BadRequestException('Selected contact does not belong to this company')
      if (type === 'TAX_INVOICE') {
        await this.assertCreditLimit(orgId, body.contactId, calc.total, userRole, Boolean(body?.overrideCreditLimit))
      }
    }

    return this.prisma.commercialInvoice.create({
      data: {
        orgId,
        quotationId: body?.quotationId || null,
        salesOrderId: body?.salesOrderId || null,
        contactId: body?.contactId || null,
        invoiceNumber,
        type,
        status: computeInvoiceStatus(calc.total, 0),
        currency,
        exchangeRateToAed,
        language: body?.language === 'EN_AR' ? 'EN_AR' : 'EN',
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        totalExclVat: calc.totalExclVat,
        vatAmount: calc.vatAmount,
        total: calc.total,
        amountPaid: 0,
        balanceDue: calc.total,
        dueDate: Number.isNaN(dueDate.getTime()) ? null : dueDate,
        poNumber: body?.poNumber ? String(body.poNumber).trim().slice(0, 80) : null,
        paymentTerms: body?.paymentTerms ? String(body.paymentTerms).trim().slice(0, 200) : null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 1000) : null,
        customerName: body?.customerName ? String(body.customerName).trim().slice(0, 120) : null,
        customerCompany: body?.customerCompany ? String(body.customerCompany).trim().slice(0, 160) : null,
        customerPhone: body?.customerPhone ? String(body.customerPhone).trim().slice(0, 40) : null,
        customerEmail: body?.customerEmail ? String(body.customerEmail).trim().slice(0, 160) : null,
        customerTrn: body?.customerTrn ? String(body.customerTrn).trim().slice(0, 60) : null,
        customerAddress: body?.customerAddress ? String(body.customerAddress).trim().slice(0, 300) : null,
        items: calc.items,
        createdById: userId,
      },
      include: { payments: true },
    })
  }

  async recordPayment(orgId: string, invoiceId: string, body: any, userId: string) {
    const amount = Number(body?.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than 0')
    }
    const rawMethod = String(body?.method || 'BANK_TRANSFER').toUpperCase()
    const method = PAYMENT_METHODS.includes(rawMethod as any) ? rawMethod : 'BANK_TRANSFER'
    const paidAt = body?.paidAt ? new Date(body.paidAt) : new Date()
    if (Number.isNaN(paidAt.getTime())) throw new BadRequestException('Invalid payment date')
    const chequeDate = body?.chequeDate ? new Date(body.chequeDate) : null
    if (chequeDate && Number.isNaN(chequeDate.getTime())) throw new BadRequestException('Invalid cheque date')

    return this.prisma.$transaction(async tx => {
      const inv = await tx.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } })
      if (!inv) throw new NotFoundException('Invoice not found')
      if (inv.status === 'VOID') throw new BadRequestException('Cannot record payment on a voided invoice')
      if (amount > Number(inv.balanceDue) + 0.01) {
        throw new BadRequestException(`Payment (${amount}) exceeds remaining balance due (${inv.balanceDue})`)
      }

      await tx.invoicePayment.create({
        data: {
          orgId,
          invoiceId: inv.id,
          amount: Number(amount.toFixed(2)),
          method,
          reference: body?.reference ? String(body.reference).trim().slice(0, 120) : null,
          chequeNumber: body?.chequeNumber ? String(body.chequeNumber).trim().slice(0, 60) : null,
          chequeDate,
          paidAt,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          recordedById: userId,
        },
      })

      const agg = await tx.invoicePayment.aggregate({
        where: { invoiceId: inv.id, orgId },
        _sum: { amount: true },
      })
      const amountPaid = Number((agg._sum.amount || 0).toFixed(2))
      const credited = Number((inv as any).creditedAmount || 0)
      const balanceDue = Number(Math.max(0, Number(inv.total) - amountPaid - credited).toFixed(2))
      const status = computeInvoiceStatus(inv.total, amountPaid + credited, inv.status)

      const updatedInv = await tx.commercialInvoice.update({
        where: { id: inv.id },
        data: { amountPaid, balanceDue, status },
        include: { payments: { orderBy: { paidAt: 'desc' } }, quotation: { select: { id: true, quoteNumber: true } } },
      })
      if (status === 'PAID' && inv.status !== 'PAID') {
        try {
          const engine = this.moduleRef?.get(AutomationEngineService, { strict: false })
          engine?.evaluate({
            type: 'INVOICE_PAID',
            orgId,
            eventId: `invoice-paid:${inv.id}`,
            invoiceId: inv.id,
            contactId: inv.contactId || undefined,
            reference: inv.invoiceNumber,
            amount: inv.total,
            currency: inv.currency || 'AED',
            status: 'PAID',
            entityType: 'INVOICE',
            entityId: inv.id,
          }).catch(() => undefined)
        } catch {}
      }
      return updatedInv
    })
  }

  async deletePayment(orgId: string, invoiceId: string, paymentId: string) {
    return this.prisma.$transaction(async tx => {
      const inv = await tx.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } })
      if (!inv) throw new NotFoundException('Invoice not found')
      const deleted = await tx.invoicePayment.deleteMany({ where: { id: paymentId, invoiceId: inv.id, orgId } })
      if (!deleted.count) throw new NotFoundException('Payment record not found')

      const agg = await tx.invoicePayment.aggregate({
        where: { invoiceId: inv.id, orgId },
        _sum: { amount: true },
      })
      const amountPaid = Number((agg._sum.amount || 0).toFixed(2))
      const credited = Number((inv as any).creditedAmount || 0)
      const balanceDue = Number(Math.max(0, Number(inv.total) - amountPaid - credited).toFixed(2))
      const status = computeInvoiceStatus(inv.total, amountPaid + credited, inv.status)

      return tx.commercialInvoice.update({
        where: { id: inv.id },
        data: { amountPaid, balanceDue, status },
        include: { payments: { orderBy: { paidAt: 'desc' } } },
      })
    })
  }

  async voidInvoice(orgId: string, invoiceId: string) {
    const inv = await this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } })
    if (!inv) throw new NotFoundException('Invoice not found')
    if (Number(inv.amountPaid) > 0) {
      throw new BadRequestException('Remove recorded payments before voiding this invoice')
    }
    if (Number((inv as any).creditedAmount || 0) > 0) {
      throw new BadRequestException('Void issued credit notes before voiding this invoice')
    }
    return this.prisma.commercialInvoice.update({
      where: { id: inv.id },
      data: { status: 'VOID', balanceDue: 0 },
      include: { payments: true },
    })
  }

  async renderPdf(orgId: string, invoiceId: string, docType: 'invoice' | 'delivery-note' = 'invoice', langOverride?: 'EN' | 'EN_AR') {
    const [inv, org, tpl] = await Promise.all([
      this.prisma.commercialInvoice.findFirst({
        where: { id: invoiceId, orgId },
        include: { payments: { orderBy: { paidAt: 'asc' } } },
      }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId } }),
    ])
    if (!inv) throw new NotFoundException('Invoice not found')

    const language: 'EN' | 'EN_AR' = langOverride || ((inv as any).language === 'EN_AR' ? 'EN_AR' : 'EN')
    const items = Array.isArray(inv.items) ? (inv.items as any[]) : []
    const buffer = await this.pdf.render({
      docType,
      invoiceType: inv.type === 'PROFORMA' ? 'PROFORMA' : 'TAX_INVOICE',
      language,
      invoiceNumber: inv.invoiceNumber,
      status: inv.status,
      currency: inv.currency,
      exchangeRateToAed: Number((inv as any).exchangeRateToAed || 1),
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      poNumber: inv.poNumber,
      paymentTerms: inv.paymentTerms,
      notes: inv.notes,
      subtotal: inv.subtotal,
      discountAmount: inv.discountAmount,
      totalExclVat: inv.totalExclVat,
      vatAmount: inv.vatAmount,
      total: inv.total,
      amountPaid: inv.amountPaid,
      balanceDue: inv.balanceDue,
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        phone: org?.phone,
        email: org?.email,
        address: org?.address,
        bankDetails: org?.bankDetails,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      customer: {
        name: inv.customerName,
        company: inv.customerCompany,
        phone: inv.customerPhone,
        email: inv.customerEmail,
        trn: inv.customerTrn,
        address: inv.customerAddress,
      },
      items,
      payments: inv.payments.map(p => ({
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        paidAt: p.paidAt,
      })),
    })

    const filePrefix = docType === 'delivery-note' ? 'DeliveryNote' : inv.type === 'PROFORMA' ? 'Proforma' : 'TaxInvoice'
    return { buffer, fileName: `${filePrefix}-${inv.invoiceNumber}.pdf` }
  }
}
