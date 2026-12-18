import { Injectable, BadRequestException, NotFoundException, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { randomBytes } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { NotificationsService } from '../notifications/notifications.service'
import { DeliveryOrderPdfService } from './delivery-order-pdf.service'
import { CommercialInvoicesService } from './commercial-invoices.service'
import { normalizeCurrency, resolveExchangeRateToAed, round2 } from './uae-einvoice.util'

const MAX_FILE_DATA_URL_LEN = 3_500_000
const MAX_SIG_DATA_URL_LEN = 300_000

export interface SalesOrderLineItem {
  productId?: string | null
  sku?: string | null
  name: string
  quantity: number
  deliveredQty: number
  reservedQty: number
  unitPrice: number
  vatRate: number
  vatAmount: number
  netAmount: number
}

export function validateAttachmentDataUrl(raw?: string | null, label = 'File'): string | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (!s) return null
  if (s.length > MAX_FILE_DATA_URL_LEN) {
    throw new BadRequestException(`${label} is too large (max ~2.5 MB)`)
  }
  if (!/^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,[A-Za-z0-9+/=\s]+$/.test(s)) {
    throw new BadRequestException(`${label} must be a PNG, JPG, WebP, or PDF file`)
  }
  return s
}

export function validatePodSignature(raw?: string | null): string | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (!s) return null
  if (s.length > MAX_SIG_DATA_URL_LEN) throw new BadRequestException('POD signature image is too large')
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(s)) {
    throw new BadRequestException('POD signature must be a valid PNG data URL')
  }
  return s
}

@Injectable()
export class OrderToCashService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private doPdf: DeliveryOrderPdfService,
    private invoices: CommercialInvoicesService,
    @Optional() private moduleRef?: ModuleRef,
  ) {}

  private async nextSoNumber(orgId: string): Promise<string> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.salesOrder.count({ where: { orgId } })
    for (let i = 1; i <= 30; i++) {
      const candidate = `SO-${year}-${String(count + i).padStart(4, '0')}`
      const exists = await this.prisma.salesOrder.findUnique({ where: { orgId_soNumber: { orgId, soNumber: candidate } }, select: { id: true } })
      if (!exists) return candidate
    }
    return `SO-${year}-${Date.now().toString().slice(-6)}`
  }

  private async nextDoNumber(orgId: string): Promise<{ doNumber: string; gatePassNumber: string }> {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.deliveryOrder.count({ where: { orgId } })
    for (let i = 1; i <= 30; i++) {
      const seq = String(count + i).padStart(4, '0')
      const candidate = `DO-${year}-${seq}`
      const exists = await this.prisma.deliveryOrder.findUnique({ where: { orgId_doNumber: { orgId, doNumber: candidate } }, select: { id: true } })
      if (!exists) return { doNumber: candidate, gatePassNumber: `GP-${year}-${seq}` }
    }
    const tail = Date.now().toString().slice(-6)
    return { doNumber: `DO-${year}-${tail}`, gatePassNumber: `GP-${year}-${tail}` }
  }

  async listSalesOrders(orgId: string, query?: { status?: string; search?: string }) {
    const where: any = { orgId }
    if (query?.status && query.status !== 'ALL') where.status = String(query.status).toUpperCase()
    if (query?.search?.trim()) {
      const s = query.search.trim().slice(0, 100)
      where.OR = [
        { soNumber: { contains: s, mode: 'insensitive' } },
        { lpoNumber: { contains: s, mode: 'insensitive' } },
        { customerCompany: { contains: s, mode: 'insensitive' } },
        { customerName: { contains: s, mode: 'insensitive' } },
      ]
    }
    const data = await this.prisma.salesOrder.findMany({
      where,
      include: {
        quotation: { select: { id: true, quoteNumber: true } },
        warehouse: { select: { id: true, name: true, code: true } },
        deliveryOrders: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            doNumber: true,
            gatePassNumber: true,
            status: true,
            vehiclePlate: true,
            driverName: true,
            driverPhone: true,
            dispatchedAt: true,
            deliveredAt: true,
            podToken: true,
            podSignedByName: true,
            podSignedAt: true,
            items: true,
          },
        },
        invoices: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, invoiceNumber: true, type: true, status: true, total: true, balanceDue: true, currency: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    })

    const summary = {
      total: data.length,
      confirmed: data.filter(x => x.status === 'CONFIRMED' || x.status === 'PARTIALLY_DELIVERED').length,
      delivered: data.filter(x => x.status === 'DELIVERED' || x.status === 'INVOICED').length,
      reservedOrders: data.filter(x => x.stockReserved && !['DELIVERED', 'INVOICED', 'CANCELLED'].includes(x.status)).length,
      totalValue: round2(data.filter(x => x.status !== 'CANCELLED').reduce((s, x) => s + Number(x.total || 0), 0)),
    }
    return { data, summary }
  }

  async createFromQuotation(orgId: string, quotationId: string, userId: string, body?: any) {
    const [q, org, defaultWh] = await Promise.all([
      this.prisma.quotation.findFirst({ where: { id: quotationId, orgId }, include: { contact: true } }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.warehouse.findFirst({ where: { orgId, isActive: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }),
    ])
    if (!q) throw new NotFoundException('Quotation not found')
    if (q.status === 'PENDING_APPROVAL' || q.status === 'REJECTED') {
      throw new BadRequestException('Quotation must be approved before creating a Sales Order')
    }

    const rawItems = Array.isArray(q.items) ? (q.items as any[]) : []
    const items: SalesOrderLineItem[] = rawItems.map(it => {
      const qty = Math.max(1, Math.round(Number(it.quantity || 1)))
      const unitPrice = round2(Number(it.unitPrice || 0))
      const vatRate = Number(it.vatRate ?? org?.vatRate ?? 5)
      const lineNet = round2(Number(it.netAmount ?? qty * unitPrice))
      const lineVat = round2(Number(it.vatAmount ?? (lineNet * vatRate) / 100))
      return {
        productId: it.productId || null,
        sku: it.sku || null,
        name: String(it.name || 'Equipment'),
        quantity: qty,
        deliveredQty: 0,
        reservedQty: 0,
        unitPrice,
        vatRate,
        vatAmount: lineVat,
        netAmount: lineNet,
      }
    })

    const currency = normalizeCurrency(body?.currency || q.currency, org?.currency || 'AED')
    const exchangeRateToAed = resolveExchangeRateToAed(currency, body?.exchangeRateToAed ?? (q as any).exchangeRateToAed, org?.exchangeRateToAed)
    const advancePercent = Math.min(100, Math.max(0, Number(body?.advancePercent ?? 30)))
    const total = round2(Number(q.total || 0))
    const advanceAmount = round2((total * advancePercent) / 100)
    const lpoNumber = body?.lpoNumber ? String(body.lpoNumber).trim().slice(0, 80) : q.signedPoNumber || null
    const lpoFileUrl = validateAttachmentDataUrl(body?.lpoFileUrl, 'Customer LPO')
    const warehouseId = body?.warehouseId || defaultWh?.id || null
    const soNumber = await this.nextSoNumber(orgId)

    const so = await this.prisma.salesOrder.create({
      data: {
        orgId,
        soNumber,
        quotationId: q.id,
        contactId: q.contactId,
        warehouseId,
        status: 'DRAFT',
        currency,
        exchangeRateToAed,
        language: body?.language === 'EN_AR' || q.language === 'EN_AR' ? 'EN_AR' : 'EN',
        customerName: q.contact?.name || null,
        customerCompany: q.customerCompany || q.contact?.company || null,
        customerPhone: q.contact?.phone || null,
        customerEmail: q.contact?.email || null,
        customerTrn: q.customerTrn || q.contact?.trn || null,
        customerAddress: q.customerAddress || q.contact?.address || null,
        lpoNumber,
        lpoFileUrl,
        lpoReceivedAt: lpoNumber || lpoFileUrl ? new Date() : null,
        advancePercent,
        advanceAmount,
        subtotal: round2(Number(q.subtotal || 0)),
        discountAmount: round2(Number(q.discountAmount || 0)),
        totalExclVat: round2(Number(q.totalExclVat || 0)),
        vatAmount: round2(Number(q.vatAmount || 0)),
        total,
        expectedDeliveryDate: body?.expectedDeliveryDate ? new Date(body.expectedDeliveryDate) : null,
        paymentTerms: body?.paymentTerms || q.paymentTerms || null,
        notes: body?.notes || q.notes || null,
        items: items as any,
        createdById: userId,
      },
    })

    if (body?.confirmImmediately) {
      return this.confirmSalesOrder(orgId, so.id, userId, { warehouseId })
    }
    return so
  }

  async uploadLpo(orgId: string, soId: string, body: { lpoNumber?: string; lpoFileUrl?: string }) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    const lpoNumber = body?.lpoNumber ? String(body.lpoNumber).trim().slice(0, 80) : so.lpoNumber
    const lpoFileUrl = body?.lpoFileUrl !== undefined ? validateAttachmentDataUrl(body.lpoFileUrl, 'Customer LPO') : so.lpoFileUrl
    if (!lpoNumber && !lpoFileUrl) throw new BadRequestException('Provide an LPO number or attach an LPO document')
    return this.prisma.salesOrder.update({
      where: { id: so.id },
      data: { lpoNumber, lpoFileUrl, lpoReceivedAt: new Date() },
    })
  }

  /** Confirms a Sales Order and atomically reserves warehouse stock so two reps cannot sell the last unit. */
  async confirmSalesOrder(orgId: string, soId: string, userId: string, body?: { warehouseId?: string; skipStockCheck?: boolean }) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    if (so.status !== 'DRAFT') throw new BadRequestException(`Sales Order is already ${so.status}`)

    const warehouseId = body?.warehouseId || so.warehouseId || null
    const items: SalesOrderLineItem[] = Array.isArray(so.items) ? (so.items as any[]).map(x => ({ ...x })) : []
    const productIds = Array.from(new Set(items.map(i => i.productId).filter(Boolean) as string[]))

    return this.prisma.$transaction(async tx => {
      let anyReserved = false
      if (warehouseId && productIds.length > 0) {
        const stocks = await tx.warehouseStock.findMany({
          where: { orgId, warehouseId, productId: { in: productIds } },
        })
        const stockMap = new Map(stocks.map(s => [s.productId, s]))

        for (const it of items) {
          if (!it.productId) continue
          const st = stockMap.get(it.productId)
          const available = st ? Number(st.quantity) - Number(st.reservedQuantity) : 0
          if (st) {
            if (!body?.skipStockCheck && available < it.quantity) {
              throw new BadRequestException(
                `Insufficient available stock for "${it.name}" (Available: ${available}, Requested: ${it.quantity}). Reserve partial or transfer stock first.`,
              )
            }
            const toReserve = Math.min(it.quantity, Math.max(0, available))
            if (toReserve > 0) {
              await tx.warehouseStock.update({
                where: { id: st.id },
                data: { reservedQuantity: { increment: toReserve } },
              })
              await tx.stockMovement.create({
                data: {
                  orgId,
                  productId: it.productId,
                  fromWarehouseId: warehouseId,
                  type: 'RESERVE',
                  quantity: toReserve,
                  reference: so.soNumber,
                  notes: `Stock reserved for Sales Order ${so.soNumber}`,
                  performedById: userId,
                },
              })
              it.reservedQty = toReserve
              anyReserved = true
            }
          }
        }
      }

      return tx.salesOrder.update({
        where: { id: so.id },
        data: {
          status: 'CONFIRMED',
          warehouseId,
          stockReserved: anyReserved,
          items: items as any,
        },
      })
    })
  }

  /** Cancels a Sales Order and atomically releases any remaining reserved warehouse stock. */
  async cancelSalesOrder(orgId: string, soId: string, userId: string) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    if (['DELIVERED', 'INVOICED', 'CANCELLED'].includes(so.status)) {
      throw new BadRequestException(`Cannot cancel Sales Order in status ${so.status}`)
    }
    const items: SalesOrderLineItem[] = Array.isArray(so.items) ? (so.items as any[]).map(x => ({ ...x })) : []

    return this.prisma.$transaction(async tx => {
      if (so.stockReserved && so.warehouseId) {
        for (const it of items) {
          const remainingReserved = Math.max(0, Number(it.reservedQty || 0))
          if (it.productId && remainingReserved > 0) {
            const st = await tx.warehouseStock.findFirst({ where: { orgId, warehouseId: so.warehouseId, productId: it.productId } })
            if (st) {
              const release = Math.min(remainingReserved, Number(st.reservedQuantity || 0))
              if (release > 0) {
                await tx.warehouseStock.update({
                  where: { id: st.id },
                  data: { reservedQuantity: { decrement: release } },
                })
                await tx.stockMovement.create({
                  data: {
                    orgId,
                    productId: it.productId,
                    toWarehouseId: so.warehouseId,
                    type: 'RELEASE',
                    quantity: release,
                    reference: so.soNumber,
                    notes: `Released reserved stock from cancelled ${so.soNumber}`,
                    performedById: userId,
                  },
                })
              }
            }
            it.reservedQty = 0
          }
        }
      }
      return tx.salesOrder.update({
        where: { id: so.id },
        data: { status: 'CANCELLED', stockReserved: false, items: items as any },
      })
    })
  }

  /** Creates a Proforma Invoice (advance deposit % or full 100%) linked to the Sales Order. */
  async generateProformaInvoice(orgId: string, soId: string, userId: string, body?: { advancePercent?: number }) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    if (so.status === 'CANCELLED') throw new BadRequestException('Cannot issue Proforma for a cancelled Sales Order')

    const pct = body?.advancePercent !== undefined ? Math.min(100, Math.max(1, Number(body.advancePercent))) : Number(so.advancePercent || 100)
    const ratio = pct / 100
    const rawItems: SalesOrderLineItem[] = Array.isArray(so.items) ? (so.items as any[]) : []
    const proformaItems =
      pct < 100
        ? [
            {
              sku: so.soNumber,
              name: `${pct}% Advance Deposit against Sales Order ${so.soNumber}${so.lpoNumber ? ` (LPO: ${so.lpoNumber})` : ''}`,
              quantity: 1,
              unitPrice: round2(so.totalExclVat * ratio),
              vatRate: so.totalExclVat > 0 ? round2((so.vatAmount / so.totalExclVat) * 100) : 5,
            },
          ]
        : rawItems.map(it => ({
            sku: it.sku,
            name: it.name,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            vatRate: it.vatRate,
          }))

    const inv = await this.invoices.createDirect(
      orgId,
      {
        type: 'PROFORMA',
        salesOrderId: so.id,
        quotationId: so.quotationId,
        contactId: so.contactId,
        currency: so.currency,
        exchangeRateToAed: so.exchangeRateToAed,
        language: so.language,
        poNumber: so.lpoNumber,
        paymentTerms: so.paymentTerms || `${pct}% Advance Payment`,
        customerName: so.customerName,
        customerCompany: so.customerCompany,
        customerPhone: so.customerPhone,
        customerEmail: so.customerEmail,
        customerTrn: so.customerTrn,
        customerAddress: so.customerAddress,
        notes: `Proforma Invoice (${pct}%) for Sales Order ${so.soNumber}`,
        items: proformaItems,
        overrideCreditLimit: true,
      },
      userId,
      'OWNER',
    )
    return inv
  }

  /** Creates a Delivery Order / Gate Pass (supports partial deliveries) and atomically dispatches stock. */
  async createDeliveryOrder(orgId: string, soId: string, userId: string, body: any) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    if (!['CONFIRMED', 'PARTIALLY_DELIVERED'].includes(so.status)) {
      throw new BadRequestException('Sales Order must be CONFIRMED before dispatching a Delivery Order')
    }

    const soItems: SalesOrderLineItem[] = Array.isArray(so.items) ? (so.items as any[]).map(x => ({ ...x })) : []
    if (!soItems.length) throw new BadRequestException('Sales Order has no items to deliver')

    const reqLines: Array<{ index?: number; sku?: string; name?: string; quantity: number; serialNumbers?: string }> =
      Array.isArray(body?.items) && body.items.length > 0
        ? body.items
        : soItems
            .map((it, idx) => ({ index: idx, quantity: Math.max(0, Number(it.quantity) - Number(it.deliveredQty || 0)) }))
            .filter(x => x.quantity > 0)

    if (!reqLines.length) throw new BadRequestException('All items on this Sales Order have already been delivered')

    const dispatchLines: Array<{ soIndex: number; productId?: string | null; sku?: string | null; name: string; quantity: number; serialNumbers?: string | null }> = []
    for (const line of reqLines) {
      const idx = typeof line.index === 'number' ? line.index : soItems.findIndex(x => (line.sku && x.sku === line.sku) || x.name === line.name)
      if (idx < 0 || idx >= soItems.length) throw new BadRequestException('Delivery item does not match Sales Order lines')
      const soItem = soItems[idx]
      const remaining = Math.max(0, Number(soItem.quantity) - Number(soItem.deliveredQty || 0))
      const qty = Math.round(Number(line.quantity || 0))
      if (qty <= 0) continue
      if (qty > remaining) {
        throw new BadRequestException(`Cannot deliver ${qty} of "${soItem.name}" — only ${remaining} unit(s) remaining`)
      }
      dispatchLines.push({
        soIndex: idx,
        productId: soItem.productId || null,
        sku: soItem.sku || null,
        name: soItem.name,
        quantity: qty,
        serialNumbers: line.serialNumbers ? String(line.serialNumbers).trim().slice(0, 200) : null,
      })
    }

    if (!dispatchLines.length) throw new BadRequestException('Enter at least one delivery quantity greater than zero')

    const { doNumber, gatePassNumber } = await this.nextDoNumber(orgId)
    const podToken = randomBytes(20).toString('hex')
    const warehouseId = body?.warehouseId || so.warehouseId || null
    const now = new Date()

    return this.prisma.$transaction(async tx => {
      // Update SO deliveredQty + deduct WarehouseStock quantity & reservedQuantity
      for (const dl of dispatchLines) {
        const soItem = soItems[dl.soIndex]
        soItem.deliveredQty = Number(soItem.deliveredQty || 0) + dl.quantity
        const decReserve = Math.min(dl.quantity, Number(soItem.reservedQty || 0))
        soItem.reservedQty = Math.max(0, Number(soItem.reservedQty || 0) - decReserve)

        if (warehouseId && dl.productId) {
          const st = await tx.warehouseStock.findFirst({ where: { orgId, warehouseId, productId: dl.productId } })
          if (st) {
            const actualDeduct = Math.min(dl.quantity, Number(st.quantity || 0))
            const actualRelease = Math.min(decReserve, Number(st.reservedQuantity || 0))
            await tx.warehouseStock.update({
              where: { id: st.id },
              data: {
                ...(actualDeduct > 0 ? { quantity: { decrement: actualDeduct } } : {}),
                ...(actualRelease > 0 ? { reservedQuantity: { decrement: actualRelease } } : {}),
              },
            })
            await tx.stockMovement.create({
              data: {
                orgId,
                productId: dl.productId,
                fromWarehouseId: warehouseId,
                type: 'DISPATCH',
                quantity: dl.quantity,
                reference: doNumber,
                notes: `Dispatched under ${doNumber} / Gate Pass ${gatePassNumber} for ${so.soNumber}`,
                performedById: userId,
              },
            })
          }
        }
      }

      const allDelivered = soItems.every(x => Number(x.deliveredQty || 0) >= Number(x.quantity))
      await tx.salesOrder.update({
        where: { id: so.id },
        data: {
          status: allDelivered ? 'DELIVERED' : 'PARTIALLY_DELIVERED',
          stockReserved: soItems.some(x => Number(x.reservedQty || 0) > 0),
          items: soItems as any,
        },
      })

      return tx.deliveryOrder.create({
        data: {
          orgId,
          doNumber,
          gatePassNumber,
          salesOrderId: so.id,
          warehouseId,
          contactId: so.contactId,
          status: 'DISPATCHED',
          vehiclePlate: body?.vehiclePlate ? String(body.vehiclePlate).trim().slice(0, 40) : null,
          driverName: body?.driverName ? String(body.driverName).trim().slice(0, 100) : null,
          driverPhone: body?.driverPhone ? String(body.driverPhone).trim().slice(0, 40) : null,
          deliveryAddress: body?.deliveryAddress ? String(body.deliveryAddress).trim().slice(0, 300) : so.customerAddress,
          dispatchedAt: now,
          items: dispatchLines.map(({ sku, name, quantity, serialNumbers, productId }) => ({
            productId,
            sku,
            name,
            quantity,
            serialNumbers,
          })) as any,
          podToken,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          createdById: userId,
        },
      })
    })
  }

  /** Records Proof of Delivery (POD) signature internally or via mobile customer link `/pod/[token]`. */
  async recordPodSignature(orgId: string, doId: string, body: any, clientIp?: string) {
    const order = await this.prisma.deliveryOrder.findFirst({ where: { id: doId, orgId }, include: { salesOrder: true } })
    if (!order) throw new NotFoundException('Delivery Order not found')
    return this.applyPodSign(order, body, clientIp)
  }

  async getPublicPodView(token: string) {
    const clean = String(token || '').trim()
    if (!/^[a-f0-9]{32,64}$/i.test(clean)) throw new NotFoundException('Delivery POD link is invalid')
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { podToken: clean },
      include: {
        salesOrder: { select: { soNumber: true, lpoNumber: true, customerCompany: true, customerName: true } },
        warehouse: { select: { name: true, city: true } },
      },
    })
    if (!order) throw new NotFoundException('Delivery POD link is invalid')
    const org = await this.prisma.organization.findUnique({
      where: { id: order.orgId },
      select: { name: true, phone: true, email: true, address: true },
    })
    return {
      doNumber: order.doNumber,
      gatePassNumber: order.gatePassNumber,
      soNumber: order.salesOrder?.soNumber,
      lpoNumber: order.salesOrder?.lpoNumber,
      status: order.status,
      vehiclePlate: order.vehiclePlate,
      driverName: order.driverName,
      driverPhone: order.driverPhone,
      deliveryAddress: order.deliveryAddress,
      warehouseName: order.warehouse?.name || null,
      dispatchedAt: order.dispatchedAt,
      deliveredAt: order.deliveredAt,
      customer: {
        company: order.salesOrder?.customerCompany || null,
        name: order.salesOrder?.customerName || null,
      },
      org,
      items: Array.isArray(order.items) ? order.items : [],
      pod: order.podSignedAt
        ? {
            signedByName: order.podSignedByName,
            signedByPhone: order.podSignedByPhone,
            signedAt: order.podSignedAt,
            signatureDataUrl: order.podSignatureDataUrl,
            notes: order.podNotes,
          }
        : null,
    }
  }

  async signPublicPod(token: string, body: any, clientIp?: string) {
    const clean = String(token || '').trim()
    if (!/^[a-f0-9]{32,64}$/i.test(clean)) throw new NotFoundException('Delivery POD link is invalid')
    const order = await this.prisma.deliveryOrder.findUnique({ where: { podToken: clean }, include: { salesOrder: true } })
    if (!order) throw new NotFoundException('Delivery POD link is invalid')
    await this.applyPodSign(order, body, clientIp)
    return this.getPublicPodView(clean)
  }

  private async applyPodSign(order: any, body: any, clientIp?: string) {
    if (order.status === 'CANCELLED') throw new BadRequestException('Cannot sign a cancelled Delivery Order')
    const signedByName = String(body?.signedByName || '').trim().slice(0, 120)
    if (!signedByName) throw new BadRequestException('Receiver full name is required for Proof of Delivery')
    const signedByPhone = body?.signedByPhone ? String(body.signedByPhone).trim().slice(0, 40) : null
    const signatureDataUrl = validatePodSignature(body?.signatureDataUrl)
    const podPhotoDataUrl = validateAttachmentDataUrl(body?.podPhotoDataUrl, 'POD Photo')
    const podNotes = body?.notes ? String(body.notes).trim().slice(0, 500) : null
    const now = new Date()

    const updated = await this.prisma.deliveryOrder.update({
      where: { id: order.id },
      data: {
        status: 'DELIVERED',
        deliveredAt: now,
        podSignedByName: signedByName,
        podSignedByPhone: signedByPhone,
        podSignatureDataUrl: signatureDataUrl,
        podPhotoDataUrl,
        podNotes,
        podSignedAt: now,
        podIp: clientIp ? String(clientIp).slice(0, 64) : null,
      },
    })

    if (order.createdById) {
      await this.notifications
        .create(
          order.orgId,
          order.createdById,
          'SYSTEM',
          `Delivery POD Signed: ${order.doNumber}`,
          `${signedByName} confirmed receipt for ${order.doNumber} (SO ${order.salesOrder?.soNumber || ''}).`,
        )
        .catch(() => undefined)
    }
    try {
      const engine = this.moduleRef?.get(AutomationEngineService, { strict: false })
      engine?.evaluate({
        type: 'DELIVERY_POD_SIGNED',
        orgId: order.orgId,
        eventId: `pod-signed:${order.id}`,
        contactId: order.contactId || undefined,
        reference: order.doNumber,
        entityTitle: `Delivery ${order.doNumber} (SO ${order.salesOrder?.soNumber || ''})`.trim(),
        status: 'DELIVERED',
      }).catch(() => undefined)
    } catch {}
    return updated
  }

  /** Converts a Sales Order into a Final UAE FTA Tax Invoice. */
  async convertToTaxInvoice(orgId: string, soId: string, userId: string, userRole?: string, body?: any) {
    const so = await this.prisma.salesOrder.findFirst({ where: { id: soId, orgId } })
    if (!so) throw new NotFoundException('Sales Order not found')
    if (so.status === 'CANCELLED') throw new BadRequestException('Cannot invoice a cancelled Sales Order')

    const items: SalesOrderLineItem[] = Array.isArray(so.items) ? (so.items as any[]) : []
    const inv = await this.invoices.createDirect(
      orgId,
      {
        type: 'TAX_INVOICE',
        salesOrderId: so.id,
        quotationId: so.quotationId,
        contactId: so.contactId,
        currency: body?.currency || so.currency,
        exchangeRateToAed: body?.exchangeRateToAed ?? so.exchangeRateToAed,
        language: body?.language || so.language,
        poNumber: so.lpoNumber,
        paymentTerms: so.paymentTerms,
        dueDate: body?.dueDate,
        customerName: so.customerName,
        customerCompany: so.customerCompany,
        customerPhone: so.customerPhone,
        customerEmail: so.customerEmail,
        customerTrn: so.customerTrn,
        customerAddress: so.customerAddress,
        discountAmount: so.discountAmount,
        notes: body?.notes || so.notes || `Tax Invoice for Sales Order ${so.soNumber}`,
        overrideCreditLimit: Boolean(body?.overrideCreditLimit),
        items: items.map(it => ({
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          vatRate: it.vatRate,
        })),
      },
      userId,
      userRole,
    )

    await this.prisma.salesOrder.update({ where: { id: so.id }, data: { status: 'INVOICED' } })
    return inv
  }

  async renderDeliveryOrderPdf(orgId: string, doId: string, language?: 'EN' | 'EN_AR') {
    const [order, org, tpl] = await Promise.all([
      this.prisma.deliveryOrder.findFirst({
        where: { id: doId, orgId },
        include: { salesOrder: true, warehouse: true },
      }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({ where: { orgId } }),
    ])
    if (!order) throw new NotFoundException('Delivery Order not found')

    const buffer = await this.doPdf.render({
      language: language || (order.salesOrder?.language === 'EN_AR' ? 'EN_AR' : 'EN'),
      doNumber: order.doNumber,
      gatePassNumber: order.gatePassNumber,
      soNumber: order.salesOrder?.soNumber || '—',
      lpoNumber: order.salesOrder?.lpoNumber || null,
      status: order.status,
      dispatchedAt: order.dispatchedAt,
      deliveredAt: order.deliveredAt,
      vehiclePlate: order.vehiclePlate,
      driverName: order.driverName,
      driverPhone: order.driverPhone,
      warehouseName: order.warehouse?.name || null,
      deliveryAddress: order.deliveryAddress || order.salesOrder?.customerAddress || null,
      notes: order.notes,
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn,
        tradeLicenseNumber: org?.tradeLicenseNumber,
        phone: org?.phone,
        email: org?.email,
        address: org?.address,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      customer: {
        name: order.salesOrder?.customerName,
        company: order.salesOrder?.customerCompany,
        phone: order.salesOrder?.customerPhone,
        email: order.salesOrder?.customerEmail,
        address: order.salesOrder?.customerAddress,
      },
      items: Array.isArray(order.items) ? (order.items as any[]) : [],
      pod: order.podSignedAt
        ? {
            signedByName: order.podSignedByName || 'Customer',
            signedByPhone: order.podSignedByPhone,
            signedAt: order.podSignedAt,
            signatureDataUrl: order.podSignatureDataUrl,
            notes: order.podNotes,
          }
        : null,
    })
    const safeNum = String(order.doNumber || 'delivery-order').replace(/[^A-Za-z0-9_-]/g, '-')
    return { buffer, fileName: `${safeNum}.pdf` }
  }
}
