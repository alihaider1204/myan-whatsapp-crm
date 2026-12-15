import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common'
import { randomBytes } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { amountInWords } from './quotation-pdf.service'
import { QuotationsService } from './quotations.service'

const MAX_SIGNATURE_LEN = 260_000

export function sanitizePublicQuotation(q: any, org: any, template: any) {
  const rawItems = Array.isArray(q.items) ? q.items : []
  const items = rawItems.map((it: any) => ({
    sku: it.sku || null,
    name: it.name || 'Item',
    category: it.category || null,
    description: it.description || null,
    specs: Array.isArray(it.specs) ? it.specs : [],
    quantity: Number(it.quantity || 1),
    unitPrice: Number(it.unitPrice || 0),
    vatRate: Number(it.vatRate || 0),
    vatAmount: Number(it.vatAmount || 0),
    netAmount: Number(it.netAmount ?? Number(it.quantity || 1) * Number(it.unitPrice || 0)),
  }))

  return {
    quoteNumber: q.quoteNumber,
    currentRevision: q.currentRevision,
    status: q.status,
    currency: q.currency,
    subtotal: Number(q.subtotal || 0),
    discountPercent: Number(q.discountPercent || 0),
    discountAmount: Number(q.discountAmount || 0),
    totalExclVat: Number(q.totalExclVat || Math.max(0, Number(q.subtotal || 0) - Number(q.discountAmount || 0))),
    vatAmount: Number(q.vatAmount || 0),
    total: Number(q.total || 0),
    amountInWords: amountInWords(Number(q.total || 0), q.currency || 'AED'),
    validUntil: q.validUntil,
    paymentTerms: q.paymentTerms || null,
    notes: q.notes || null,
    createdAt: q.createdAt,
    customer: {
      name: q.contact?.name || null,
      company: q.customerCompany || q.contact?.company || null,
      phone: q.contact?.phone || null,
      email: q.contact?.email || null,
      trn: q.customerTrn || q.contact?.trn || null,
      address: q.customerAddress || q.contact?.address || null,
    },
    org: {
      name: template?.companyDisplayName || org?.name || 'Company',
      tagline: template?.tagline || null,
      primaryColor: template?.primaryColor || '#0F172A',
      accentColor: template?.accentColor || '#059669',
      logoUrl: template?.logoUrl || null,
      trn: org?.trn || null,
      tradeLicenseNumber: org?.tradeLicenseNumber || null,
      phone: org?.phone || null,
      email: org?.email || null,
      address: org?.address || null,
      bankDetails: org?.bankDetails || null,
      termsAndConditions: template?.termsAndConditions || null,
    },
    items,
    signature: q.signedAt
      ? {
          signedByName: q.signedByName,
          signedByTitle: q.signedByTitle,
          poNumber: q.signedPoNumber,
          signatureDataUrl: q.signatureDataUrl,
          signedAt: q.signedAt,
        }
      : null,
    revisionRequestNote: q.revisionRequestNote || null,
    canRespond: ['DRAFT', 'APPROVED', 'SENT'].includes(q.status),
  }
}

export function validateSignatureDataUrl(raw?: string | null): string | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (!s) return null
  if (s.length > MAX_SIGNATURE_LEN) {
    throw new BadRequestException('Signature image is too large')
  }
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(s)) {
    throw new BadRequestException('Signature must be a valid PNG data URL')
  }
  return s
}

@Injectable()
export class PublicQuotationsService {
  constructor(
    private prisma: PrismaService,
    private quotations: QuotationsService,
    private notifications: NotificationsService,
  ) {}

  async ensureShareToken(orgId: string, quotationId: string, scopedAgentId?: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id: quotationId, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
      select: { id: true, quoteNumber: true, status: true, publicToken: true, publicViewCount: true, publicViewedAt: true },
    })
    if (!q) throw new NotFoundException('Quotation not found')
    if (q.status === 'PENDING_APPROVAL' || q.status === 'REJECTED') {
      throw new ForbiddenException('Quotation must be approved before generating a customer share link')
    }
    let token = q.publicToken
    if (!token) {
      token = randomBytes(24).toString('hex')
      await this.prisma.quotation.update({ where: { id: q.id }, data: { publicToken: token } })
    }
    return {
      token,
      path: `/q/${token}`,
      publicViewCount: q.publicViewCount,
      publicViewedAt: q.publicViewedAt,
    }
  }

  private async findByTokenOrThrow(token: string) {
    const clean = String(token || '').trim()
    if (!/^[a-f0-9]{32,64}$/i.test(clean)) {
      throw new NotFoundException('Quotation link is invalid or expired')
    }
    const q = await this.prisma.quotation.findUnique({
      where: { publicToken: clean },
      include: { contact: { select: { name: true, company: true, phone: true, email: true, trn: true, address: true } } },
    })
    if (!q) throw new NotFoundException('Quotation link is invalid or expired')
    return q
  }

  async getPublicView(token: string) {
    const q = await this.findByTokenOrThrow(token)
    const [org, tpl] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: q.orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId: q.orgId } }),
    ])
    // Record view non-blocking
    await this.prisma.quotation.update({
      where: { id: q.id },
      data: { publicViewCount: { increment: 1 }, publicViewedAt: new Date() },
    }).catch(() => undefined)

    return sanitizePublicQuotation(q, org, tpl)
  }

  async getPublicPdf(token: string, mode: 'compact' | 'brochure' = 'brochure') {
    const q = await this.findByTokenOrThrow(token)
    return this.quotations.getPdfBuffer(q.orgId, q.id, undefined, undefined, mode)
  }

  async acceptAndSign(token: string, body: any, clientIp?: string) {
    const q = await this.findByTokenOrThrow(token)
    if (q.status === 'ACCEPTED') {
      throw new BadRequestException('This quotation has already been accepted and signed')
    }
    if (!['DRAFT', 'APPROVED', 'SENT'].includes(q.status)) {
      throw new BadRequestException(`This quotation cannot be accepted in status ${q.status}`)
    }
    const signedByName = String(body?.signedByName || '').trim().slice(0, 120)
    if (!signedByName) throw new BadRequestException('Please enter your full name to sign')
    const signedByTitle = body?.signedByTitle ? String(body.signedByTitle).trim().slice(0, 120) : null
    const signedPoNumber = body?.poNumber ? String(body.poNumber).trim().slice(0, 80) : null
    const signatureDataUrl = validateSignatureDataUrl(body?.signatureDataUrl)
    const now = new Date()

    const updated = await this.prisma.quotation.update({
      where: { id: q.id },
      data: {
        status: 'ACCEPTED',
        acceptedAt: now,
        signedByName,
        signedByTitle,
        signedPoNumber,
        signatureDataUrl,
        signedIp: clientIp ? String(clientIp).slice(0, 64) : null,
        signedAt: now,
      },
      include: { contact: { select: { name: true, company: true, phone: true, email: true, trn: true, address: true } } },
    })

    // Notify creator + owners
    const owners = await this.prisma.membership.findMany({
      where: { orgId: q.orgId, role: 'OWNER', status: 'ACTIVE' },
      select: { userId: true },
    })
    const notifyIds = new Set<string>([q.createdById, ...owners.map(o => o.userId)].filter(Boolean))
    for (const userId of notifyIds) {
      await this.notifications.create(
        q.orgId,
        userId,
        'SYSTEM',
        `Quotation ${q.quoteNumber} Accepted & E-Signed`,
        `${signedByName}${q.customerCompany ? ` (${q.customerCompany})` : ''} accepted and signed ${q.quoteNumber}${signedPoNumber ? ` · PO #${signedPoNumber}` : ''}.`,
        { quotationId: q.id },
      ).catch(() => undefined)
    }

    const [org, tpl] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: q.orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId: q.orgId } }),
    ])
    return sanitizePublicQuotation(updated, org, tpl)
  }

  async requestRevision(token: string, body: any) {
    const q = await this.findByTokenOrThrow(token)
    if (!['DRAFT', 'APPROVED', 'SENT'].includes(q.status)) {
      throw new BadRequestException('Revision cannot be requested for this quotation')
    }
    const note = String(body?.note || '').trim().slice(0, 1000)
    if (!note) throw new BadRequestException('Please enter what you would like revised')

    const updated = await this.prisma.quotation.update({
      where: { id: q.id },
      data: { revisionRequestNote: note },
      include: { contact: { select: { name: true, company: true, phone: true, email: true, trn: true, address: true } } },
    })

    await this.notifications.create(
      q.orgId,
      q.createdById,
      'SYSTEM',
      `Revision Requested on ${q.quoteNumber}`,
      `${q.customerCompany || 'Customer'} requested a revision: "${note.slice(0, 160)}"`,
      { quotationId: q.id },
    ).catch(() => undefined)

    const [org, tpl] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: q.orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId: q.orgId } }),
    ])
    return sanitizePublicQuotation(updated, org, tpl)
  }
}
