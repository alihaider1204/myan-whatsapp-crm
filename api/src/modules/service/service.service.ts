import { Injectable, BadRequestException, NotFoundException, ConflictException, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from '../automation/automation-engine.service'

export const TICKET_TYPES = ['BREAKDOWN', 'PREVENTIVE_PM', 'INSTALLATION', 'COMMISSIONING', 'WARRANTY_CLAIM', 'SPARE_PARTS'] as const
export const TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const
export const TICKET_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED', 'CANCELLED'] as const
export const AMC_STATUSES = ['ACTIVE', 'EXPIRED', 'RENEWED', 'CANCELLED'] as const

export function computeExpiryStatus(expiryDate?: Date | string | null, now = new Date()): {
  state: 'NONE' | 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED'
  daysRemaining: number | null
} {
  if (!expiryDate) return { state: 'NONE', daysRemaining: null }
  const exp = new Date(expiryDate).getTime()
  if (!Number.isFinite(exp)) return { state: 'NONE', daysRemaining: null }
  const days = Math.ceil((exp - now.getTime()) / 86_400_000)
  if (days < 0) return { state: 'EXPIRED', daysRemaining: days }
  if (days <= 30) return { state: 'EXPIRING_SOON', daysRemaining: days }
  return { state: 'ACTIVE', daysRemaining: days }
}

export function computeTicketBillable(laborCharge: number, partsCharge: number, isUnderWarranty: boolean): number {
  if (isUnderWarranty) return 0
  const l = Math.max(0, Number(laborCharge) || 0)
  const p = Math.max(0, Number(partsCharge) || 0)
  return Number((l + p).toFixed(2))
}

export function normalizeSpareParts(raw: unknown): Array<{ name: string; qty: number; unitCost: number }> {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 50)
    .map(p => ({
      name: String((p as any)?.name || '').trim().slice(0, 120),
      qty: Math.max(1, Math.floor(Number((p as any)?.qty) || 1)),
      unitCost: Math.max(0, Number((p as any)?.unitCost) || 0),
    }))
    .filter(p => p.name.length > 0)
}

@Injectable()
export class ServiceModuleService {
  constructor(private prisma: PrismaService, @Optional() private moduleRef?: ModuleRef) {}

  async getSummary(orgId: string) {
    const now = new Date()
    const in30Days = new Date(now.getTime() + 30 * 86_400_000)
    const [totalAssets, expiringWarranties, activeAmcs, expiringAmcs, openTickets, urgentTickets, completedTickets] = await Promise.all([
      this.prisma.installedAsset.count({ where: { orgId } }),
      this.prisma.installedAsset.count({ where: { orgId, warrantyExpiry: { gte: now, lte: in30Days } } }),
      this.prisma.amcContract.count({ where: { orgId, status: 'ACTIVE', endDate: { gte: now } } }),
      this.prisma.amcContract.count({ where: { orgId, status: 'ACTIVE', endDate: { gte: now, lte: in30Days } } }),
      this.prisma.serviceTicket.count({ where: { orgId, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS'] } } }),
      this.prisma.serviceTicket.count({ where: { orgId, priority: 'URGENT', status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PARTS'] } } }),
      this.prisma.serviceTicket.count({ where: { orgId, status: 'COMPLETED' } }),
    ])
    return { totalAssets, expiringWarranties, activeAmcs, expiringAmcs, openTickets, urgentTickets, completedTickets }
  }

  // ── Installed Machines / Assets ──────────────────────────────────────────

  async listAssets(orgId: string, query: { search?: string; contactId?: string }) {
    const where: any = { orgId }
    if (query.contactId) where.contactId = query.contactId
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { serialNumber: { contains: s, mode: 'insensitive' } },
        { machineName: { contains: s, mode: 'insensitive' } },
        { modelNumber: { contains: s, mode: 'insensitive' } },
        { brand: { contains: s, mode: 'insensitive' } },
      ]
    }
    const rows = await this.prisma.installedAsset.findMany({
      where,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        _count: { select: { tickets: true, amcContracts: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    })
    return {
      data: rows.map(r => ({
        ...r,
        warrantyStatus: computeExpiryStatus(r.warrantyExpiry),
      })),
    }
  }

  async createAsset(orgId: string, body: any) {
    const serialNumber = String(body?.serialNumber || '').trim().toUpperCase().slice(0, 80)
    const machineName = String(body?.machineName || '').trim().slice(0, 160)
    if (!serialNumber) throw new BadRequestException('Machine serial number is required')
    if (!machineName) throw new BadRequestException('Machine name is required')

    const clash = await this.prisma.installedAsset.findUnique({ where: { orgId_serialNumber: { orgId, serialNumber } } })
    if (clash) throw new ConflictException(`Serial number ${serialNumber} is already registered`)

    if (body?.contactId) {
      const c = await this.prisma.contact.findFirst({ where: { id: body.contactId, orgId }, select: { id: true } })
      if (!c) throw new BadRequestException('Customer not found in this company')
    }

    const installDate = body?.installDate ? new Date(body.installDate) : new Date()
    if (Number.isNaN(installDate.getTime())) throw new BadRequestException('Invalid installation date')
    const warrantyMonths = Math.max(0, Math.min(120, Math.floor(Number(body?.warrantyMonths ?? 12) || 0)))
    let warrantyExpiry: Date | null = null
    if (body?.warrantyExpiry) {
      const d = new Date(body.warrantyExpiry)
      if (Number.isNaN(d.getTime())) throw new BadRequestException('Invalid warranty expiry date')
      warrantyExpiry = d
    } else if (warrantyMonths > 0) {
      warrantyExpiry = new Date(installDate)
      warrantyExpiry.setUTCMonth(warrantyExpiry.getUTCMonth() + warrantyMonths)
    }

    const created = await this.prisma.installedAsset.create({
      data: {
        orgId,
        contactId: body?.contactId || null,
        productId: body?.productId || null,
        quotationId: body?.quotationId || null,
        serialNumber,
        machineName,
        modelNumber: body?.modelNumber ? String(body.modelNumber).trim().slice(0, 80) : null,
        brand: body?.brand ? String(body.brand).trim().slice(0, 80) : null,
        installDate,
        warrantyMonths,
        warrantyExpiry,
        locationAddress: body?.locationAddress ? String(body.locationAddress).trim().slice(0, 240) : null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 1000) : null,
      },
      include: { contact: { select: { id: true, name: true, company: true, phone: true } } },
    })
    return { ...created, warrantyStatus: computeExpiryStatus(created.warrantyExpiry) }
  }

  async updateAsset(orgId: string, id: string, body: any) {
    const existing = await this.prisma.installedAsset.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Installed asset not found')
    const data: Record<string, any> = {}
    if (body?.machineName !== undefined) {
      const v = String(body.machineName).trim().slice(0, 160)
      if (!v) throw new BadRequestException('Machine name cannot be empty')
      data.machineName = v
    }
    if (body?.modelNumber !== undefined) data.modelNumber = body.modelNumber ? String(body.modelNumber).trim().slice(0, 80) : null
    if (body?.brand !== undefined) data.brand = body.brand ? String(body.brand).trim().slice(0, 80) : null
    if (body?.locationAddress !== undefined) data.locationAddress = body.locationAddress ? String(body.locationAddress).trim().slice(0, 240) : null
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 1000) : null
    if (body?.warrantyMonths !== undefined) data.warrantyMonths = Math.max(0, Math.min(120, Math.floor(Number(body.warrantyMonths) || 0)))
    if (body?.warrantyExpiry !== undefined) {
      data.warrantyExpiry = body.warrantyExpiry ? new Date(body.warrantyExpiry) : null
    }
    const updated = await this.prisma.installedAsset.update({
      where: { id },
      data,
      include: { contact: { select: { id: true, name: true, company: true, phone: true } } },
    })
    return { ...updated, warrantyStatus: computeExpiryStatus(updated.warrantyExpiry) }
  }

  async deleteAsset(orgId: string, id: string) {
    const res = await this.prisma.installedAsset.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Installed asset not found')
    return { message: 'Asset deleted' }
  }

  // ── AMC Contracts ────────────────────────────────────────────────────────

  private async nextAmcNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.amcContract.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const c = `AMC-${year}-${String(count + i).padStart(4, '0')}`
      const ex = await this.prisma.amcContract.findUnique({ where: { orgId_contractNumber: { orgId, contractNumber: c } }, select: { id: true } })
      if (!ex) return c
    }
    return `AMC-${year}-${Date.now().toString().slice(-6)}`
  }

  async listAmcs(orgId: string, query: { status?: string; search?: string }) {
    const where: any = { orgId }
    if (query.status && AMC_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { contractNumber: { contains: s, mode: 'insensitive' } },
        { title: { contains: s, mode: 'insensitive' } },
      ]
    }
    const rows = await this.prisma.amcContract.findMany({
      where,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true } },
      },
      orderBy: [{ endDate: 'asc' }],
      take: 250,
    })
    return {
      data: rows.map(r => ({
        ...r,
        expiryStatus: r.status === 'ACTIVE' ? computeExpiryStatus(r.endDate) : { state: r.status, daysRemaining: null },
      })),
    }
  }

  async createAmc(orgId: string, body: any) {
    const title = String(body?.title || '').trim().slice(0, 160)
    if (!title) throw new BadRequestException('AMC contract title is required')
    const startDate = body?.startDate ? new Date(body.startDate) : new Date()
    const endDate = body?.endDate ? new Date(body.endDate) : new Date(startDate.getTime() + 365 * 86_400_000)
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
      throw new BadRequestException('End date must be after start date')
    }
    const annualValue = Math.max(0, Number(body?.annualValue) || 0)
    const visitsIncluded = Math.max(1, Math.min(365, Math.floor(Number(body?.visitsIncluded ?? 4) || 4)))
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } })
    const contractNumber = await this.nextAmcNumber(orgId)

    const created = await this.prisma.amcContract.create({
      data: {
        orgId,
        contactId: body?.contactId || null,
        assetId: body?.assetId || null,
        contractNumber,
        title,
        startDate,
        endDate,
        annualValue,
        currency: String(body?.currency || org?.currency || 'AED').toUpperCase().slice(0, 6),
        visitsIncluded,
        visitsCompleted: 0,
        status: 'ACTIVE',
        notes: body?.notes ? String(body.notes).trim().slice(0, 1000) : null,
      },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true } },
      },
    })
    return { ...created, expiryStatus: computeExpiryStatus(created.endDate) }
  }

  async renewAmc(orgId: string, id: string) {
    const old = await this.prisma.amcContract.findFirst({ where: { id, orgId } })
    if (!old) throw new NotFoundException('AMC contract not found')

    const startDate = new Date(Math.max(Date.now(), old.endDate.getTime()))
    const endDate = new Date(startDate)
    endDate.setUTCFullYear(endDate.getUTCFullYear() + 1)
    const contractNumber = await this.nextAmcNumber(orgId)

    return this.prisma.$transaction(async tx => {
      await tx.amcContract.update({ where: { id: old.id }, data: { status: 'RENEWED' } })
      const renewed = await tx.amcContract.create({
        data: {
          orgId,
          contactId: old.contactId,
          assetId: old.assetId,
          contractNumber,
          title: `${old.title} (Renewed)`,
          startDate,
          endDate,
          annualValue: old.annualValue,
          currency: old.currency,
          visitsIncluded: old.visitsIncluded,
          visitsCompleted: 0,
          status: 'ACTIVE',
          notes: old.notes,
        },
        include: {
          contact: { select: { id: true, name: true, company: true, phone: true } },
          asset: { select: { id: true, serialNumber: true, machineName: true } },
        },
      })
      return { ...renewed, expiryStatus: computeExpiryStatus(renewed.endDate) }
    })
  }

  async deleteAmc(orgId: string, id: string) {
    const res = await this.prisma.amcContract.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('AMC contract not found')
    return { message: 'AMC contract deleted' }
  }

  // ── Service Tickets & Technician GPS Check-In ────────────────────────────

  private async nextTicketNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.serviceTicket.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const c = `SRV-${year}-${String(count + i).padStart(4, '0')}`
      const ex = await this.prisma.serviceTicket.findUnique({ where: { orgId_ticketNumber: { orgId, ticketNumber: c } }, select: { id: true } })
      if (!ex) return c
    }
    return `SRV-${year}-${Date.now().toString().slice(-6)}`
  }

  async listTickets(orgId: string, query: { status?: string; priority?: string; search?: string }) {
    const where: any = { orgId }
    if (query.status && TICKET_STATUSES.includes(String(query.status).toUpperCase() as any)) {
      where.status = String(query.status).toUpperCase()
    }
    if (query.priority && TICKET_PRIORITIES.includes(String(query.priority).toUpperCase() as any)) {
      where.priority = String(query.priority).toUpperCase()
    }
    if (query.search) {
      const s = String(query.search).trim().slice(0, 100)
      where.OR = [
        { ticketNumber: { contains: s, mode: 'insensitive' } },
        { title: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
      ]
    }
    const rows = await this.prisma.serviceTicket.findMany({
      where,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true, warrantyExpiry: true } },
        amc: { select: { id: true, contractNumber: true, title: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    })
    return {
      data: rows.map(r => ({
        ...r,
        totalBillable: computeTicketBillable(r.laborCharge, r.partsCharge, r.isUnderWarranty),
      })),
    }
  }

  async createTicket(orgId: string, body: any, userId: string) {
    const title = String(body?.title || '').trim().slice(0, 180)
    if (!title) throw new BadRequestException('Ticket title / issue summary is required')
    const rawType = String(body?.issueType || 'BREAKDOWN').toUpperCase()
    const issueType = TICKET_TYPES.includes(rawType as any) ? rawType : 'BREAKDOWN'
    const rawPri = String(body?.priority || 'MEDIUM').toUpperCase()
    const priority = TICKET_PRIORITIES.includes(rawPri as any) ? rawPri : 'MEDIUM'
    const parts = normalizeSpareParts(body?.sparePartsUsed)
    const partsCharge = body?.partsCharge != null
      ? Math.max(0, Number(body.partsCharge) || 0)
      : Number(parts.reduce((s, p) => s + p.qty * p.unitCost, 0).toFixed(2))
    const laborCharge = Math.max(0, Number(body?.laborCharge) || 0)

    let isUnderWarranty = !!body?.isUnderWarranty
    if (body?.assetId && body?.isUnderWarranty === undefined) {
      const asset = await this.prisma.installedAsset.findFirst({ where: { id: body.assetId, orgId }, select: { warrantyExpiry: true } })
      if (asset?.warrantyExpiry && new Date(asset.warrantyExpiry).getTime() >= Date.now()) {
        isUnderWarranty = true
      }
    }

    const ticketNumber = await this.nextTicketNumber(orgId)
    const status = body?.assignedToId ? 'ASSIGNED' : 'OPEN'

    const created = await this.prisma.serviceTicket.create({
      data: {
        orgId,
        ticketNumber,
        contactId: body?.contactId || null,
        assetId: body?.assetId || null,
        amcId: body?.amcId || null,
        assignedToId: body?.assignedToId || null,
        title,
        description: body?.description ? String(body.description).trim().slice(0, 2000) : null,
        issueType,
        priority,
        status,
        scheduledAt: body?.scheduledAt ? new Date(body.scheduledAt) : null,
        sparePartsUsed: parts,
        laborCharge,
        partsCharge,
        isUnderWarranty,
        createdById: userId,
      },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true } },
        amc: { select: { id: true, contractNumber: true, title: true } },
      },
    })
    try {
      const engine = this.moduleRef?.get(AutomationEngineService, { strict: false })
      engine?.evaluate({
        type: 'SERVICE_TICKET_CREATED',
        orgId,
        eventId: `ticket-created:${created.id}`,
        contactId: created.contactId || undefined,
        reference: created.ticketNumber,
        entityTitle: created.title,
        priority: created.priority,
        ticketType: created.issueType,
        status: created.status,
        entityType: 'SERVICE_TICKET',
        entityId: created.id,
      }).catch(() => undefined)
    } catch {}
    return { ...created, totalBillable: computeTicketBillable(created.laborCharge, created.partsCharge, created.isUnderWarranty) }
  }

  async updateTicket(orgId: string, id: string, body: any) {
    const existing = await this.prisma.serviceTicket.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Service ticket not found')
    const wasCompleted = existing.status === 'COMPLETED'
    const data: Record<string, any> = {}

    if (body?.title !== undefined) {
      const t = String(body.title).trim().slice(0, 180)
      if (!t) throw new BadRequestException('Title cannot be empty')
      data.title = t
    }
    if (body?.description !== undefined) data.description = body.description ? String(body.description).trim().slice(0, 2000) : null
    if (body?.issueType !== undefined && TICKET_TYPES.includes(String(body.issueType).toUpperCase() as any)) {
      data.issueType = String(body.issueType).toUpperCase()
    }
    if (body?.priority !== undefined && TICKET_PRIORITIES.includes(String(body.priority).toUpperCase() as any)) {
      data.priority = String(body.priority).toUpperCase()
    }
    if (body?.status !== undefined && TICKET_STATUSES.includes(String(body.status).toUpperCase() as any)) {
      const nextSt = String(body.status).toUpperCase()
      data.status = nextSt
      if (nextSt === 'COMPLETED' && !existing.completedAt) data.completedAt = new Date()
    }
    if (body?.assignedToId !== undefined) data.assignedToId = body.assignedToId || null
    if (body?.scheduledAt !== undefined) data.scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null
    if (body?.sparePartsUsed !== undefined) {
      const parts = normalizeSpareParts(body.sparePartsUsed)
      data.sparePartsUsed = parts
      if (body?.partsCharge === undefined) {
        data.partsCharge = Number(parts.reduce((s, p) => s + p.qty * p.unitCost, 0).toFixed(2))
      }
    }
    if (body?.laborCharge !== undefined) data.laborCharge = Math.max(0, Number(body.laborCharge) || 0)
    if (body?.partsCharge !== undefined) data.partsCharge = Math.max(0, Number(body.partsCharge) || 0)
    if (body?.isUnderWarranty !== undefined) data.isUnderWarranty = !!body.isUnderWarranty
    if (body?.resolutionNotes !== undefined) data.resolutionNotes = body.resolutionNotes ? String(body.resolutionNotes).trim().slice(0, 2000) : null
    if (body?.customerSignName !== undefined) data.customerSignName = body.customerSignName ? String(body.customerSignName).trim().slice(0, 120) : null

    const updated = await this.prisma.serviceTicket.update({
      where: { id },
      data,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true } },
        amc: { select: { id: true, contractNumber: true, title: true } },
      },
    })

    // Increment AMC visitsCompleted once when a linked ticket transitions to COMPLETED
    if (!wasCompleted && updated.status === 'COMPLETED' && updated.amcId) {
      await this.prisma.amcContract.update({
        where: { id: updated.amcId },
        data: { visitsCompleted: { increment: 1 } },
      })
    }

    return { ...updated, totalBillable: computeTicketBillable(updated.laborCharge, updated.partsCharge, updated.isUnderWarranty) }
  }

  async technicianCheckIn(orgId: string, id: string, body: any) {
    const existing = await this.prisma.serviceTicket.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Service ticket not found')
    const lat = body?.lat != null ? Number(body.lat) : null
    const lng = body?.lng != null ? Number(body.lng) : null
    if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) throw new BadRequestException('Invalid latitude')
    if (lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) throw new BadRequestException('Invalid longitude')

    return this.prisma.serviceTicket.update({
      where: { id },
      data: {
        gpsLat: lat,
        gpsLng: lng,
        gpsAddress: body?.address ? String(body.address).trim().slice(0, 240) : null,
        checkedInAt: new Date(),
        status: existing.status === 'OPEN' || existing.status === 'ASSIGNED' ? 'IN_PROGRESS' : existing.status,
      },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true } },
        asset: { select: { id: true, serialNumber: true, machineName: true } },
      },
    })
  }

  async deleteTicket(orgId: string, id: string) {
    const res = await this.prisma.serviceTicket.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Service ticket not found')
    return { message: 'Service ticket deleted' }
  }
}
