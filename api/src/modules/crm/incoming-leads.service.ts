import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'

function normalizePhone(raw: unknown): string | null {
  const digits = String(raw || '').replace(/[^\d+]/g, '')
  const clean = digits.startsWith('+') ? `+${digits.slice(1).replace(/\D/g, '')}` : `+${digits.replace(/\D/g, '')}`
  return clean.length >= 8 && clean.length <= 16 ? clean : null
}

export const INCOMING_CHANNELS = ['WHATSAPP', 'EMAIL', 'META_ADS', 'WEBSITE_CHAT', 'WEBSITE_FORM', 'OTHER'] as const
export const INCOMING_STATUSES = ['ON_HOLD', 'APPROVED', 'REJECTED', 'SPAM'] as const

const BUYER_SIGNALS = [
  'quote', 'quotation', 'price', 'pricing', 'cost', 'machine', 'machinery', 'equipment',
  'generator', 'cnc', 'lathe', 'compressor', 'forklift', 'excavator', 'buy', 'purchase',
  'order', 'invoice', 'proforma', 'catalog', 'catalogue', 'available', 'stock', 'delivery',
  'shipping', 'specs', 'specification', 'interested', 'inquiry', 'enquiry', 'need', 'looking for',
  'aed', 'omr', 'pkr', 'dubai', 'oman', 'muscat', 'sharjah', 'abu dhabi', 'lahore', 'karachi',
  'demo', 'visit', 'showroom', 'warehouse', 'spare parts', 'warranty',
]

const SPAM_SIGNALS = [
  'unsubscribe', 'seo services', 'backlinks', 'guest post', 'rank your website',
  'lottery', 'crypto', 'forex', 'bitcoin', 'casino', 'viagra', 'loan offer',
  'out of office', 'auto-reply', 'automatic reply', 'noreply', 'no-reply',
  'newsletter', 'promotional offer', 'web design agency', 'grow your followers',
]

export function classifyIncomingLead(input: {
  message: string
  channel?: string
  contactName?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  company?: string | null
}): { aiConfidence: number; aiVerdict: 'LEAD' | 'UNCERTAIN' | 'SPAM'; aiReason: string } {
  const text = `${input.message || ''} ${input.company || ''}`.toLowerCase()
  const email = (input.contactEmail || '').toLowerCase()

  const spamHits = SPAM_SIGNALS.filter(s => text.includes(s) || email.includes(s))
  const buyerHits = BUYER_SIGNALS.filter(s => text.includes(s))

  if (spamHits.length > 0 && buyerHits.length === 0) {
    return {
      aiConfidence: Math.max(5, 22 - spamHits.length * 5),
      aiVerdict: 'SPAM',
      aiReason: `Flagged as spam/automated (${spamHits.slice(0, 3).join(', ')})`,
    }
  }

  let confidence = 45
  confidence += Math.min(42, buyerHits.length * 14)
  if (input.contactPhone) confidence += 6
  if (input.contactEmail && !/noreply|no-reply/.test(email)) confidence += 4
  if (input.company) confidence += 4
  if (input.channel === 'META_ADS' || input.channel === 'WEBSITE_FORM') confidence += 6
  if (spamHits.length > 0) confidence -= 25
  confidence = Math.max(8, Math.min(98, confidence))

  if (confidence >= 72) {
    return {
      aiConfidence: confidence,
      aiVerdict: 'LEAD',
      aiReason: buyerHits.length
        ? `High buying intent detected (${buyerHits.slice(0, 4).join(', ')})`
        : 'Structured inquiry with valid contact details',
    }
  }
  if (confidence <= 30) {
    return {
      aiConfidence: confidence,
      aiVerdict: 'SPAM',
      aiReason: 'Low relevance / promotional or automated message',
    }
  }
  return {
    aiConfidence: confidence,
    aiVerdict: 'UNCERTAIN',
    aiReason: buyerHits.length
      ? `Possible inquiry (${buyerHits.slice(0, 2).join(', ')}) — review recommended`
      : 'Ambiguous message — held for human approval',
  }
}

@Injectable()
export class IncomingLeadsService {
  constructor(private prisma: PrismaService) {}

  async list(orgId: string, query: { status?: string; channel?: string; search?: string }) {
    const where: any = { orgId }
    const st = String(query.status || '').toUpperCase()
    if (st && st !== 'ALL' && INCOMING_STATUSES.includes(st as any)) where.status = st
    const ch = String(query.channel || '').toUpperCase()
    if (ch && ch !== 'ALL' && INCOMING_CHANNELS.includes(ch as any)) where.channel = ch
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { contactName: { contains: s, mode: 'insensitive' } },
        { contactPhone: { contains: s, mode: 'insensitive' } },
        { contactEmail: { contains: s, mode: 'insensitive' } },
        { company: { contains: s, mode: 'insensitive' } },
        { message: { contains: s, mode: 'insensitive' } },
      ]
    }

    const [rows, countsRaw] = await Promise.all([
      this.prisma.incomingLead.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        take: 250,
      }),
      this.prisma.incomingLead.groupBy({
        by: ['status'],
        where: { orgId },
        _count: { _all: true },
      }),
    ])

    const counts = { all: 0, onHold: 0, approved: 0, rejected: 0, spam: 0 }
    for (const c of countsRaw) {
      counts.all += c._count._all
      if (c.status === 'ON_HOLD') counts.onHold = c._count._all
      else if (c.status === 'APPROVED') counts.approved = c._count._all
      else if (c.status === 'REJECTED') counts.rejected = c._count._all
      else if (c.status === 'SPAM') counts.spam = c._count._all
    }
    return { data: rows, counts }
  }

  async ingest(orgId: string, body: any, actorId?: string) {
    const message = String(body?.message || '').trim().slice(0, 4000)
    if (!message) throw new BadRequestException('Inquiry message is required')

    const channel = INCOMING_CHANNELS.includes(String(body?.channel || 'WHATSAPP').toUpperCase() as any)
      ? String(body.channel).toUpperCase()
      : 'WHATSAPP'
    const contactName = body?.contactName ? String(body.contactName).trim().slice(0, 120) : null
    const contactPhone = body?.contactPhone ? String(body.contactPhone).trim().slice(0, 40) : null
    const contactEmail = body?.contactEmail ? String(body.contactEmail).trim().slice(0, 160) : null
    const company = body?.company ? String(body.company).trim().slice(0, 140) : null
    const sourceLabel = body?.sourceLabel ? String(body.sourceLabel).trim().slice(0, 120) : channel.replace(/_/g, ' ')

    const ai = classifyIncomingLead({ message, channel, contactName, contactEmail, contactPhone, company })
    const initialStatus = ai.aiVerdict === 'SPAM' ? 'SPAM' : 'ON_HOLD'

    const record = await this.prisma.incomingLead.create({
      data: {
        orgId,
        channel,
        sourceLabel,
        contactName,
        contactPhone,
        contactEmail,
        company,
        message,
        status: initialStatus,
        aiConfidence: ai.aiConfidence,
        aiVerdict: ai.aiVerdict,
        aiReason: ai.aiReason,
      },
    })

    if (body?.autoApprove && ai.aiVerdict === 'LEAD' && ai.aiConfidence >= 75) {
      return this.approve(orgId, record.id, actorId, { createDeal: body?.createDeal !== false })
    }
    return record
  }

  async approve(orgId: string, id: string, actorId?: string, opts?: { createDeal?: boolean; assigneeId?: string }) {
    const item = await this.prisma.incomingLead.findFirst({ where: { id, orgId } })
    if (!item) throw new NotFoundException('Incoming lead not found')
    if (item.status === 'APPROVED' && item.leadId) return item

    // Find or create Contact cleanly
    const cleanPhone = item.contactPhone ? normalizePhone(item.contactPhone) : null
    let contact = null as any
    if (cleanPhone) {
      contact = await this.prisma.contact.findFirst({ where: { orgId, phone: cleanPhone } })
    }
    if (!contact && item.contactEmail) {
      contact = await this.prisma.contact.findFirst({ where: { orgId, email: item.contactEmail } })
    }
    if (!contact) {
      contact = await this.prisma.contact.create({
        data: {
          orgId,
          name: item.contactName || item.company || item.contactEmail || item.contactPhone || 'Incoming Inquiry',
          phone: cleanPhone,
          email: item.contactEmail || null,
          company: item.company || null,
          lifecycleStage: 'NEW_LEAD',
          notes: `Captured via ${item.channel}: ${item.message.slice(0, 500)}`,
        },
      })
    }

    const leadTitle = `${item.company || item.contactName || 'Inquiry'} — ${item.channel.replace(/_/g, ' ')}`.slice(0, 180)
    const lead = await this.prisma.lead.create({
      data: {
        orgId,
        contactId: contact.id,
        assigneeId: opts?.assigneeId || actorId || null,
        title: leadTitle,
        status: 'NEW',
        notes: `[${item.channel}] ${item.message}`.slice(0, 4000),
      },
    })

    let dealId: string | null = null
    if (opts?.createDeal !== false) {
      const deal = await this.prisma.deal.create({
        data: {
          orgId,
          leadId: lead.id,
          title: leadTitle,
          stage: 'new',
        },
      })
      dealId = deal.id
    }

    return this.prisma.incomingLead.update({
      where: { id },
      data: {
        status: 'APPROVED',
        contactId: contact.id,
        leadId: lead.id,
        dealId,
        reviewedById: actorId || null,
        reviewedAt: new Date(),
      },
    })
  }

  async reject(orgId: string, id: string, actorId?: string, asSpam = false) {
    const item = await this.prisma.incomingLead.findFirst({ where: { id, orgId } })
    if (!item) throw new NotFoundException('Incoming lead not found')
    return this.prisma.incomingLead.update({
      where: { id },
      data: {
        status: asSpam ? 'SPAM' : 'REJECTED',
        reviewedById: actorId || null,
        reviewedAt: new Date(),
      },
    })
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.incomingLead.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Incoming lead not found')
    return { message: 'Incoming lead deleted' }
  }
}
