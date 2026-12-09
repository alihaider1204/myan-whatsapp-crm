import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'

export const EMPLOYEE_DOC_TYPES = [
  'EMIRATES_ID',
  'PASSPORT',
  'RESIDENCE_VISA',
  'HEALTH_INSURANCE',
  'LABOUR_CARD',
  'DRIVING_LICENSE',
  'CONTRACT',
  'OTHER',
] as const

export const MAX_DOC_BYTES = 5 * 1024 * 1024
const ALLOWED_DOC_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])

export function computeDocExpiryStatus(expiryDate: string, now = new Date()): {
  daysLeft: number
  status: 'EXPIRED' | 'EXPIRING_30' | 'EXPIRING_60' | 'VALID'
} {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const [y, m, d] = expiryDate.split('-').map(Number)
  if (!y || !m || !d) return { daysLeft: 0, status: 'EXPIRED' }
  const expUtc = Date.UTC(y, m - 1, d)
  const daysLeft = Math.floor((expUtc - todayUtc) / 86_400_000)
  if (daysLeft < 0) return { daysLeft, status: 'EXPIRED' }
  if (daysLeft <= 30) return { daysLeft, status: 'EXPIRING_30' }
  if (daysLeft <= 60) return { daysLeft, status: 'EXPIRING_60' }
  return { daysLeft, status: 'VALID' }
}

function validateIsoDate(raw: unknown, label: string, required = true): string | null {
  const s = String(raw || '').trim()
  if (!s) {
    if (required) throw new BadRequestException(`${label} is required (YYYY-MM-DD)`)
    return null
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException(`${label} must be YYYY-MM-DD`)
  const dt = new Date(`${s}T00:00:00Z`)
  if (Number.isNaN(dt.getTime())) throw new BadRequestException(`Invalid ${label}`)
  return s
}

function validateUploadFile(file: Express.Multer.File | undefined) {
  if (!file) return null
  if (!file.buffer?.length) throw new BadRequestException('Uploaded document file is empty')
  if (file.buffer.length > MAX_DOC_BYTES) throw new BadRequestException('Document file exceeds 5 MB limit')
  const mime = (file.mimetype || '').toLowerCase()
  const b = file.buffer
  const isPdf = b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
  const isPng = b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  const isJpg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  const isWebp = b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP'
  if (!ALLOWED_DOC_MIMES.has(mime) && !isPdf && !isPng && !isJpg && !isWebp) {
    throw new BadRequestException('Only PDF, PNG, JPG, or WebP document scans are allowed')
  }
  if (!isPdf && !isPng && !isJpg && !isWebp) {
    throw new BadRequestException('File contents do not match a valid PDF or image scan')
  }
  const resolvedMime = isPdf ? 'application/pdf' : isPng ? 'image/png' : isJpg ? 'image/jpeg' : 'image/webp'
  const safeName = String(file.originalname || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  return { fileName: safeName, mimeType: resolvedMime, fileData: file.buffer, fileSize: file.buffer.length }
}

@Injectable()
export class HrDocumentsService {
  private readonly logger = new Logger(HrDocumentsService.name)

  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  private async resolveOrgIds(orgId: string, user: any, scope?: string): Promise<string[]> {
    if (scope === 'all' && user?.role === 'OWNER') {
      const owned = await this.prisma.membership.findMany({
        where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
        select: { orgId: true },
      })
      const ids = owned.map(m => m.orgId)
      return ids.length ? ids : [orgId]
    }
    return [orgId]
  }

  async list(
    orgId: string,
    user: any,
    query: { filter?: string; docType?: string; userId?: string; search?: string; scope?: string },
  ) {
    const orgIds = await this.resolveOrgIds(orgId, user, query.scope)
    const isAgent = user?.role === 'AGENT'
    const where: any = { orgId: { in: orgIds } }
    if (isAgent) where.userId = user.id
    else if (query.userId) where.userId = String(query.userId)

    if (query.docType && EMPLOYEE_DOC_TYPES.includes(query.docType as any)) {
      where.docType = query.docType
    }

    const rows = await this.prisma.employeeDocument.findMany({
      where,
      select: {
        id: true,
        orgId: true,
        userId: true,
        docType: true,
        title: true,
        docNumber: true,
        issueDate: true,
        expiryDate: true,
        reminderDays: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        notes: true,
        lastRemindedAt: true,
        createdAt: true,
        updatedAt: true,
        org: { select: { id: true, name: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }],
      take: 500,
    })

    const search = String(query.search || '').trim().toLowerCase()
    const now = new Date()

    const enriched = rows.map(r => {
      const { daysLeft, status } = computeDocExpiryStatus(r.expiryDate, now)
      const employeeName = `${r.user.firstName} ${r.user.lastName}`.trim() || r.user.email
      return {
        ...r,
        employeeName,
        employeeEmail: r.user.email,
        orgName: r.org.name,
        hasFile: Boolean(r.fileName && r.fileSize > 0),
        daysLeft,
        status,
      }
    })

    const summary = {
      total: enriched.length,
      expired: enriched.filter(d => d.status === 'EXPIRED').length,
      expiring30: enriched.filter(d => d.status === 'EXPIRING_30').length,
      expiring60: enriched.filter(d => d.status === 'EXPIRED' || d.status === 'EXPIRING_30' || d.status === 'EXPIRING_60').length,
      valid: enriched.filter(d => d.status === 'VALID').length,
    }

    let filtered = enriched
    const filter = String(query.filter || 'all').toLowerCase()
    if (filter === 'expired') filtered = filtered.filter(d => d.status === 'EXPIRED')
    else if (filter === 'expiring_30') filtered = filtered.filter(d => d.status === 'EXPIRED' || d.status === 'EXPIRING_30')
    else if (filter === 'expiring_60') filtered = filtered.filter(d => d.status !== 'VALID')
    else if (filter === 'valid') filtered = filtered.filter(d => d.status === 'VALID')

    if (search) {
      filtered = filtered.filter(
        d =>
          d.employeeName.toLowerCase().includes(search) ||
          d.title.toLowerCase().includes(search) ||
          d.docType.toLowerCase().includes(search) ||
          (d.docNumber || '').toLowerCase().includes(search) ||
          d.orgName.toLowerCase().includes(search),
      )
    }

    return { data: filtered, summary }
  }

  async create(orgId: string, body: any, file?: Express.Multer.File) {
    const userId = String(body?.userId || '').trim()
    if (!userId) throw new BadRequestException('Please select an employee')
    const member = await this.prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } })
    if (!member || member.status !== 'ACTIVE') throw new BadRequestException('Employee is not an active member of this company')

    const docType = String(body?.docType || 'EMIRATES_ID').toUpperCase()
    if (!EMPLOYEE_DOC_TYPES.includes(docType as any)) {
      throw new BadRequestException(`Document type must be one of: ${EMPLOYEE_DOC_TYPES.join(', ')}`)
    }
    const defaultTitle = docType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
    const title = String(body?.title || defaultTitle).trim().slice(0, 120) || defaultTitle
    const docNumber = body?.docNumber ? String(body.docNumber).trim().slice(0, 80) : null
    const issueDate = validateIsoDate(body?.issueDate, 'Issue date', false)
    const expiryDate = validateIsoDate(body?.expiryDate, 'Expiry date', true)!
    const reminderDays = Math.min(180, Math.max(1, Number(body?.reminderDays) || 60))
    const notes = body?.notes ? String(body.notes).trim().slice(0, 1000) : null
    const uploaded = validateUploadFile(file)

    const created = await this.prisma.employeeDocument.create({
      data: {
        orgId,
        userId,
        docType,
        title,
        docNumber,
        issueDate,
        expiryDate,
        reminderDays,
        notes,
        ...(uploaded || {}),
      },
      select: {
        id: true,
        orgId: true,
        userId: true,
        docType: true,
        title: true,
        docNumber: true,
        issueDate: true,
        expiryDate: true,
        reminderDays: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        notes: true,
        createdAt: true,
      },
    })
    return { ...created, hasFile: Boolean(created.fileName && created.fileSize > 0), ...computeDocExpiryStatus(created.expiryDate) }
  }

  async update(orgId: string, id: string, body: any, file?: Express.Multer.File) {
    const existing = await this.prisma.employeeDocument.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Employee document not found')

    const data: Record<string, any> = {}
    if (body?.docType !== undefined) {
      const dt = String(body.docType).toUpperCase()
      if (!EMPLOYEE_DOC_TYPES.includes(dt as any)) throw new BadRequestException('Invalid document type')
      data.docType = dt
    }
    if (body?.title !== undefined) {
      const t = String(body.title).trim().slice(0, 120)
      if (!t) throw new BadRequestException('Document title cannot be empty')
      data.title = t
    }
    if (body?.docNumber !== undefined) data.docNumber = body.docNumber ? String(body.docNumber).trim().slice(0, 80) : null
    if (body?.issueDate !== undefined) data.issueDate = validateIsoDate(body.issueDate, 'Issue date', false)
    if (body?.expiryDate !== undefined) data.expiryDate = validateIsoDate(body.expiryDate, 'Expiry date', true)!
    if (body?.reminderDays !== undefined) data.reminderDays = Math.min(180, Math.max(1, Number(body.reminderDays) || 60))
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 1000) : null
    const uploaded = validateUploadFile(file)
    if (uploaded) Object.assign(data, uploaded)

    const updated = await this.prisma.employeeDocument.update({
      where: { id },
      data,
      select: {
        id: true,
        orgId: true,
        userId: true,
        docType: true,
        title: true,
        docNumber: true,
        issueDate: true,
        expiryDate: true,
        reminderDays: true,
        fileName: true,
        mimeType: true,
        fileSize: true,
        notes: true,
        updatedAt: true,
      },
    })
    return { ...updated, hasFile: Boolean(updated.fileName && updated.fileSize > 0), ...computeDocExpiryStatus(updated.expiryDate) }
  }

  async download(orgId: string, user: any, id: string) {
    const orgIds = await this.resolveOrgIds(orgId, user, user?.role === 'OWNER' ? 'all' : undefined)
    const doc = await this.prisma.employeeDocument.findFirst({
      where: { id, orgId: { in: orgIds }, ...(user?.role === 'AGENT' ? { userId: user.id } : {}) },
      select: { id: true, fileName: true, mimeType: true, fileData: true },
    })
    if (!doc) throw new NotFoundException('Employee document not found')
    if (!doc.fileData?.length) throw new NotFoundException('No scan file uploaded for this document')
    return {
      fileName: doc.fileName || 'document.pdf',
      mimeType: doc.mimeType || 'application/octet-stream',
      data: Buffer.from(doc.fileData),
    }
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.employeeDocument.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Employee document not found')
    return { message: 'Document deleted' }
  }

  async sendExpiryReminders(orgId: string, user?: any, scope?: string) {
    const orgIds = user ? await this.resolveOrgIds(orgId, user, scope) : [orgId]
    const docs = await this.prisma.employeeDocument.findMany({
      where: { orgId: { in: orgIds } },
      select: {
        id: true,
        orgId: true,
        userId: true,
        title: true,
        docType: true,
        expiryDate: true,
        reminderDays: true,
        user: { select: { firstName: true, lastName: true, email: true } },
      },
    })

    const now = new Date()
    let alertedCount = 0
    for (const doc of docs) {
      const { daysLeft } = computeDocExpiryStatus(doc.expiryDate, now)
      if (daysLeft > doc.reminderDays) continue

      const empName = `${doc.user.firstName} ${doc.user.lastName}`.trim() || doc.user.email
      const urgency = daysLeft < 0 ? `EXPIRED ${Math.abs(daysLeft)}d ago (${doc.expiryDate})` : `expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${doc.expiryDate})`
      const managers = await this.prisma.membership.findMany({
        where: { orgId: doc.orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
        select: { userId: true },
      })
      const recipients = new Set<string>([doc.userId, ...managers.map(m => m.userId)])
      for (const recipientId of recipients) {
        await this.notifications
          .create(
            doc.orgId,
            recipientId,
            'SYSTEM',
            `Document Renewal Alert: ${doc.title}`,
            `${empName}'s ${doc.title} ${urgency}. Please renew and upload the updated scan.`,
            { employeeDocumentId: doc.id, docType: doc.docType },
          )
          .catch(() => undefined)
      }
      await this.prisma.employeeDocument.update({ where: { id: doc.id }, data: { lastRemindedAt: now } })
      alertedCount++
    }
    return { alertedCount, message: alertedCount ? `Sent renewal alerts for ${alertedCount} expiring/expired document${alertedCount === 1 ? '' : 's'}.` : 'All tracked employee documents are up to date.' }
  }

  /** Daily automated document expiry check at 08:00 UTC (12:00 Dubai) */
  @Cron('0 8 * * *')
  async dailyDocumentExpiryCheck() {
    try {
      const orgs = await this.prisma.organization.findMany({ select: { id: true } })
      for (const o of orgs) {
        await this.sendExpiryReminders(o.id)
      }
    } catch (err: any) {
      this.logger.warn(`Daily HR document expiry check failed: ${err?.message || err}`)
    }
  }
}
