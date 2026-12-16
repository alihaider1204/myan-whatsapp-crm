/**
 * Pure, deterministic Procurement, Landed Cost & Goods Receipt (GRN) helpers.
 * - Proportional landed cost allocation (FOB * FX + Shipping + Customs Duty + Other Overhead)
 * - Weighted Average Cost (WAC) calculation for Product.purchaseCost on GRN
 * - Partial & Full Goods Receipt state machine
 * - Shipment Container ETA urgency classification
 */

export const SUPPLIER_TYPES = ['OVERSEAS_FACTORY', 'LOCAL_VENDOR', 'PARTS_DISTRIBUTOR'] as const
export const PO_STATUSES = ['DRAFT', 'SENT', 'IN_TRANSIT', 'PARTIAL_RECEIVED', 'RECEIVED', 'CANCELLED'] as const
export const INCOTERMS = ['FOB', 'CIF', 'EXW', 'DDP', 'LOCAL'] as const

export interface PurchaseOrderItemInput {
  productId?: string | null
  sku?: string | null
  name: string
  qtyOrdered: number
  qtyReceived?: number
  unitPriceFob: number
}

export interface PurchaseOrderItemComputed {
  productId: string | null
  sku: string
  name: string
  qtyOrdered: number
  qtyReceived: number
  unitPriceFob: number
  lineFobTotal: number
  landedUnitCostBase: number
  lineLandedTotalBase: number
}

export interface LandedCostOverhead {
  fxRateToBase?: number
  shippingCost?: number
  customsDuty?: number
  otherLandedCost?: number
}

function r2(n: number): number {
  return Number((Number(n) || 0).toFixed(2))
}

export function normalizeSupplierCode(name: string, rawCode?: string | null): string {
  const cleaned = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24)
  if (cleaned.length >= 2) return cleaned
  const base = String(name || 'SUP')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6) || 'SUP'
  return `SUP-${base}`
}

/**
 * Computes FOB totals and proportionally allocates landed overhead (shipping + customs + other,
 * entered in workspace base currency e.g. AED) across every PO line item by line FOB value.
 */
export function computePurchaseOrderTotals(
  rawItems: PurchaseOrderItemInput[],
  overhead: LandedCostOverhead = {},
) {
  const fx = Number(overhead.fxRateToBase)
  const fxRateToBase = Number.isFinite(fx) && fx > 0 && fx <= 10000 ? Number(fx.toFixed(6)) : 1
  const shippingCost = r2(Math.max(0, Number(overhead.shippingCost) || 0))
  const customsDuty = r2(Math.max(0, Number(overhead.customsDuty) || 0))
  const otherLandedCost = r2(Math.max(0, Number(overhead.otherLandedCost) || 0))
  const totalOverheadBase = r2(shippingCost + customsDuty + otherLandedCost)

  const normalized = (rawItems || [])
    .filter(it => it && String(it.name || '').trim().length > 0)
    .map(it => {
      const qtyOrdered = Math.max(1, Math.min(100_000, Math.round(Number(it.qtyOrdered) || 0)))
      const qtyReceived = Math.max(0, Math.min(qtyOrdered, Math.round(Number(it.qtyReceived) || 0)))
      const unitPriceFob = r2(Math.max(0, Number(it.unitPriceFob) || 0))
      const lineFobTotal = r2(qtyOrdered * unitPriceFob)
      return {
        productId: it.productId ? String(it.productId).trim() : null,
        sku: String(it.sku || '').trim().slice(0, 60),
        name: String(it.name || '').trim().slice(0, 160),
        qtyOrdered,
        qtyReceived,
        unitPriceFob,
        lineFobTotal,
      }
    })

  const fobSubtotal = r2(normalized.reduce((s, it) => s + it.lineFobTotal, 0))
  const fobBaseTotal = r2(fobSubtotal * fxRateToBase)
  const totalLandedBase = r2(fobBaseTotal + totalOverheadBase)
  const totalUnits = normalized.reduce((s, it) => s + it.qtyOrdered, 0)

  const items: PurchaseOrderItemComputed[] = normalized.map(it => {
    const lineFobBase = it.lineFobTotal * fxRateToBase
    const weight = fobSubtotal > 0 ? it.lineFobTotal / fobSubtotal : totalUnits > 0 ? it.qtyOrdered / totalUnits : 0
    const allocatedOverhead = totalOverheadBase * weight
    const lineLandedTotalBase = r2(lineFobBase + allocatedOverhead)
    const landedUnitCostBase = it.qtyOrdered > 0 ? r2(lineLandedTotalBase / it.qtyOrdered) : 0
    return {
      ...it,
      landedUnitCostBase,
      lineLandedTotalBase,
    }
  })

  return {
    fxRateToBase,
    fobSubtotal,
    fobBaseTotal,
    shippingCost,
    customsDuty,
    otherLandedCost,
    totalOverheadBase,
    totalLandedBase,
    totalUnits,
    items,
  }
}

/**
 * Industry-standard Weighted Average Cost (WAC) for updating Product.purchaseCost on GRN.
 * If existing stock or existing cost is 0, cleanly adopts the incoming landed unit cost.
 */
export function computeWeightedAverageCost(
  existingQtyInput: number,
  existingCostInput: number | null | undefined,
  receivedQtyInput: number,
  receivedLandedUnitCostInput: number,
): number {
  const existingQty = Math.max(0, Math.round(Number(existingQtyInput) || 0))
  const existingCost = Math.max(0, Number(existingCostInput) || 0)
  const receivedQty = Math.max(0, Math.round(Number(receivedQtyInput) || 0))
  const receivedCost = Math.max(0, Number(receivedLandedUnitCostInput) || 0)

  if (receivedQty <= 0) return r2(existingCost)
  if (existingQty <= 0 || existingCost <= 0) return r2(receivedCost)

  const totalValue = existingQty * existingCost + receivedQty * receivedCost
  const totalQty = existingQty + receivedQty
  return r2(totalValue / totalQty)
}

export interface ReceiptLineRequest {
  index: number
  qtyToReceive: number
}

/**
 * Applies partial or full GRN receipt quantities against PO items.
 * Rejects over-receiving or zero-quantity receipt batches.
 */
export function applyGoodsReceipt(
  currentItems: PurchaseOrderItemComputed[],
  receipts: ReceiptLineRequest[],
) {
  if (!Array.isArray(currentItems) || !currentItems.length) {
    throw new Error('Purchase order has no line items')
  }
  const nextItems = currentItems.map(it => ({ ...it }))
  const receivedNow: Array<{ index: number; item: PurchaseOrderItemComputed; qty: number }> = []

  // If caller passes empty receipts, treat as "receive all remaining quantities" (1-click full GRN)
  const effectiveReceipts: ReceiptLineRequest[] =
    receipts && receipts.length
      ? receipts
      : nextItems
          .map((it, index) => ({ index, qtyToReceive: Math.max(0, it.qtyOrdered - it.qtyReceived) }))
          .filter(r => r.qtyToReceive > 0)

  let totalReceivedThisBatch = 0
  for (const r of effectiveReceipts) {
    const idx = Number(r.index)
    if (!Number.isInteger(idx) || idx < 0 || idx >= nextItems.length) {
      throw new Error(`Invalid PO line index: ${r.index}`)
    }
    const qty = Math.round(Number(r.qtyToReceive) || 0)
    if (qty <= 0) continue
    const line = nextItems[idx]
    const remaining = Math.max(0, line.qtyOrdered - line.qtyReceived)
    if (qty > remaining) {
      throw new Error(`Cannot receive ${qty} of "${line.name}"; only ${remaining} remaining`)
    }
    line.qtyReceived += qty
    totalReceivedThisBatch += qty
    receivedNow.push({ index: idx, item: line, qty })
  }

  if (totalReceivedThisBatch <= 0) {
    throw new Error('Enter at least one quantity greater than 0 to receive')
  }

  const allReceived = nextItems.every(it => it.qtyReceived >= it.qtyOrdered)
  const nextStatus = allReceived ? 'RECEIVED' : 'PARTIAL_RECEIVED'

  return {
    items: nextItems,
    receivedNow,
    totalReceivedThisBatch,
    nextStatus,
    allReceived,
  }
}

export function classifyEtaUrgency(
  expectedEta: Date | string | null | undefined,
  status: string,
  now = new Date(),
): 'ARRIVED' | 'DELAYED' | 'ARRIVING_SOON' | 'ON_TRACK' {
  const st = String(status || '').toUpperCase()
  if (st === 'RECEIVED' || st === 'CANCELLED') return 'ARRIVED'
  if (!expectedEta) return 'ON_TRACK'
  const etaMs = new Date(expectedEta).getTime()
  const nowMs = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : Date.now()
  if (!Number.isFinite(etaMs)) return 'ON_TRACK'
  const days = Math.ceil((etaMs - nowMs) / 86_400_000)
  if (days < 0) return 'DELAYED'
  if (days <= 7) return 'ARRIVING_SOON'
  return 'ON_TRACK'
}
