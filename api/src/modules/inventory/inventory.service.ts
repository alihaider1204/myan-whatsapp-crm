import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'

const MAX_QTY = 1_000_000

export function computeAvailableStock(quantity: number, reservedQuantity: number): number {
  const q = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0
  const r = Number.isFinite(reservedQuantity) ? Math.max(0, Math.floor(reservedQuantity)) : 0
  return Math.max(0, q - r)
}

export function deriveStockAvailability(totalAvailable: number, minStock = 0): 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
  const avail = Number.isFinite(totalAvailable) ? Math.floor(totalAvailable) : 0
  const min = Number.isFinite(minStock) ? Math.max(0, Math.floor(minStock)) : 0
  if (avail <= 0) return 'OUT_OF_STOCK'
  if (min > 0 && avail <= min) return 'LOW_STOCK'
  return 'IN_STOCK'
}

export function normalizeWarehouseCode(raw: string | undefined | null, fallbackName: string): string {
  const src = (raw && String(raw).trim()) || String(fallbackName || 'WH')
  const cleaned = src.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20)
  return cleaned || 'WH-01'
}

function parsePositiveInt(raw: unknown, label: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0 || n > MAX_QTY) {
    throw new BadRequestException(`${label} must be a whole number between 1 and ${MAX_QTY}`)
  }
  return n
}

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService) {}

  private async syncProductStockTx(tx: any, orgId: string, productId: string) {
    const [stocks, product] = await Promise.all([
      tx.warehouseStock.findMany({
        where: { orgId, productId },
        select: { quantity: true, reservedQuantity: true },
      }),
      tx.product.findFirst({ where: { id: productId, orgId }, select: { id: true, minStock: true } }),
    ])
    if (!product) return
    let totalQty = 0
    let totalAvail = 0
    for (const s of stocks) {
      totalQty += Math.max(0, s.quantity)
      totalAvail += computeAvailableStock(s.quantity, s.reservedQuantity)
    }
    const availability = deriveStockAvailability(totalAvail, product.minStock)
    await tx.product.update({
      where: { id: product.id },
      data: { stockQuantity: totalQty, stockAvailability: availability },
    })
  }

  /** Single batched Promise.all — ZERO N+1 queries and zero cost-price leak. */
  async getOverview(orgId: string, query?: { warehouseId?: string; search?: string }) {
    const [warehouses, products, stocks, movements] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { orgId, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.product.findMany({
        where: {
          orgId,
          isActive: true,
          ...(query?.search?.trim()
            ? {
                OR: [
                  { name: { contains: query.search.trim(), mode: 'insensitive' } },
                  { sku: { contains: query.search.trim(), mode: 'insensitive' } },
                  { brand: { contains: query.search.trim(), mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          sku: true,
          name: true,
          brand: true,
          category: true,
          sellingPrice: true,
          currency: true,
          stockQuantity: true,
          minStock: true,
          stockAvailability: true,
        },
        orderBy: { name: 'asc' },
        take: 300,
      }),
      this.prisma.warehouseStock.findMany({
        where: {
          orgId,
          ...(query?.warehouseId ? { warehouseId: query.warehouseId } : {}),
        },
        include: {
          warehouse: { select: { id: true, name: true, code: true, city: true } },
          product: { select: { id: true, sku: true, name: true, minStock: true, currency: true } },
        },
      }),
      this.prisma.stockMovement.findMany({
        where: { orgId },
        include: {
          product: { select: { id: true, sku: true, name: true } },
          fromWarehouse: { select: { id: true, name: true, code: true } },
          toWarehouse: { select: { id: true, name: true, code: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ])

    let totalOnHand = 0
    let totalReserved = 0
    let lowStockCount = 0
    const whTotals = new Map<string, { onHand: number; reserved: number; available: number; skuCount: number }>()

    const enrichedStocks = stocks.map(s => {
      const available = computeAvailableStock(s.quantity, s.reservedQuantity)
      const status = deriveStockAvailability(available, s.reorderPoint || s.product.minStock)
      totalOnHand += s.quantity
      totalReserved += s.reservedQuantity
      if (status === 'LOW_STOCK' || status === 'OUT_OF_STOCK') lowStockCount++
      const cur = whTotals.get(s.warehouseId) || { onHand: 0, reserved: 0, available: 0, skuCount: 0 }
      cur.onHand += s.quantity
      cur.reserved += s.reservedQuantity
      cur.available += available
      cur.skuCount += 1
      whTotals.set(s.warehouseId, cur)
      return { ...s, available, status }
    })

    const warehousesWithTotals = warehouses.map(w => ({
      ...w,
      stats: whTotals.get(w.id) || { onHand: 0, reserved: 0, available: 0, skuCount: 0 },
    }))

    return {
      warehouses: warehousesWithTotals,
      products,
      stocks: enrichedStocks,
      movements,
      summary: {
        warehouseCount: warehouses.length,
        totalOnHand,
        totalReserved,
        totalAvailable: Math.max(0, totalOnHand - totalReserved),
        lowStockCount,
      },
    }
  }

  async createWarehouse(orgId: string, body: any) {
    const name = String(body?.name || '').trim().slice(0, 120)
    if (!name) throw new BadRequestException('Warehouse name is required')
    const code = normalizeWarehouseCode(body?.code, name)
    const isDefault = Boolean(body?.isDefault)

    const existing = await this.prisma.warehouse.findUnique({ where: { orgId_code: { orgId, code } }, select: { id: true } })
    if (existing) throw new BadRequestException(`Warehouse code "${code}" already exists`)

    return this.prisma.$transaction(async tx => {
      if (isDefault) {
        await tx.warehouse.updateMany({ where: { orgId, isDefault: true }, data: { isDefault: false } })
      }
      return tx.warehouse.create({
        data: {
          orgId,
          name,
          code,
          city: body?.city ? String(body.city).trim().slice(0, 80) : null,
          country: body?.country ? String(body.country).trim().slice(0, 80) : null,
          address: body?.address ? String(body.address).trim().slice(0, 300) : null,
          isDefault,
          isActive: true,
        },
      })
    })
  }

  async updateWarehouse(orgId: string, id: string, body: any) {
    const wh = await this.prisma.warehouse.findFirst({ where: { id, orgId } })
    if (!wh) throw new NotFoundException('Warehouse not found')
    const isDefault = body?.isDefault !== undefined ? Boolean(body.isDefault) : undefined

    return this.prisma.$transaction(async tx => {
      if (isDefault) {
        await tx.warehouse.updateMany({ where: { orgId, isDefault: true, id: { not: id } }, data: { isDefault: false } })
      }
      return tx.warehouse.update({
        where: { id },
        data: {
          ...(body?.name !== undefined ? { name: String(body.name).trim().slice(0, 120) || wh.name } : {}),
          ...(body?.city !== undefined ? { city: body.city ? String(body.city).trim().slice(0, 80) : null } : {}),
          ...(body?.country !== undefined ? { country: body.country ? String(body.country).trim().slice(0, 80) : null } : {}),
          ...(body?.address !== undefined ? { address: body.address ? String(body.address).trim().slice(0, 300) : null } : {}),
          ...(isDefault !== undefined ? { isDefault } : {}),
        },
      })
    })
  }

  async deleteWarehouse(orgId: string, id: string) {
    const wh = await this.prisma.warehouse.findFirst({ where: { id, orgId } })
    if (!wh) throw new NotFoundException('Warehouse not found')
    const nonZero = await this.prisma.warehouseStock.findFirst({
      where: { warehouseId: id, OR: [{ quantity: { gt: 0 } }, { reservedQuantity: { gt: 0 } }] },
      select: { id: true },
    })
    if (nonZero) {
      throw new BadRequestException('Transfer or adjust all stock out of this warehouse before deleting it')
    }
    await this.prisma.warehouse.delete({ where: { id } })
    return { message: 'Warehouse deleted' }
  }

  async adjustStock(orgId: string, userId: string, body: any) {
    const warehouseId = String(body?.warehouseId || '')
    const productId = String(body?.productId || '')
    const direction = String(body?.direction || 'ADJUST_IN').toUpperCase()
    if (!['ADJUST_IN', 'ADJUST_OUT'].includes(direction)) {
      throw new BadRequestException('Direction must be ADJUST_IN or ADJUST_OUT')
    }
    const qty = parsePositiveInt(body?.quantity, 'Quantity')
    const reorderPoint = body?.reorderPoint !== undefined ? Math.max(0, Math.floor(Number(body.reorderPoint) || 0)) : undefined
    const aisleBin = body?.aisleBin !== undefined ? (String(body.aisleBin).trim().slice(0, 40) || null) : undefined

    return this.prisma.$transaction(async tx => {
      const [wh, prod] = await Promise.all([
        tx.warehouse.findFirst({ where: { id: warehouseId, orgId, isActive: true }, select: { id: true } }),
        tx.product.findFirst({ where: { id: productId, orgId }, select: { id: true } }),
      ])
      if (!wh) throw new NotFoundException('Warehouse not found')
      if (!prod) throw new NotFoundException('Product not found')

      const cur = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId, productId } } })
      const curQty = cur?.quantity ?? 0
      const curRes = cur?.reservedQuantity ?? 0
      const nextQty = direction === 'ADJUST_IN' ? curQty + qty : curQty - qty
      if (nextQty < curRes) {
        throw new BadRequestException(`Cannot reduce stock below reserved quantity (${curRes} reserved, ${curQty} on hand)`)
      }

      const stock = await tx.warehouseStock.upsert({
        where: { warehouseId_productId: { warehouseId, productId } },
        create: {
          orgId,
          warehouseId,
          productId,
          quantity: nextQty,
          reservedQuantity: 0,
          reorderPoint: reorderPoint ?? 0,
          aisleBin: aisleBin ?? null,
        },
        update: {
          quantity: nextQty,
          ...(reorderPoint !== undefined ? { reorderPoint } : {}),
          ...(aisleBin !== undefined ? { aisleBin } : {}),
        },
      })

      const movement = await tx.stockMovement.create({
        data: {
          orgId,
          productId,
          fromWarehouseId: direction === 'ADJUST_OUT' ? warehouseId : null,
          toWarehouseId: direction === 'ADJUST_IN' ? warehouseId : null,
          type: direction,
          quantity: qty,
          reference: body?.reference ? String(body.reference).trim().slice(0, 80) : null,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          performedById: userId,
        },
      })

      await this.syncProductStockTx(tx, orgId, productId)
      return { stock, movement }
    })
  }

  async transferStock(orgId: string, userId: string, body: any) {
    const fromWarehouseId = String(body?.fromWarehouseId || '')
    const toWarehouseId = String(body?.toWarehouseId || '')
    const productId = String(body?.productId || '')
    if (!fromWarehouseId || !toWarehouseId) throw new BadRequestException('Source and destination warehouses are required')
    if (fromWarehouseId === toWarehouseId) throw new BadRequestException('Source and destination warehouses must be different')
    const qty = parsePositiveInt(body?.quantity, 'Transfer quantity')

    return this.prisma.$transaction(async tx => {
      const [fromWh, toWh, prod] = await Promise.all([
        tx.warehouse.findFirst({ where: { id: fromWarehouseId, orgId, isActive: true }, select: { id: true } }),
        tx.warehouse.findFirst({ where: { id: toWarehouseId, orgId, isActive: true }, select: { id: true } }),
        tx.product.findFirst({ where: { id: productId, orgId }, select: { id: true } }),
      ])
      if (!fromWh) throw new NotFoundException('Source warehouse not found')
      if (!toWh) throw new NotFoundException('Destination warehouse not found')
      if (!prod) throw new NotFoundException('Product not found')

      const src = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId: fromWarehouseId, productId } } })
      const available = computeAvailableStock(src?.quantity ?? 0, src?.reservedQuantity ?? 0)
      if (available < qty) {
        throw new BadRequestException(`Insufficient unreserved stock in source warehouse (${available} available, ${qty} requested)`)
      }

      await tx.warehouseStock.update({
        where: { id: src.id },
        data: { quantity: src.quantity - qty },
      })

      await tx.warehouseStock.upsert({
        where: { warehouseId_productId: { warehouseId: toWarehouseId, productId } },
        create: { orgId, warehouseId: toWarehouseId, productId, quantity: qty, reservedQuantity: 0 },
        update: { quantity: { increment: qty } },
      })

      const movement = await tx.stockMovement.create({
        data: {
          orgId,
          productId,
          fromWarehouseId,
          toWarehouseId,
          type: 'TRANSFER',
          quantity: qty,
          reference: body?.reference ? String(body.reference).trim().slice(0, 80) : null,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          performedById: userId,
        },
      })

      await this.syncProductStockTx(tx, orgId, productId)
      return { movement }
    })
  }

  async reserveStock(orgId: string, userId: string, body: any) {
    const warehouseId = String(body?.warehouseId || '')
    const productId = String(body?.productId || '')
    const qty = parsePositiveInt(body?.quantity, 'Reserve quantity')

    return this.prisma.$transaction(async tx => {
      const src = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId, productId } } })
      if (!src || src.orgId !== orgId) throw new NotFoundException('Stock record not found in this warehouse')
      const available = computeAvailableStock(src.quantity, src.reservedQuantity)
      if (available < qty) {
        throw new BadRequestException(`Only ${available} unit(s) available to reserve (${src.reservedQuantity} already reserved)`)
      }

      const stock = await tx.warehouseStock.update({
        where: { id: src.id },
        data: { reservedQuantity: src.reservedQuantity + qty },
      })
      const movement = await tx.stockMovement.create({
        data: {
          orgId,
          productId,
          fromWarehouseId: warehouseId,
          type: 'RESERVE',
          quantity: qty,
          reference: body?.reference ? String(body.reference).trim().slice(0, 80) : null,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          performedById: userId,
        },
      })
      await this.syncProductStockTx(tx, orgId, productId)
      return { stock, movement }
    })
  }

  async releaseReservation(orgId: string, userId: string, body: any) {
    const warehouseId = String(body?.warehouseId || '')
    const productId = String(body?.productId || '')
    const action = String(body?.action || 'RELEASE').toUpperCase()
    if (!['RELEASE', 'DISPATCH'].includes(action)) {
      throw new BadRequestException('Action must be RELEASE or DISPATCH')
    }
    const qty = parsePositiveInt(body?.quantity, 'Quantity')

    return this.prisma.$transaction(async tx => {
      const src = await tx.warehouseStock.findUnique({ where: { warehouseId_productId: { warehouseId, productId } } })
      if (!src || src.orgId !== orgId) throw new NotFoundException('Stock record not found in this warehouse')
      if (src.reservedQuantity < qty) {
        throw new BadRequestException(`Cannot ${action.toLowerCase()} ${qty} unit(s); only ${src.reservedQuantity} reserved`)
      }

      const nextReserved = src.reservedQuantity - qty
      const nextQuantity = action === 'DISPATCH' ? Math.max(0, src.quantity - qty) : src.quantity

      const stock = await tx.warehouseStock.update({
        where: { id: src.id },
        data: { quantity: nextQuantity, reservedQuantity: nextReserved },
      })
      const movement = await tx.stockMovement.create({
        data: {
          orgId,
          productId,
          fromWarehouseId: warehouseId,
          type: action,
          quantity: qty,
          reference: body?.reference ? String(body.reference).trim().slice(0, 80) : null,
          notes: body?.notes ? String(body.notes).trim().slice(0, 500) : null,
          performedById: userId,
        },
      })
      await this.syncProductStockTx(tx, orgId, productId)
      return { stock, movement }
    })
  }
}
