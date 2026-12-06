import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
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
  ) {}

  async list(orgId: string, query: any, userId?: string, scopedAgentId?: string) {
    const { skip, take } = paginate(query)
    const where: Prisma.ConversationWhereInput = { orgId }

    const status = String(query.status || '').toUpperCase()
    if (STATUSES.includes(status)) where.status = status as any
    else if (status === 'ALL') {
      /* no status filter */
    } else where.status = { in: ['OPEN', 'PENDING'] }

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
