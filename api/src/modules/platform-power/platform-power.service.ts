import { Injectable, BadRequestException, NotFoundException, ForbiddenException, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import * as ExcelJS from 'exceljs'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { EmailService } from '../email/email.service'
import {
  COMMENT_ENTITY_TYPES,
  CUSTOM_FIELD_ENTITIES,
  CUSTOM_FIELD_TYPES,
  MACHINERY_CUSTOM_FIELD_PRESETS,
  SAVED_VIEW_ENTITIES,
  buildCeoWeeklyDigestMessage,
  normalizeCustomFieldKey,
  parseMentions,
  sanitizeBulkIds,
  validateCustomFieldValue,
} from './platform-power.util'

const USER_SELECT = { select: { id: true, firstName: true, lastName: true, email: true } }

@Injectable()
export class PlatformPowerService {
  private readonly logger = new Logger(PlatformPowerService.name)

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private email: EmailService,
  ) {}

  // ── 1. Scheduled CEO Weekly Digest (Monday 8:00 AM UAE = 04:00 UTC) ───────

  @Cron('0 4 * * 1')
  async scheduledCeoWeeklyDigest() {
    try {
      const owners = await this.prisma.membership.findMany({
        where: { role: 'OWNER', status: 'ACTIVE' },
        include: { user: USER_SELECT, org: { select: { id: true, name: true, currency: true } } },
      })
      const byOwner = new Map<string, { user: any; orgIds: string[] }>()
      for (const m of owners) {
        const cur = byOwner.get(m.userId) || { user: m.user, orgIds: [] }
        cur.orgIds.push(m.orgId)
        byOwner.set(m.userId, cur)
      }

      let sent = 0
      for (const [ownerId, entry] of byOwner.entries()) {
        const digest = await this.computeDigestForOrgs(entry.orgIds)
        const { whatsappText, html } = buildCeoWeeklyDigestMessage(digest)
        await this.notifications
          .create(entry.orgIds[0], ownerId, 'SYSTEM', `CEO Weekly Digest (${digest.periodLabel})`, whatsappText.slice(0, 480))
          .catch(() => undefined)
        if (entry.user?.email && this.email.isConfigured) {
          await this.email
            .sendEmail({
              to: entry.user.email,
              subject: `CEO Weekly Executive Digest — ${digest.periodLabel}`,
              text: whatsappText,
              html,
            })
            .catch(() => undefined)
        }
        sent++
      }
      if (sent > 0) this.logger.log(`CEO Weekly Digest dispatched to ${sent} CEO owner(s)`)
    } catch (err) {
      this.logger.error(`CEO Weekly Digest failed: ${(err as Error)?.message}`)
    }
  }

  private async resolveDigestOrgIds(orgId: string, user: any, scope?: string): Promise<string[]> {
    if (scope === 'all' && user?.role === 'OWNER') {
      const owned = await this.prisma.membership.findMany({
        where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
        select: { orgId: true },
      })
      return owned.length ? owned.map(o => o.orgId) : [orgId]
    }
    return [orgId]
  }

  async computeDigestForOrgs(orgIds: string[]) {
    const now = new Date()
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000)
    const in30Days = new Date(now.getTime() + 30 * 86_400_000)
    const in30Str = in30Days.toISOString().slice(0, 10)
    const in7Days = new Date(now.getTime() + 7 * 86_400_000)

    // Single batched Promise.all — ZERO N+1 queries
    const [orgs, acceptedQuotes, overdueInvoices, pendingApprovals, expiringDocs, expiringAmcs, stocks, maturingPdcs] =
      await Promise.all([
        this.prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, currency: true } }),
        this.prisma.quotation.findMany({
          where: { orgId: { in: orgIds }, status: 'ACCEPTED', updatedAt: { gte: sevenDaysAgo } },
          select: { total: true, currency: true },
        }),
        this.prisma.commercialInvoice.findMany({
          where: {
            orgId: { in: orgIds },
            status: { in: ['UNPAID', 'PARTIAL'] },
            balanceDue: { gt: 0 },
            dueDate: { lt: now },
          },
          select: { balanceDue: true },
        }),
        this.prisma.quotation.count({
          where: { orgId: { in: orgIds }, status: 'PENDING_APPROVAL' },
        }),
        this.prisma.employeeDocument.count({
          where: { orgId: { in: orgIds }, expiryDate: { lte: in30Str } },
        }),
        this.prisma.amcContract.count({
          where: { orgId: { in: orgIds }, status: 'ACTIVE', endDate: { lte: in30Days } },
        }),
        this.prisma.warehouseStock.findMany({
          where: { orgId: { in: orgIds }, reorderPoint: { gt: 0 } },
          select: { quantity: true, reservedQuantity: true, reorderPoint: true },
        }),
        this.prisma.postDatedCheque.findMany({
          where: { orgId: { in: orgIds }, status: 'HOLDING', maturityDate: { lte: in7Days } },
          select: { amount: true },
        }),
      ])

    const lowStockItemsCount = stocks.filter(s => s.quantity - s.reservedQuantity <= s.reorderPoint).length
    const acceptedSalesTotal = Number(acceptedQuotes.reduce((s, q) => s + Number(q.total || 0), 0).toFixed(2))
    const overdueInvoicesTotal = Number(overdueInvoices.reduce((s, i) => s + Number(i.balanceDue || 0), 0).toFixed(2))
    const maturingPdcsTotal = Number(maturingPdcs.reduce((s, p) => s + Number(p.amount || 0), 0).toFixed(2))

    return {
      generatedAt: now.toISOString(),
      periodLabel: `${sevenDaysAgo.toISOString().slice(0, 10)} – ${now.toISOString().slice(0, 10)}`,
      scheduleNote: 'Automated every Monday at 08:00 AM UAE (04:00 UTC)',
      companyNames: orgs.map(o => o.name),
      currency: orgs[0]?.currency || 'AED',
      acceptedSalesCount: acceptedQuotes.length,
      acceptedSalesTotal,
      overdueInvoicesCount: overdueInvoices.length,
      overdueInvoicesTotal,
      pendingApprovalsCount: pendingApprovals,
      expiringDocumentsCount: expiringDocs,
      expiringAmcsCount: expiringAmcs,
      lowStockItemsCount,
      maturingPdcsCount: maturingPdcs.length,
      maturingPdcsTotal,
    }
  }

  async getCeoWeeklyDigest(orgId: string, user: any, scope?: string) {
    const orgIds = await this.resolveDigestOrgIds(orgId, user, scope)
    const digest = await this.computeDigestForOrgs(orgIds)
    const { whatsappText } = buildCeoWeeklyDigestMessage(digest)
    return { ...digest, previewText: whatsappText }
  }

  async sendCeoWeeklyDigest(orgId: string, user: any, body: { channel?: string; scope?: string; email?: string; phone?: string }) {
    const orgIds = await this.resolveDigestOrgIds(orgId, user, body?.scope)
    const digest = await this.computeDigestForOrgs(orgIds)
    const { whatsappText, html } = buildCeoWeeklyDigestMessage(digest)

    if (body?.channel === 'whatsapp') {
      const digits = String(body?.phone || '').replace(/[^0-9]/g, '')
      return {
        channel: 'whatsapp',
        whatsappUrl: digits
          ? `https://wa.me/${digits}?text=${encodeURIComponent(whatsappText)}`
          : `https://wa.me/?text=${encodeURIComponent(whatsappText)}`,
        message: 'WhatsApp CEO Weekly Digest prepared',
      }
    }

    const toEmail = String(body?.email || user?.email || '').trim()
    if (!toEmail || !toEmail.includes('@')) throw new BadRequestException('A valid recipient email address is required')
    await this.email.sendEmail({
      to: toEmail,
      subject: `CEO Weekly Executive Digest — ${digest.periodLabel}`,
      text: whatsappText,
      html,
    })
    return { channel: 'email', email: toEmail, message: `Weekly digest sent to ${toEmail}` }
  }

  // ── 2. Internal @mentions & Unified Activity Timeline ─────────────────────

  async listComments(orgId: string, query?: { entityType?: string; entityId?: string; limit?: string }) {
    const where: any = { orgId }
    if (query?.entityType && COMMENT_ENTITY_TYPES.includes(query.entityType.toUpperCase() as any)) {
      where.entityType = query.entityType.toUpperCase()
    }
    if (query?.entityId && query.entityId.trim()) {
      where.entityId = query.entityId.trim()
    }
    const take = Math.max(1, Math.min(200, Number(query?.limit) || 60))

    const data = await this.prisma.recordComment.findMany({
      where,
      include: { author: USER_SELECT },
      orderBy: { createdAt: 'desc' },
      take,
    })
    return { data }
  }

  async createComment(orgId: string, author: any, body: { entityType: string; entityId: string; body: string }) {
    const entityType = String(body?.entityType || '').toUpperCase()
    if (!COMMENT_ENTITY_TYPES.includes(entityType as any)) {
      throw new BadRequestException('Invalid entityType for comment')
    }
    const entityId = String(body?.entityId || '').trim().slice(0, 80)
    if (!entityId) throw new BadRequestException('entityId is required')
    const text = String(body?.body || '').trim().slice(0, 2000)
    if (!text) throw new BadRequestException('Comment text cannot be empty')

    const members = await this.prisma.membership.findMany({
      where: { orgId, status: 'ACTIVE' },
      include: { user: USER_SELECT },
    })
    const candidates = members.map(m => ({
      userId: m.userId,
      role: m.role,
      firstName: m.user.firstName,
      lastName: m.user.lastName,
      email: m.user.email,
    }))
    const parsed = parseMentions(text, candidates, author.id)

    const comment = await this.prisma.recordComment.create({
      data: {
        orgId,
        entityType,
        entityId,
        authorId: author.id,
        body: text,
        mentionedUserIds: parsed.mentionedUserIds,
      },
      include: { author: USER_SELECT },
    })

    const authorName = `${comment.author.firstName || ''} ${comment.author.lastName || ''}`.trim() || comment.author.email
    await Promise.all(
      parsed.mentionedUserIds.map(targetUid =>
        this.notifications
          .create(
            orgId,
            targetUid,
            'SYSTEM',
            `${authorName} mentioned you on ${entityType.replace(/_/g, ' ')}`,
            text.slice(0, 240),
            { entityType, entityId, commentId: comment.id },
          )
          .catch(() => undefined),
      ),
    )

    return { ...comment, matchedLabels: parsed.matchedLabels }
  }

  async deleteComment(orgId: string, id: string, actor: any) {
    const c = await this.prisma.recordComment.findFirst({ where: { id, orgId } })
    if (!c) throw new NotFoundException('Comment not found')
    const isAdmin = ['OWNER', 'ADMIN'].includes(actor?.role)
    if (!isAdmin && c.authorId !== actor.id) {
      throw new ForbiddenException('You can only delete your own comments')
    }
    await this.prisma.recordComment.delete({ where: { id: c.id } })
    return { deleted: true }
  }

  // ── 3. Saved Filter Views, Bulk Actions & Filtered Excel Export ───────────

  async listSavedViews(orgId: string, userId: string, entityType?: string) {
    const where: any = {
      orgId,
      OR: [{ userId }, { isShared: true }],
    }
    if (entityType && SAVED_VIEW_ENTITIES.includes(entityType.toUpperCase() as any)) {
      where.entityType = entityType.toUpperCase()
    }
    const data = await this.prisma.savedFilterView.findMany({
      where,
      include: { user: USER_SELECT },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      take: 100,
    })
    return { data }
  }

  async createSavedView(orgId: string, userId: string, body: any) {
    const entityType = String(body?.entityType || '').toUpperCase()
    if (!SAVED_VIEW_ENTITIES.includes(entityType as any)) {
      throw new BadRequestException('Invalid saved view entityType')
    }
    const name = String(body?.name || '').trim().slice(0, 80)
    if (name.length < 2) throw new BadRequestException('Saved view name must be at least 2 characters')
    const filters = body?.filters && typeof body.filters === 'object' ? body.filters : {}

    return this.prisma.savedFilterView.create({
      data: {
        orgId,
        userId,
        entityType,
        name,
        filters,
        isShared: Boolean(body?.isShared),
        isDefault: Boolean(body?.isDefault),
      },
      include: { user: USER_SELECT },
    })
  }

  async deleteSavedView(orgId: string, id: string, actor: any) {
    const view = await this.prisma.savedFilterView.findFirst({ where: { id, orgId } })
    if (!view) throw new NotFoundException('Saved filter view not found')
    const isAdmin = ['OWNER', 'ADMIN'].includes(actor?.role)
    if (!isAdmin && view.userId !== actor.id) {
      throw new ForbiddenException('You can only delete your own saved views')
    }
    await this.prisma.savedFilterView.delete({ where: { id: view.id } })
    return { deleted: true }
  }

  async bulkContacts(
    orgId: string,
    body: { ids: string[]; action: 'ADD_TAG' | 'REMOVE_TAG' | 'SET_LIFECYCLE'; tag?: string; lifecycleStage?: string },
  ) {
    const ids = sanitizeBulkIds(body?.ids, 500)
    if (!ids.length) throw new BadRequestException('Select at least one contact')
    const action = String(body?.action || '').toUpperCase()

    if (action === 'SET_LIFECYCLE') {
      const stage = String(body?.lifecycleStage || '').trim().toUpperCase().slice(0, 40)
      if (!stage) throw new BadRequestException('Lifecycle stage is required')
      const res = await this.prisma.contact.updateMany({
        where: { orgId, id: { in: ids } },
        data: { lifecycleStage: stage },
      })
      return { updated: res.count, action }
    }

    if (action === 'ADD_TAG' || action === 'REMOVE_TAG') {
      const tag = String(body?.tag || '').trim().slice(0, 40)
      if (!tag) throw new BadRequestException('Tag name is required')
      const rows = await this.prisma.contact.findMany({
        where: { orgId, id: { in: ids } },
        select: { id: true, tags: true },
      })
      await this.prisma.$transaction(
        rows.map(c => {
          const cur = Array.isArray(c.tags) ? c.tags : []
          const next =
            action === 'ADD_TAG'
              ? Array.from(new Set([...cur, tag]))
              : cur.filter(t => t.toLowerCase() !== tag.toLowerCase())
          return this.prisma.contact.update({ where: { id: c.id }, data: { tags: next } })
        }),
      )
      return { updated: rows.length, action, tag }
    }

    throw new BadRequestException('Invalid bulk contact action')
  }

  async bulkLeads(orgId: string, body: { ids: string[]; action: 'ASSIGN' | 'SET_STATUS'; assigneeId?: string; status?: string }) {
    const ids = sanitizeBulkIds(body?.ids, 500)
    if (!ids.length) throw new BadRequestException('Select at least one lead')
    const action = String(body?.action || '').toUpperCase()

    if (action === 'ASSIGN') {
      const assigneeId = String(body?.assigneeId || '').trim()
      if (!assigneeId) throw new BadRequestException('Assignee is required')
      const member = await this.prisma.membership.findFirst({ where: { orgId, userId: assigneeId, status: 'ACTIVE' }, select: { id: true } })
      if (!member) throw new NotFoundException('Selected team member not found')
      const res = await this.prisma.lead.updateMany({
        where: { orgId, id: { in: ids } },
        data: { assigneeId },
      })
      return { updated: res.count, action }
    }

    if (action === 'SET_STATUS') {
      const status = String(body?.status || '').toUpperCase()
      if (!['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'].includes(status)) {
        throw new BadRequestException('Invalid lead status')
      }
      const res = await this.prisma.lead.updateMany({
        where: { orgId, id: { in: ids } },
        data: { status: status as any },
      })
      return { updated: res.count, action, status }
    }

    throw new BadRequestException('Invalid bulk lead action')
  }

  async exportFilteredExcel(orgId: string, query: { entityType?: string; ids?: string; search?: string; status?: string }) {
    const entity = String(query?.entityType || 'CONTACTS').toUpperCase()
    const idList = query?.ids ? sanitizeBulkIds(query.ids.split(','), 500) : []
    const search = String(query?.search || '').trim()

    const wb = new ExcelJS.Workbook()
    wb.creator = 'MYAN Group CRM'
    wb.created = new Date()

    let headers: string[] = []
    let rows: Array<Record<string, any>> = []
    let sheetName = 'Export'

    if (entity === 'INVOICES') {
      sheetName = 'Invoices'
      const where: any = { orgId }
      if (idList.length) where.id = { in: idList }
      if (query?.status) where.status = query.status.toUpperCase()
      const data = await this.prisma.commercialInvoice.findMany({ where, orderBy: { createdAt: 'desc' }, take: 1000 })
      headers = ['Invoice #', 'Type', 'Customer', 'Date', 'Due Date', 'Currency', 'Total', 'Paid', 'Credited', 'Balance Due', 'Status']
      rows = data.map(i => ({
        'Invoice #': i.invoiceNumber,
        Type: i.type,
        Customer: i.customerCompany || i.customerName || 'Customer',
        Date: i.issueDate.toISOString().slice(0, 10),
        'Due Date': i.dueDate ? i.dueDate.toISOString().slice(0, 10) : '',
        Currency: i.currency,
        Total: i.total,
        Paid: i.amountPaid,
        Credited: (i as any).creditedAmount || 0,
        'Balance Due': i.balanceDue,
        Status: i.status,
      }))
    } else if (entity === 'DEALS') {
      sheetName = 'Leads & Deals'
      const where: any = { orgId }
      if (idList.length) where.id = { in: idList }
      if (query?.status) where.status = query.status.toUpperCase()
      const data = await this.prisma.lead.findMany({
        where,
        include: { contact: { select: { name: true, company: true, phone: true } } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      })
      headers = ['Title', 'Company / Contact', 'Phone', 'Status', 'Estimated Value', 'Created At']
      rows = data.map(l => ({
        Title: l.title,
        'Company / Contact': l.contact?.company || l.contact?.name || '',
        Phone: l.contact?.phone || '',
        Status: l.status,
        'Estimated Value': l.value || 0,
        'Created At': l.createdAt.toISOString().slice(0, 10),
      }))
    } else {
      sheetName = 'Contacts'
      const where: any = { orgId }
      if (idList.length) where.id = { in: idList }
      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { company: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } },
        ]
      }
      const data = await this.prisma.contact.findMany({ where, orderBy: { createdAt: 'desc' }, take: 1000 })
      headers = ['Name', 'Company', 'Phone', 'Email', 'Lifecycle', 'Tags', 'Credit Limit', 'Created At']
      rows = data.map(c => ({
        Name: c.name || '',
        Company: c.company || '',
        Phone: c.phone || '',
        Email: c.email || '',
        Lifecycle: c.lifecycleStage || '',
        Tags: (c.tags || []).join(', '),
        'Credit Limit': (c as any).creditLimit || 0,
        'Created At': c.createdAt.toISOString().slice(0, 10),
      }))
    }

    const ws = wb.addWorksheet(sheetName)
    ws.columns = headers.map(h => ({ header: h, key: h, width: Math.max(15, h.length + 6) }))
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }
    for (const r of rows) ws.addRow(r)
    ws.views = [{ state: 'frozen', ySplit: 1 }]

    const buffer = Buffer.from(await wb.xlsx.writeBuffer())
    return {
      buffer,
      fileName: `crm-${entity.toLowerCase()}-export-${new Date().toISOString().slice(0, 10)}.xlsx`,
      rowCount: rows.length,
    }
  }

  // ── 4. Custom Fields Builder & Polymorphic Record Values ──────────────────

  async listCustomFields(orgId: string, entityType?: string) {
    const where: any = { orgId, isActive: true }
    if (entityType && CUSTOM_FIELD_ENTITIES.includes(entityType.toUpperCase() as any)) {
      where.entityType = entityType.toUpperCase()
    }
    const data = await this.prisma.customFieldDefinition.findMany({
      where,
      orderBy: [{ entityType: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
      take: 200,
    })
    return { data }
  }

  async createCustomField(orgId: string, body: any) {
    const entityType = String(body?.entityType || '').toUpperCase()
    if (!CUSTOM_FIELD_ENTITIES.includes(entityType as any)) {
      throw new BadRequestException('Invalid entityType for custom field')
    }
    const label = String(body?.label || '').trim().slice(0, 80)
    if (label.length < 2) throw new BadRequestException('Field label must be at least 2 characters')
    const rawType = String(body?.fieldType || 'TEXT').toUpperCase()
    const fieldType = CUSTOM_FIELD_TYPES.includes(rawType as any) ? rawType : 'TEXT'
    const options =
      fieldType === 'SELECT' && Array.isArray(body?.options)
        ? body.options.map((o: any) => String(o || '').trim()).filter(Boolean).slice(0, 40)
        : []
    if (fieldType === 'SELECT' && !options.length) {
      throw new BadRequestException('Dropdown custom fields require at least one option')
    }

    const fieldKey = normalizeCustomFieldKey(label, body?.fieldKey)
    return this.prisma.customFieldDefinition.upsert({
      where: { orgId_entityType_fieldKey: { orgId, entityType, fieldKey } },
      create: {
        orgId,
        entityType,
        fieldKey,
        label,
        fieldType,
        options,
        placeholder: body?.placeholder ? String(body.placeholder).trim().slice(0, 120) : null,
        isRequired: Boolean(body?.isRequired),
        sortOrder: Number(body?.sortOrder || 0),
        isActive: true,
      },
      update: {
        label,
        fieldType,
        options,
        placeholder: body?.placeholder ? String(body.placeholder).trim().slice(0, 120) : null,
        isRequired: Boolean(body?.isRequired),
        isActive: true,
      },
    })
  }

  async seedMachineryCustomFieldPresets(orgId: string) {
    await Promise.all(MACHINERY_CUSTOM_FIELD_PRESETS.map(p => this.createCustomField(orgId, { ...p, options: [...p.options] })))
    return { seeded: MACHINERY_CUSTOM_FIELD_PRESETS.length }
  }

  async deleteCustomField(orgId: string, id: string) {
    const def = await this.prisma.customFieldDefinition.findFirst({ where: { id, orgId } })
    if (!def) throw new NotFoundException('Custom field definition not found')
    await this.prisma.customFieldDefinition.delete({ where: { id: def.id } })
    return { deleted: true }
  }

  async getEntityCustomValues(orgId: string, entityTypeInput: string, entityId: string) {
    const entityType = String(entityTypeInput || '').toUpperCase()
    if (!CUSTOM_FIELD_ENTITIES.includes(entityType as any)) {
      throw new BadRequestException('Invalid custom field entityType')
    }
    const [definitions, values] = await Promise.all([
      this.prisma.customFieldDefinition.findMany({
        where: { orgId, entityType, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      }),
      this.prisma.customFieldValue.findMany({
        where: { orgId, entityType, entityId },
      }),
    ])
    const valByDef = new Map(values.map(v => [v.definitionId, v.value]))
    return {
      entityType,
      entityId,
      fields: definitions.map(d => ({
        ...d,
        value: valByDef.get(d.id) ?? '',
      })),
    }
  }

  async setEntityCustomValues(
    orgId: string,
    entityTypeInput: string,
    entityId: string,
    userId: string,
    valuesMap: Record<string, unknown>,
  ) {
    const entityType = String(entityTypeInput || '').toUpperCase()
    if (!CUSTOM_FIELD_ENTITIES.includes(entityType as any)) {
      throw new BadRequestException('Invalid custom field entityType')
    }
    const definitions = await this.prisma.customFieldDefinition.findMany({
      where: { orgId, entityType, isActive: true },
    })
    const ops: Array<{ definitionId: string; value: string }> = []
    for (const def of definitions) {
      if (!(def.fieldKey in (valuesMap || {}))) continue
      const check = validateCustomFieldValue(def, valuesMap[def.fieldKey])
      if ('error' in check) throw new BadRequestException(check.error)
      ops.push({ definitionId: def.id, value: check.value })
    }

    await this.prisma.$transaction(
      ops.map(op =>
        this.prisma.customFieldValue.upsert({
          where: { definitionId_entityId: { definitionId: op.definitionId, entityId } },
          create: { orgId, definitionId: op.definitionId, entityType, entityId, value: op.value, updatedById: userId },
          update: { value: op.value, updatedById: userId },
        }),
      ),
    )

    return this.getEntityCustomValues(orgId, entityType, entityId)
  }
}
