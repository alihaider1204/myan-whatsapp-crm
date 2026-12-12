import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { InjectQueue } from '@nestjs/bullmq'
import { Queue } from 'bullmq'
import * as csvtojson from 'csvtojson'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { normalizePhone } from '../../common/utils/phone.util'
import { optionalString, stringArray, optionalBoolean } from '../../common/utils/pick.util'
import { AutomationEngineService } from '../automation/automation-engine.service'

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024
const INLINE_IMPORT_LIMIT = 2000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type ImportRow = { phone: string; name?: string | null; email?: string | null; city?: string | null; country?: string | null; tags: string[] }

@Injectable()
export class ContactsService {
  constructor(
    private prisma: PrismaService,
    @InjectQueue('contacts-import') private importQueue: Queue,
    @Optional() private automation?: AutomationEngineService,
  ) {}

  private agentScopeWhere(scopedAgentId?: string): Prisma.ContactWhereInput | undefined {
    if (!scopedAgentId) return undefined
    return {
      OR: [
        { conversations: { some: { assigneeId: scopedAgentId } } },
        { leads: { some: { assigneeId: scopedAgentId } } },
      ],
    }
  }

  private buildWhere(orgId: string, query: any, scopedAgentId?: string): Prisma.ContactWhereInput {
    const where: Prisma.ContactWhereInput = { orgId }
    const and: Prisma.ContactWhereInput[] = []
    if (query.search) {
      const search = String(query.search).slice(0, 100)
      const digits = search.replace(/\D/g, '')
      and.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { company: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
        ],
      })
    }
    const agentScope = this.agentScopeWhere(scopedAgentId)
    if (agentScope) and.push(agentScope)
    if (and.length) where.AND = and
    if (query.tag) where.tags = { has: String(query.tag) }
    if (query.lifecycleStage) {
      const stage = String(query.lifecycleStage).toUpperCase()
      if (['NEW_LEAD', 'HOT_LEAD', 'PAYMENT', 'CUSTOMER'].includes(stage)) where.lifecycleStage = stage
    }
    if (query.subscribed === 'true' || query.subscribed === 'false') where.subscribed = query.subscribed === 'true'
    return where
  }

  async list(orgId: string, query: any, scopedAgentId?: string) {
    const { skip, take } = paginate(query)
    const where = this.buildWhere(orgId, query, scopedAgentId)
    const [data, total] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        include: { identities: { select: { channel: true, externalId: true, username: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.contact.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async tags(orgId: string, scopedAgentId?: string) {
    if (scopedAgentId) {
      const contacts = await this.prisma.contact.findMany({
        where: { orgId, AND: [this.agentScopeWhere(scopedAgentId)!] },
        select: { tags: true },
        take: 5000,
      })
      const counts = new Map<string, number>()
      for (const c of contacts) for (const t of c.tags) counts.set(t, (counts.get(t) || 0) + 1)
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 200)
        .map(([tag, count]) => ({ tag, count }))
    }
    const rows = await this.prisma.$queryRaw<Array<{ tag: string; count: bigint }>>`
      SELECT unnest("tags") AS tag, COUNT(*) AS count FROM "contacts" WHERE "orgId" = ${orgId} GROUP BY tag ORDER BY count DESC LIMIT 200`
    return rows.map(r => ({ tag: r.tag, count: Number(r.count) }))
  }

  async findOne(orgId: string, id: string, scopedAgentId?: string) {
    const agentScope = this.agentScopeWhere(scopedAgentId)
    const c = await this.prisma.contact.findFirst({
      where: { id, orgId, ...(agentScope ? { AND: [agentScope] } : {}) },
      include: {
        identities: { select: { channel: true, externalId: true, username: true, displayName: true } },
        conversations: {
          where: scopedAgentId ? { assigneeId: scopedAgentId } : undefined,
          orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
          take: 10,
        },
        leads: {
          where: scopedAgentId ? { assigneeId: scopedAgentId } : undefined,
          orderBy: { createdAt: 'desc' },
        },
      },
    })
    if (!c) throw new NotFoundException('Contact not found')
    return c
  }

  private parseInput(body: any, partial: boolean) {
    const data: Record<string, any> = {}
    if (body?.phone !== undefined || !partial) {
      if (body?.phone === null || body?.phone === '') {
        if (!partial) throw new BadRequestException('Phone number is required')
        data.phone = null
      } else {
        const phone = normalizePhone(body?.phone)
        if (!phone) throw new BadRequestException('Enter a valid phone number including the country code, e.g. +14155550123')
        data.phone = phone
      }
    }
    if (body?.name !== undefined) data.name = optionalString(body.name, 120)
    if (body?.company !== undefined) data.company = optionalString(body.company, 160)
    if (body?.lifecycleStage !== undefined) {
      const st = String(body.lifecycleStage).toUpperCase()
      if (['NEW_LEAD', 'HOT_LEAD', 'PAYMENT', 'CUSTOMER'].includes(st)) data.lifecycleStage = st
    }
    if (body?.email !== undefined) {
      const email = optionalString(body.email, 254)
      if (email && !EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address')
      data.email = email ? email.toLowerCase() : null
    }
    if (body?.city !== undefined) data.city = optionalString(body.city, 100)
    if (body?.country !== undefined) data.country = optionalString(body.country, 100)
    if (body?.trn !== undefined) data.trn = optionalString(body.trn, 80) ?? null
    if (body?.address !== undefined) data.address = optionalString(body.address, 500) ?? null
    if (body?.website !== undefined) {
      const rawWeb = optionalString(body.website, 300)
      data.website = rawWeb && /^https?:\/\//i.test(rawWeb) ? rawWeb : null
    }
    if (body?.industry !== undefined) data.industry = optionalString(body.industry, 80) ?? null
    if (body?.customerType !== undefined) {
      const ct = String(body.customerType).toUpperCase()
      if (['COMPANY', 'INDIVIDUAL'].includes(ct)) data.customerType = ct
    }
    if (body?.customerCategory !== undefined) {
      const cc = optionalString(body.customerCategory, 40)?.toUpperCase()
      data.customerCategory = cc && ['END_USER', 'DEALER', 'DISTRIBUTOR'].includes(cc) ? cc : null
    }
    if (body?.creditTerms !== undefined) data.creditTerms = optionalString(body.creditTerms, 60) ?? null
    if (body?.paymentTerms !== undefined) data.paymentTerms = optionalString(body.paymentTerms, 120) ?? null
    if (body?.notes !== undefined) data.notes = optionalString(body.notes, 5000)
    if (body?.tags !== undefined) data.tags = stringArray(body.tags)
    const subscribed = optionalBoolean(body?.subscribed)
    if (subscribed !== undefined) data.subscribed = subscribed
    return data
  }

  async create(orgId: string, body: any, scopedAgentId?: string) {
    const data = this.parseInput(body, false)
    const existing = await this.prisma.contact.findUnique({ where: { orgId_phone: { orgId, phone: data.phone } } })
    if (existing) throw new ConflictException('A contact with this phone number already exists')

    const contact = await this.prisma.$transaction(async tx => {
      const created = await tx.contact.create({ data: { ...data, orgId } as any })
      await this.linkWhatsAppIdentity(tx, orgId, created.id, created.phone, created.name)
      if (scopedAgentId) {
        await tx.lead.create({
          data: {
            orgId,
            contactId: created.id,
            assigneeId: scopedAgentId,
            title: created.name || created.phone || 'New Lead',
            status: 'NEW',
          },
        })
      }
      return created
    })
    this.fireTagEvents(orgId, contact.id, [], contact.tags)
    return contact
  }

  async update(orgId: string, id: string, body: any, scopedAgentId?: string) {
    const agentScope = this.agentScopeWhere(scopedAgentId)
    const before = await this.prisma.contact.findFirst({ where: { id, orgId, ...(agentScope ? { AND: [agentScope] } : {}) } })
    if (!before) throw new NotFoundException('Contact not found')
    const data = this.parseInput(body, true)
    if (data.phone && data.phone !== before.phone) {
      const clash = await this.prisma.contact.findUnique({ where: { orgId_phone: { orgId, phone: data.phone } } })
      if (clash) throw new ConflictException('Another contact already uses this phone number')
    }
    const contact = await this.prisma.$transaction(async tx => {
      const updated = await tx.contact.update({ where: { id }, data })
      if (data.phone !== undefined && data.phone !== before.phone) {
        await tx.contactIdentity.deleteMany({ where: { contactId: id, channel: 'WHATSAPP' } })
        await this.linkWhatsAppIdentity(tx, orgId, id, updated.phone, updated.name)
      }
      return updated
    })
    this.fireTagEvents(orgId, id, before.tags, contact.tags)
    return contact
  }

  async bulkTag(orgId: string, ids: string[], add: string[] = [], remove: string[] = [], scopedAgentId?: string) {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new BadRequestException('Choose valid contact IDs')
    const addTags = stringArray(add) || []
    const removeTags = stringArray(remove) || []
    const agentScope = this.agentScopeWhere(scopedAgentId)
    const contacts = await this.prisma.contact.findMany({
      where: { orgId, id: { in: (ids || []).slice(0, 5000) }, ...(agentScope ? { AND: [agentScope] } : {}) },
    })
    for (const c of contacts) {
      const tags = [...new Set([...c.tags.filter(t => !removeTags.includes(t)), ...addTags])]
      await this.prisma.contact.update({ where: { id: c.id }, data: { tags } })
      this.fireTagEvents(orgId, c.id, c.tags, tags)
    }
    return { message: `${contacts.length} contacts updated`, count: contacts.length }
  }

  private fireTagEvents(orgId: string, contactId: string, before: string[], after: string[]) {
    if (!this.automation) return
    for (const tag of after.filter(t => !before.includes(t))) {
      this.automation.evaluate({ type: 'TAG_ADDED', orgId, contactId, tag }).catch(() => undefined)
    }
  }

  private async linkWhatsAppIdentity(tx: Prisma.TransactionClient, orgId: string, contactId: string, phone: string | null, name: string | null) {
    if (!phone) return
    const identity = await tx.contactIdentity.findUnique({
      where: { orgId_channel_externalId: { orgId, channel: 'WHATSAPP', externalId: phone } },
    })
    if (identity && identity.contactId !== contactId) {
      throw new ConflictException('This phone number is already linked to another contact')
    }
    if (!identity) {
      await tx.contactIdentity.create({ data: { orgId, contactId, channel: 'WHATSAPP', externalId: phone, displayName: name } })
    }
  }

  async delete(orgId: string, id: string) {
    const result = await this.prisma.contact.deleteMany({ where: { id, orgId } })
    if (!result.count) throw new NotFoundException('Contact not found')
    return { message: 'Contact deleted' }
  }

  async bulkDelete(orgId: string, ids: string[]) {
    if (!Array.isArray(ids) || !ids.length) throw new BadRequestException('No contacts selected')
    const result = await this.prisma.contact.deleteMany({ where: { id: { in: ids.slice(0, 5000) }, orgId } })
    return { message: `${result.count} contact${result.count === 1 ? '' : 's'} deleted`, count: result.count }
  }

  // ─────────────────────────────────────────────
  // CSV import / export
  // ─────────────────────────────────────────────

  async importCsv(orgId: string, file: Express.Multer.File | undefined, opts: { tags?: string[]; updateExisting?: boolean } = {}) {
    if (!file?.buffer?.length) throw new BadRequestException('Please choose a CSV file to import')
    if (file.size > MAX_IMPORT_BYTES) throw new BadRequestException('CSV file is too large (max 10 MB)')
    const name = (file.originalname || '').toLowerCase()
    if (!name.endsWith('.csv') && !/csv|text\/plain|excel/.test(file.mimetype || '')) {
      throw new BadRequestException('Only .csv files are supported')
    }

    let raw: any[]
    try {
      raw = await csvtojson({ trim: true, ignoreEmpty: true }).fromString(file.buffer.toString('utf-8').replace(/^﻿/, ''))
    } catch {
      throw new BadRequestException('Could not read this CSV file. Check that it is comma-separated with a header row.')
    }
    if (!raw.length) throw new BadRequestException('The CSV file has no rows')
    if (raw.length > 100_000) throw new BadRequestException('Import at most 100,000 contacts per file')

    const extraTags = stringArray(opts.tags) || []
    const rows: ImportRow[] = []
    let invalid = 0
    const seen = new Set<string>()
    for (const r of raw) {
      const get = (...keys: string[]) => {
        for (const k of Object.keys(r)) if (keys.includes(k.toLowerCase().replace(/[\s_-]/g, ''))) return r[k]
        return undefined
      }
      const phone = normalizePhone(get('phone', 'phonenumber', 'mobile', 'whatsapp', 'number', 'cell'))
      if (!phone || seen.has(phone)) {
        invalid++
        continue
      }
      seen.add(phone)
      const email = optionalString(get('email', 'emailaddress'), 254)
      rows.push({
        phone,
        name: optionalString(get('name', 'fullname', 'firstname') ?? null, 120) ?? null,
        email: email && EMAIL_RE.test(email) ? email.toLowerCase() : null,
        city: optionalString(get('city') ?? null, 100) ?? null,
        country: optionalString(get('country') ?? null, 100) ?? null,
        tags: [...new Set([...(stringArray(get('tags', 'tag', 'labels')) || []), ...extraTags])],
      })
    }

    if (rows.length > INLINE_IMPORT_LIMIT) {
      const job = await this.importQueue.add(
        'import-csv',
        { orgId, rows, updateExisting: !!opts.updateExisting, invalid },
        { attempts: 2, removeOnComplete: 100, removeOnFail: 100 },
      )
      return {
        message: `Importing ${rows.length.toLocaleString()} contacts in the background. They will appear shortly.`,
        jobId: job.id,
        queued: true,
        invalid,
      }
    }
    const result = await this.importRows(orgId, rows, !!opts.updateExisting)
    return {
      ...result,
      invalid,
      message: `Import complete: ${result.created} created, ${result.updated} updated, ${result.skipped + invalid} skipped`,
    }
  }

  /** Shared by inline imports and the background import worker. */
  async importRows(orgId: string, rows: ImportRow[], updateExisting: boolean) {
    let created = 0
    let updated = 0
    let skipped = 0
    for (const row of rows) {
      try {
        const existing = await this.prisma.contact.findUnique({ where: { orgId_phone: { orgId, phone: row.phone } } })
        if (existing) {
          if (!updateExisting) {
            if (row.tags.length) {
              await this.prisma.contact.update({ where: { id: existing.id }, data: { tags: [...new Set([...existing.tags, ...row.tags])] } })
              updated++
            } else skipped++
            continue
          }
          await this.prisma.contact.update({
            where: { id: existing.id },
            data: {
              name: row.name ?? existing.name,
              email: row.email ?? existing.email,
              city: row.city ?? existing.city,
              country: row.country ?? existing.country,
              tags: [...new Set([...existing.tags, ...row.tags])],
            },
          })
          updated++
          continue
        }
        await this.prisma.$transaction(async tx => {
          const contact = await tx.contact.create({ data: { orgId, ...row } })
          await this.linkWhatsAppIdentity(tx, orgId, contact.id, row.phone, row.name ?? null)
        })
        created++
      } catch {
        skipped++
      }
    }
    return { created, updated, skipped }
  }

  async exportCsv(orgId: string, query: any): Promise<string> {
    const where = this.buildWhere(orgId, query)
    const headers = ['name', 'phone', 'email', 'city', 'country', 'tags', 'subscribed', 'createdAt']
    const lines = [headers.join(',')]
    const pageSize = 2000
    for (let cursor: string | undefined; ; ) {
      const batch = await this.prisma.contact.findMany({
        where,
        orderBy: { id: 'asc' },
        take: pageSize,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      })
      for (const c of batch) {
        lines.push(
          [
            c.name,
            c.phone ? `+${c.phone}` : '',
            c.email,
            c.city,
            c.country,
            c.tags.join(';'),
            c.subscribed ? 'yes' : 'no',
            c.createdAt.toISOString(),
          ].map(v => this.csvCell(v)).join(','),
        )
      }
      if (batch.length < pageSize) break
      cursor = batch[batch.length - 1].id
    }
    return '﻿' + lines.join('\r\n')
  }

  /** Quotes a CSV cell and neutralises spreadsheet formula injection. */
  private csvCell(value: unknown) {
    let s = value === null || value === undefined ? '' : String(value)
    if (/^[=@\-]/.test(s) || /^\+(?!\d+$)/.test(s) || /^[\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
}
