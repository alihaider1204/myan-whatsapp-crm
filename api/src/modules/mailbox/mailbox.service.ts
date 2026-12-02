import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  forwardRef,
} from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { ConfigService } from '@nestjs/config'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import * as nodemailer from 'nodemailer'
import { randomUUID } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { EmailService } from '../email/email.service'
import { AssignmentService } from '../assignment/assignment.service'
import { MessagesService } from '../messages/messages.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { encrypt, decrypt } from '../../common/utils/crypto.util'
import { escapeHtml } from '../../common/utils/html.util'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import { ConnectMailboxDto, SimulateInboundEmailDto } from './dto/mailbox.dto'

const PUBLIC_MAILBOX_FIELDS = {
  id: true,
  orgId: true,
  email: true,
  displayName: true,
  imapHost: true,
  imapPort: true,
  imapSecure: true,
  smtpHost: true,
  smtpPort: true,
  smtpSecure: true,
  username: true,
  status: true,
  lastUid: true,
  lastSyncedAt: true,
  lastError: true,
  autoAssign: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const

export function validateMailHost(host: string, allowLocal = false): string {
  const h = String(host || '').trim().toLowerCase()
  if (!h || /[\s/\\]/.test(h)) throw new BadRequestException('Invalid mail server hostname')
  const isLoopback = h === 'localhost' || h === '127.0.0.1' || h === '::1'
  const isPrivate =
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  if (isPrivate || (isLoopback && !allowLocal)) {
    throw new BadRequestException('Private or local mail server hosts are not allowed')
  }
  return h
}

export function formatEmailBody(subject?: string | null, text?: string | null): string {
  const cleanText = String(text || '').trim()
  const cleanSubject = String(subject || '').trim()
  if (!cleanSubject) return cleanText || '(Empty email)'
  return `[Subject: ${cleanSubject}]\n\n${cleanText || '(No text body)'}`
}

@Injectable()
export class MailboxService {
  private readonly logger = new Logger(MailboxService.name)
  private readonly allowLocalHosts: boolean

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private emailService: EmailService,
    private assignment: AssignmentService,
    private gateway: ChatGateway,
    @Inject(forwardRef(() => MessagesService)) private messages: MessagesService,
  ) {
    this.allowLocalHosts =
      this.config.get('NODE_ENV') !== 'production' && this.config.get('ALLOW_LOCAL_MAILBOX') === 'true'
  }

  async listMailboxes(orgId: string) {
    return this.prisma.mailboxAccount.findMany({
      where: { orgId },
      select: PUBLIC_MAILBOX_FIELDS,
      orderBy: { createdAt: 'asc' },
    })
  }

  async connectMailbox(orgId: string, dto: ConnectMailboxDto) {
    const email = dto.email.trim().toLowerCase()
    const imapHost = validateMailHost(dto.imapHost, this.allowLocalHosts)
    const smtpHost = validateMailHost(dto.smtpHost, this.allowLocalHosts)
    const imapPort = dto.imapPort ?? 993
    const imapSecure = dto.imapSecure ?? imapPort === 993
    const smtpPort = dto.smtpPort ?? 465
    const smtpSecure = dto.smtpSecure ?? smtpPort === 465
    const username = (dto.username || email).trim()
    const password = dto.password

    const verified = dto.verifyConnection !== false
    if (verified) {
      await this.verifyCredentials({
        imapHost,
        imapPort,
        imapSecure,
        smtpHost,
        smtpPort,
        smtpSecure,
        username,
        password,
      })
    }

    const data = {
      displayName: dto.displayName?.trim() || null,
      imapHost,
      imapPort,
      imapSecure,
      smtpHost,
      smtpPort,
      smtpSecure,
      username,
      passwordEnc: encrypt(password),
      status: verified ? 'CONNECTED' : 'UNVERIFIED',
      lastError: verified ? null : 'SMTP & IMAP connection has not been verified yet',
      autoAssign: dto.autoAssign ?? true,
      isActive: true,
    }

    return this.prisma.mailboxAccount.upsert({
      where: { orgId_email: { orgId, email } },
      create: { orgId, email, ...data },
      update: data,
      select: PUBLIC_MAILBOX_FIELDS,
    })
  }

  private async verifyCredentials(cfg: {
    imapHost: string
    imapPort: number
    imapSecure: boolean
    smtpHost: string
    smtpPort: number
    smtpSecure: boolean
    username: string
    password: string
  }) {
    const client = new ImapFlow({
      host: cfg.imapHost,
      port: cfg.imapPort,
      secure: cfg.imapSecure,
      auth: { user: cfg.username, pass: cfg.password },
      logger: false,
      connectionTimeout: 10_000,
    })
    try {
      await client.connect()
      await client.logout()
    } catch (err: any) {
      throw new BadRequestException(`IMAP connection failed: ${err?.message || 'Check host, port, and password'}`)
    }

    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        auth: { user: cfg.username, pass: cfg.password },
        connectionTimeout: 10_000,
      })
      await transporter.verify()
    } catch (err: any) {
      throw new BadRequestException(`SMTP verification failed: ${err?.message || 'Check SMTP host, port, and password'}`)
    }
  }

  async deleteMailbox(orgId: string, id: string) {
    const res = await this.prisma.mailboxAccount.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Mailbox not found')
    return { message: 'Mailbox disconnected' }
  }

  @Cron('*/2 * * * *')
  async pollActiveMailboxes() {
    if (this.config.get('NODE_ENV') === 'test' || this.config.get('DISABLE_MAILBOX_CRON') === 'true') return
    await withAdvisoryLock(this.prisma, 'mailbox-imap-poll', async () => {
      const boxes = await this.prisma.mailboxAccount.findMany({
        where: { isActive: true, status: { not: 'DISCONNECTED' } },
        select: { id: true, orgId: true },
      })
      for (const b of boxes) {
        await this.syncMailbox(b.orgId, b.id).catch(err =>
          this.logger.warn(`Mailbox sync failed for ${b.id}: ${err?.message}`),
        )
      }
    })
  }

  async syncMailbox(orgId: string, id: string) {
    const box = await this.prisma.mailboxAccount.findFirst({ where: { id, orgId } })
    if (!box) throw new NotFoundException('Mailbox not found')

    let password: string
    try {
      password = decrypt(box.passwordEnc)
    } catch {
      throw new BadRequestException('Stored mailbox password cannot be decrypted; reconnect the mailbox.')
    }

    const client = new ImapFlow({
      host: box.imapHost,
      port: box.imapPort,
      secure: box.imapSecure,
      auth: { user: box.username, pass: password },
      logger: false,
      connectionTimeout: 15_000,
    })

    let imported = 0
    let highestUid = box.lastUid

    try {
      await client.connect()
      const lock = await client.getMailboxLock('INBOX')
      try {
        const range = box.lastUid > 0 ? `${box.lastUid + 1}:*` : '1:*'
        const uids = await client.search(box.lastUid > 0 ? { uid: range } : { seen: false }, { uid: true })
        const slice = (uids || []).filter(u => u > box.lastUid).slice(-25)
        for await (const msg of client.fetch(slice, { uid: true, source: true })) {
          if (msg.uid > highestUid) highestUid = msg.uid
          if (!msg.source) continue
          const parsed = await simpleParser(msg.source)
          const fromAddr = parsed.from?.value?.[0]?.address?.toLowerCase()
          if (!fromAddr || fromAddr === box.email.toLowerCase()) continue
          const fromName = parsed.from?.value?.[0]?.name || fromAddr
          const subject = parsed.subject || 'Inquiry'
          const body = (parsed.text || '').trim() || '(HTML-only email)'
          const messageId = parsed.messageId || `imap_${box.id}_${msg.uid}`
          const inReplyTo = typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : undefined

          const res = await this.ingestInboundEmail(orgId, box, {
            fromEmail: fromAddr,
            fromName,
            subject,
            body,
            messageId,
            inReplyTo,
          })
          if (res.created) imported++
        }
      } finally {
        lock.release()
      }
      await client.logout()
      // Only mark CONNECTED if SMTP was also verified previously; keep UNVERIFIED honest
      const nextStatus = box.status === 'UNVERIFIED' ? 'UNVERIFIED' : 'CONNECTED'
      await this.prisma.mailboxAccount.update({
        where: { id: box.id },
        data: {
          lastUid: highestUid,
          lastSyncedAt: new Date(),
          lastError: nextStatus === 'UNVERIFIED' ? 'IMAP synced; SMTP not verified yet' : null,
          status: nextStatus,
        },
      })
      return { mailboxId: box.id, imported, lastUid: highestUid }
    } catch (err: any) {
      const msg = String(err?.message || 'IMAP sync failed').slice(0, 500)
      await this.prisma.mailboxAccount.update({
        where: { id: box.id },
        data: { lastSyncedAt: new Date(), lastError: msg, status: 'ERROR' },
      })
      throw new BadRequestException(msg)
    }
  }

  async simulateInbound(orgId: string, dto: SimulateInboundEmailDto) {
    let box = await this.prisma.mailboxAccount.findFirst({ where: { orgId, isActive: true } })
    if (!box) {
      box = {
        id: 'sim_mailbox',
        orgId,
        email: 'sales@company.local',
        displayName: 'Sales Mailbox',
        autoAssign: true,
      } as any
    }
    return this.ingestInboundEmail(orgId, box!, {
      fromEmail: dto.fromEmail.trim().toLowerCase(),
      fromName: dto.fromName?.trim() || dto.fromEmail,
      subject: dto.subject.trim(),
      body: dto.body.trim(),
      messageId: dto.messageId || `sim_email_${randomUUID()}`,
    })
  }

  async ingestInboundEmail(
    orgId: string,
    mailbox: { id: string; email: string; autoAssign: boolean },
    data: { fromEmail: string; fromName?: string; subject: string; body: string; messageId: string; inReplyTo?: string },
  ) {
    const existing = await this.prisma.message.findFirst({
      where: { orgId, providerMessageId: data.messageId },
      select: { id: true },
    })
    if (existing) return { created: false, reason: 'duplicate' }

    const { conv, isNew } = await this.messages.findOrCreateConversation(orgId, {
      channel: 'email',
      externalId: data.fromEmail.toLowerCase(),
      displayName: data.fromName || data.fromEmail,
      inbound: true,
    })

    const formatted = formatEmailBody(data.subject, data.body)
    const now = new Date()
    const message = await this.prisma.message.create({
      data: {
        orgId,
        conversationId: conv.id,
        direction: 'INBOUND',
        type: 'TEXT',
        status: 'DELIVERED',
        body: formatted,
        providerMessageId: data.messageId,
        metadata: {
          subject: data.subject,
          messageId: data.messageId,
          inReplyTo: data.inReplyTo || null,
          mailboxId: mailbox.id,
          toEmail: mailbox.email,
        },
        createdAt: now,
      },
    })

    let assigneeId = conv.assigneeId
    if ((isNew || !assigneeId) && mailbox.autoAssign) {
      assigneeId = await this.assignment.autoAssign(orgId, conv.id)
    }
    if (!conv.lastHumanReplyAt) {
      await this.assignment.armSla(orgId, conv.id, now)
    }

    const preview = `${data.subject}: ${data.body}`.slice(0, 100)
    await this.prisma.conversation.update({
      where: { id: conv.id },
      data: {
        lastMessageAt: now,
        lastInboundAt: now,
        lastMessageText: preview,
        unreadCount: { increment: 1 },
      },
    })

    this.gateway.emitToConversationMembers(orgId, assigneeId, 'message:inbound', {
      conversationId: conv.id,
      message,
    })
    this.gateway.emitToConversation(conv.id, 'message:new', { conversationId: conv.id, message })

    return { created: true, conversationId: conv.id, assigneeId, messageId: message.id }
  }

  async sendEmailViaOrgMailbox(
    orgId: string,
    opts: {
      to: string
      subject: string
      bodyText: string
      bodyHtml?: string
      inReplyTo?: string
      attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>
    },
  ) {
    const box = await this.prisma.mailboxAccount.findFirst({
      where: { orgId, isActive: true, status: { not: 'DISCONNECTED' } },
      orderBy: { createdAt: 'asc' },
    })

    let smtpOverride:
      | { host: string; port: number; secure: boolean; user: string; pass: string; fromEmail: string; fromName?: string }
      | undefined
    if (box) {
      try {
        smtpOverride = {
          host: box.smtpHost,
          port: box.smtpPort,
          secure: box.smtpSecure,
          user: box.username,
          pass: decrypt(box.passwordEnc),
          fromEmail: box.email,
          fromName: box.displayName || undefined,
        }
      } catch {
        smtpOverride = undefined
      }
    }

    const html =
      opts.bodyHtml ||
      `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827">${escapeHtml(opts.bodyText).replace(/\n/g, '<br>')}</div>`

    return this.emailService.sendEmail({
      to: opts.to,
      subject: opts.subject,
      html,
      text: opts.bodyText,
      attachments: opts.attachments,
      inReplyTo: opts.inReplyTo,
      references: opts.inReplyTo,
      smtpOverride,
    })
  }
}
