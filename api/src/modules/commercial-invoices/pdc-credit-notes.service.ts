import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { EmailService } from '../email/email.service'
import { escapeHtml } from '../../common/utils/html.util'
import { computeInvoiceStatus } from './commercial-invoices.service'
import {
  buildCustomerStatement,
  classifyPdcUrgency,
  computeAgingBuckets,
  computeCreditNoteTotals,
} from './finance-ledger.util'
import { SoaPdfService } from './soa-pdf.service'

const CREDIT_NOTE_REASONS = ['RETURN', 'DISCOUNT', 'DAMAGED_GOODS', 'BILLING_ERROR', 'OTHER'] as const
const PDC_STATUSES = ['HOLDING', 'DEPOSITED', 'CLEARED', 'BOUNCED', 'CANCELLED'] as const

@Injectable()
export class PdcCreditNotesService {
  private readonly logger = new Logger(PdcCreditNotesService.name)

  constructor(
    private prisma: PrismaService,
    private soaPdf: SoaPdfService,
    private notifications: NotificationsService,
    private email: EmailService,
  ) {}

  // ── 1. Customer Statement of Account (SOA) + AR Aging ─────────────────────

  async getStatement(orgId: string, contactId: string, query?: { from?: string; to?: string }) {
    const now = new Date()
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString().slice(0, 10)
    const defaultTo = now.toISOString().slice(0, 10)
    const fromStr = query?.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : defaultFrom
    const toStr = query?.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : defaultTo
    const fromDt = new Date(`${fromStr}T00:00:00Z`)
    const toDt = new Date(`${toStr}T23:59:59.999Z`)
    if (Number.isNaN(fromDt.getTime()) || Number.isNaN(toDt.getTime()) || toDt < fromDt) {
      throw new BadRequestException('Statement end date cannot be before start date')
    }

    // Single batched Promise.all — ZERO N+1 queries
    const [org, tpl, contact, invoices, creditNotes, pdcs] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId }, select: { companyDisplayName: true, primaryColor: true, accentColor: true } }),
      this.prisma.contact.findFirst({ where: { id: contactId, orgId } }),
      this.prisma.commercialInvoice.findMany({
        where: { orgId, contactId, status: { not: 'VOID' } },
        include: { payments: { orderBy: { paidAt: 'asc' } } },
        orderBy: { issueDate: 'asc' },
      }),
      this.prisma.creditNote.findMany({
        where: { orgId, contactId, status: 'ISSUED' },
        include: { invoice: { select: { invoiceNumber: true } } },
        orderBy: { issueDate: 'asc' },
      }),
      this.prisma.postDatedCheque.findMany({
        where: { orgId, contactId, status: { in: ['HOLDING', 'DEPOSITED'] } },
        orderBy: { maturityDate: 'asc' },
      }),
    ])
    if (!contact) throw new NotFoundException('Customer not found in this workspace')

    const entries: Array<{
      date: Date
      reference: string
      type: 'INVOICE' | 'PAYMENT' | 'CREDIT_NOTE'
      description: string
      debit: number
      credit: number
    }> = []

    for (const inv of invoices) {
      entries.push({
        date: inv.issueDate,
        reference: inv.invoiceNumber,
        type: 'INVOICE',
        description: inv.type === 'PROFORMA' ? 'Proforma Invoice' : 'Tax Invoice',
        debit: Number(inv.total || 0),
        credit: 0,
      })
      for (const p of inv.payments) {
        entries.push({
          date: p.paidAt,
          reference: p.reference || p.chequeNumber || inv.invoiceNumber,
          type: 'PAYMENT',
          description: `Payment (${p.method.replace(/_/g, ' ')}) — ${inv.invoiceNumber}`,
          debit: 0,
          credit: Number(p.amount || 0),
        })
      }
    }

    for (const cn of creditNotes) {
      entries.push({
        date: cn.issueDate,
        reference: cn.creditNoteNumber,
        type: 'CREDIT_NOTE',
        description: `Credit Note (${cn.reason.replace(/_/g, ' ')}) — ${cn.invoice?.invoiceNumber || ''}`,
        debit: 0,
        credit: Number(cn.total || 0),
      })
    }

    const statement = buildCustomerStatement(entries, fromDt, toDt)
    const aging = computeAgingBuckets(invoices, now)
    const currency = invoices[0]?.currency || org?.currency || 'AED'

    return {
      fromDate: fromStr,
      toDate: toStr,
      currency,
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
        id: contact.id,
        name: contact.name || contact.company || contact.phone || 'Customer',
        company: contact.company,
        phone: contact.phone,
        email: contact.email,
        trn: contact.trn,
        address: contact.address,
        creditLimit: Number((contact as any).creditLimit || 0),
      },
      ...statement,
      aging,
      holdingPdcs: pdcs.map(p => ({
        id: p.id,
        chequeNumber: p.chequeNumber,
        bankName: p.bankName,
        maturityDate: p.maturityDate.toISOString().slice(0, 10),
        amount: p.amount,
        status: p.status,
      })),
    }
  }

  async renderSoaPdf(orgId: string, contactId: string, query?: { from?: string; to?: string; lang?: 'EN' | 'EN_AR' }) {
    const data = await this.getStatement(orgId, contactId, query)
    const buffer = await this.soaPdf.renderSoa({
      language: query?.lang || 'EN',
      currency: data.currency,
      fromDate: data.fromDate,
      toDate: data.toDate,
      org: data.org,
      customer: data.customer,
      openingBalance: data.openingBalance,
      totalDebits: data.totalDebits,
      totalCredits: data.totalCredits,
      closingBalance: data.closingBalance,
      aging: data.aging,
      rows: data.rows,
      holdingPdcs: data.holdingPdcs,
    })
    const safeName = String(data.customer.company || data.customer.name || 'Customer')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 28)
    const langTag = query?.lang === 'EN_AR' ? '-EN-AR' : ''
    return { buffer, fileName: `SOA-${safeName}-${data.toDate}${langTag}.pdf`, data }
  }

  async sendSoa(orgId: string, contactId: string, body: { channel?: 'email' | 'whatsapp'; email?: string; from?: string; to?: string; lang?: 'EN' | 'EN_AR' }) {
    const { buffer, fileName, data } = await this.renderSoaPdf(orgId, contactId, {
      from: body?.from,
      to: body?.to,
      lang: body?.lang,
    })

    const summaryText =
      `Dear ${data.customer.company || data.customer.name},\n\n` +
      `Please find your Statement of Account (${data.fromDate} to ${data.toDate}) from ${data.org.name}.\n` +
      `Opening Balance: ${data.currency} ${data.openingBalance.toFixed(2)}\n` +
      `Total Invoiced: ${data.currency} ${data.totalDebits.toFixed(2)}\n` +
      `Total Paid / Credited: ${data.currency} ${data.totalCredits.toFixed(2)}\n` +
      `Closing Balance Due: ${data.currency} ${data.closingBalance.toFixed(2)}\n\n` +
      `Thank you for your business.`

    if (body?.channel === 'whatsapp') {
      const digits = String(data.customer.phone || '').replace(/[^0-9]/g, '')
      if (!digits) throw new BadRequestException('Customer does not have a phone number on file')
      return {
        channel: 'whatsapp',
        phone: data.customer.phone,
        whatsappUrl: `https://wa.me/${digits}?text=${encodeURIComponent(summaryText)}`,
        message: 'WhatsApp statement message prepared',
      }
    }

    const toEmail = String(body?.email || data.customer.email || '').trim()
    if (!toEmail || !toEmail.includes('@')) {
      throw new BadRequestException('A valid customer email address is required')
    }
    await this.email.sendEmail({
      to: toEmail,
      subject: `Statement of Account (${data.fromDate} – ${data.toDate}) — ${data.org.name}`,
      text: summaryText,
      html: `<p>Dear ${escapeHtml(data.customer.company || data.customer.name)},</p>
        <p>Please find attached your Statement of Account for <strong>${escapeHtml(data.fromDate)} to ${escapeHtml(data.toDate)}</strong>.</p>
        <p><strong>Closing Balance Due:</strong> ${escapeHtml(data.currency)} ${data.closingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
        <p>Best regards,<br/>${escapeHtml(data.org.name)}</p>`,
      attachments: [{ filename: fileName, content: buffer, contentType: 'application/pdf' }],
    })
    return { channel: 'email', email: toEmail, message: `Statement sent to ${toEmail}` }
  }

  async updateCreditLimit(orgId: string, contactId: string, creditLimitInput: number) {
    const limit = Number(creditLimitInput)
    if (!Number.isFinite(limit) || limit < 0 || limit > 100_000_000) {
      throw new BadRequestException('Credit limit must be between 0 and 100,000,000')
    }
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, orgId }, select: { id: true } })
    if (!contact) throw new NotFoundException('Customer not found in this workspace')
    return this.prisma.contact.update({
      where: { id: contact.id },
      data: { creditLimit: Number(limit.toFixed(2)) },
      select: { id: true, name: true, company: true, creditLimit: true },
    })
  }

  // ── 2. UAE FTA Tax Credit Notes ───────────────────────────────────────────

  private async nextCreditNoteNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.creditNote.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const c = `CN-${year}-${String(count + i).padStart(4, '0')}`
      const ex = await this.prisma.creditNote.findUnique({ where: { orgId_creditNoteNumber: { orgId, creditNoteNumber: c } }, select: { id: true } })
      if (!ex) return c
    }
    return `CN-${year}-${Date.now().toString().slice(-6)}`
  }

  async listCreditNotes(orgId: string, query?: { contactId?: string; invoiceId?: string }) {
    const where: any = { orgId }
    if (query?.contactId) where.contactId = query.contactId
    if (query?.invoiceId) where.invoiceId = query.invoiceId
    const data = await this.prisma.creditNote.findMany({
      where,
      include: {
        invoice: { select: { id: true, invoiceNumber: true, total: true, balanceDue: true } },
        contact: { select: { id: true, name: true, company: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    })
    return { data }
  }

  async createCreditNote(orgId: string, userId: string, body: any) {
    const invoiceId = String(body?.invoiceId || '').trim()
    if (!invoiceId) throw new BadRequestException('Invoice ID is required')
    const rawSubtotal = Number(body?.subtotal)
    if (!Number.isFinite(rawSubtotal) || rawSubtotal <= 0 || rawSubtotal > 50_000_000) {
      throw new BadRequestException('Credit subtotal must be greater than 0')
    }
    const vatRate = body?.vatRate !== undefined ? Number(body.vatRate) : 5
    const calc = computeCreditNoteTotals(rawSubtotal, vatRate)
    const rawReason = String(body?.reason || 'RETURN').toUpperCase()
    const reason = CREDIT_NOTE_REASONS.includes(rawReason as any) ? rawReason : 'OTHER'
    const creditNoteNumber = await this.nextCreditNoteNumber(orgId)

    return this.prisma.$transaction(async tx => {
      const inv = await tx.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } })
      if (!inv) throw new NotFoundException('Invoice not found')
      if (inv.status === 'VOID') throw new BadRequestException('Cannot issue a credit note against a voided invoice')
      if (calc.total > Number(inv.balanceDue) + 0.01) {
        throw new BadRequestException(`Credit note total (${calc.total}) exceeds remaining invoice balance (${inv.balanceDue})`)
      }

      const cn = await tx.creditNote.create({
        data: {
          orgId,
          invoiceId: inv.id,
          contactId: inv.contactId,
          creditNoteNumber,
          currency: inv.currency,
          subtotal: calc.subtotal,
          vatRate: calc.vatRate,
          vatAmount: calc.vatAmount,
          total: calc.total,
          reason,
          notes: body?.notes ? String(body.notes).trim().slice(0, 800) : null,
          status: 'ISSUED',
          createdById: userId,
        },
        include: {
          invoice: { select: { id: true, invoiceNumber: true } },
          contact: { select: { id: true, name: true, company: true } },
        },
      })

      const nextCredited = Number((Number(inv.creditedAmount || 0) + calc.total).toFixed(2))
      const nextBalance = Number(Math.max(0, Number(inv.total) - Number(inv.amountPaid) - nextCredited).toFixed(2))
      const nextStatus = computeInvoiceStatus(inv.total, Number(inv.amountPaid) + nextCredited, inv.status)

      await tx.commercialInvoice.update({
        where: { id: inv.id },
        data: { creditedAmount: nextCredited, balanceDue: nextBalance, status: nextStatus },
      })

      return cn
    })
  }

  async voidCreditNote(orgId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      const cn = await tx.creditNote.findFirst({ where: { id, orgId } })
      if (!cn) throw new NotFoundException('Credit note not found')
      if (cn.status === 'VOID') throw new BadRequestException('Credit note is already voided')

      const updated = await tx.creditNote.update({ where: { id: cn.id }, data: { status: 'VOID' } })
      const inv = await tx.commercialInvoice.findUnique({ where: { id: cn.invoiceId } })
      if (inv && inv.status !== 'VOID') {
        const agg = await tx.creditNote.aggregate({
          where: { orgId, invoiceId: inv.id, status: 'ISSUED' },
          _sum: { total: true },
        })
        const nextCredited = Number((agg._sum.total || 0).toFixed(2))
        const nextBalance = Number(Math.max(0, Number(inv.total) - Number(inv.amountPaid) - nextCredited).toFixed(2))
        const nextStatus = computeInvoiceStatus(inv.total, Number(inv.amountPaid) + nextCredited, inv.status)
        await tx.commercialInvoice.update({
          where: { id: inv.id },
          data: { creditedAmount: nextCredited, balanceDue: nextBalance, status: nextStatus },
        })
      }
      return updated
    })
  }

  async renderCreditNotePdf(orgId: string, id: string, lang: 'EN' | 'EN_AR' = 'EN') {
    const [cn, org, tpl] = await Promise.all([
      this.prisma.creditNote.findFirst({
        where: { id, orgId },
        include: { invoice: true },
      }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId }, select: { companyDisplayName: true, primaryColor: true, accentColor: true } }),
    ])
    if (!cn) throw new NotFoundException('Credit note not found')

    const buffer = await this.soaPdf.renderCreditNote({
      language: lang,
      creditNoteNumber: cn.creditNoteNumber,
      invoiceNumber: cn.invoice.invoiceNumber,
      issueDate: cn.issueDate,
      currency: cn.currency,
      status: cn.status,
      reason: cn.reason,
      notes: cn.notes,
      subtotal: cn.subtotal,
      vatRate: cn.vatRate,
      vatAmount: cn.vatAmount,
      total: cn.total,
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        phone: org?.phone,
        email: org?.email,
        address: org?.address,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      customer: {
        name: cn.invoice.customerName,
        company: cn.invoice.customerCompany,
        phone: cn.invoice.customerPhone,
        email: cn.invoice.customerEmail,
        trn: cn.invoice.customerTrn,
        address: cn.invoice.customerAddress,
      },
    })
    return { buffer, fileName: `${cn.creditNoteNumber}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf` }
  }

  // ── 3. Post-Dated Cheque (PDC) Vault & 3-Day Maturity Alerts ──────────────

  async listPdcs(orgId: string, query?: { status?: string; contactId?: string }) {
    const where: any = { orgId }
    if (query?.status && PDC_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    if (query?.contactId) where.contactId = query.contactId

    const rows = await this.prisma.postDatedCheque.findMany({
      where,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        invoice: { select: { id: true, invoiceNumber: true, balanceDue: true } },
      },
      orderBy: [{ maturityDate: 'asc' }],
      take: 250,
    })

    const now = new Date()
    let holdingTotal = 0
    let dueSoonCount = 0
    let clearedTotal = 0
    let bouncedTotal = 0

    const data = rows.map(r => {
      const urgency = classifyPdcUrgency(r.maturityDate, r.status, now)
      if (r.status === 'HOLDING' || r.status === 'DEPOSITED') holdingTotal += r.amount
      if ((r.status === 'HOLDING' || r.status === 'DEPOSITED') && (urgency === 'DUE_SOON' || urgency === 'OVERDUE')) dueSoonCount++
      if (r.status === 'CLEARED') clearedTotal += r.amount
      if (r.status === 'BOUNCED') bouncedTotal += r.amount
      return { ...r, urgency }
    })

    return {
      data,
      summary: {
        holdingTotal: Number(holdingTotal.toFixed(2)),
        dueSoonCount,
        clearedTotal: Number(clearedTotal.toFixed(2)),
        bouncedTotal: Number(bouncedTotal.toFixed(2)),
        totalCount: data.length,
      },
    }
  }

  async createPdc(orgId: string, userId: string, body: any) {
    const chequeNumber = String(body?.chequeNumber || '').trim().slice(0, 60)
    const bankName = String(body?.bankName || '').trim().slice(0, 100)
    if (!chequeNumber) throw new BadRequestException('Cheque number is required')
    if (!bankName) throw new BadRequestException('Bank name is required')
    const amount = Number(body?.amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
      throw new BadRequestException('Cheque amount must be greater than 0')
    }
    const maturityDate = new Date(body?.maturityDate)
    if (!body?.maturityDate || Number.isNaN(maturityDate.getTime())) {
      throw new BadRequestException('Valid maturity / deposit date is required')
    }

    let contactId: string | null = body?.contactId || null
    let invoiceId: string | null = body?.invoiceId || null
    let currency = String(body?.currency || 'AED').toUpperCase().slice(0, 6)

    if (invoiceId) {
      const inv = await this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, orgId } })
      if (!inv) throw new NotFoundException('Linked invoice not found')
      contactId = contactId || inv.contactId
      currency = inv.currency
    } else if (contactId) {
      const c = await this.prisma.contact.findFirst({ where: { id: contactId, orgId }, select: { id: true } })
      if (!c) throw new NotFoundException('Linked customer not found')
    }

    return this.prisma.postDatedCheque.create({
      data: {
        orgId,
        contactId,
        invoiceId,
        chequeNumber,
        bankName,
        drawerName: body?.drawerName ? String(body.drawerName).trim().slice(0, 120) : null,
        amount: Number(amount.toFixed(2)),
        currency,
        maturityDate,
        notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
        status: 'HOLDING',
        createdById: userId,
      },
      include: {
        contact: { select: { id: true, name: true, company: true } },
        invoice: { select: { id: true, invoiceNumber: true } },
      },
    })
  }

  async updatePdcStatus(orgId: string, id: string, userId: string, body: { status: string; bounceReason?: string; notes?: string }) {
    const nextStatus = String(body?.status || '').toUpperCase()
    if (!PDC_STATUSES.includes(nextStatus as any)) {
      throw new BadRequestException('Invalid PDC status')
    }

    const updated = await this.prisma.$transaction(async tx => {
      const pdc = await tx.postDatedCheque.findFirst({ where: { id, orgId } })
      if (!pdc) throw new NotFoundException('Post-dated cheque not found')

      let paymentId = pdc.paymentId

      // Auto-record InvoicePayment when PDC clears against a linked invoice
      if (nextStatus === 'CLEARED' && pdc.status !== 'CLEARED' && pdc.invoiceId && !paymentId) {
        const inv = await tx.commercialInvoice.findFirst({ where: { id: pdc.invoiceId, orgId } })
        if (inv && inv.status !== 'VOID') {
          const payAmt = Number(Math.min(pdc.amount, Math.max(0, inv.balanceDue)).toFixed(2))
          if (payAmt > 0) {
            const pay = await tx.invoicePayment.create({
              data: {
                orgId,
                invoiceId: inv.id,
                amount: payAmt,
                method: 'CHEQUE',
                reference: `PDC ${pdc.chequeNumber} (${pdc.bankName})`,
                chequeNumber: pdc.chequeNumber,
                chequeDate: pdc.maturityDate,
                paidAt: new Date(),
                notes: 'Auto-recorded on PDC clearance',
                recordedById: userId,
              },
            })
            paymentId = pay.id
            const agg = await tx.invoicePayment.aggregate({ where: { orgId, invoiceId: inv.id }, _sum: { amount: true } })
            const amountPaid = Number((agg._sum.amount || 0).toFixed(2))
            const credited = Number(inv.creditedAmount || 0)
            const balanceDue = Number(Math.max(0, Number(inv.total) - amountPaid - credited).toFixed(2))
            const status = computeInvoiceStatus(inv.total, amountPaid + credited, inv.status)
            await tx.commercialInvoice.update({ where: { id: inv.id }, data: { amountPaid, balanceDue, status } })
          }
        }
      }

      // If a previously CLEARED cheque bounces, atomically reverse the linked payment
      if (nextStatus === 'BOUNCED' && paymentId && pdc.invoiceId) {
        await tx.invoicePayment.deleteMany({ where: { id: paymentId, orgId } })
        paymentId = null
        const inv = await tx.commercialInvoice.findFirst({ where: { id: pdc.invoiceId, orgId } })
        if (inv && inv.status !== 'VOID') {
          const agg = await tx.invoicePayment.aggregate({ where: { orgId, invoiceId: inv.id }, _sum: { amount: true } })
          const amountPaid = Number((agg._sum.amount || 0).toFixed(2))
          const credited = Number(inv.creditedAmount || 0)
          const balanceDue = Number(Math.max(0, Number(inv.total) - amountPaid - credited).toFixed(2))
          const status = computeInvoiceStatus(inv.total, amountPaid + credited, inv.status)
          await tx.commercialInvoice.update({ where: { id: inv.id }, data: { amountPaid, balanceDue, status } })
        }
      }

      return tx.postDatedCheque.update({
        where: { id: pdc.id },
        data: {
          status: nextStatus,
          paymentId,
          depositDate: nextStatus === 'DEPOSITED' ? new Date() : pdc.depositDate,
          bounceReason: nextStatus === 'BOUNCED' ? (body?.bounceReason ? String(body.bounceReason).trim().slice(0, 300) : 'Returned unpaid') : pdc.bounceReason,
          ...(body?.notes !== undefined ? { notes: body.notes ? String(body.notes).trim().slice(0, 500) : null } : {}),
        },
        include: {
          contact: { select: { id: true, name: true, company: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
      })
    })

    // Alert managers & CEO immediately if a cheque bounces
    if (nextStatus === 'BOUNCED') {
      const reviewers = await this.prisma.membership.findMany({
        where: { orgId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, status: 'ACTIVE' },
        select: { userId: true },
      })
      const cust = updated.contact?.company || updated.contact?.name || updated.drawerName || 'Customer'
      await Promise.all(
        reviewers.map(r =>
          this.notifications
            .create(
              orgId,
              r.userId,
              'SYSTEM',
              `Cheque Bounced: #${updated.chequeNumber}`,
              `${cust} — ${updated.currency} ${updated.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${updated.bankName}). Reason: ${updated.bounceReason || 'Returned unpaid'}.`,
            )
            .catch(() => undefined),
        ),
      )
    }

    return updated
  }

  async deletePdc(orgId: string, id: string) {
    const pdc = await this.prisma.postDatedCheque.findFirst({ where: { id, orgId } })
    if (!pdc) throw new NotFoundException('Post-dated cheque not found')
    if (pdc.status === 'CLEARED') {
      throw new BadRequestException('Cleared cheques cannot be deleted; mark as bounced if returned')
    }
    await this.prisma.postDatedCheque.delete({ where: { id: pdc.id } })
    return { message: 'Post-dated cheque deleted' }
  }

  /** Automated daily 9:00 AM UAE (05:00 UTC) check for PDCs maturing within 3 days. */
  @Cron('0 5 * * *')
  async scheduledMaturitySweep() {
    try {
      const res = await this.runMaturityReminders()
      if (res.alertsSent > 0) {
        this.logger.log(`PDC Maturity Sweep: sent ${res.alertsSent} alert(s) for ${res.chequesFlagged} cheque(s)`)
      }
    } catch (err) {
      this.logger.error(`PDC Maturity Sweep failed: ${(err as Error)?.message}`)
    }
  }

  async runMaturityReminders(orgIdFilter?: string) {
    const horizon = new Date(Date.now() + 3 * 86_400_000)
    const dueCheques = await this.prisma.postDatedCheque.findMany({
      where: {
        ...(orgIdFilter ? { orgId: orgIdFilter } : {}),
        status: 'HOLDING',
        reminderSentAt: null,
        maturityDate: { lte: horizon },
      },
      include: {
        contact: { select: { name: true, company: true } },
      },
      take: 200,
    })

    if (!dueCheques.length) return { chequesFlagged: 0, alertsSent: 0 }

    const orgIds = Array.from(new Set(dueCheques.map(c => c.orgId)))
    const reviewers = await this.prisma.membership.findMany({
      where: { orgId: { in: orgIds }, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, status: 'ACTIVE' },
      select: { orgId: true, userId: true },
    })
    const reviewersByOrg = new Map<string, string[]>()
    for (const r of reviewers) {
      const list = reviewersByOrg.get(r.orgId) || []
      list.push(r.userId)
      reviewersByOrg.set(r.orgId, list)
    }

    let alertsSent = 0
    const notifJobs: Promise<unknown>[] = []
    for (const chq of dueCheques) {
      const targets = reviewersByOrg.get(chq.orgId) || []
      const cust = chq.contact?.company || chq.contact?.name || chq.drawerName || 'Customer'
      const dueStr = chq.maturityDate.toISOString().slice(0, 10)
      for (const uid of targets) {
        alertsSent++
        notifJobs.push(
          this.notifications.create(
            chq.orgId,
            uid,
            'SYSTEM',
            `PDC Deposit Reminder: #${chq.chequeNumber}`,
            `${cust} — ${chq.currency} ${chq.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${chq.bankName}) matures on ${dueStr}.`,
          ).catch(() => undefined),
        )
      }
    }
    if (notifJobs.length) await Promise.all(notifJobs)

    const now = new Date()
    if (typeof (this.prisma.postDatedCheque as any).updateMany === 'function') {
      await (this.prisma.postDatedCheque as any).updateMany({
        where: { id: { in: dueCheques.map(c => c.id) } },
        data: { reminderSentAt: now },
      })
    } else {
      await Promise.all(
        dueCheques.map(chq =>
          this.prisma.postDatedCheque.update({
            where: { id: chq.id },
            data: { reminderSentAt: now },
          }),
        ),
      )
    }

    return { chequesFlagged: dueCheques.length, alertsSent }
  }
}
