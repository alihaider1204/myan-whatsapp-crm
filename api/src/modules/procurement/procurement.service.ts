import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import {
  INCOTERMS,
  PO_STATUSES,
  PurchaseOrderItemComputed,
  SUPPLIER_TYPES,
  applyGoodsReceipt,
  classifyEtaUrgency,
  computePurchaseOrderTotals,
  computeWeightedAverageCost,
  normalizeSupplierCode,
} from './procurement.util'
import { ProcurementPdfService } from './procurement-pdf.service'

@Injectable()
export class ProcurementService {
  constructor(
    private prisma: PrismaService,
    private pdf: ProcurementPdfService,
  ) {}

  // ── 1. Suppliers Directory ────────────────────────────────────────────────

  async listSuppliers(orgId: string, query?: { search?: string; country?: string; supplierType?: string }) {
    const where: any = { orgId, isActive: true }
    if (query?.country && query.country.trim()) {
      where.country = { equals: query.country.trim(), mode: 'insensitive' }
    }
    if (query?.supplierType && SUPPLIER_TYPES.includes(query.supplierType.toUpperCase() as any)) {
      where.supplierType = query.supplierType.toUpperCase()
    }
    if (query?.search && query.search.trim()) {
      const q = query.search.trim()
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { code: { contains: q, mode: 'insensitive' } },
        { country: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
        { contactPerson: { contains: q, mode: 'insensitive' } },
      ]
    }

    const data = await this.prisma.supplier.findMany({
      where,
      include: { _count: { select: { purchaseOrders: true } } },
      orderBy: [{ name: 'asc' }],
      take: 250,
    })
    return { data }
  }

  async createSupplier(orgId: string, body: any) {
    const name = String(body?.name || '').trim().slice(0, 140)
    if (name.length < 2) throw new BadRequestException('Supplier name must be at least 2 characters')
    const rawType = String(body?.supplierType || 'OVERSEAS_FACTORY').toUpperCase()
    const supplierType = SUPPLIER_TYPES.includes(rawType as any) ? rawType : 'OVERSEAS_FACTORY'
    const country = String(body?.country || 'China').trim().slice(0, 80) || 'China'
    const defaultCurrency = String(body?.defaultCurrency || 'USD').trim().toUpperCase().slice(0, 6) || 'USD'
    const leadTimeDays = Math.max(0, Math.min(365, Math.round(Number(body?.leadTimeDays ?? 30) || 30)))

    const baseCode = normalizeSupplierCode(name, body?.code)
    let code = baseCode
    for (let i = 1; i <= 20; i++) {
      const exists = await this.prisma.supplier.findUnique({ where: { orgId_code: { orgId, code } }, select: { id: true } })
      if (!exists) break
      code = `${baseCode.slice(0, 20)}-${i}`
    }

    return this.prisma.supplier.create({
      data: {
        orgId,
        name,
        code,
        supplierType,
        country,
        city: body?.city ? String(body.city).trim().slice(0, 80) : null,
        contactPerson: body?.contactPerson ? String(body.contactPerson).trim().slice(0, 100) : null,
        phone: body?.phone ? String(body.phone).trim().slice(0, 40) : null,
        email: body?.email ? String(body.email).trim().slice(0, 120) : null,
        website: body?.website ? String(body.website).trim().slice(0, 180) : null,
        trn: body?.trn ? String(body.trn).trim().slice(0, 40) : null,
        paymentTerms: body?.paymentTerms ? String(body.paymentTerms).trim().slice(0, 160) : null,
        defaultCurrency,
        leadTimeDays,
        bankDetails: body?.bankDetails ? String(body.bankDetails).trim().slice(0, 500) : null,
        notes: body?.notes ? String(body.notes).trim().slice(0, 600) : null,
        isActive: true,
      },
    })
  }

  async updateSupplier(orgId: string, id: string, body: any) {
    const existing = await this.prisma.supplier.findFirst({ where: { id, orgId } })
    if (!existing) throw new NotFoundException('Supplier not found')

    const data: any = {}
    if (body?.name !== undefined) {
      const name = String(body.name).trim().slice(0, 140)
      if (name.length < 2) throw new BadRequestException('Supplier name must be at least 2 characters')
      data.name = name
    }
    if (body?.supplierType !== undefined) {
      const st = String(body.supplierType).toUpperCase()
      if (SUPPLIER_TYPES.includes(st as any)) data.supplierType = st
    }
    if (body?.country !== undefined) data.country = String(body.country).trim().slice(0, 80) || existing.country
    if (body?.city !== undefined) data.city = body.city ? String(body.city).trim().slice(0, 80) : null
    if (body?.contactPerson !== undefined) data.contactPerson = body.contactPerson ? String(body.contactPerson).trim().slice(0, 100) : null
    if (body?.phone !== undefined) data.phone = body.phone ? String(body.phone).trim().slice(0, 40) : null
    if (body?.email !== undefined) data.email = body.email ? String(body.email).trim().slice(0, 120) : null
    if (body?.website !== undefined) data.website = body.website ? String(body.website).trim().slice(0, 180) : null
    if (body?.trn !== undefined) data.trn = body.trn ? String(body.trn).trim().slice(0, 40) : null
    if (body?.paymentTerms !== undefined) data.paymentTerms = body.paymentTerms ? String(body.paymentTerms).trim().slice(0, 160) : null
    if (body?.defaultCurrency !== undefined) data.defaultCurrency = String(body.defaultCurrency).trim().toUpperCase().slice(0, 6) || existing.defaultCurrency
    if (body?.leadTimeDays !== undefined) data.leadTimeDays = Math.max(0, Math.min(365, Math.round(Number(body.leadTimeDays) || 0)))
    if (body?.bankDetails !== undefined) data.bankDetails = body.bankDetails ? String(body.bankDetails).trim().slice(0, 500) : null
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 600) : null

    return this.prisma.supplier.update({ where: { id: existing.id }, data })
  }

  async deleteSupplier(orgId: string, id: string) {
    const existing = await this.prisma.supplier.findFirst({
      where: { id, orgId },
      include: { _count: { select: { purchaseOrders: true } } },
    })
    if (!existing) throw new NotFoundException('Supplier not found')
    if (existing._count.purchaseOrders > 0) {
      await this.prisma.supplier.update({ where: { id: existing.id }, data: { isActive: false } })
      return { archived: true, message: 'Supplier archived (linked purchase orders preserved)' }
    }
    await this.prisma.supplier.delete({ where: { id: existing.id } })
    return { deleted: true, message: 'Supplier deleted' }
  }

  // ── 2. Purchase Orders, Shipment ETA & Landed Cost ────────────────────────

  private async nextPoNumber(orgId: string) {
    const year = new Date().getUTCFullYear()
    const count = await this.prisma.purchaseOrder.count({ where: { orgId } })
    for (let i = 1; i <= 25; i++) {
      const candidate = `PO-${year}-${String(count + i).padStart(4, '0')}`
      const exists = await this.prisma.purchaseOrder.findUnique({
        where: { orgId_poNumber: { orgId, poNumber: candidate } },
        select: { id: true },
      })
      if (!exists) return candidate
    }
    return `PO-${year}-${Date.now().toString().slice(-6)}`
  }

  async listPurchaseOrders(orgId: string, query?: { status?: string; supplierId?: string }) {
    const where: any = { orgId }
    if (query?.status && PO_STATUSES.includes(query.status.toUpperCase() as any)) {
      where.status = query.status.toUpperCase()
    }
    if (query?.supplierId) where.supplierId = query.supplierId

    const rows = await this.prisma.purchaseOrder.findMany({
      where,
      include: {
        supplier: { select: { id: true, name: true, code: true, country: true, supplierType: true } },
        warehouse: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    })

    const now = new Date()
    let activeCount = 0
    let inTransitCount = 0
    let totalLandedActive = 0
    let arrivingSoonCount = 0

    const data = rows.map(po => {
      const etaUrgency = classifyEtaUrgency(po.expectedEta, po.status, now)
      if (!['RECEIVED', 'CANCELLED'].includes(po.status)) {
        activeCount++
        totalLandedActive += Number(po.totalLandedBase || 0)
      }
      if (po.status === 'IN_TRANSIT') inTransitCount++
      if (etaUrgency === 'ARRIVING_SOON' || etaUrgency === 'DELAYED') arrivingSoonCount++
      return { ...po, etaUrgency }
    })

    return {
      data,
      summary: {
        totalCount: data.length,
        activeCount,
        inTransitCount,
        arrivingSoonCount,
        totalLandedActive: Number(totalLandedActive.toFixed(2)),
      },
    }
  }

  async createPurchaseOrder(orgId: string, userId: string, body: any) {
    const supplierId = String(body?.supplierId || '').trim()
    if (!supplierId) throw new BadRequestException('Supplier is required')
    const supplier = await this.prisma.supplier.findFirst({ where: { id: supplierId, orgId } })
    if (!supplier) throw new NotFoundException('Supplier not found')

    let warehouseId: string | null = body?.warehouseId ? String(body.warehouseId).trim() : null
    if (warehouseId) {
      const wh = await this.prisma.warehouse.findFirst({ where: { id: warehouseId, orgId }, select: { id: true } })
      if (!wh) throw new NotFoundException('Destination warehouse not found')
    }

    const rawItems = Array.isArray(body?.items) ? body.items : []
    const calc = computePurchaseOrderTotals(rawItems, {
      fxRateToBase: body?.fxRateToBase ?? (String(body?.currency || supplier.defaultCurrency).toUpperCase() === 'AED' ? 1 : 3.6725),
      shippingCost: body?.shippingCost,
      customsDuty: body?.customsDuty,
      otherLandedCost: body?.otherLandedCost,
    })
    if (!calc.items.length) throw new BadRequestException('Add at least one item to the purchase order')

    const incRaw = String(body?.incoterms || 'FOB').toUpperCase()
    const incoterms = INCOTERMS.includes(incRaw as any) ? incRaw : 'FOB'
    const currency = String(body?.currency || supplier.defaultCurrency || 'USD').trim().toUpperCase().slice(0, 6)
    const expectedEta = body?.expectedEta ? new Date(body.expectedEta) : null
    if (expectedEta && Number.isNaN(expectedEta.getTime())) {
      throw new BadRequestException('Invalid expected ETA date')
    }

    const poNumber = await this.nextPoNumber(orgId)
    return this.prisma.purchaseOrder.create({
      data: {
        orgId,
        supplierId: supplier.id,
        warehouseId,
        poNumber,
        status: 'DRAFT',
        currency,
        fxRateToBase: calc.fxRateToBase,
        incoterms,
        expectedEta,
        containerNumber: body?.containerNumber ? String(body.containerNumber).trim().slice(0, 60) : null,
        vesselOrCarrier: body?.vesselOrCarrier ? String(body.vesselOrCarrier).trim().slice(0, 120) : null,
        portOfDischarge: body?.portOfDischarge ? String(body.portOfDischarge).trim().slice(0, 120) : 'Jebel Ali, Dubai',
        fobSubtotal: calc.fobSubtotal,
        shippingCost: calc.shippingCost,
        customsDuty: calc.customsDuty,
        otherLandedCost: calc.otherLandedCost,
        totalLandedBase: calc.totalLandedBase,
        notes: body?.notes ? String(body.notes).trim().slice(0, 800) : null,
        items: calc.items as any,
        createdById: userId,
      },
      include: {
        supplier: { select: { id: true, name: true, code: true, country: true } },
        warehouse: { select: { id: true, name: true, code: true } },
      },
    })
  }

  async updatePurchaseOrder(orgId: string, id: string, body: any) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, orgId } })
    if (!po) throw new NotFoundException('Purchase order not found')
    if (po.status === 'RECEIVED' || po.status === 'CANCELLED') {
      throw new BadRequestException('Completed or cancelled purchase orders cannot be modified')
    }

    const data: any = {}
    if (body?.status !== undefined) {
      const nextSt = String(body.status).toUpperCase()
      if (!['DRAFT', 'SENT', 'IN_TRANSIT', 'CANCELLED'].includes(nextSt)) {
        throw new BadRequestException('Use Receive Goods (GRN) to mark a purchase order as received')
      }
      data.status = nextSt
    }
    if (body?.expectedEta !== undefined) {
      data.expectedEta = body.expectedEta ? new Date(body.expectedEta) : null
    }
    if (body?.containerNumber !== undefined) data.containerNumber = body.containerNumber ? String(body.containerNumber).trim().slice(0, 60) : null
    if (body?.vesselOrCarrier !== undefined) data.vesselOrCarrier = body.vesselOrCarrier ? String(body.vesselOrCarrier).trim().slice(0, 120) : null
    if (body?.portOfDischarge !== undefined) data.portOfDischarge = body.portOfDischarge ? String(body.portOfDischarge).trim().slice(0, 120) : null
    if (body?.notes !== undefined) data.notes = body.notes ? String(body.notes).trim().slice(0, 800) : null

    const recalcNeeded =
      body?.shippingCost !== undefined ||
      body?.customsDuty !== undefined ||
      body?.otherLandedCost !== undefined ||
      body?.fxRateToBase !== undefined

    if (recalcNeeded) {
      const calc = computePurchaseOrderTotals(Array.isArray(po.items) ? (po.items as any[]) : [], {
        fxRateToBase: body?.fxRateToBase ?? po.fxRateToBase,
        shippingCost: body?.shippingCost ?? po.shippingCost,
        customsDuty: body?.customsDuty ?? po.customsDuty,
        otherLandedCost: body?.otherLandedCost ?? po.otherLandedCost,
      })
      data.fxRateToBase = calc.fxRateToBase
      data.shippingCost = calc.shippingCost
      data.customsDuty = calc.customsDuty
      data.otherLandedCost = calc.otherLandedCost
      data.totalLandedBase = calc.totalLandedBase
      data.items = calc.items as any
    }

    return this.prisma.purchaseOrder.update({
      where: { id: po.id },
      data,
      include: {
        supplier: { select: { id: true, name: true, code: true, country: true } },
        warehouse: { select: { id: true, name: true, code: true } },
      },
    })
  }

  /**
   * Atomic Goods Receipt Note (GRN):
   * 1. Updates PO line qtyReceived & status (PARTIAL_RECEIVED / RECEIVED)
   * 2. Increments WarehouseStock in target warehouse
   * 3. Updates Product.stockQuantity and Product.purchaseCost via Weighted Average Cost (WAC)
   * 4. Logs immutable StockMovement audit entry
   */
  async receiveGoods(
    orgId: string,
    poId: string,
    userId: string,
    body?: { warehouseId?: string; receipts?: Array<{ index: number; qtyToReceive: number }>; notes?: string },
  ) {
    return this.prisma.$transaction(async tx => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: poId, orgId },
        include: { supplier: { select: { name: true } } },
      })
      if (!po) throw new NotFoundException('Purchase order not found')
      if (po.status === 'CANCELLED') throw new BadRequestException('Cannot receive goods on a cancelled purchase order')
      if (po.status === 'RECEIVED') throw new BadRequestException('Purchase order has already been fully received')

      // Resolve destination warehouse (explicit -> PO default -> org default -> auto-create main)
      let targetWarehouseId = body?.warehouseId || po.warehouseId
      if (targetWarehouseId) {
        const wh = await tx.warehouse.findFirst({ where: { id: targetWarehouseId, orgId }, select: { id: true } })
        if (!wh) throw new NotFoundException('Destination warehouse not found')
      } else {
        let defWh = await tx.warehouse.findFirst({ where: { orgId, isActive: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] })
        if (!defWh) {
          defWh = await tx.warehouse.create({
            data: { orgId, name: 'Main Warehouse', code: 'MAIN', isDefault: true, isActive: true },
          })
        }
        targetWarehouseId = defWh.id
      }

      let receiptResult: ReturnType<typeof applyGoodsReceipt>
      try {
        receiptResult = applyGoodsReceipt(
          (Array.isArray(po.items) ? po.items : []) as unknown as PurchaseOrderItemComputed[],
          Array.isArray(body?.receipts) ? body.receipts : [],
        )
      } catch (err) {
        throw new BadRequestException((err as Error)?.message || 'Invalid goods receipt quantities')
      }

      const stockedUpdates: Array<{ productId: string; sku: string; qtyReceived: number; newStock: number; newCostPrice: number }> = []

      for (const entry of receiptResult.receivedNow) {
        const productId = entry.item.productId
        if (!productId) continue

        const product = await tx.product.findFirst({
          where: { id: productId, orgId },
          select: { id: true, sku: true, stockQuantity: true, purchaseCost: true },
        })
        if (!product) continue

        await tx.warehouseStock.upsert({
          where: { warehouseId_productId: { warehouseId: targetWarehouseId, productId: product.id } },
          create: { orgId, warehouseId: targetWarehouseId, productId: product.id, quantity: entry.qty },
          update: { quantity: { increment: entry.qty } },
        })

        const newCostPrice = computeWeightedAverageCost(
          product.stockQuantity,
          product.purchaseCost,
          entry.qty,
          entry.item.landedUnitCostBase,
        )
        const nextTotalStock = Math.max(0, Number(product.stockQuantity || 0)) + entry.qty

        await tx.product.update({
          where: { id: product.id },
          data: {
            stockQuantity: nextTotalStock,
            purchaseCost: newCostPrice,
            stockAvailability: nextTotalStock > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK',
          },
        })

        await tx.stockMovement.create({
          data: {
            orgId,
            productId: product.id,
            toWarehouseId: targetWarehouseId,
            type: 'ADJUST_IN',
            quantity: entry.qty,
            reference: po.poNumber,
            notes: body?.notes?.trim() || `GRN received from ${po.supplier?.name || 'Supplier'} (Landed ${entry.item.landedUnitCostBase})`,
            performedById: userId,
          },
        })

        stockedUpdates.push({
          productId: product.id,
          sku: product.sku,
          qtyReceived: entry.qty,
          newStock: nextTotalStock,
          newCostPrice,
        })
      }

      const updatedPo = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          warehouseId: targetWarehouseId,
          items: receiptResult.items as any,
          status: receiptResult.nextStatus,
          receivedAt: receiptResult.allReceived ? new Date() : po.receivedAt,
        },
        include: {
          supplier: { select: { id: true, name: true, code: true, country: true } },
          warehouse: { select: { id: true, name: true, code: true } },
        },
      })

      return {
        purchaseOrder: updatedPo,
        totalReceivedThisBatch: receiptResult.totalReceivedThisBatch,
        stockedUpdates,
      }
    })
  }

  async deletePurchaseOrder(orgId: string, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, orgId } })
    if (!po) throw new NotFoundException('Purchase order not found')
    if (po.status === 'RECEIVED' || po.status === 'PARTIAL_RECEIVED') {
      throw new BadRequestException('Cannot delete a purchase order that has received stock into inventory')
    }
    await this.prisma.purchaseOrder.delete({ where: { id: po.id } })
    return { deleted: true, message: 'Purchase order deleted' }
  }

  async renderPurchaseOrderPdf(
    orgId: string,
    id: string,
    docType: 'po' | 'grn' = 'po',
    lang: 'EN' | 'EN_AR' = 'EN',
  ) {
    const [po, org, tpl] = await Promise.all([
      this.prisma.purchaseOrder.findFirst({
        where: { id, orgId },
        include: { supplier: true, warehouse: { select: { name: true } } },
      }),
      this.prisma.organization.findUnique({ where: { id: orgId } }),
      this.prisma.quotationTemplate.findUnique({
        where: { orgId },
        select: { companyDisplayName: true, primaryColor: true, accentColor: true },
      }),
    ])
    if (!po) throw new NotFoundException('Purchase order not found')

    const buffer = await this.pdf.render({
      docType,
      language: lang,
      poNumber: po.poNumber,
      status: po.status,
      currency: po.currency,
      baseCurrency: org?.currency || 'AED',
      fxRateToBase: po.fxRateToBase,
      incoterms: po.incoterms,
      orderDate: po.orderDate,
      expectedEta: po.expectedEta,
      receivedAt: po.receivedAt,
      containerNumber: po.containerNumber,
      vesselOrCarrier: po.vesselOrCarrier,
      portOfDischarge: po.portOfDischarge,
      fobSubtotal: po.fobSubtotal,
      shippingCost: po.shippingCost,
      customsDuty: po.customsDuty,
      otherLandedCost: po.otherLandedCost,
      totalLandedBase: po.totalLandedBase,
      notes: po.notes,
      org: {
        name: tpl?.companyDisplayName || org?.name || 'Company',
        trn: org?.trn,
        phone: org?.phone,
        email: org?.email,
        address: org?.address,
        primaryColor: tpl?.primaryColor,
        accentColor: tpl?.accentColor,
      },
      supplier: po.supplier,
      warehouseName: po.warehouse?.name,
      items: (Array.isArray(po.items) ? po.items : []) as unknown as PurchaseOrderItemComputed[],
    })

    const prefix = docType === 'grn' ? 'GRN' : 'PO'
    return {
      buffer,
      fileName: `${prefix}-${po.poNumber}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`,
    }
  }
}
