import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { ConfigService } from '@nestjs/config'
import axios from 'axios'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { AssignmentService } from '../assignment/assignment.service'
import { MessagesService } from '../messages/messages.service'
import { normalizePhone } from '../../common/utils/phone.util'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import { CreateLeadSheetDto, UpdateLeadSheetDto, IngestLeadRowDto } from './dto/lead-sheet.dto'

const DEFAULT_GREETING =
  'Hello {{name}}, thank you for your inquiry about {{interest}}! Our sales specialist from {{company}} is reviewing your request and will assist you shortly.'

export function resolveGoogleSheetCsvUrl(rawUrl: string, allowLocal = false): string {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) throw new BadRequestException('Sheet URL is required')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new BadRequestException('Enter a valid Google Sheets or CSV URL')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new BadRequestException('Sheet URL must use http or https')
  }
  const host = parsed.hostname.toLowerCase()
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  const isBlockedPrivate =
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  if (isBlockedPrivate || (isLoopback && !allowLocal)) {
    throw new BadRequestException('Private or local Sheet URLs are not allowed')
  }

  // Convert standard Google Sheets /edit URL to direct CSV export
  if (host === 'docs.google.com' && parsed.pathname.includes('/spreadsheets/d/')) {
    if (parsed.pathname.endsWith('/pub') && parsed.searchParams.get('output') === 'csv') {
      return parsed.toString()
    }
    const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
    if (match?.[1]) {
      const gidMatch = (parsed.hash || parsed.search).match(/gid=(\d+)/)
      const gid = gidMatch?.[1] || '0'
      return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`
    }
  }
  return parsed.toString()
}

export function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const clean = String(csvText || '').replace(/^\uFEFF/, '')
  if (!clean.trim()) return []

  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++
      row.push(field.trim())
      if (row.some(c => c !== '')) rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field.trim())
      if (row.some(c => c !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field.trim())
  if (row.some(c => c !== '')) rows.push(row)
  if (rows.length < 2) return []

  const headers = rows[0].map((h, idx) => h || `col_${idx}`)
  return rows.slice(1).map(cols => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? ''
    })
    return obj
  })
}

export function extractLeadFields(
  row: Record<string, string>,
  mapping?: Record<string, string> | null,
): { name: string | null; phone: string | null; email: string | null; interest: string | null } {
  const lower = new Map<string, string>()
  for (const [k, v] of Object.entries(row || {})) {
    lower.set(k.trim().toLowerCase(), String(v ?? '').trim())
  }
  const pick = (mappedKey: string | undefined, fallbacks: string[]): string | null => {
    if (mappedKey) {
      const exact = row[mappedKey] ?? lower.get(mappedKey.trim().toLowerCase())
      if (exact && String(exact).trim()) return String(exact).trim()
    }
    for (const fb of fallbacks) {
      const v = lower.get(fb)
      if (v) return v
    }
    return null
  }

  return {
    name: pick(mapping?.name, ['full_name', 'full name', 'name', 'customer_name', 'customer name', 'lead_name']),
    phone: pick(mapping?.phone, ['phone_number', 'phone number', 'phone', 'whatsapp', 'whatsapp_number', 'mobile', 'tel']),
    email: pick(mapping?.email, ['email', 'email_address', 'email address', 'e-mail']),
    interest: pick(mapping?.interest, ['interested_in', 'interested in', 'interest', 'product', 'machine', 'equipment', 'service', 'notes']),
  }
}

export function renderGreeting(
  template: string,
  vars: { name?: string | null; interest?: string | null; company?: string | null },
): string {
  const base = (template || DEFAULT_GREETING).trim()
  return base
    .replace(/\{\{\s*name\s*\}\}/gi, vars.name?.trim() || 'there')
    .replace(/\{\{\s*interest\s*\}\}/gi, vars.interest?.trim() || 'our machinery & services')
    .replace(/\{\{\s*company\s*\}\}/gi, vars.company?.trim() || 'our team')
}

export function computeRowHash(sourceId: string, fields: { phone: string; email?: string | null; interest?: string | null; externalId?: string | null }): string {
  const basis = fields.externalId
    ? `${sourceId}|ext|${fields.externalId}`
    : `${sourceId}|${fields.phone}|${(fields.email || '').toLowerCase()}|${(fields.interest || '').toLowerCase()}`
  return createHash('sha256').update(basis).digest('hex')
}

@Injectable()
export class LeadSheetsService {
  private readonly logger = new Logger(LeadSheetsService.name)
  private readonly allowLocalUrls: boolean
  private readonly syncingSources = new Set<string>()

  constructor(
    private prisma: PrismaService,
    private assignment: AssignmentService,
    private messages: MessagesService,
    private config: ConfigService,
  ) {
    this.allowLocalUrls =
      this.config.get('NODE_ENV') !== 'production' && this.config.get('ALLOW_LOCAL_SHEET_URL') === 'true'
  }

  async listSources(orgId: string) {
    return this.prisma.leadSheetSource.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
    })
  }

  async createSource(orgId: string, dto: CreateLeadSheetDto) {
    resolveGoogleSheetCsvUrl(dto.sheetUrl, this.allowLocalUrls)
    return this.prisma.leadSheetSource.create({
      data: {
        orgId,
        name: dto.name.trim(),
        sheetUrl: dto.sheetUrl.trim(),
        columnMapping: dto.columnMapping || {},
        greetingTemplate: dto.greetingTemplate?.trim() || DEFAULT_GREETING,
        webhookSecret: dto.webhookSecret?.trim() || randomBytes(16).toString('hex'),
        autoStartWhatsapp: dto.autoStartWhatsapp ?? true,
        autoAssign: dto.autoAssign ?? true,
        isActive: dto.isActive ?? true,
      },
    })
  }

  async updateSource(orgId: string, id: string, dto: UpdateLeadSheetDto) {
    const existing = await this.prisma.leadSheetSource.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Google Sheet source not found')
    if (dto.sheetUrl !== undefined) resolveGoogleSheetCsvUrl(dto.sheetUrl, this.allowLocalUrls)
    return this.prisma.leadSheetSource.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.sheetUrl !== undefined ? { sheetUrl: dto.sheetUrl.trim() } : {}),
        ...(dto.columnMapping !== undefined ? { columnMapping: dto.columnMapping } : {}),
        ...(dto.greetingTemplate !== undefined ? { greetingTemplate: dto.greetingTemplate.trim() || DEFAULT_GREETING } : {}),
        ...(dto.webhookSecret !== undefined ? { webhookSecret: dto.webhookSecret.trim() } : {}),
        ...(dto.autoStartWhatsapp !== undefined ? { autoStartWhatsapp: dto.autoStartWhatsapp } : {}),
        ...(dto.autoAssign !== undefined ? { autoAssign: dto.autoAssign } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    })
  }

  async deleteSource(orgId: string, id: string) {
    const res = await this.prisma.leadSheetSource.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Google Sheet source not found')
    return { message: 'Sheet source deleted' }
  }

  async listRows(orgId: string, sourceId?: string, limit = 50, scopedAgentId?: string) {
    const take = Math.min(Math.max(Number(limit) || 50, 1), 100)
    return this.prisma.leadSheetRow.findMany({
      where: {
        orgId,
        ...(sourceId ? { sourceId } : {}),
        ...(scopedAgentId ? { assignedUserId: scopedAgentId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
    })
  }

  @Cron('*/2 * * * *')
  async pollActiveSheets() {
    if (this.config.get('NODE_ENV') === 'test' || this.config.get('DISABLE_SHEET_CRON') === 'true') return
    await withAdvisoryLock(this.prisma, 'lead-sheets-poll', async () => {
      const sources = await this.prisma.leadSheetSource.findMany({
        where: { isActive: true },
        select: { id: true, orgId: true },
      })
      for (const s of sources) {
        await this.syncSource(s.orgId, s.id).catch(err =>
          this.logger.warn(`Sheet sync failed for ${s.id}: ${err?.message}`),
        )
      }
    })
  }

  async syncSource(orgId: string, sourceId: string) {
    if (this.syncingSources.has(sourceId)) {
      return { sourceId, imported: 0, skipped: 0, alreadySyncing: true }
    }
    this.syncingSources.add(sourceId)
    try {
      return await this.runSyncSource(orgId, sourceId)
    } finally {
      this.syncingSources.delete(sourceId)
    }
  }

  private async runSyncSource(orgId: string, sourceId: string) {
    const source = await this.prisma.leadSheetSource.findFirst({
      where: { id: sourceId, orgId },
      include: { org: { select: { name: true } } },
    })
    if (!source) throw new NotFoundException('Google Sheet source not found')

    const csvUrl = resolveGoogleSheetCsvUrl(source.sheetUrl, this.allowLocalUrls)
    let csvText = ''
    try {
      const res = await axios.get<string>(csvUrl, { responseType: 'text', timeout: 15_000 })
      csvText = typeof res.data === 'string' ? res.data : String(res.data || '')
    } catch (err: any) {
      const msg = `Could not fetch Google Sheet CSV: ${err?.message || 'Request failed'}`
      await this.prisma.leadSheetSource.update({
        where: { id: source.id },
        data: { lastSyncedAt: new Date(), lastSyncError: msg.slice(0, 500) },
      })
      throw new BadRequestException(msg)
    }

    const parsedRows = parseCsvRows(csvText)
    const mapping = (source.columnMapping || {}) as Record<string, string>
    let imported = 0
    let skipped = 0

    for (let i = 0; i < parsedRows.length; i++) {
      const raw = parsedRows[i]
      const fields = extractLeadFields(raw, mapping)
      const outcome = await this.processLeadRow(source, source.org?.name || 'our team', fields, raw, i + 2)
      if (outcome.created) imported++
      else skipped++
    }

    const updated = await this.prisma.leadSheetSource.update({
      where: { id: source.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncError: null,
        totalImported: { increment: imported },
      },
    })

    return {
      sourceId: source.id,
      scanned: parsedRows.length,
      imported,
      skipped,
      totalImported: updated.totalImported,
    }
  }

  async ingestDirectRow(orgId: string, sourceId: string, dto: IngestLeadRowDto) {
    const source = await this.prisma.leadSheetSource.findFirst({
      where: { id: sourceId, orgId },
      include: { org: { select: { name: true } } },
    })
    if (!source) throw new NotFoundException('Google Sheet source not found')
    const outcome = await this.processLeadRow(
      source,
      source.org?.name || 'our team',
      {
        name: dto.name?.trim() || null,
        phone: dto.phone,
        email: dto.email?.trim() || null,
        interest: dto.interest?.trim() || null,
      },
      dto,
      undefined,
      dto.externalId,
    )
    if (outcome.created) {
      await this.prisma.leadSheetSource.update({
        where: { id: source.id },
        data: { lastSyncedAt: new Date(), lastSyncError: null, totalImported: { increment: 1 } },
      })
    }
    return outcome
  }

  async ingestWebhookRow(sourceId: string, providedSecret: string | undefined, body: IngestLeadRowDto) {
    const source = await this.prisma.leadSheetSource.findUnique({
      where: { id: sourceId },
      include: { org: { select: { name: true } } },
    })
    if (!source || !source.isActive) throw new NotFoundException('Google Sheet source not found')
    if (source.webhookSecret) {
      const a = Buffer.from(String(providedSecret || ''))
      const b = Buffer.from(source.webhookSecret)
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new UnauthorizedException('Invalid sheet webhook secret')
      }
    }
    return this.ingestDirectRow(source.orgId, source.id, body)
  }

  async processLeadRow(
    source: { id: string; orgId: string; name: string; greetingTemplate: string; autoStartWhatsapp: boolean; autoAssign: boolean },
    orgName: string,
    fields: { name: string | null; phone: string | null; email: string | null; interest: string | null },
    rawPayload: any,
    externalRowIndex?: number,
    externalId?: string,
  ) {
    const normalizedPhone = normalizePhone(fields.phone || '')
    if (!normalizedPhone || normalizedPhone.length < 7) {
      return { created: false, reason: 'invalid_phone' }
    }

    const rowHash = computeRowHash(source.id, {
      phone: normalizedPhone,
      email: fields.email,
      interest: fields.interest,
      externalId,
    })

    const existing = await this.prisma.leadSheetRow.findUnique({
      where: { sourceId_rowHash: { sourceId: source.id, rowHash } },
      select: { id: true },
    })
    if (existing) {
      return { created: false, reason: 'duplicate' }
    }

    // 1. Find or create Contact
    let contact = await this.prisma.contact.findUnique({
      where: { orgId_phone: { orgId: source.orgId, phone: normalizedPhone } },
    })
    if (!contact) {
      contact = await this.prisma.contact.create({
        data: {
          orgId: source.orgId,
          phone: normalizedPhone,
          name: fields.name || null,
          email: fields.email || null,
          tags: ['ig-lead-ad'],
          subscribed: true,
        },
      })
    } else {
      const nextTags = Array.from(new Set([...(contact.tags || []), 'ig-lead-ad']))
      const patch: Record<string, any> = {}
      if (!contact.name && fields.name) patch.name = fields.name
      if (!contact.email && fields.email) patch.email = fields.email
      if (nextTags.length !== (contact.tags || []).length) patch.tags = nextTags
      if (Object.keys(patch).length) {
        contact = await this.prisma.contact.update({ where: { id: contact.id }, data: patch })
      }
    }

    // 2. Find or create WhatsApp conversation + auto-assign alternately + arm 15-min SLA
    const { conv } = await this.messages.findOrCreateConversation(source.orgId, {
      channel: 'whatsapp',
      externalId: normalizedPhone,
      inbound: false,
      displayName: fields.name || undefined,
    })

    let assignedUserId = conv.assigneeId || null
    if (source.autoAssign && !assignedUserId) {
      assignedUserId = await this.assignment.autoAssign(source.orgId, conv.id)
      await this.assignment.armSla(source.orgId, conv.id)
    }

    // 3. Create CRM Lead assigned to the same salesman
    const leadTitle = `${fields.interest || 'Instagram Ad Inquiry'} — ${fields.name || normalizedPhone}`.slice(0, 200)
    const leadNotes = [
      `Source: ${source.name}`,
      fields.interest ? `Interest: ${fields.interest}` : null,
      fields.email ? `Email: ${fields.email}` : null,
    ].filter(Boolean).join(' | ')

    const lead = await this.prisma.lead.create({
      data: {
        orgId: source.orgId,
        contactId: contact.id,
        assigneeId: assignedUserId,
        title: leadTitle,
        status: 'NEW',
        notes: leadNotes,
      },
    })

    // 4. Auto-start WhatsApp conversation (automated greeting — does NOT clear 15-min SLA!)
    let whatsappSent = false
    let whatsappError: string | null = null
    if (source.autoStartWhatsapp && contact.subscribed) {
      const greeting = renderGreeting(source.greetingTemplate, {
        name: fields.name,
        interest: fields.interest,
        company: orgName,
      })
      try {
        await this.messages.sendText(source.orgId, conv.id, greeting, null, {
          skipWindowCheck: true,
          systemAutomated: true,
        })
        whatsappSent = true
      } catch (err: any) {
        whatsappError = String(err?.message || 'WhatsApp send failed').slice(0, 400)
      }
    }

    const rowRecord = await this.prisma.leadSheetRow.create({
      data: {
        sourceId: source.id,
        orgId: source.orgId,
        rowHash,
        externalRowIndex,
        name: fields.name,
        phone: normalizedPhone,
        email: fields.email,
        interest: fields.interest,
        rawPayload: rawPayload || {},
        contactId: contact.id,
        leadId: lead.id,
        conversationId: conv.id,
        assignedUserId,
        whatsappSent,
        whatsappError,
      },
    })

    return { created: true, row: rowRecord }
  }
}
