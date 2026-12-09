import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import axios from 'axios'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { NotificationsService } from '../notifications/notifications.service'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'
import { WhatsappService } from '../whatsapp/whatsapp.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'

const LIST_INCLUDE = {
  contact: {
    select: {
      id: true, name: true, company: true, phone: true, email: true, avatarUrl: true, tags: true, subscribed: true, lifecycleStage: true,
      identities: { select: { channel: true, externalId: true, displayName: true, username: true } },
    },
  },
  assignee: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
  labels: { include: { label: true } },
} satisfies Prisma.ConversationInclude

const STATUSES = ['OPEN', 'PENDING', 'RESOLVED', 'ARCHIVED']

@Injectable()
export class ConversationsService {
  constructor(
    private prisma: PrismaService,
    private gateway: ChatGateway,
    @Optional() private notifications?: NotificationsService,
    @Optional() private outbound?: OutboundWebhookService,
    @Optional() private whatsapp?: WhatsappService,
    @Optional() private config?: ConfigService,
  ) {}

  async list(orgId: string, query: any, userId?: string, scopedAgentId?: string) {
    const { skip, take } = paginate(query)
    const where: Prisma.ConversationWhereInput = { orgId }
    const now = new Date()

    const status = String(query.status || '').toUpperCase()
    if (status === 'SNOOZED') {
      where.snoozedUntil = { gt: now }
    } else if (STATUSES.includes(status)) {
      where.status = status as any
      if (status === 'OPEN') where.AND = [{ OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] }]
    } else if (status === 'ALL') {
      /* no status filter */
    } else {
      where.status = { in: ['OPEN', 'PENDING'] }
      where.AND = [{ OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] }]
    }

    if (scopedAgentId) where.assigneeId = scopedAgentId
    else if (query.assigneeId === 'me' && userId) where.assigneeId = userId
    else if (query.assigneeId === 'unassigned') where.assigneeId = null
    else if (query.assigneeId) where.assigneeId = String(query.assigneeId)
    if (query.unread === 'true') where.unreadCount = { gt: 0 }
    if (query.channel) where.channel = String(query.channel).toLowerCase()
    if (query.contactId) where.contactId = String(query.contactId)
    if (query.lifecycleStage) {
      const st = String(query.lifecycleStage).toUpperCase()
      if (['NEW_LEAD', 'HOT_LEAD', 'PAYMENT', 'CUSTOMER'].includes(st)) where.contact = { lifecycleStage: st }
    }
    if (query.label) where.labels = { some: { label: { name: String(query.label) } } }
    if (query.search) {
      const search = String(query.search).slice(0, 100)
      const digits = search.replace(/\D/g, '')
      where.OR = [
        { contact: { name: { contains: search, mode: 'insensitive' } } },
        ...(digits.length >= 3 ? [{ contact: { phone: { contains: digits } } }] : []),
        { contact: { email: { contains: search, mode: 'insensitive' } } },
        { contact: { identities: { some: { username: { contains: search, mode: 'insensitive' } } } } },
        { lastMessageText: { contains: search, mode: 'insensitive' } },
      ]
    }

    const [data, total, unreadTotal] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ isPinned: 'desc' }, { lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.conversation.count({ where }),
      this.prisma.conversation.count({
        where: {
          orgId,
          ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}),
          status: { in: ['OPEN', 'PENDING'] },
          unreadCount: { gt: 0 },
        },
      }),
    ])
    return { ...buildPaginatedResult(data, total, query), unreadTotal }
  }

  async findOne(orgId: string, id: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      include: {
        contact: { include: { identities: { select: { channel: true, externalId: true, displayName: true, username: true } } } },
        assignee: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
        labels: { include: { label: true } },
        wabaAccount: { select: { id: true, phoneNumber: true, displayName: true } },
        metaPageAccount: { select: { id: true, pageId: true, pageName: true, instagramUsername: true, instagramBusinessAccountId: true } },
      },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    return conv
  }

  private emitConversation(orgId: string, assigneeId: string | null | undefined, event: string, data: any) {
    if (this.gateway.emitToConversationMembers) this.gateway.emitToConversationMembers(orgId, assigneeId, event, data)
    else this.gateway.emitToOrg(orgId, event, data)
  }

  /** All updates go through here: always scoped to the organisation (and assigned agent when scoped). */
  private async applyUpdate(
    orgId: string,
    id: string,
    data: Prisma.ConversationUpdateManyMutationInput & { assigneeId?: string | null },
    scopedAgentId?: string,
  ) {
    const scopeWhere = { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) }
    await this.prisma.$transaction(async tx => {
      if (data.status === 'RESOLVED') {
        const transition = await tx.conversation.updateMany({ where: { ...scopeWhere, status: { not: 'RESOLVED' } }, data })
        if (transition.count) {
          const conv = await tx.conversation.findUnique({ where: { id }, select: { assigneeId: true } })
          await tx.conversationResolution.create({ data: { orgId, conversationId: id, assigneeId: conv.assigneeId } })
        }
      }
      const result = await tx.conversation.updateMany({ where: scopeWhere, data })
      if (!result.count) throw new NotFoundException('Conversation not found')
    })
    const conv = await this.prisma.conversation.findUnique({ where: { id }, include: LIST_INCLUDE })
    this.emitConversation(orgId, conv?.assigneeId, 'conversation:updated', conv)
    return conv
  }

  async update(orgId: string, id: string, body: any, scopedAgentId?: string) {
    const data: Record<string, any> = {}
    if (body?.status !== undefined) {
      const status = String(body.status).toUpperCase()
      if (!STATUSES.includes(status)) throw new BadRequestException('Invalid status')
      data.status = status
      data.isArchived = status === 'ARCHIVED'
    }
    if (body?.isPinned !== undefined) data.isPinned = !!body.isPinned
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to update')
    return this.applyUpdate(orgId, id, data, scopedAgentId)
  }

  async assign(orgId: string, id: string, assigneeId: string | null, actorId?: string) {
    const previous = await this.prisma.conversation.findFirst({ where: { id, orgId }, select: { assigneeId: true } })
    if (!previous) throw new NotFoundException('Conversation not found')
    if (assigneeId) {
      const member = await this.prisma.membership.findFirst({ where: { orgId, userId: assigneeId, status: 'ACTIVE' } })
      if (!member) throw new BadRequestException('Assignee is not an active member of this workspace')
    }
    const conv = await this.applyUpdate(orgId, id, {
      assigneeId: assigneeId || null,
      assignedAt: assigneeId ? new Date() : null,
      ...(!assigneeId ? { slaDueAt: null } : {}),
    })
    if (previous.assigneeId && previous.assigneeId !== assigneeId) {
      this.gateway.emitToUser(previous.assigneeId, 'conversation:updated', { id, assigneeId: assigneeId || null })
    }
    if (assigneeId && assigneeId !== actorId && this.notifications) {
      await this.notifications.create(orgId, assigneeId, 'ASSIGNED', 'Conversation assigned to you', conv.contact?.name || conv.contact?.phone || 'Customer', {
        conversationId: id,
      })
    }
    this.outbound?.emit(orgId, 'conversation.assigned', { conversationId: id, assigneeId }).catch(() => undefined)
    return conv
  }

  async resolve(orgId: string, id: string, scopedAgentId?: string) {
    const conv = await this.applyUpdate(orgId, id, { status: 'RESOLVED', unreadCount: 0, slaDueAt: null }, scopedAgentId)
    this.outbound?.emit(orgId, 'conversation.resolved', { conversationId: id }).catch(() => undefined)
    return conv
  }

  async reopen(orgId: string, id: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    // Only one open conversation per contact & channel
    const other = await this.prisma.conversation.findFirst({
      where: { orgId, contactId: conv.contactId, channel: conv.channel, status: { in: ['OPEN', 'PENDING'] }, id: { not: id } },
    })
    if (other) throw new BadRequestException('This contact already has an open conversation on this channel')
    return this.applyUpdate(orgId, id, { status: 'OPEN', isArchived: false }, scopedAgentId)
  }

  async archive(orgId: string, id: string, scopedAgentId?: string) {
    return this.applyUpdate(orgId, id, { isArchived: true, status: 'ARCHIVED', unreadCount: 0, slaDueAt: null }, scopedAgentId)
  }

  async pin(orgId: string, id: string, pin: boolean, scopedAgentId?: string) {
    return this.applyUpdate(orgId, id, { isPinned: !!pin }, scopedAgentId)
  }

  async snooze(orgId: string, id: string, body: { preset?: string; until?: string | null }, scopedAgentId?: string) {
    let snoozedUntil: Date | null = null
    const preset = String(body?.preset || '').toLowerCase()
    if (preset === 'clear' || body?.until === null) {
      snoozedUntil = null
    } else if (preset === '1h') {
      snoozedUntil = new Date(Date.now() + 3_600_000)
    } else if (preset === '3h') {
      snoozedUntil = new Date(Date.now() + 3 * 3_600_000)
    } else if (preset === 'tomorrow') {
      const t = new Date(Date.now() + 86_400_000)
      t.setUTCHours(5, 0, 0, 0) // 09:00 Dubai (UTC+4)
      snoozedUntil = t
    } else if (preset === 'next_week') {
      snoozedUntil = new Date(Date.now() + 7 * 86_400_000)
    } else if (body?.until) {
      const parsed = new Date(body.until)
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException('Invalid snooze date/time')
      snoozedUntil = parsed
    } else {
      snoozedUntil = new Date(Date.now() + 3 * 3_600_000)
    }
    return this.applyUpdate(orgId, id, { snoozedUntil }, scopedAgentId)
  }

  /** 1-Click Conversation Summariser (uses OpenAI when configured, with smart deterministic fallback) */
  async summarize(orgId: string, id: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      include: {
        contact: { select: { name: true, company: true, phone: true, lifecycleStage: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 30, select: { direction: true, body: true, type: true, createdAt: true } },
      },
    })
    if (!conv) throw new NotFoundException('Conversation not found')

    const ordered = [...conv.messages].reverse()
    const inbound = ordered.filter(m => m.direction === 'INBOUND' && m.body)
    const outbound = ordered.filter(m => m.direction === 'OUTBOUND' && m.body)
    const contactName = conv.contact?.name || conv.contact?.phone || 'Customer'
    const lastInbound = inbound[inbound.length - 1]?.body?.trim() || ''
    const lastOutbound = outbound[outbound.length - 1]?.body?.trim() || ''

    const transcript = ordered
      .filter(m => m.body)
      .map(m => `${m.direction === 'INBOUND' ? contactName : 'Agent'}: ${String(m.body).slice(0, 300)}`)
      .join('\n')

    const apiKey = this.config?.get<string>('OPENAI_API_KEY')
    if (apiKey && transcript.length > 10) {
      try {
        const res = await axios.post(
          'https://api.openai.com/v1/chat/completions',
          {
            model: this.config?.get('OPENAI_MODEL', 'gpt-4o-mini'),
            response_format: { type: 'json_object' },
            max_tokens: 280,
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  'Summarize this CRM WhatsApp/email chat concisely for a sales rep. Return strict JSON: {"intent": "short label", "summary": "2 concise sentences", "keyPoints": ["bullet 1", "bullet 2"], "recommendedAction": "1 clear next step"}.',
              },
              { role: 'user', content: transcript.slice(0, 4000) },
            ],
          },
          { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 15_000 },
        )
        const parsed = JSON.parse(res.data?.choices?.[0]?.message?.content || '{}')
        if (parsed.summary) {
          return {
            conversationId: id,
            intent: String(parsed.intent || 'Sales Inquiry').slice(0, 80),
            summary: String(parsed.summary).slice(0, 800),
            keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.slice(0, 5).map(String) : [],
            recommendedAction: String(parsed.recommendedAction || 'Follow up with the customer').slice(0, 240),
            messageCount: ordered.length,
            source: 'ai',
            generatedAt: new Date().toISOString(),
          }
        }
      } catch {
        // Fall back to deterministic summary cleanly
      }
    }

    // Smart deterministic summary (always works with 0 external dependencies)
    const allText = ordered.map(m => m.body || '').join(' ').toLowerCase()
    const intent = /quote|quotation|price|rate|cost|proforma/.test(allText)
      ? 'Quotation / Pricing Request'
      : /deliver|ship|stock|available|when/.test(allText)
        ? 'Stock & Delivery Inquiry'
        : /pay|invoice|transfer|bank|cheque/.test(allText)
          ? 'Payment & Invoicing'
          : /issue|problem|broken|warranty|repair|support/.test(allText)
            ? 'After-Sales Support'
            : 'General Sales Inquiry'

    const keyPoints: string[] = []
    if (conv.contact?.company) keyPoints.push(`Company: ${conv.contact.company}`)
    keyPoints.push(`Stage: ${(conv.contact?.lifecycleStage || 'NEW_LEAD').replace(/_/g, ' ')} · ${inbound.length} customer / ${outbound.length} team messages`)
    if (lastInbound) keyPoints.push(`Latest from customer: "${lastInbound.slice(0, 140)}${lastInbound.length > 140 ? '…' : ''}"`)
    if (lastOutbound) keyPoints.push(`Latest team reply: "${lastOutbound.slice(0, 140)}${lastOutbound.length > 140 ? '…' : ''}"`)

    const recommendedAction =
      intent === 'Quotation / Pricing Request'
        ? 'Click "Quotation" in the header to prepare & send a branded PDF quote.'
        : inbound.length > outbound.length || (ordered[ordered.length - 1]?.direction === 'INBOUND')
          ? 'Reply to the customer’s latest message promptly to keep first-response SLA green.'
          : 'Follow up or snooze this chat until the customer replies.'

    const summary = ordered.length
      ? `${contactName} (${conv.channel}) is inquiring about ${intent.toLowerCase()}. ${lastInbound ? `Most recently asked: "${lastInbound.slice(0, 160)}".` : `${ordered.length} messages exchanged so far.`}`
      : `No messages recorded in this conversation with ${contactName} yet.`

    return {
      conversationId: id,
      intent,
      summary,
      keyPoints,
      recommendedAction,
      messageCount: ordered.length,
      source: 'smart',
      generatedAt: new Date().toISOString(),
    }
  }

  async addLabel(orgId: string, convId: string, labelId: string, scopedAgentId?: string) {
    const [conv, label] = await Promise.all([
      this.prisma.conversation.findFirst({
        where: { id: convId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
        select: { id: true, assigneeId: true },
      }),
      this.prisma.label.findFirst({ where: { id: labelId, orgId }, select: { id: true } }),
    ])
    if (!conv) throw new NotFoundException('Conversation not found')
    if (!label) throw new NotFoundException('Label not found')
    await this.prisma.conversationLabel.upsert({
      where: { conversationId_labelId: { conversationId: convId, labelId } },
      create: { conversationId: convId, labelId },
      update: {},
    })
    const updated = await this.findOne(orgId, convId, scopedAgentId)
    this.emitConversation(orgId, conv.assigneeId, 'conversation:updated', { id: convId })
    return updated
  }

  async removeLabel(orgId: string, convId: string, labelId: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: convId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      select: { id: true, assigneeId: true },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    await this.prisma.conversationLabel.deleteMany({ where: { conversationId: convId, labelId } })
    const updated = await this.findOne(orgId, convId, scopedAgentId)
    this.emitConversation(orgId, conv.assigneeId, 'conversation:updated', { id: convId })
    return updated
  }

  async markRead(orgId: string, id: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      include: { wabaAccount: true },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    if (!conv.unreadCount) return { id, unreadCount: 0 }
    await this.prisma.conversation.update({ where: { id }, data: { unreadCount: 0 } })
    this.emitConversation(orgId, conv.assigneeId, 'conversation:read', { id })

    // Send WhatsApp read receipt (blue ticks) for the latest customer message
    if (conv.channel === 'whatsapp' && this.whatsapp) {
      const last = await this.prisma.message.findFirst({
        where: { conversationId: id, direction: 'INBOUND', waMessageId: { not: null } },
        orderBy: { createdAt: 'desc' },
      })
      if (last?.waMessageId) {
        this.whatsapp
          .getProviderAndCredentials(orgId, conv.wabaAccount?.phoneNumberId)
          .then(({ provider, account }) => provider.markRead(last.waMessageId, account.phoneNumberId, account.accessToken))
          .catch(() => undefined)
      }
    }
    return { id, unreadCount: 0 }
  }
}
