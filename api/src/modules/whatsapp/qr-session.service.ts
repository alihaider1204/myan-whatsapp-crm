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
  CacheStore,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  proto,
  useMultiFileAuthState,
  WASocket,
  WAMessage,
} from '@whiskeysockets/baileys'

class MemoryTtlCache implements CacheStore {
  private readonly store = new Map<string, { value: unknown; expiresAt: number }>()
  constructor(private readonly ttlMs = 15 * 60_000) {}
  get<T>(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key)
      return undefined
    }
    return entry.value as T
  }
  set<T>(key: string, value: T): void {
    if (this.store.size > 5000) {
      const now = Date.now()
      for (const [k, v] of this.store) if (v.expiresAt <= now) this.store.delete(k)
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs })
  }
  del(key: string): void {
    this.store.delete(key)
  }
  flushAll(): void {
    this.store.clear()
  }
}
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
  const raw = String(phone || '').trim()
  if (raw.includes('@')) return raw
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 7) throw new BadRequestException('Invalid WhatsApp phone number')
  return `${digits}@s.whatsapp.net`
}

export function jidDigits(jid?: string | null): string | null {
  if (!jid) return null
  const raw = jid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '')
  return raw && raw.length >= 7 ? raw : null
}

export function extractPreferredJid(
  msg: WAMessage,
  allowFromMe = false,
  lidMap?: Map<string, string>,
): { contactJid: string; replyJid: string; lidJid?: string; phoneJid?: string } | null {
  const key = msg?.key as any
  const remoteJid: string | undefined = key?.remoteJid
  if (!remoteJid || (!allowFromMe && key?.fromMe)) return null
  if (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') return null

  const altJid: string | undefined =
    (typeof key?.remoteJidAlt === 'string' && key.remoteJidAlt.includes('@') ? key.remoteJidAlt : undefined) ||
    (typeof key?.senderPn === 'string' && key.senderPn.includes('@') ? key.senderPn : undefined) ||
    (typeof key?.participantAlt === 'string' && key.participantAlt.includes('@') ? key.participantAlt : undefined)

  const senderLid: string | undefined =
    typeof key?.senderLid === 'string' && key.senderLid.endsWith('@lid') ? key.senderLid : undefined

  if (remoteJid.endsWith('@lid')) {
    if (altJid && altJid.endsWith('@s.whatsapp.net')) {
      return { contactJid: altJid, replyJid: altJid, lidJid: remoteJid, phoneJid: altJid }
    }
    const lidKey = jidDigits(remoteJid)
    const mappedPhoneJid = lidKey ? lidMap?.get(lidKey) : undefined
    if (mappedPhoneJid && mappedPhoneJid.endsWith('@s.whatsapp.net')) {
      return { contactJid: mappedPhoneJid, replyJid: mappedPhoneJid, lidJid: remoteJid, phoneJid: mappedPhoneJid }
    }
    return { contactJid: remoteJid, replyJid: remoteJid, lidJid: remoteJid }
  }

  if (remoteJid.endsWith('@s.whatsapp.net')) {
    const lidJid = senderLid || (altJid && altJid.endsWith('@lid') ? altJid : undefined)
    return { contactJid: remoteJid, replyJid: remoteJid, phoneJid: remoteJid, ...(lidJid ? { lidJid } : {}) }
  }

  return { contactJid: remoteJid, replyJid: remoteJid }
}

export function extractMobileOutboundSync(
  orgId: string,
  msg: WAMessage,
  lidMap?: Map<string, string>,
): {
  orgId: string
  to: string
  waMessageId: string
  body: string
  mediaCaption?: string | null
  type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT'
  timestamp: number
} | null {
  if (!msg?.key?.fromMe) return null
  const jids = extractPreferredJid(msg, true, lidMap)
  if (!jids) return null
  // Never spawn a fake "+680..." / "+244..." conversation from an unresolved @lid echo
  if (jids.contactJid.endsWith('@lid')) return null
  const to = jidToE164(jids.contactJid)
  if (!to) return null

  const inner = unwrapBaileysMessage(msg.message)
  if (!inner) return null

  let type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' = 'TEXT'
  let body = ''
  let mediaCaption: string | null = null
  if (typeof inner.conversation === 'string') {
    body = inner.conversation
  } else if (inner.extendedTextMessage?.text) {
    body = inner.extendedTextMessage.text
  } else if (inner.imageMessage) {
    type = 'IMAGE'
    mediaCaption = inner.imageMessage.caption || null
    body = mediaCaption || '[Image]'
  } else if (inner.videoMessage) {
    type = 'VIDEO'
    mediaCaption = inner.videoMessage.caption || null
    body = mediaCaption || '[Video]'
  } else if (inner.audioMessage) {
    type = 'AUDIO'
    body = '[Audio]'
  } else if (inner.documentMessage) {
    type = 'DOCUMENT'
    mediaCaption = inner.documentMessage.caption || null
    body = mediaCaption || inner.documentMessage.fileName || '[Document]'
  } else {
    return null
  }
  if (!body.trim()) return null

  return {
    orgId,
    to,
    waMessageId: msg.key.id || `qr_mob_${randomUUID()}`,
    body: body.trim(),
    mediaCaption,
    type,
    timestamp: Number(msg.messageTimestamp || Math.floor(Date.now() / 1000)),
  }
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

export function mapBaileysMessageToWebhook(orgId: string, msg: WAMessage, lidMap?: Map<string, string>): any | null {
  const jids = extractPreferredJid(msg, false, lidMap)
  if (!jids) return null

  const from = jidToE164(jids.contactJid)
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
  private readonly jidMaps = new Map<string, Map<string, string>>()
  private readonly lidMaps = new Map<string, Map<string, string>>()
  private readonly sentMessages = new Map<string, { message: proto.IMessage; expiresAt: number }>()
  private readonly retryCaches = new Map<string, CacheStore>()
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

    const waLogger = pino({ level: 'silent' }) as any
    let msgRetryCounterCache = this.retryCaches.get(orgId)
    if (!msgRetryCounterCache) {
      msgRetryCounterCache = new MemoryTtlCache(30 * 60_000)
      this.retryCaches.set(orgId, msgRetryCounterCache)
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger),
      },
      printQRInTerminal: false,
      logger: waLogger,
      browser: ['Ubuntu', 'Chrome', '22.04.4'],
      markOnlineOnConnect: false,
      syncFullHistory: false,
      msgRetryCounterCache,
      // Essential for Signal Protocol retry receipts — prevents "Waiting for this message" on recipient phones
      getMessage: async key => this.lookupSentMessage(key?.id || undefined),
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

        if (statusCode === DisconnectReason.restartRequired) {
          this.logger.log(`QR WhatsApp pairing handshake restart (515) for org ${orgId}, finalizing connection...`)
          session.status = 'CONNECTING'
          session.lastError = null
          session.updatedAt = new Date()
          this.emitState(session)
          setTimeout(() => {
            if (!session.manualClose) {
              this.connectSocket(orgId, session.displayName || undefined).catch(() => undefined)
            }
          }, 250)
          return
        }

        if (session.retries < 5) {
          session.retries += 1
          session.status = 'CONNECTING'
          session.lastError = `Reconnecting to WhatsApp (attempt ${session.retries}/5)...`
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

    const ingestContacts = (contacts?: Array<{ id?: string; lid?: string; phoneNumber?: string }>) => {
      for (const c of contacts || []) {
        const id = c?.id
        const lid = c?.lid
        const pn = (c as any)?.phoneNumber
        if (lid && id?.endsWith('@s.whatsapp.net')) this.rememberLidMapping(orgId, lid, id)
        else if (id?.endsWith('@lid') && pn) this.rememberLidMapping(orgId, id, pn.includes('@') ? pn : `${pn}@s.whatsapp.net`)
      }
    }
    sock.ev.on('contacts.upsert', contacts => ingestContacts(contacts as any))
    sock.ev.on('contacts.update', contacts => ingestContacts(contacts as any))
    sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
      if (lid && jid) this.rememberLidMapping(orgId, lid, jid)
    })
    sock.ev.on('messaging-history.set', ({ contacts }) => ingestContacts(contacts as any))

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return
      const lidMap = this.loadLidMap(orgId)
      for (const msg of messages || []) {
        try {
          const anyJids = extractPreferredJid(msg, true, lidMap)
          if (anyJids?.lidJid && anyJids?.phoneJid) {
            this.rememberLidMapping(orgId, anyJids.lidJid, anyJids.phoneJid)
          }
          if (msg?.key?.fromMe) {
            const msgId = msg.key.id
            // Skip echoes of messages that the CRM itself just sent
            if (msgId && this.sentMessages.has(msgId)) continue
            if (anyJids) {
              const digits = jidDigits(anyJids.contactJid)
              if (digits) this.rememberJid(orgId, digits, anyJids.replyJid)
            }
            const syncEvt = extractMobileOutboundSync(orgId, msg, lidMap)
            if (syncEvt) {
              const media = syncEvt.type !== 'TEXT' ? await this.downloadBaileysMedia(sock, msg, waLogger) : null
              this.events.emit('qr.whatsapp.outbound_sync', {
                ...syncEvt,
                ...(media ? { mediaBuffer: media.buffer, mediaMimeType: media.mimeType, mediaFileName: media.fileName } : {}),
              })
            }
            continue
          }
          if (type !== 'notify') continue
          const jids = extractPreferredJid(msg, false, lidMap)
          if (jids) {
            const digits = jidDigits(jids.contactJid)
            if (digits) this.rememberJid(orgId, digits, jids.replyJid)
          }
          const payload = mapBaileysMessageToWebhook(orgId, msg, lidMap)
          if (payload) {
            const mappedMsg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]
            const qrMediaId =
              mappedMsg?.image?.id || mappedMsg?.video?.id || mappedMsg?.audio?.id || mappedMsg?.document?.id
            if (qrMediaId && String(qrMediaId).startsWith('qr_in_')) {
              const media = await this.downloadBaileysMedia(sock, msg, waLogger)
              if (media) {
                this.cacheMediaWithId(String(qrMediaId), media.buffer, media.mimeType, media.fileName)
              }
            }
            this.events.emit('qr.whatsapp.inbound', payload)
          }
        } catch (err: any) {
          this.logger.warn(`Failed mapping QR message: ${err?.message}`)
        }
      }
    })

    // Delivery (double gray tick) & Read/Seen (blue double tick) receipts from WhatsApp Web
    sock.ev.on('messages.update', updates => {
      for (const item of updates || []) {
        const id = item?.key?.id
        const st = item?.update?.status
        if (!id || st == null) continue
        let mapped: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | null = null
        if (st === 3 || st === ('DELIVERY_ACK' as any)) mapped = 'DELIVERED'
        else if (st === 4 || st === 5 || st === ('READ' as any) || st === ('PLAYED' as any)) mapped = 'READ'
        else if (st === 2 || st === ('SERVER_ACK' as any)) mapped = 'SENT'
        else if (st === 0 || st === ('ERROR' as any)) mapped = 'FAILED'
        if (mapped) {
          this.events.emit('qr.whatsapp.status', { orgId, providerMessageId: id, status: mapped })
        }
      }
    })

    sock.ev.on('message-receipt.update', receipts => {
      for (const item of receipts || []) {
        const id = item?.key?.id
        const r = item?.receipt
        if (!id || !r) continue
        const mapped: 'DELIVERED' | 'READ' | null =
          r.readTimestamp || r.playedTimestamp ? 'READ' : r.receiptTimestamp ? 'DELIVERED' : null
        if (mapped) {
          this.events.emit('qr.whatsapp.status', { orgId, providerMessageId: id, status: mapped })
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
    const run = prev.catch(() => undefined).then(() => task())
    // Pace subsequent sends without delaying the caller's response for this message
    const cooldown = run
      .catch(() => undefined)
      .then(() => (this.sendDelayMs > 0 ? new Promise(r => setTimeout(r, this.sendDelayMs)) : undefined))
    this.sendQueues.set(orgId, cooldown)
    return run
  }

  private async requireConnectedSocket(orgId: string, waitMs = 8000): Promise<WASocket> {
    const deadline = Date.now() + waitMs
    while (true) {
      const session = this.sessions.get(orgId)
      if (session && session.status === 'CONNECTED' && session.sock) {
        return session.sock
      }
      if (!session || session.status !== 'CONNECTING' || Date.now() >= deadline) {
        throw new ServiceUnavailableException('WhatsApp QR session is not connected. Scan the QR code under Integrations.')
      }
      await new Promise(r => setTimeout(r, 250))
    }
  }

  private loadLidMap(orgId: string): Map<string, string> {
    let map = this.lidMaps.get(orgId)
    if (map) return map
    map = new Map<string, string>()
    try {
      const file = path.join(this.sessionDir(orgId), 'lid-map.json')
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
        for (const [k, v] of Object.entries(parsed || {})) {
          if (typeof v === 'string') map.set(k, v)
        }
      }
    } catch {}
    this.lidMaps.set(orgId, map)
    return map
  }

  private rememberLidMapping(orgId: string, lidJid: string, phoneJid: string) {
    const lidKey = jidDigits(lidJid)
    const pnDigits = jidDigits(phoneJid)
    if (!lidKey || !pnDigits) return
    const normalizedPhoneJid = `${pnDigits}@s.whatsapp.net`
    const map = this.loadLidMap(orgId)
    if (map.get(lidKey) === normalizedPhoneJid) return
    map.set(lidKey, normalizedPhoneJid)
    try {
      const dir = this.sessionDir(orgId)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'lid-map.json'), JSON.stringify(Object.fromEntries(map)))
    } catch {}
  }

  private loadJidMap(orgId: string): Map<string, string> {
    let map = this.jidMaps.get(orgId)
    if (map) return map
    map = new Map<string, string>()
    try {
      const file = path.join(this.sessionDir(orgId), 'jid-map.json')
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
        for (const [k, v] of Object.entries(parsed || {})) {
          if (typeof v === 'string') map.set(k, v)
        }
      }
    } catch {}
    this.jidMaps.set(orgId, map)
    return map
  }

  private rememberJid(orgId: string, digits: string, jid: string) {
    const map = this.loadJidMap(orgId)
    if (map.get(digits) === jid) return
    map.set(digits, jid)
    try {
      const dir = this.sessionDir(orgId)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'jid-map.json'), JSON.stringify(Object.fromEntries(map)))
    } catch {}
  }

  private async resolveTargetJid(orgId: string, sock: WASocket, to: string): Promise<string> {
    const raw = String(to || '').trim()
    if (raw.includes('@')) return raw
    const digits = raw.replace(/\D/g, '')
    if (digits.length < 7) throw new BadRequestException('Invalid WhatsApp phone number')
    const remembered = this.loadJidMap(orgId).get(digits)
    if (remembered) return remembered
    // WhatsApp @lid identifiers are typically 14-15+ digits and not valid E.164 numbers
    if (digits.length >= 14 && typeof (sock as any).onWhatsApp === 'function') {
      try {
        const res = await (sock as any).onWhatsApp(`${digits}@s.whatsapp.net`)
        if (!Array.isArray(res) || !res[0]?.exists) {
          const lidJid = `${digits}@lid`
          this.rememberJid(orgId, digits, lidJid)
          return lidJid
        }
      } catch {}
    }
    return `${digits}@s.whatsapp.net`
  }

  private cacheSentMessage(id?: string | null, message?: proto.IMessage | null) {
    if (!id || !message) return
    const now = Date.now()
    if (this.sentMessages.size > 2000) {
      for (const [k, v] of this.sentMessages) if (v.expiresAt <= now) this.sentMessages.delete(k)
    }
    this.sentMessages.set(id, { message, expiresAt: now + 24 * 60 * 60_000 })
  }

  private async lookupSentMessage(id?: string): Promise<proto.IMessage | undefined> {
    if (!id) return undefined
    const cached = this.sentMessages.get(id)
    if (cached && cached.expiresAt > Date.now()) return cached.message
    try {
      const dbMsg = await this.prisma.message.findFirst({
        where: { OR: [{ waMessageId: id }, { providerMessageId: id }] },
        select: { body: true, mediaCaption: true },
      })
      const text = dbMsg?.body || dbMsg?.mediaCaption
      if (text) return { conversation: text }
    } catch {}
    return undefined
  }

  async sendText(orgId: string, to: string, body: string): Promise<{ waMessageId: string; status: string }> {
    toWhatsAppJid(to)
    return this.enqueueSend(orgId, async () => {
      const sock = await this.requireConnectedSocket(orgId)
      const jid = await this.resolveTargetJid(orgId, sock, to)
      const sent = await sock.sendMessage(jid, { text: body })
      const waMessageId = sent?.key?.id || `qr_${randomUUID()}`
      this.cacheSentMessage(waMessageId, sent?.message || { conversation: body })
      return { waMessageId, status: 'sent' }
    })
  }

  cacheMedia(buffer: Buffer, mimeType: string, filename: string): string {
    const id = `qr_media_${randomUUID()}`
    this.cacheMediaWithId(id, buffer, mimeType, filename)
    return id
  }

  cacheMediaWithId(id: string, buffer: Buffer, mimeType: string, filename: string) {
    const now = Date.now()
    for (const [k, v] of this.mediaCache) if (v.expiresAt <= now) this.mediaCache.delete(k)
    this.mediaCache.set(id, { buffer, mimeType, filename, expiresAt: now + 24 * 60 * 60_000 })
  }

  getCachedMedia(id: string): { buffer: Buffer; mimeType: string; filename: string } | null {
    const entry = this.mediaCache.get(id)
    if (!entry || entry.expiresAt <= Date.now()) {
      this.mediaCache.delete(id)
      return null
    }
    return { buffer: entry.buffer, mimeType: entry.mimeType, filename: entry.filename }
  }

  private async downloadBaileysMedia(
    sock: WASocket,
    msg: WAMessage,
    waLogger: any,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null> {
    const inner = unwrapBaileysMessage(msg.message)
    if (!inner) return null
    let mimeType = 'application/octet-stream'
    let fileName = `media_${Date.now()}`
    if (inner.imageMessage) {
      mimeType = inner.imageMessage.mimetype || 'image/jpeg'
      fileName = `image_${Date.now()}.${mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'}`
    } else if (inner.videoMessage) {
      mimeType = inner.videoMessage.mimetype || 'video/mp4'
      fileName = `video_${Date.now()}.mp4`
    } else if (inner.audioMessage) {
      mimeType = inner.audioMessage.mimetype || 'audio/ogg'
      fileName = `audio_${Date.now()}.ogg`
    } else if (inner.documentMessage) {
      mimeType = inner.documentMessage.mimetype || 'application/octet-stream'
      fileName = inner.documentMessage.fileName || `document_${Date.now()}`
    } else {
      return null
    }
    try {
      const buf = (await downloadMediaMessage(
        msg,
        'buffer',
        {},
        { logger: waLogger, reuploadRequest: sock.updateMediaMessage },
      )) as Buffer
      if (!Buffer.isBuffer(buf) || !buf.length || buf.length > 25 * 1024 * 1024) return null
      return { buffer: buf, mimeType, fileName }
    } catch (err: any) {
      this.logger.warn(`Failed downloading Baileys media: ${err?.message || err}`)
      return null
    }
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
      const sock = await this.requireConnectedSocket(orgId)
      const jid = await this.resolveTargetJid(orgId, sock, opts.to)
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
      const waMessageId = sent?.key?.id || `qr_${randomUUID()}`
      this.cacheSentMessage(waMessageId, sent?.message || (opts.caption ? { conversation: opts.caption } : undefined))
      return { waMessageId, status: 'sent' }
    })
  }
}
