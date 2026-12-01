import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  Optional,
  HttpException,
  forwardRef,
} from '@nestjs/common'
import { Response } from 'express'
import { InjectQueue } from '@nestjs/bullmq'
import { Queue } from 'bullmq'
import { Cron, CronExpression } from '@nestjs/schedule'
import { OnEvent } from '@nestjs/event-emitter'
import { ChannelType, Prisma } from '@prisma/client'
import axios from 'axios'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { WhatsappService } from '../whatsapp/whatsapp.service'
import { MetaMessagingService } from '../meta-messaging/meta-messaging.service'
import { ChatbotService } from '../chatbot/chatbot.service'
import { NotificationsService } from '../notifications/notifications.service'
import { AssignmentService } from '../assignment/assignment.service'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { SequencesService } from '../sequences/sequences.service'
import { MediaService, mediaKindForMime } from '../media/media.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { isWithinBusinessHours, getOooMessage, BusinessHoursConfig, localTimeParts } from '../../common/utils/business-hours.util'
import { normalizePhone } from '../../common/utils/phone.util'
import { assertSafeUrl, isMetaMediaUrl } from '../../common/utils/safe-url.util'
import { buildSendComponents, renderTemplateText } from '../templates/template-render.util'
import { isBillingEnabled } from '../billing/plans'
import { hasSubscriptionAccess } from '../../common/utils/subscription.util'
import { AutomationSuppressed, OrchestrationService, Owner } from '../orchestration/orchestration.service'
import { versionDefinition } from '../publishing/definitions'
import type { MailboxService } from '../mailbox/mailbox.service'

const MESSAGING_WINDOW_MS = 24 * 60 * 60 * 1000
const CAMPAIGN_REPLY_WINDOW_MS = 72 * 60 * 60 * 1000
const STATUS_RANK: Record<string, number> = { SENDING: 0, SENT: 1, DELIVERED: 2, READ: 3 }
const OPT_OUT_WORDS = ['STOP', 'UNSUBSCRIBE', 'STOP ALL', 'OPT OUT', 'OPTOUT', 'CANCEL']
const OPT_IN_WORDS = ['START', 'SUBSCRIBE', 'UNSTOP']

type ChannelKey = 'whatsapp' | 'instagram' | 'messenger' | 'email'
type MediaKind = 'image' | 'video' | 'audio' | 'document'

const SENDER_SELECT = { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } as const

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name)

  constructor(
    private prisma: PrismaService,
    private gateway: ChatGateway,
    private whatsapp: WhatsappService,
    private metaMessaging: MetaMessagingService,
    private media: MediaService,
    @Optional() private chatbot?: ChatbotService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private assignment?: AssignmentService,
    @Optional() private outbound?: OutboundWebhookService,
    @Optional() private automation?: AutomationEngineService,
    @Optional() private sequences?: SequencesService,
    @Optional() @InjectQueue('chatbot-replies') private chatbotQueue?: Queue,
    @Optional() private orchestration?: OrchestrationService,
    @Optional() @Inject(forwardRef(() => require('../mailbox/mailbox.service').MailboxService)) private mailbox?: MailboxService,
  ) {}

  // ─────────────────────────────────────────────
  // Reading
  // ─────────────────────────────────────────────

  /** Messages oldest→newest. Pass `before` (message id) to page backwards through history. */
  async listByConversation(orgId: string, conversationId: string, query: any, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      select: { id: true },
    })
    if (!conv) throw new NotFoundException('Conversation not found')

    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 40))
    const where: Prisma.MessageWhereInput = { conversationId, orgId }
    if (query?.before) {
      const pivot = await this.prisma.message.findFirst({ where: { id: String(query.before), conversationId }, select: { createdAt: true } })
      if (pivot) where.createdAt = { lt: pivot.createdAt }
    }
    const rows = await this.prisma.message.findMany({
      where,
      include: { sender: SENDER_SELECT },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
    })
    const hasMore = rows.length > limit
    const data = rows.slice(0, limit).reverse()
    const total = await this.prisma.message.count({ where: { conversationId, orgId } })
    return { data, hasMore, total, limit, page: 1, totalPages: 1 }
  }

  async listNotes(orgId: string, conversationId: string, scopedAgentId?: string) {
    await this.getConversation(orgId, conversationId, scopedAgentId)
    return this.prisma.internalNote.findMany({
      where: { conversationId },
      include: { author: SENDER_SELECT },
      orderBy: { createdAt: 'asc' },
      take: 500,
    })
  }

  // ─────────────────────────────────────────────
  // Sending
  // ─────────────────────────────────────────────

  async sendText(
    orgId: string,
    conversationId: string,
    body: string,
    senderId: string | null,
    opts: { automated?: boolean; automation?: Owner; scopedAgentId?: string; skipWindowCheck?: boolean; systemAutomated?: boolean } = {},
  ) {
    const text = String(body ?? '').trim()
    if (!text) throw new BadRequestException('Message cannot be empty')
    if (text.length > 4096) throw new BadRequestException('Message is too long (max 4096 characters)')

    const conv = await this.getConversation(orgId, conversationId, opts.scopedAgentId)
    const channel = this.normalizeChannel(conv.channel)
    if (!opts.skipWindowCheck) this.assertMessagingWindow(conv, channel)

    const result = await this.dispatch(orgId, conv, { type: 'TEXT', body: text, senderId }, async () => {
      if (channel === 'whatsapp') {
        const phone = conv.contact.phone
        if (!phone) throw new BadRequestException('This contact has no phone number for WhatsApp')
        const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId, conv.wabaAccount?.phoneNumberId)
        const r = await provider.sendText({ to: phone, body: text, phoneNumberId: account.phoneNumberId, accessToken: account.accessToken })
        return r.waMessageId
      }
      if (channel === 'email') {
        if (!this.mailbox) throw new BadRequestException('Mailbox service unavailable')
        const emailIdentity = (conv.contact.identities || []).find((i: any) => String(i.channel).toUpperCase() === 'EMAIL')
        const toEmail = conv.contact.email || emailIdentity?.externalId
        if (!toEmail) throw new BadRequestException('This contact has no email address')
        const lastIn = await this.prisma.message.findFirst({
          where: { conversationId, direction: 'INBOUND' },
          orderBy: { createdAt: 'desc' },
          select: { metadata: true },
        })
        const meta = (lastIn?.metadata as any) || {}
        const rawSub = String(meta.subject || 'Your inquiry').trim()
        const subject = /^re:/i.test(rawSub) ? rawSub : `Re: ${rawSub}`
        const sent = await this.mailbox.sendEmailViaOrgMailbox(orgId, {
          to: toEmail,
          subject,
          bodyText: text,
          inReplyTo: meta.messageId || undefined,
        })
        return sent.messageId
      }
      const { identity, provider, account } = await this.metaTarget(orgId, conv, channel)
      const r = await provider.sendText({
        recipientId: identity.externalId,
        body: text,
        pageId: account.pageId,
        accessToken: account.accessToken,
        channel: this.metaMessaging.normalizeChannel(channel),
      })
      return r.providerMessageId
    }, opts.automation, Boolean(opts.systemAutomated))

    return result
  }

  async sendMedia(
    orgId: string,
    conversationId: string,
    opts: { mediaUrl?: string; type?: string; caption?: string; file?: Express.Multer.File },
    senderId: string | null,
    extra: { scopedAgentId?: string; skipWindowCheck?: boolean } = {},
  ) {
    const conv = await this.getConversation(orgId, conversationId, extra.scopedAgentId)
    const channel = this.normalizeChannel(conv.channel)
    if (!extra.skipWindowCheck) this.assertMessagingWindow(conv, channel)

    let kind: MediaKind
    let mediaUrl: string | undefined
    let storageKey: string | undefined
    let fileName: string | undefined
    let mimeType: string | undefined

    if (opts.file) {
      kind = this.media.assertAllowed(opts.file)
      const stored = await this.media.store(orgId, opts.file.buffer, opts.file.mimetype, opts.file.originalname)
      mediaUrl = stored.url
      storageKey = stored.key
      fileName = opts.file.originalname
      mimeType = opts.file.mimetype
    } else {
      if (!opts.mediaUrl) throw new BadRequestException('Attach a file or provide a media URL')
      await assertSafeUrl(opts.mediaUrl)
      mediaUrl = opts.mediaUrl
      const t = String(opts.type || 'image').toLowerCase()
      kind = (t === 'file' ? 'document' : t) as MediaKind
      if (!['image', 'video', 'audio', 'document'].includes(kind)) throw new BadRequestException('Unsupported media type')
    }
    const caption = opts.caption?.trim() ? opts.caption.trim().slice(0, 1024) : undefined

    const result = await this.dispatch(
      orgId,
      conv,
      {
        type: kind.toUpperCase() as any,
        body: caption || null,
        mediaUrl,
        mediaCaption: caption || null,
        mediaMimeType: mimeType || null,
        metadata: storageKey ? { storageKey, fileName } : fileName ? { fileName } : undefined,
        senderId,
        preview: caption || this.mediaPreview(kind),
      },
      async () => {
        if (channel === 'whatsapp') {
          const phone = conv.contact.phone
          if (!phone) throw new BadRequestException('This contact has no phone number for WhatsApp')
          const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId, conv.wabaAccount?.phoneNumberId)
          let mediaId: string | undefined
          if (opts.file) {
            // Upload to WhatsApp so delivery doesn't depend on our server being publicly reachable
            mediaId = await provider.uploadMedia(opts.file.buffer, opts.file.mimetype, opts.file.originalname, account.phoneNumberId, account.accessToken)
          }
          const r = await provider.sendMedia({
            to: phone,
            type: kind,
            mediaId,
            mediaUrl: mediaId ? undefined : mediaUrl,
            caption,
            filename: kind === 'document' ? fileName : undefined,
            phoneNumberId: account.phoneNumberId,
            accessToken: account.accessToken,
          })
          return r.waMessageId
        }
        const { identity, provider, account } = await this.metaTarget(orgId, conv, channel)
        const r = await provider.sendMedia({
          recipientId: identity.externalId,
          type: kind === 'document' ? 'file' : kind,
          mediaUrl,
          caption,
          pageId: account.pageId,
          accessToken: account.accessToken,
          channel: this.metaMessaging.normalizeChannel(channel),
        })
        return r.providerMessageId
      },
    )

    return result
  }

  /** Sends an approved WhatsApp template. Works outside the 24-hour window. */
  async sendTemplate(
    orgId: string,
    conversationId: string,
    templateId: string,
    variables: unknown,
    senderId: string | null,
    opts: { campaignId?: string; automation?: Owner; scopedAgentId?: string } = {},
  ) {
    const conv = await this.getConversation(orgId, conversationId, opts.scopedAgentId)
    if (this.normalizeChannel(conv.channel) !== 'whatsapp') {
      throw new BadRequestException('Templates can only be sent on WhatsApp conversations')
    }
    const template = await this.prisma.template.findFirst({ where: { id: templateId, orgId } })
    if (!template) throw new NotFoundException('Template not found')
    if (template.status !== 'APPROVED') throw new BadRequestException('Only approved templates can be sent')
    const phone = conv.contact.phone
    if (!phone) throw new BadRequestException('This contact has no phone number for WhatsApp')

    const components = buildSendComponents(template, variables, conv.contact)
    const rendered = renderTemplateText(template, variables, conv.contact) || `Template: ${template.name}`

    return this.dispatch(
      orgId,
      conv,
      {
        type: 'TEMPLATE',
        body: rendered,
        templateId: template.id,
        senderId,
        metadata: { templateName: template.name, language: template.language, campaignId: opts.campaignId },
      },
      async () => {
        const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId, conv.wabaAccount?.phoneNumberId)
        const r = await provider.sendTemplate({
          to: phone,
          templateName: template.name,
          language: template.language,
          components,
          phoneNumberId: account.phoneNumberId,
          accessToken: account.accessToken,
        })
        return r.waMessageId
      },
      opts.automation, !!opts.campaignId,
    )
  }

  /** Starts (or reuses) a WhatsApp conversation with a contact by sending a template. */
  async startConversation(
    orgId: string,
    data: { contactId: string; templateId: string; variables?: unknown },
    senderId: string | null,
    scopedAgentId?: string,
  ) {
    const contact = await this.prisma.contact.findFirst({
      where: {
        id: data.contactId,
        orgId,
        ...(scopedAgentId
          ? {
              OR: [
                { conversations: { some: { assigneeId: scopedAgentId } } },
                { leads: { some: { assigneeId: scopedAgentId } } },
              ],
            }
          : {}),
      },
    })
    if (!contact) throw new NotFoundException('Contact not found')
    if (!contact.phone) throw new BadRequestException('This contact has no phone number')
    if (!contact.subscribed) throw new BadRequestException('This contact has opted out of messages')
    const { conv } = await this.findOrCreateConversation(orgId, { channel: 'whatsapp', externalId: contact.phone, inbound: false })
    if (scopedAgentId && conv.assigneeId && conv.assigneeId !== scopedAgentId) {
      throw new NotFoundException('Conversation not found')
    }
    const patch: Record<string, any> = {}
    if (conv.status !== 'OPEN') {
      patch.status = 'OPEN'
      patch.isArchived = false
    }
    if (scopedAgentId && !conv.assigneeId) patch.assigneeId = scopedAgentId
    if (Object.keys(patch).length) {
      await this.prisma.conversation.update({ where: { id: conv.id }, data: patch })
    }
    const message = await this.sendTemplate(orgId, conv.id, data.templateId, data.variables, senderId, { scopedAgentId })
    return { conversationId: conv.id, message }
  }

  async sendNote(orgId: string, conversationId: string, body: string, authorId: string, scopedAgentId?: string) {
    const text = String(body ?? '').trim()
    if (!text) throw new BadRequestException('Note cannot be empty')
    await this.getConversation(orgId, conversationId, scopedAgentId)
    const note = await this.prisma.internalNote.create({
      data: { conversationId, authorId, body: text.slice(0, 5000) },
      include: { author: SENDER_SELECT },
    })
    this.gateway.emitToConversation(conversationId, 'note:new', note)
    return note
  }

  /**
   * Sends through the provider and records the message. Failed sends are stored with
   * status FAILED (visible in the inbox) and the error is returned to the caller.
   */
  private async dispatch(
    orgId: string,
    conv: any,
    msg: {
      type: any
      body?: string | null
      senderId: string | null
      mediaUrl?: string
      mediaCaption?: string | null
      mediaMimeType?: string | null
      templateId?: string
      metadata?: any
      preview?: string
    },
    send: () => Promise<string>,
    automation?: Owner,
    campaign = false,
  ) {
    if (isBillingEnabled()) {
      const sub = await this.prisma.subscription.findUnique({ where: { orgId } })
      if (!hasSubscriptionAccess(sub)) throw new HttpException('An active subscription is required to send messages', 402)
    }
    if (msg.senderId) {
      if (conv.automationMode !== 'HUMAN') {
        this.pauseBotForHuman(conv, msg.senderId).catch(() => undefined)
      }
    } else if (!campaign) {
      await this.orchestration?.authorize(orgId, conv.id, automation)
    }
    const channel = this.normalizeChannel(conv.channel)
    let providerMessageId: string | null = null
    let error: any = null
    try {
      providerMessageId = await send()
    } catch (err) {
      error = err
    }

    const now = new Date()
    const message = await this.prisma.message.create({
      data: {
        orgId,
        conversationId: conv.id,
        senderId: msg.senderId,
        direction: 'OUTBOUND',
        type: msg.type,
        status: error ? 'FAILED' : 'SENT',
        body: msg.body ?? null,
        mediaUrl: msg.mediaUrl,
        mediaCaption: msg.mediaCaption,
        mediaMimeType: msg.mediaMimeType,
        templateId: msg.templateId,
        metadata: msg.metadata ?? undefined,
        waMessageId: !error && channel === 'whatsapp' ? providerMessageId : undefined,
        providerMessageId: error ? undefined : providerMessageId,
        errorMessage: error ? String(error?.message || 'Send failed').slice(0, 500) : undefined,
        sentAt: error ? undefined : now,
      },
      include: { sender: SENDER_SELECT },
    })

    if (!error) {
      const preview = (msg.preview || msg.body || this.mediaPreview(String(msg.type))).slice(0, 100)
      const isHumanReply = !!msg.senderId && !automation && !campaign
      await this.prisma.conversation.update({
        where: { id: conv.id },
        data: {
          lastMessageAt: now,
          lastMessageText: preview,
          ...(isHumanReply ? { lastHumanReplyAt: now, slaDueAt: null } : {}),
        },
      })
      if (this.gateway.emitToConversationMembers) {
        this.gateway.emitToConversationMembers(orgId, conv.assigneeId, 'conversation:updated', { id: conv.id, lastMessageAt: now, lastMessageText: preview })
      } else {
        this.gateway.emitToOrg(orgId, 'conversation:updated', { id: conv.id, lastMessageAt: now, lastMessageText: preview })
      }
    }
    this.gateway.emitToConversation(conv.id, 'message:new', { conversationId: conv.id, message })

    if (error) {
      if (error instanceof HttpException) throw error
      throw new BadRequestException(error?.message || 'Message could not be sent')
    }

    this.outbound
      ?.emit(orgId, 'message.outbound', {
        conversationId: conv.id,
        messageId: message.id,
        type: msg.type,
        body: msg.body,
        channel,
      })
      .catch(() => undefined)
    return message
  }

  /** Human replies pause the chatbot so it doesn't talk over the agent. */
  private async pauseBotForHuman(conv: any, actorId?: string) {
    try {
      if (this.orchestration) { await this.orchestration.control(conv.orgId, conv.id, 'HUMAN', actorId); return }
      if (this.chatbot) {
        await this.chatbot.cancel(conv.orgId, conv.id)
        return
      }
      const meta = (conv.metadata as any) || {}
      if (meta.botPausedAt) return
      await this.prisma.conversation
        .update({
          where: { id: conv.id },
          data: { metadata: { ...meta, botPausedAt: new Date().toISOString(), botState: null } },
        })
        .catch(() => undefined)
    } catch (err: any) {
      this.logger.warn(`Failed to pause bot for human reply on ${conv?.id}: ${err?.message || err}`)
    }
  }

  private async metaTarget(orgId: string, conv: any, channel: ChannelKey) {
    const identity = conv.contact.identities.find((i: any) => i.channel === (channel.toUpperCase() as ChannelType))
    if (!identity) throw new BadRequestException(`This contact has no ${channel} account linked`)
    const { provider, account } = await this.metaMessaging.getProviderAndCredentials(orgId, conv.metaPageAccount?.pageId)
    return { identity, provider, account }
  }

  // ─────────────────────────────────────────────
  // Inbound
  // ─────────────────────────────────────────────

  /** WhatsApp Cloud API inbound message. */
  async handleInbound(orgId: string, payload: any, ctx: { wabaAccountId?: string; profileName?: string } = {}) {
    const phone = normalizePhone(payload.from)
    const waMessageId = payload.id
    if (!phone || !waMessageId) return
    if (await this.findExistingMessage(waMessageId)) return

    const parsed = this.parseWhatsAppMessage(payload)
    const { conv, isNew, contact } = await this.findOrCreateConversation(orgId, {
      channel: 'whatsapp',
      externalId: phone,
      displayName: ctx.profileName,
      wabaAccountId: ctx.wabaAccountId,
    })

    let message
    try {
      message = await this.prisma.$transaction(async tx => {
        if (this.orchestration) await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
        const inbound = await tx.message.create({
          data: {
            orgId,
            conversationId: conv.id,
            direction: 'INBOUND',
            type: parsed.type,
            status: 'DELIVERED',
            body: parsed.body || null,
            mediaId: parsed.mediaId,
            mediaCaption: parsed.mediaCaption,
            mediaMimeType: parsed.mediaMimeType,
            metadata: parsed.metadata,
            replyToId: payload.context?.id || null,
            waMessageId,
            providerMessageId: waMessageId,
            createdAt: this.timestampToDate(payload.timestamp),
          },
        })
        if (OPT_OUT_WORDS.includes(String(parsed.text || '').trim().toUpperCase())) await tx.contact.updateMany({ where: { id: contact.id, orgId }, data: { subscribed: false } })
        await this.automation?.persistWaitSignal(tx, { type: 'MESSAGE_INBOUND', orgId, eventId: inbound.id, conversationId: conv.id, contactId: contact.id, message: parsed.text })
        return inbound
      })
    } catch (err) {
      // Duplicate delivery of the same webhook (unique message id): already handled
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return
      throw err
    }

    await this.afterInbound(orgId, conv, contact, message, parsed.text, isNew, parsed.preview)
    return message
  }

  /** Instagram / Messenger inbound message. */
  async handleMetaInbound(
    orgId: string,
    data: {
      channel: ChannelKey
      senderId: string
      messageId: string
      text?: string
      attachments?: Array<{ type: string; url?: string; payload?: any }>
      pageAccountId: string | null
      displayName?: string
      username?: string
      timestamp?: number
    },
  ) {
    if (await this.findExistingMessage(data.messageId)) return

    const attachment = data.attachments?.[0]
    const type = attachment ? this.mapAttachmentType(attachment.type) : 'TEXT'
    const mediaUrl = attachment?.url || attachment?.payload?.url || null
    const body = data.text || ''

    const { conv, isNew, contact } = await this.findOrCreateConversation(orgId, {
      channel: data.channel,
      externalId: data.senderId,
      displayName: data.displayName || data.username,
      username: data.username,
      metaPageAccountId: data.pageAccountId || undefined,
    })

    const preview = body || this.mediaPreview(type)
    let message
    try {
      message = await this.prisma.$transaction(async tx => {
        if (this.orchestration) await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
        const inbound = await tx.message.create({
          data: {
            orgId,
            conversationId: conv.id,
            direction: 'INBOUND',
            type: type as any,
            status: 'DELIVERED',
            body: body || null,
            mediaUrl,
            mediaCaption: attachment ? body || null : null,
            providerMessageId: data.messageId,
            createdAt: data.timestamp ? new Date(data.timestamp) : undefined,
          },
        })
        if (OPT_OUT_WORDS.includes(String(body).trim().toUpperCase())) await tx.contact.updateMany({ where: { id: contact.id, orgId }, data: { subscribed: false } })
        await this.automation?.persistWaitSignal(tx, { type: 'MESSAGE_INBOUND', orgId, eventId: inbound.id, conversationId: conv.id, contactId: contact.id, message: body })
        return inbound
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return
      throw err
    }

    await this.afterInbound(orgId, conv, contact, message, body, isNew, preview)
    return message
  }

  private async afterInbound(
    orgId: string,
    conv: any,
    contact: any,
    message: any,
    text: string,
    isNew: boolean,
    previewText: string,
  ) {
    const now = new Date()
    const updated = await this.prisma.conversation.update({
      where: { id: conv.id },
      data: {
        lastMessageAt: now,
        lastMessageText: previewText.slice(0, 100),
        lastInboundAt: now,
        unreadCount: { increment: 1 },
        status: 'OPEN',
        isArchived: false,
      },
    })

    let assigneeId = updated.assigneeId
    if (!assigneeId && this.assignment) {
      assigneeId = await this.assignment.autoAssign(orgId, conv.id).catch(() => null)
    }
    if (assigneeId && this.assignment?.armSla) {
      await this.assignment.armSla(orgId, conv.id, now).catch(() => undefined)
    }

    if (this.gateway.emitToConversationMembers) {
      this.gateway.emitToConversationMembers(orgId, assigneeId, 'message:inbound', { conversationId: conv.id, message })
    } else {
      this.gateway.emitToOrg(orgId, 'message:inbound', { conversationId: conv.id, message })
    }
    this.gateway.emitToConversation(conv.id, 'message:new', { conversationId: conv.id, message })

    await this.prisma.contact.update({ where: { id: contact.id }, data: { lastSeenAt: now } }).catch(() => undefined)

    const optedOut = await this.handleOptInOut(contact, text)

    if (this.sequences) {
      this.sequences.handleReply(orgId, contact.id).catch(() => undefined)
    }
    const campaignEvent = await this.trackCampaignReply(orgId, contact.id, conv.id, message.id).catch(err => { this.logger.warn(`Campaign reply tracking failed: ${err?.message}`); return null })

    this.notifyInbound(orgId, conv.id, contact, assigneeId, isNew, previewText).catch(err =>
      this.logger.warn(`Notify inbound failed: ${err?.message || err}`),
    )

    this.outbound
      ?.emit(orgId, 'message.inbound', {
        conversationId: conv.id,
        contactId: contact.id,
        contactName: contact.name,
        body: text,
        type: message.type,
        providerMessageId: message.providerMessageId || message.waMessageId,
        channel: conv.channel,
      })
      .catch(() => undefined)

    // Choose the guided owner before queueing any customer-facing replies from this input.
    const guided = text && !optedOut ? await this.chatbot?.evaluate(orgId, text, conv.id, isNew, message.id).catch(err => { this.logger.warn(`Guided flow failed: ${err?.message}`); return null }) : null
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } })
    const hours = org?.businessHours as BusinessHoursConfig | null
    if (this.automation && !optedOut) {
      const base = { orgId, eventId: message.id, conversationId: conv.id, contactId: contact.id, phone: contact.phone || undefined, message: text }
      const events = [{ type: 'MESSAGE_INBOUND', ...base }, ...(isNew ? [{ type: 'NEW_CONVERSATION', ...base }] : []),
        ...(!isWithinBusinessHours(hours ? { ...hours, timezone: hours.timezone || org?.timezone } : null) ? [{ type: 'OUTSIDE_BUSINESS_HOURS', ...base }] : []), ...(campaignEvent ? [campaignEvent] : [])]
      await this.automation.evaluateBatch(events).catch(err => this.logger.warn(`Inbound automation failed: ${err?.message}`))
    }

    if (text && !optedOut) {
      this.handleAutoReplies(orgId, conv.id, text, isNew, message.id, guided, org).catch(err =>
        this.logger.warn(`Auto-reply failed: ${err?.message || err}`),
      )
    }
  }

  /** STOP/START keywords update the contact's marketing subscription. */
  private async handleOptInOut(contact: any, text: string) {
    const keyword = String(text || '').trim().toUpperCase()
    if (OPT_OUT_WORDS.includes(keyword) && contact.subscribed) {
      await this.prisma.contact.update({ where: { id: contact.id }, data: { subscribed: false } })
      await this.prisma.chatbotSession.updateMany({ where: { orgId: contact.orgId, conversation: { contactId: contact.id }, status: 'WAITING' }, data: { status: 'CANCELLED' } })
      await this.prisma.chatbotTurn.updateMany({ where: { orgId: contact.orgId, conversation: { contactId: contact.id }, status: 'PENDING' }, data: { status: 'CANCELLED' } })
      await this.prisma.sequenceEnrollment.updateMany({
        where: { contactId: contact.id, status: 'ACTIVE' },
        data: { status: 'STOPPED' },
      })
      return true
    }
    if (OPT_IN_WORDS.includes(keyword) && !contact.subscribed) {
      await this.prisma.contact.update({ where: { id: contact.id }, data: { subscribed: true } })
    }
    return OPT_OUT_WORDS.includes(keyword)
  }

  private async trackCampaignReply(orgId: string, contactId: string, conversationId: string, eventId?: string) {
    const recent = await this.prisma.campaignContact.findFirst({
      where: {
        contactId,
        repliedAt: null,
        sentAt: { gte: new Date(Date.now() - CAMPAIGN_REPLY_WINDOW_MS) },
        status: { in: ['SENT', 'DELIVERED', 'READ'] },
        campaign: { orgId },
      },
      orderBy: { sentAt: 'desc' },
    })
    if (!recent) return
    const claimed = await this.prisma.campaignContact.updateMany({
      where: { id: recent.id, repliedAt: null },
      data: { repliedAt: new Date() },
    })
    if (!claimed.count) return
    await this.prisma.campaign.update({ where: { id: recent.campaignId }, data: { repliedCount: { increment: 1 } } })
    return { type: 'CAMPAIGN_REPLIED', orgId, eventId, contactId, conversationId, campaignId: recent.campaignId }
  }

  private async handleAutoReplies(orgId: string, conversationId: string, inboundText: string, isNew: boolean, eventId?: string, prepared?: any, org?: any) {
    org = org || await this.prisma.organization.findUnique({ where: { id: orgId } })
    const hours = (org?.businessHours as BusinessHoursConfig) || null

    if (!isWithinBusinessHours(hours ? { ...hours, timezone: hours.timezone || org?.timezone } : null)) {

      const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } })
      const meta = (conv?.metadata as any) || {}
      const today = localTimeParts(hours?.timezone || org?.timezone).date
      const sendAway = this.orchestration ? await this.orchestration.prepareAwayReply(orgId, conversationId, today) :
        meta.oooSentDate !== today && !meta.botHandoverAt && !meta.botPausedAt && meta.botEnabled !== false
      if (sendAway) {
        if (!this.orchestration) await this.prisma.conversation.update({
          where: { id: conversationId },
          data: { metadata: { ...meta, oooSentDate: today } },
        })
        await this.sendText(orgId, conversationId, getOooMessage(hours), null, { automated: true }).catch(err =>
          this.logger.warn(`OOO reply failed: ${err?.message}`),
        )
      }
    }

    if (prepared) {
      this.gateway.emitToOrg(orgId, 'conversation:updated', { id: conversationId })
      if (prepared.turnId) await this.enqueueChatbotReply(orgId, conversationId)
    }
  }

  private async tryChatbotReply(orgId: string, conversationId: string, inboundText: string, isNew: boolean, eventId?: string) {
    if (!this.chatbot) return
    const result = await this.chatbot.evaluate(orgId, inboundText, conversationId, isNew, eventId)
    if (!result) return
    this.gateway.emitToOrg(orgId, 'conversation:updated', { id: conversationId })
    if (result.turnId) await this.enqueueChatbotReply(orgId, conversationId)
  }

  private async enqueueChatbotReply(orgId: string, conversationId: string) {
    await this.chatbotQueue?.add('deliver', { orgId, conversationId }, { jobId: `chatbot-${conversationId}`, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: true })
  }

  @Cron(CronExpression.EVERY_10_SECONDS)
  async recoverChatbotReplies() {
    await this.chatbot?.expireDue().catch(error => this.logger.warn(`Question timeout worker: ${error?.message}`))
    const due = await this.prisma.chatbotTurn.findMany({ where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } }, distinct: ['conversationId'], select: { orgId: true, conversationId: true }, orderBy: { createdAt: 'asc' }, take: 100 })
    for (const turn of due) await this.enqueueChatbotReply(turn.orgId, turn.conversationId)
  }

  async deliverChatbotReplies(orgId: string, conversationId: string) {
    const turns = await this.prisma.chatbotTurn.findMany({ where: { orgId, conversationId, status: 'PENDING' }, orderBy: { sequence: 'asc' }, take: 50 })
    for (const turn of turns) {
      if (turn.nextAttemptAt > new Date()) return
      const result = turn.result as { responses: string[]; handover: boolean; handoverDone?: boolean; flowId: string; version: string; publishedVersionId?: string; waitToken?: string; timeoutMinutes?: number; ownerId?: string; generation?: number }
      const owner: Owner | undefined = result.ownerId && result.generation != null ? { kind: 'GUIDED', id: result.ownerId, generation: result.generation, handover: result.handover } : undefined
      const conv = await this.prisma.conversation.findFirst({ where: { id: conversationId, orgId }, include: { contact: true } })
      const flow = await this.prisma.chatbotFlow.findFirst({ where: { id: result.flowId, orgId, isPublished: true } })
      const validVersion = result.publishedVersionId ? !!await versionDefinition(this.prisma, orgId, 'FLOW', result.flowId, result.publishedVersionId) : flow?.publishedVersionId === undefined && flow?.updatedAt.toISOString() === result.version
      const meta = (conv?.metadata as any) || {}
      if (meta.botHandoverAt && !result.handover && !meta.botPausedAt) {
        await this.prisma.chatbotTurn.update({ where: { id: turn.id }, data: { status: 'CANCELLED' } })
        continue
      }
      if (!conv || conv.contact.orgId !== orgId || !flow || !validVersion || !conv.contact.subscribed || !['OPEN', 'PENDING'].includes(conv.status) || meta.botEnabled === false || meta.botPausedAt || (meta.botHandoverAt && !result.handover)) {
        await this.prisma.chatbotTurn.updateMany({ where: { id: turn.id, orgId, conversationId, status: 'PENDING' }, data: { status: 'CANCELLED' } })
        return
      }
      try {
        if (this.orchestration) {
          if (!owner) throw new AutomationSuppressed()
          await this.orchestration.authorize(orgId, conversationId, owner)
        }
        // Escalation must still reach the team if the customer-facing handover
        // message cannot be sent (for example, after a channel window closes).
        if (result.handover && !result.handoverDone) {
          await this.handoverChatbot(orgId, conversationId)
          result.handoverDone = true
          await this.prisma.chatbotTurn.update({ where: { id: turn.id }, data: { result: JSON.parse(JSON.stringify(result)) } })
        }
        for (let i = turn.nextResponse; i < result.responses.length; i++) {
          // Human takeover may occur while a previous response is being sent.
          const current = await this.prisma.conversation.findFirst({ where: { id: conversationId, orgId }, include: { contact: true } })
          const flags = (current?.metadata as any) || {}
          if (!current?.contact.subscribed || !['OPEN', 'PENDING'].includes(current.status) || flags.botPausedAt || flags.botEnabled === false || (flags.botHandoverAt && !result.handover)) {
            await this.prisma.chatbotTurn.updateMany({ where: { id: turn.id, orgId, conversationId, status: 'PENDING' }, data: { status: 'CANCELLED' } })
            return
          }
          await this.sendText(orgId, conversationId, result.responses[i], null, { automated: true, automation: owner })
          await this.prisma.chatbotTurn.update({ where: { id: turn.id }, data: { nextResponse: i + 1, attempts: 0, error: null } })
          turn.attempts = 0
        }
        if (result.waitToken) await this.prisma.chatbotSession.updateMany({ where: { orgId, conversationId, waitToken: result.waitToken, status: 'WAITING', deadlineReady: false }, data: { deadlineReady: true, expiresAt: new Date(Date.now() + (result.timeoutMinutes || 30) * 60_000) } })
        await this.prisma.chatbotTurn.update({ where: { id: turn.id }, data: { status: 'DELIVERED', error: null } })
        if (this.orchestration && owner) {
          const waiting = await this.prisma.chatbotSession.findFirst({ where: { orgId, conversationId, status: 'WAITING', generation: owner.generation } })
          const pending = await this.prisma.chatbotTurn.findFirst({ where: { orgId, conversationId, status: 'PENDING' } })
          if (!waiting && !pending) await this.orchestration.release(orgId, conversationId, owner)
        }
      } catch (error: any) {
        if (error instanceof AutomationSuppressed) {
          await this.prisma.chatbotTurn.updateMany({ where: { id: turn.id, orgId, status: 'PENDING' }, data: { status: 'CANCELLED' } })
          if (owner) await this.prisma.chatbotSession.updateMany({ where: { orgId, conversationId, generation: owner.generation, status: 'WAITING' }, data: { status: 'CANCELLED' } })
          return
        }
        const attempts = turn.attempts + 1
        const failure = { attempts, status: attempts >= 3 ? 'FAILED' : 'PENDING', error: String(error?.message || error).slice(0, 500), nextAttemptAt: new Date(Date.now() + 15000 * 2 ** (attempts - 1)) }
        if (this.orchestration) {
          const changed = await this.prisma.chatbotTurn.updateMany({ where: { id: turn.id, orgId, status: 'PENDING' }, data: failure })
          if (!changed.count) return
        } else await this.prisma.chatbotTurn.update({ where: { id: turn.id }, data: failure })
        if (attempts >= 3) {
          await this.prisma.chatbotSession.updateMany({ where: { orgId, conversationId, status: 'WAITING', ...(owner && { generation: owner.generation }) }, data: { status: 'FAILED' } })
          await this.prisma.chatbotTurn.updateMany({ where: { orgId, conversationId, id: { not: turn.id }, status: 'PENDING', ...(owner && { result: { path: ['generation'], equals: owner.generation } }) }, data: { status: 'CANCELLED' } })
          if (owner) await this.orchestration?.release(orgId, conversationId, owner)
        }
        return
      }
    }
  }

  private async handoverChatbot(orgId: string, conversationId: string) {
      const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } })
      const meta = { ...((conv?.metadata as any) || {}), botState: null, botHandoverAt: new Date().toISOString() }
      let assigneeId = conv?.assigneeId
      if (!assigneeId && this.assignment) assigneeId = await this.assignment.autoAssign(orgId, conversationId)
      if (!this.orchestration) await this.prisma.conversation.update({
        where: { id: conversationId },
        data: { metadata: meta, ...(assigneeId ? { assigneeId } : {}) },
      })
      this.gateway.emitToOrg(orgId, 'conversation:updated', { id: conversationId })

      if (this.notifications) {
        const targets = assigneeId
          ? [assigneeId]
          : (await this.prisma.membership.findMany({ where: { orgId, status: 'ACTIVE' }, take: 50 })).map(m => m.userId)
        for (const userId of targets) {
          await this.notifications.create(orgId, userId, 'ASSIGNED', 'Guided conversation needs attention', 'The automated flow handed this conversation to your team.', { conversationId })
        }
      }
  }

  private async notifyInbound(
    orgId: string,
    conversationId: string,
    contact: any,
    assigneeId: string | null,
    isNew: boolean,
    preview: string,
  ) {
    if (!this.notifications) return
    const name = contact.name || contact.phone || 'A customer'
    if (assigneeId) {
      await this.notifications.create(orgId, assigneeId, isNew ? 'NEW_CONVERSATION' : 'NEW_MESSAGE', `New message from ${name}`, preview.slice(0, 120), { conversationId })
      return
    }
    // Unassigned: notify the team only when a conversation starts, not on every message
    if (!isNew) return
    const members = await this.prisma.membership.findMany({ where: { orgId, status: 'ACTIVE' }, take: 50 })
    for (const m of members) {
      await this.notifications.create(orgId, m.userId, 'NEW_CONVERSATION', `New conversation from ${name}`, preview.slice(0, 120), { conversationId })
    }
  }

  // ─────────────────────────────────────────────
  // Delivery status
  // ─────────────────────────────────────────────

  @OnEvent('qr.whatsapp.status')
  async handleQrStatus(evt: { orgId?: string; providerMessageId?: string; status?: string }) {
    if (!evt?.providerMessageId || !evt?.status) return
    await this.updateStatus(evt.providerMessageId, evt.status).catch(err =>
      this.logger.warn(`Failed updating QR message status: ${err?.message || err}`),
    )
  }

  /** Sync messages sent directly from the company's mobile WhatsApp app into the CRM Inbox. */
  @OnEvent('qr.whatsapp.outbound_sync')
  async handleQrOutboundSync(evt: {
    orgId: string
    to: string
    waMessageId: string
    body: string
    mediaCaption?: string | null
    type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT'
    timestamp?: number
    mediaBuffer?: Buffer
    mediaMimeType?: string
    mediaFileName?: string
  }) {
    if (!evt?.orgId || !evt?.to || !evt?.waMessageId || !evt?.body) return
    try {
      const existing = await this.prisma.message.findFirst({
        where: { orgId: evt.orgId, OR: [{ waMessageId: evt.waMessageId }, { providerMessageId: evt.waMessageId }] },
        select: { id: true },
      })
      if (existing) return

      const waba = await this.prisma.wabaAccount.findFirst({
        where: { orgId: evt.orgId, businessId: 'qr', status: 'CONNECTED' },
        select: { id: true },
      })
      const { conv } = await this.findOrCreateConversation(evt.orgId, {
        channel: 'whatsapp',
        externalId: evt.to,
        inbound: false,
        wabaAccountId: waba?.id,
      })

      let mediaUrl: string | undefined
      let storageKey: string | undefined
      if (evt.mediaBuffer && Buffer.isBuffer(evt.mediaBuffer) && evt.mediaBuffer.length > 0) {
        const stored = await this.media.store(
          evt.orgId,
          evt.mediaBuffer,
          evt.mediaMimeType || 'application/octet-stream',
          evt.mediaFileName || `media_${Date.now()}`,
        )
        mediaUrl = stored.url
        storageKey = stored.key
      }

      const at = evt.timestamp ? new Date(evt.timestamp * 1000) : new Date()
      const message = await this.prisma.message.create({
        data: {
          orgId: evt.orgId,
          conversationId: conv.id,
          direction: 'OUTBOUND',
          type: evt.type,
          status: 'SENT',
          body: evt.type === 'TEXT' ? evt.body : evt.mediaCaption || null,
          mediaUrl,
          mediaCaption: evt.mediaCaption || null,
          mediaMimeType: evt.mediaMimeType || null,
          waMessageId: evt.waMessageId,
          providerMessageId: evt.waMessageId,
          metadata: {
            source: 'whatsapp_mobile',
            ...(storageKey ? { storageKey } : {}),
            ...(evt.mediaFileName ? { fileName: evt.mediaFileName } : {}),
          },
          sentAt: at,
        },
        include: { sender: SENDER_SELECT },
      })

      const preview = evt.body.slice(0, 100)
      await this.prisma.conversation.update({
        where: { id: conv.id },
        data: {
          lastMessageAt: at,
          lastMessageText: preview,
          lastHumanReplyAt: at,
          slaDueAt: null,
          status: 'OPEN',
          isArchived: false,
        },
      })

      if (this.gateway.emitToConversationMembers) {
        this.gateway.emitToConversationMembers(evt.orgId, conv.assigneeId, 'conversation:updated', {
          id: conv.id,
          lastMessageAt: at,
          lastMessageText: preview,
        })
      } else {
        this.gateway.emitToOrg(evt.orgId, 'conversation:updated', { id: conv.id, lastMessageAt: at, lastMessageText: preview })
      }
      this.gateway.emitToConversation(conv.id, 'message:new', { conversationId: conv.id, message })
      this.gateway.emitToOrg(evt.orgId, 'message:new', { conversationId: conv.id, message })
    } catch (err: any) {
      this.logger.warn(`Failed syncing mobile outbound WhatsApp message: ${err?.message || err}`)
    }
  }

  async updateStatus(providerMessageId: string, statusRaw: string, extra: { timestamp?: string; errors?: any[] } = {}) {
    if (!providerMessageId) return
    const status = String(statusRaw || '').toUpperCase()
    if (!['SENT', 'DELIVERED', 'READ', 'FAILED'].includes(status)) return
    const at = this.timestampToDate(extra.timestamp)
    const error = extra.errors?.[0]
    const errorMessage = error ? String(error.error_data?.details || error.message || error.title || 'Delivery failed').slice(0, 500) : undefined

    const msg = await this.prisma.message.findFirst({
      where: { OR: [{ providerMessageId }, { waMessageId: providerMessageId }] },
    })
    if (msg && this.isForwardStatus(msg.status, status)) {
      const data: Prisma.MessageUpdateInput = { status: status as any }
      if (status === 'DELIVERED') data.deliveredAt = at
      if (status === 'READ') {
        data.readAt = at
        if (!msg.deliveredAt) data.deliveredAt = at
      }
      if (status === 'FAILED') {
        data.errorMessage = errorMessage
        data.errorCode = error?.code ? String(error.code) : undefined
      }
      await this.prisma.message.update({ where: { id: msg.id }, data })
      const payload = {
        conversationId: msg.conversationId,
        messageId: msg.id,
        status,
        errorMessage,
      }
      this.gateway.emitToConversation(msg.conversationId, 'message:status', payload)
      this.gateway.emitToOrg(msg.orgId, 'message:status', payload)
    }

    await this.updateCampaignStatus(providerMessageId, status, at, error)
  }

  private async updateCampaignStatus(waMessageId: string, status: string, at: Date, error?: any) {
    const cc = await this.prisma.campaignContact.findFirst({ where: { waMessageId } })
    if (!cc || !this.isForwardStatus(cc.status, status)) return
    const prevRank = STATUS_RANK[cc.status] ?? 0
    const data: Prisma.CampaignContactUpdateInput = { status: status as any }
    const inc: Record<string, any> = {}
    if (status === 'FAILED') {
      data.failedAt = at
      data.errorCode = error?.code ? String(error.code) : 'DELIVERY_FAILED'
      inc.failedCount = { increment: 1 }
    } else {
      if (STATUS_RANK[status] >= 2 && prevRank < 2) {
        data.deliveredAt = at
        inc.deliveredCount = { increment: 1 }
      }
      if (status === 'READ' && prevRank < 3) {
        data.readAt = at
        inc.readCount = { increment: 1 }
      }
    }
    const res = await this.prisma.campaignContact.updateMany({ where: { id: cc.id, status: cc.status }, data: data as any })
    if (res.count && Object.keys(inc).length) {
      await this.prisma.campaign.update({ where: { id: cc.campaignId }, data: inc })
    }
  }

  private isForwardStatus(current: string, next: string) {
    if (current === 'FAILED') return false
    if (next === 'FAILED') return (STATUS_RANK[current] ?? 0) <= 1
    return (STATUS_RANK[next] ?? 0) > (STATUS_RANK[current] ?? 0)
  }

  // ─────────────────────────────────────────────
  // Media
  // ─────────────────────────────────────────────

  async streamMedia(orgId: string, messageId: string, res: Response, scopedAgentId?: string) {
    const message = await this.prisma.message.findFirst({
      where: {
        id: messageId,
        orgId,
        ...(scopedAgentId ? { conversation: { assigneeId: scopedAgentId } } : {}),
      },
      include: { conversation: { include: { wabaAccount: true, metaPageAccount: true } } },
    })
    if (!message) throw new NotFoundException('Message not found')

    const meta = (message.metadata as any) || {}
    const send = (buffer: Buffer, mimeType?: string | null) => {
      const type = (mimeType || message.mediaMimeType || 'application/octet-stream').split(';')[0]
      res.set({
        'Content-Type': mediaKindForMime(type) || type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/')
          ? type
          : 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        ...(meta.fileName ? { 'Content-Disposition': `inline; filename="${String(meta.fileName).replace(/[^\w.\- ]/g, '_')}"` } : {}),
      })
      res.send(buffer)
    }

    // 1. Files we stored ourselves (outbound uploads)
    if (meta.storageKey) {
      const file = await this.media.read(meta.storageKey)
      return send(file.buffer, file.mimeType || message.mediaMimeType)
    }

    // 2. WhatsApp media ids (inbound)
    if (message.mediaId) {
      const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId, message.conversation.wabaAccount?.phoneNumberId)
      const { buffer, mimeType } = await provider.downloadMedia(message.mediaId, account.accessToken)
      // Persist QR-downloaded media permanently so it survives server restarts
      if (message.mediaId.startsWith('qr_in_') && buffer.length > 100) {
        this.media
          .store(orgId, buffer, mimeType || message.mediaMimeType || 'application/octet-stream', meta.fileName || `${message.mediaId}`)
          .then(stored =>
            this.prisma.message.update({
              where: { id: message.id },
              data: { mediaUrl: stored.url, metadata: { ...meta, storageKey: stored.key } },
            }),
          )
          .catch(() => undefined)
      }
      return send(buffer, mimeType)
    }

    // 3. Instagram/Messenger attachments hosted on Meta's CDN
    if (message.mediaUrl && isMetaMediaUrl(message.mediaUrl) && message.conversation.metaPageAccount) {
      const { provider, account } = await this.metaMessaging.getProviderAndCredentials(orgId, message.conversation.metaPageAccount.pageId)
      const { buffer, mimeType } = await provider.downloadMedia(message.mediaUrl, account.accessToken)
      return send(buffer, mimeType)
    }

    // 4. Public URLs supplied when sending — fetched without credentials and with SSRF checks
    if (message.mediaUrl) {
      await assertSafeUrl(message.mediaUrl)
      const fileRes = await axios.get(message.mediaUrl, {
        responseType: 'arraybuffer',
        timeout: 20_000,
        maxContentLength: 30 * 1024 * 1024,
        maxRedirects: 0,
      })
      return send(Buffer.from(fileRes.data), String(fileRes.headers['content-type'] || ''))
    }

    throw new NotFoundException('This message has no media')
  }

  // ─────────────────────────────────────────────
  // Conversations / contacts
  // ─────────────────────────────────────────────

  /**
   * One conversation thread per contact and channel. Inbound messages reopen a resolved thread
   * (treated as a new session); outbound sends reuse the thread without changing its status.
   */
  async findOrCreateConversation(
    orgId: string,
    opts: {
      channel: ChannelKey
      externalId: string
      displayName?: string
      username?: string
      metaPageAccountId?: string
      wabaAccountId?: string
      inbound?: boolean
      initialStatus?: 'OPEN' | 'RESOLVED'
    },
  ) {
    const channelEnum = opts.channel.toUpperCase() as ChannelType
    const externalId = opts.channel === 'whatsapp' ? normalizePhone(opts.externalId) || opts.externalId : opts.externalId
    const contact = await this.findOrCreateContact(orgId, channelEnum, externalId, opts)
    const inbound = opts.inbound !== false && !opts.initialStatus

    let conv = await this.prisma.conversation.findFirst({
      where: { orgId, contactId: contact.id, channel: opts.channel },
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    })

    let isNew = false
    if (!conv) {
      conv = await this.prisma.conversation.create({
        data: {
          orgId,
          contactId: contact.id,
          channel: opts.channel,
          status: opts.initialStatus || 'OPEN',
          metaPageAccountId: opts.metaPageAccountId || null,
          wabaAccountId: opts.wabaAccountId || null,
        },
      })
      isNew = inbound
    } else {
      const data: Prisma.ConversationUpdateInput = {}
      if (opts.metaPageAccountId && conv.metaPageAccountId !== opts.metaPageAccountId) {
        data.metaPageAccount = { connect: { id: opts.metaPageAccountId } }
      }
      if (opts.wabaAccountId && conv.wabaAccountId !== opts.wabaAccountId) {
        data.wabaAccount = { connect: { id: opts.wabaAccountId } }
      }
      if (inbound && (conv.status === 'RESOLVED' || conv.status === 'ARCHIVED')) {
        // Customer came back: start a fresh session on the same thread
        const meta = { ...((conv.metadata as any) || {}) }
        delete meta.botState
        // Agent control persists when the customer reopens the conversation.
        data.status = 'OPEN'
        data.isArchived = false
        data.metadata = meta
        isNew = true
      }
      if (Object.keys(data).length) conv = await this.prisma.conversation.update({ where: { id: conv.id }, data })
    }

    return { conv, isNew, contact }
  }

  private async findOrCreateContact(
    orgId: string,
    channel: ChannelType,
    externalId: string,
    opts: { displayName?: string; username?: string },
  ) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const identity = await this.prisma.contactIdentity.findUnique({
        where: { orgId_channel_externalId: { orgId, channel, externalId } },
        include: { contact: true },
      })
      if (identity) {
        if (opts.displayName || opts.username) {
          await this.prisma.contactIdentity.update({
            where: { id: identity.id },
            data: {
              ...(opts.displayName ? { displayName: opts.displayName } : {}),
              ...(opts.username ? { username: opts.username } : {}),
            },
          })
        }
        const contact = identity.contact
        const placeholderName = !contact.name || contact.name === contact.phone || contact.name === externalId
        if (opts.displayName && placeholderName) {
          return this.prisma.contact.update({ where: { id: contact.id }, data: { name: opts.displayName.slice(0, 120) } })
        }
        return contact
      }

      try {
        return await this.prisma.$transaction(async tx => {
          let contact =
            channel === 'WHATSAPP'
              ? await tx.contact.findUnique({ where: { orgId_phone: { orgId, phone: externalId } } })
              : channel === 'EMAIL'
                ? await tx.contact.findFirst({ where: { orgId, email: { equals: externalId, mode: 'insensitive' } } })
                : null
          if (!contact) {
            contact = await tx.contact.create({
              data: {
                orgId,
                name: (opts.displayName || opts.username || (channel === 'WHATSAPP' ? null : externalId))?.slice(0, 120) || null,
                phone: channel === 'WHATSAPP' ? externalId : null,
                email: channel === 'EMAIL' ? externalId.toLowerCase() : null,
              },
            })
          } else if (opts.displayName && (!contact.name || contact.name === contact.phone)) {
            contact = await tx.contact.update({ where: { id: contact.id }, data: { name: opts.displayName.slice(0, 120) } })
          }
          await tx.contactIdentity.create({
            data: {
              orgId,
              contactId: contact.id,
              channel,
              externalId,
              displayName: opts.displayName || null,
              username: opts.username || null,
            },
          })
          return contact
        })
      } catch (err) {
        // A parallel webhook created the same contact/identity; retry the lookup once
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && attempt === 0) continue
        throw err
      }
    }
    throw new Error('Could not resolve contact')
  }

  private async getConversation(orgId: string, conversationId: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      include: { contact: { include: { identities: true } }, wabaAccount: true, metaPageAccount: true },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    return conv
  }

  private assertMessagingWindow(conv: any, channel: ChannelKey) {
    if (channel === 'email') return
    if (channel === 'whatsapp' && (conv.wabaAccount?.businessId === 'qr' || this.whatsapp.isQrDefault)) {
      return
    }
    const lastInbound = conv.lastInboundAt ? new Date(conv.lastInboundAt).getTime() : 0
    if (!lastInbound || Date.now() - lastInbound > MESSAGING_WINDOW_MS) {
      throw new BadRequestException(
        channel === 'whatsapp'
          ? 'The 24-hour reply window has closed. Send an approved template to restart the conversation.'
          : 'Instagram and Messenger only allow replies within 24 hours of the customer\'s last message.',
      )
    }
  }

  normalizeChannel(channel?: string | null): ChannelKey {
    const c = (channel || 'whatsapp').toLowerCase()
    if (c === 'instagram') return 'instagram'
    if (c === 'messenger' || c === 'facebook') return 'messenger'
    if (c === 'email') return 'email'
    return 'whatsapp'
  }

  private async findExistingMessage(providerMessageId: string) {
    if (!providerMessageId) return null
    return this.prisma.message.findFirst({
      where: { OR: [{ providerMessageId }, { waMessageId: providerMessageId }] },
      select: { id: true },
    })
  }

  private timestampToDate(ts?: string | number) {
    const n = Number(ts)
    if (!n) return new Date()
    const d = new Date(n < 1e12 ? n * 1000 : n)
    return Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 60_000 ? new Date() : d
  }

  private mapAttachmentType(type?: string) {
    const t = (type || '').toLowerCase()
    if (t === 'image') return 'IMAGE'
    if (t === 'video') return 'VIDEO'
    if (t === 'audio') return 'AUDIO'
    if (t === 'file' || t === 'document') return 'DOCUMENT'
    return 'UNSUPPORTED'
  }

  /** Maps every WhatsApp inbound message type to something we can store and show. */
  private parseWhatsAppMessage(payload: any): {
    type: any
    body: string
    text: string
    preview: string
    mediaId?: string
    mediaCaption?: string | null
    mediaMimeType?: string | null
    metadata?: any
  } {
    const t = String(payload.type || 'text').toLowerCase()
    const mediaTypes = ['image', 'video', 'audio', 'document', 'sticker']
    if (mediaTypes.includes(t)) {
      const media = payload[t] || {}
      const caption = media.caption || null
      return {
        type: t.toUpperCase(),
        body: caption || '',
        text: caption || '',
        preview: caption || this.mediaPreview(t),
        mediaId: media.id,
        mediaCaption: caption,
        mediaMimeType: media.mime_type || null,
        metadata: media.filename ? { fileName: media.filename } : undefined,
      }
    }
    switch (t) {
      case 'text': {
        const body = payload.text?.body || ''
        return { type: 'TEXT', body, text: body, preview: body || 'Message' }
      }
      case 'button': {
        const body = payload.button?.text || payload.button?.payload || ''
        return { type: 'TEXT', body, text: body, preview: body, metadata: { buttonPayload: payload.button?.payload } }
      }
      case 'interactive': {
        const i = payload.interactive || {}
        const reply = i.button_reply || i.list_reply
        const body = reply?.title || (i.nfm_reply ? 'Form submitted' : 'Interactive reply')
        return { type: 'INTERACTIVE', body, text: reply?.title || '', preview: body, metadata: { interactive: i } }
      }
      case 'location': {
        const l = payload.location || {}
        const body = `📍 ${[l.name, l.address].filter(Boolean).join(', ') || 'Shared location'} (${l.latitude}, ${l.longitude})`
        return { type: 'LOCATION', body, text: '', preview: '📍 Location', metadata: { location: l } }
      }
      case 'contacts': {
        const names = (payload.contacts || []).map((c: any) => c.name?.formatted_name).filter(Boolean)
        const body = `👤 ${names.join(', ') || 'Shared contact'}`
        return { type: 'CONTACTS', body, text: '', preview: '👤 Contact', metadata: { contacts: payload.contacts } }
      }
      case 'reaction': {
        const emoji = payload.reaction?.emoji
        const body = emoji ? `Reacted ${emoji}` : 'Removed a reaction'
        return { type: 'TEXT', body, text: '', preview: body, metadata: { reaction: payload.reaction } }
      }
      case 'order': {
        const items = payload.order?.product_items?.length || 0
        const body = `🛒 Order received (${items} item${items === 1 ? '' : 's'})`
        return { type: 'UNSUPPORTED', body, text: '', preview: body, metadata: { order: payload.order } }
      }
      case 'system': {
        const body = payload.system?.body || 'System update'
        return { type: 'UNSUPPORTED', body, text: '', preview: body }
      }
      default:
        return { type: 'UNSUPPORTED', body: 'Unsupported message type', text: '', preview: 'Unsupported message' }
    }
  }

  private mediaPreview(type: string) {
    switch ((type || 'text').toLowerCase()) {
      case 'image':
        return '📷 Photo'
      case 'video':
        return '🎥 Video'
      case 'audio':
        return '🎵 Audio'
      case 'document':
      case 'file':
        return '📄 Document'
      case 'sticker':
        return 'Sticker'
      case 'template':
        return 'Template message'
      default:
        return 'Message'
    }
  }
}
