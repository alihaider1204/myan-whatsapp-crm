import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { EventEmitter2 } from '@nestjs/event-emitter'
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  WASocket,
  WAMessage,
} from '@whiskeysockets/baileys'
import * as QRCode from 'qrcode'
import pino from 'pino'
import * as fs from 'fs'
import * as path from 'path'
import axios from 'axios'
import { randomUUID } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { encrypt } from '../../common/utils/crypto.util'
import { normalizePhone } from '../../common/utils/phone.util'

export type QrConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED'

export interface QrSessionSnapshot {
  orgId: string
  status: QrConnectionStatus
  qrDataUrl: string | null
  phoneNumber: string | null
  displayName: string | null
  lastError: string | null
  updatedAt: string
}

interface InternalSession {
  orgId: string
  sock: WASocket | null
  status: QrConnectionStatus
  qrDataUrl: string | null
  phoneNumber: string | null
  displayName: string | null
  lastError: string | null
  retries: number
  manualClose: boolean
  updatedAt: Date
}

interface CachedMedia {
  buffer: Buffer
  mimeType: string
  filename: string
  expiresAt: number
}

export function phoneNumberIdForQr(orgId: string): string {
  return `qr_${orgId}`
}

export function orgIdFromQrPhoneNumberId(phoneNumberId: string): string | null {
  return phoneNumberId?.startsWith('qr_') ? phoneNumberId.slice(3) : null
}

export function toWhatsAppJid(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length < 7) throw new BadRequestException('Invalid WhatsApp phone number')
  return `${digits}@s.whatsapp.net`
}

export function jidToE164(jid?: string | null): string | null {
  if (!jid) return null
  const raw = jid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '')
  if (!raw || raw.length < 7) return null
  return normalizePhone(`+${raw}`) || `+${raw}`
}

export function unwrapBaileysMessage(content: any): any {
  if (!content || typeof content !== 'object') return null
  if (content.ephemeralMessage?.message) return unwrapBaileysMessage(content.ephemeralMessage.message)
  if (content.viewOnceMessage?.message) return unwrapBaileysMessage(content.viewOnceMessage.message)
  if (content.viewOnceMessageV2?.message) return unwrapBaileysMessage(content.viewOnceMessageV2.message)
  return content
}

export function mapBaileysMessageToWebhook(orgId: string, msg: WAMessage): any | null {
  const remoteJid = msg?.key?.remoteJid
  if (!remoteJid || msg.key.fromMe) return null
  if (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') return null

  const from = jidToE164(remoteJid)
  if (!from) return null

  const inner = unwrapBaileysMessage(msg.message)
  if (!inner) return null

  const msgId = msg.key.id || `qr_${randomUUID()}`
  const timestamp = String(Number(msg.messageTimestamp || Math.floor(Date.now() / 1000)))
  let mapped: Record<string, any> | null = null

  if (typeof inner.conversation === 'string') {
    mapped = { type: 'text', text: { body: inner.conversation } }
  } else if (inner.extendedTextMessage?.text) {
    mapped = { type: 'text', text: { body: inner.extendedTextMessage.text } }
  } else if (inner.imageMessage) {
    mapped = {
      type: 'image',
      image: {
        id: `qr_in_${msgId}`,
        mime_type: inner.imageMessage.mimetype || 'image/jpeg',
        caption: inner.imageMessage.caption || undefined,
      },
    }
  } else if (inner.videoMessage) {
    mapped = {
      type: 'video',
      video: {
        id: `qr_in_${msgId}`,
        mime_type: inner.videoMessage.mimetype || 'video/mp4',
        caption: inner.videoMessage.caption || undefined,
      },
    }
  } else if (inner.audioMessage) {
    mapped = {
      type: 'audio',
      audio: {
        id: `qr_in_${msgId}`,
        mime_type: inner.audioMessage.mimetype || 'audio/ogg',
      },
    }
  } else if (inner.documentMessage) {
    mapped = {
      type: 'document',
      document: {
        id: `qr_in_${msgId}`,
        mime_type: inner.documentMessage.mimetype || 'application/octet-stream',
        filename: inner.documentMessage.fileName || 'document',
        caption: inner.documentMessage.caption || undefined,
      },
    }
  }

  if (!mapped) return null

  const phoneNumberId = phoneNumberIdForQr(orgId)
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'qr_bridge',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: from,
                phone_number_id: phoneNumberId,
              },
              contacts: [
                {
                  wa_id: from.replace(/^\+/, ''),
                  profile: { name: msg.pushName || '' },
                },
              ],
              messages: [
                {
                  from,
                  id: msgId,
                  timestamp,
                  ...mapped,
                },
              ],
            },
          },
        ],
      },
    ],
  }
}

@Injectable()
export class QrSessionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QrSessionService.name)
  private readonly sessions = new Map<string, InternalSession>()
  private readonly sendQueues = new Map<string, Promise<unknown>>()
  private readonly mediaCache = new Map<string, CachedMedia>()
  private readonly authRoot: string
  private readonly sendDelayMs: number

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private gateway: ChatGateway,
    private events: EventEmitter2,
  ) {
    const configuredDir = this.config.get<string>('WA_QR_AUTH_DIR')
    this.authRoot = configuredDir
      ? path.resolve(configuredDir)
      : path.resolve(process.cwd(), 'data', 'wa-qr-auth')
    this.sendDelayMs = Number(this.config.get('WA_QR_SEND_DELAY_MS', 500)) || 0
  }

  async onModuleInit() {
    if (this.config.get('DISABLE_QR_AUTOCONNECT') === 'true' || this.config.get('NODE_ENV') === 'test') {
      return
    }
    try {
      const qrAccounts = await this.prisma.wabaAccount.findMany({
        where: { businessId: 'qr', status: 'CONNECTED' },
        select: { orgId: true, displayName: true, phoneNumber: true },
      })
      for (const acc of qrAccounts) {
        const dir = this.sessionDir(acc.orgId)
        if (fs.existsSync(path.join(dir, 'creds.json'))) {
          this.logger.log(`Restoring QR WhatsApp session for org ${acc.orgId} (${acc.phoneNumber})`)
          this.connectSocket(acc.orgId, acc.displayName || undefined).catch(err =>
            this.logger.warn(`Failed to restore QR session for ${acc.orgId}: ${err?.message}`),
          )
        }
      }
    } catch (err: any) {
      this.logger.warn(`Skipping QR auto-restore: ${err?.message}`)
    }
  }

  async onModuleDestroy() {
    for (const session of this.sessions.values()) {
      session.manualClose = true
      try {
        session.sock?.end(undefined)
      } catch {}
    }
    this.sessions.clear()
  }

  private sessionDir(orgId: string) {
    return path.join(this.authRoot, orgId.replace(/[^a-zA-Z0-9_-]/g, '_'))
  }

  private snapshot(s: InternalSession): QrSessionSnapshot {
    return {
      orgId: s.orgId,
      status: s.status,
      qrDataUrl: s.qrDataUrl,
      phoneNumber: s.phoneNumber,
      displayName: s.displayName,
      lastError: s.lastError,
      updatedAt: s.updatedAt.toISOString(),
    }
  }

  private emitState(s: InternalSession) {
    this.gateway.emitToManagers(s.orgId, 'whatsapp:qr', this.snapshot(s))
    this.gateway.emitToManagers(s.orgId, 'whatsapp:status', {
      orgId: s.orgId,
      status: s.status,
      phoneNumber: s.phoneNumber,
      displayName: s.displayName,
    })
  }

  getStatus(orgId: string): QrSessionSnapshot {
    const s = this.sessions.get(orgId)
    if (s) return this.snapshot(s)
    return {
      orgId,
      status: 'DISCONNECTED',
      qrDataUrl: null,
      phoneNumber: null,
      displayName: null,
      lastError: null,
      updatedAt: new Date().toISOString(),
    }
  }

  async startPairing(orgId: string, displayName?: string): Promise<QrSessionSnapshot> {
    const phoneNumberId = phoneNumberIdForQr(orgId)
    const existingAccount = await this.prisma.wabaAccount.findUnique({ where: { phoneNumberId } })
    if (!existingAccount || existingAccount.status === 'DISCONNECTED') {
      const settings = await this.prisma.orgSettings.findUnique({ where: { orgId } })
      const limit = settings?.maxPhoneNumbers ?? 2
      const used = await this.prisma.wabaAccount.count({
        where: { orgId, status: { not: 'DISCONNECTED' }, phoneNumberId: { not: phoneNumberId } },
      })
      if (used >= limit) {
        throw new ForbiddenException(`Your plan allows ${limit} WhatsApp numbers. Upgrade to connect more.`)
      }
    }

    const current = this.sessions.get(orgId)
    if (current && current.status === 'CONNECTED' && current.sock) {
      return this.snapshot(current)
    }
    if (current && current.status === 'QR_READY' && current.qrDataUrl) {
      if (displayName?.trim()) current.displayName = displayName.trim()
      return this.snapshot(current)
    }

    return this.connectSocket(orgId, displayName?.trim())
  }

  private async connectSocket(orgId: string, displayName?: string): Promise<QrSessionSnapshot> {
    const prev = this.sessions.get(orgId)
    if (prev?.sock) {
      prev.manualClose = true
      try { prev.sock.end(undefined) } catch {}
    }

    const dir = this.sessionDir(orgId)
    fs.mkdirSync(dir, { recursive: true })

    const session: InternalSession = {
      orgId,
      sock: null,
      status: 'CONNECTING',
      qrDataUrl: null,
      phoneNumber: prev?.phoneNumber || null,
      displayName: displayName || prev?.displayName || null,
      lastError: null,
      retries: prev?.retries ?? 0,
      manualClose: false,
      updatedAt: new Date(),
    }
    this.sessions.set(orgId, session)

    const { state, saveCreds } = await useMultiFileAuthState(dir)
    let version: [number, number, number] | undefined
    for (const fetchVersion of [fetchLatestWaWebVersion, fetchLatestBaileysVersion]) {
      try {
        const res = await fetchVersion({ timeout: 5000 } as any)
        if (res?.version) {
          version = res.version
          if (res.isLatest) break
        }
      } catch {
        // Fallback to next version resolver or Baileys default
      }
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      printQRInTerminal: false,
      logger: pino({ level: 'silent' }) as any,
      browser: ['Ubuntu', 'Chrome', '22.04.4'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
    })
    session.sock = sock

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async update => {
      if (session.manualClose) return
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        try {
          session.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 })
          session.status = 'QR_READY'
          session.lastError = null
          session.updatedAt = new Date()
          this.emitState(session)
        } catch (err: any) {
          session.lastError = err?.message || 'Failed to render QR code'
        }
      }

      if (connection === 'open') {
        const phone = jidToE164(sock.user?.id) || session.phoneNumber || '+0000000000'
        const resolvedName = session.displayName || sock.user?.name || phone
        session.status = 'CONNECTED'
        session.qrDataUrl = null
        session.phoneNumber = phone
        session.displayName = resolvedName
        session.lastError = null
        session.retries = 0
        session.updatedAt = new Date()

        await this.upsertQrAccount(orgId, phone, resolvedName)
        this.emitState(session)
        this.logger.log(`QR WhatsApp connected for org ${orgId}: ${phone}`)
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as any)?.output?.statusCode
        const loggedOut = statusCode === DisconnectReason.loggedOut
        session.qrDataUrl = null

        if (loggedOut) {
          this.logger.warn(`QR WhatsApp logged out for org ${orgId}`)
          await this.cleanupSessionFiles(orgId)
          await this.markDisconnectedInDb(orgId)
          session.status = 'DISCONNECTED'
          session.sock = null
          session.lastError = 'Device logged out from WhatsApp. Scan QR again to reconnect.'
          session.updatedAt = new Date()
          this.emitState(session)
          return
        }

        if (session.retries < 5) {
          session.retries += 1
          session.status = 'CONNECTING'
          session.lastError = `Connection interrupted (code ${statusCode || 'unknown'}), reconnecting...`
          session.updatedAt = new Date()
          this.emitState(session)
          const delay = Math.min(1000 * session.retries, 5000)
          setTimeout(() => {
            if (!session.manualClose) {
              this.connectSocket(orgId, session.displayName || undefined).catch(() => undefined)
            }
          }, delay)
        } else {
          session.status = 'DISCONNECTED'
          session.sock = null
          session.lastError = 'Could not maintain WhatsApp connection. Click Reconnect to scan again.'
          session.updatedAt = new Date()
          this.emitState(session)
        }
      }
    })

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return
      for (const msg of messages || []) {
        try {
          const payload = mapBaileysMessageToWebhook(orgId, msg)
          if (payload) {
            this.events.emit('qr.whatsapp.inbound', payload)
          }
        } catch (err: any) {
          this.logger.warn(`Failed mapping inbound QR message: ${err?.message}`)
        }
      }
    })

    return this.snapshot(session)
  }

  private async upsertQrAccount(orgId: string, phoneNumber: string, displayName: string) {
    const phoneNumberId = phoneNumberIdForQr(orgId)
    const record = {
      phoneNumber,
      wabaId: 'qr_bridge',
      businessId: 'qr',
      accessTokenEnc: encrypt('qr-session'),
      displayName,
      qualityRating: 'QR_LINKED',
      messagingLimit: 'UNLIMITED',
      status: 'CONNECTED' as const,
    }
    await this.prisma.wabaAccount.upsert({
      where: { phoneNumberId },
      create: { orgId, phoneNumberId, ...record },
      update: record,
    })
  }

  private async markDisconnectedInDb(orgId: string) {
    await this.prisma.wabaAccount.updateMany({
      where: { orgId, phoneNumberId: phoneNumberIdForQr(orgId) },
      data: { status: 'DISCONNECTED' },
    })
  }

  private async cleanupSessionFiles(orgId: string) {
    try {
      fs.rmSync(this.sessionDir(orgId), { recursive: true, force: true })
    } catch {}
  }

  async disconnect(orgId: string): Promise<{ message: string }> {
    const session = this.sessions.get(orgId)
    if (session) {
      session.manualClose = true
      try {
        await session.sock?.logout()
      } catch {
        try { session.sock?.end(undefined) } catch {}
      }
      session.sock = null
      session.status = 'DISCONNECTED'
      session.qrDataUrl = null
      session.updatedAt = new Date()
      this.emitState(session)
      this.sessions.delete(orgId)
    }
    await this.cleanupSessionFiles(orgId)
    await this.markDisconnectedInDb(orgId)
    return { message: 'QR WhatsApp session disconnected' }
  }

  private enqueueSend<T>(orgId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.sendQueues.get(orgId) || Promise.resolve()
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const res = await task()
        if (this.sendDelayMs > 0) await new Promise(r => setTimeout(r, this.sendDelayMs))
        return res
      })
    this.sendQueues.set(orgId, next)
    return next
  }

  private requireConnectedSocket(orgId: string): WASocket {
    const session = this.sessions.get(orgId)
    if (!session || session.status !== 'CONNECTED' || !session.sock) {
      throw new ServiceUnavailableException('WhatsApp QR session is not connected. Scan the QR code under Integrations.')
    }
    return session.sock
  }

  async sendText(orgId: string, to: string, body: string): Promise<{ waMessageId: string; status: string }> {
    const jid = toWhatsAppJid(to)
    return this.enqueueSend(orgId, async () => {
      const sock = this.requireConnectedSocket(orgId)
      const sent = await sock.sendMessage(jid, { text: body })
      return { waMessageId: sent?.key?.id || `qr_${randomUUID()}`, status: 'sent' }
    })
  }

  cacheMedia(buffer: Buffer, mimeType: string, filename: string): string {
    const now = Date.now()
    for (const [k, v] of this.mediaCache) if (v.expiresAt <= now) this.mediaCache.delete(k)
    const id = `qr_media_${randomUUID()}`
    this.mediaCache.set(id, { buffer, mimeType, filename, expiresAt: now + 15 * 60_000 })
    return id
  }

  async sendMedia(
    orgId: string,
    opts: { to: string; type: 'image' | 'video' | 'audio' | 'document'; mediaId?: string; mediaUrl?: string; caption?: string; filename?: string },
  ): Promise<{ waMessageId: string; status: string }> {
    const jid = toWhatsAppJid(opts.to)
    let buffer: Buffer | undefined
    let mimeType = 'application/octet-stream'
    let filename = opts.filename || 'file'

    if (opts.mediaId) {
      const cached = this.mediaCache.get(opts.mediaId)
      if (cached) {
        buffer = cached.buffer
        mimeType = cached.mimeType
        filename = opts.filename || cached.filename
        this.mediaCache.delete(opts.mediaId)
      }
    }

    if (!buffer && opts.mediaUrl) {
      const res = await axios.get<ArrayBuffer>(opts.mediaUrl, { responseType: 'arraybuffer' })
      buffer = Buffer.from(res.data)
      mimeType = String(res.headers['content-type'] || mimeType)
    }

    if (!buffer) throw new BadRequestException('Media content or URL is required for QR WhatsApp send')

    return this.enqueueSend(orgId, async () => {
      const sock = this.requireConnectedSocket(orgId)
      let payload: any
      if (opts.type === 'image') {
        payload = { image: buffer, caption: opts.caption }
      } else if (opts.type === 'video') {
        payload = { video: buffer, caption: opts.caption }
      } else if (opts.type === 'audio') {
        payload = { audio: buffer, mimetype: mimeType }
      } else {
        payload = { document: buffer, mimetype: mimeType || 'application/pdf', fileName: filename, caption: opts.caption }
      }
      const sent = await sock.sendMessage(jid, payload)
      return { waMessageId: sent?.key?.id || `qr_${randomUUID()}`, status: 'sent' }
    })
  }
}
