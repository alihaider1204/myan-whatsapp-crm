'use client'

import { memo, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, BookmarkCheck, Building2, History, PackageCheck, Plus, SlidersHorizontal, Trash2, Unlock } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, SearchInput, Select, confirmDialog } from '@/components/ui'

interface WarehouseRecord {
  id: string
  name: string
  code: string
  city: string | null
  country: string | null
  address: string | null
  isDefault: boolean
  stats: { onHand: number; reserved: number; available: number; skuCount: number }
}

interface StockRow {
  id: string
  warehouseId: string
  productId: string
  quantity: number
  reservedQuantity: number
  available: number
  reorderPoint: number
  aisleBin: string | null
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'
  warehouse: { id: string; name: string; code: string; city: string | null }
  product: { id: string; sku: string; name: string; minStock: number; currency: string }
}

interface ProductLite {
  id: string
  sku: string
  name: string
  brand: string | null
  stockQuantity: number
  stockAvailability: string
}

interface MovementRow {
  id: string
  type: 'ADJUST_IN' | 'ADJUST_OUT' | 'TRANSFER' | 'RESERVE' | 'RELEASE' | 'DISPATCH'
  quantity: number
  reference: string | null
  notes: string | null
  createdAt: string
  product: { id: string; sku: string; name: string }
  fromWarehouse: { id: string; name: string; code: string } | null
  toWarehouse: { id: string; name: string; code: string } | null
}

const STATUS_COLOR: Record<string, string> = {
  IN_STOCK: '#16A34A',
  LOW_STOCK: '#D97706',
  OUT_OF_STOCK: '#DC2626',
}

const STATUS_LABEL: Record<string, string> = {
  IN_STOCK: 'In stock',
  LOW_STOCK: 'Low stock',
  OUT_OF_STOCK: 'Out of stock',
}

const MOVE_COLOR: Record<string, string> = {
  ADJUST_IN: '#16A34A',
  ADJUST_OUT: '#DC2626',
  TRANSFER: '#2563EB',
  RESERVE: '#D97706',
  RELEASE: '#0D9488',
  DISPATCH: '#7C3AED',
}

const MOVE_LABEL: Record<string, string> = {
  ADJUST_IN: 'Stock in',
  ADJUST_OUT: 'Stock out',
  TRANSFER: 'Transfer',
  RESERVE: 'Reserved',
  RELEASE: 'Released',
  DISPATCH: 'Dispatched',
}

export const WarehouseInventoryPanel = memo(function WarehouseInventoryPanel() {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [sub, setSub] = useState<'stock' | 'ledger'>('stock')
  const [selectedWh, setSelectedWh] = useState('')
  const [search, setSearch] = useState('')
  const [whModal, setWhModal] = useState(false)
  const [adjustModal, setAdjustModal] = useState<{ warehouseId?: string; productId?: string } | null>(null)
  const [transferModal, setTransferModal] = useState<{ fromWarehouseId?: string; productId?: string } | null>(null)
  const [reserveTarget, setReserveTarget] = useState<{ stock: StockRow; mode: 'RESERVE' | 'RELEASE' } | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['inventory-overview', selectedWh],
    queryFn: () =>
      api
        .get<{
          warehouses: WarehouseRecord[]
          products: ProductLite[]
          stocks: StockRow[]
          movements: MovementRow[]
          summary: { warehouseCount: number; totalOnHand: number; totalReserved: number; totalAvailable: number; lowStockCount: number }
        }>('/inventory/overview', {
          params: selectedWh ? { warehouseId: selectedWh } : undefined,
        })
        .then(r => r.data),
    staleTime: 30_000,
  })

  const deleteWh = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/warehouses/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Warehouse deleted')
      setSelectedWh('')
      qc.invalidateQueries({ queryKey: ['inventory-overview'] })
    },
    onError: e => toast.error(e),
  })

  const warehouses = useMemo(() => data?.warehouses || [], [data?.warehouses])
  const products = useMemo(() => data?.products || [], [data?.products])
  const movements = useMemo(() => data?.movements || [], [data?.movements])
  const sum = data?.summary || { warehouseCount: 0, totalOnHand: 0, totalReserved: 0, totalAvailable: 0, lowStockCount: 0 }

  const filteredStocks = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rows = data?.stocks || []
    if (!q) return rows
    return rows.filter(
      s =>
        s.product.name.toLowerCase().includes(q) ||
        s.product.sku.toLowerCase().includes(q) ||
        s.warehouse.name.toLowerCase().includes(q) ||
        s.warehouse.code.toLowerCase().includes(q),
    )
  }, [data?.stocks, search])

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      {/* KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Active Warehouses</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{sum.warehouseCount}</div>
          <div className="text-xs text-tertiary">Branches / depots</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Total On Hand</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{sum.totalOnHand}</div>
          <div className="text-xs text-tertiary">Physical machines / units</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#D97706', fontWeight: 600 }}>Reserved for Quotes</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: sum.totalReserved > 0 ? '#D97706' : undefined }}>{sum.totalReserved}</div>
          <div className="text-xs text-tertiary">Protected from overselling</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#16A34A', fontWeight: 600 }}>Available to Sell</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#16A34A' }}>{sum.totalAvailable}</div>
          <div className="text-xs text-tertiary">{sum.lowStockCount} low/out-of-stock alert(s)</div>
        </div>
      </div>

      {/* Warehouses Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className={`tab${selectedWh === '' ? ' active' : ''}`}
            onClick={() => setSelectedWh('')}
          >
            All Branches ({warehouses.length})
          </button>
          {warehouses.map(w => (
            <div key={w.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <button
                type="button"
                className={`tab${selectedWh === w.id ? ' active' : ''}`}
                onClick={() => setSelectedWh(w.id)}
              >
                <Building2 size={12} style={{ marginRight: 4 }} />
                {w.name} ({w.stats.available})
              </button>
              {isAdmin && w.stats.onHand === 0 && (
                <button
                  type="button"
                  className="icon-btn"
                  title={`Delete ${w.name}`}
                  aria-label={`Delete ${w.name}`}
                  onClick={async () => {
                    const ok = await confirmDialog({ title: `Delete warehouse ${w.name}?`, message: 'This empty warehouse will be permanently removed.', confirmLabel: 'Delete', danger: true })
                    if (ok) deleteWh.mutate(w.id)
                  }}
                >
                  <Trash2 size={12} color="var(--danger)" />
                </button>
              )}
            </div>
          ))}
        </div>
        {isManager && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" onClick={() => setWhModal(true)}>
              <Plus size={13} /> New Warehouse
            </Button>
            <Button size="sm" variant="secondary" disabled={!warehouses.length || !products.length} onClick={() => setAdjustModal({})}>
              <SlidersHorizontal size={13} /> Adjust Stock
            </Button>
            <Button size="sm" variant="primary" disabled={warehouses.length < 2 || !products.length} onClick={() => setTransferModal({})}>
              <ArrowLeftRight size={13} /> Branch Transfer
            </Button>
          </div>
        )}
      </div>

      {/* Sub-view switcher & Search */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="tabs">
          <button type="button" className={`tab${sub === 'stock' ? ' active' : ''}`} onClick={() => setSub('stock')}>
            <PackageCheck size={13} style={{ marginRight: 4 }} /> Stock &amp; Reservations ({filteredStocks.length})
          </button>
          <button type="button" className={`tab${sub === 'ledger' ? ' active' : ''}`} onClick={() => setSub('ledger')}>
            <History size={13} style={{ marginRight: 4 }} /> Transfer &amp; Movement Log ({movements.length})
          </button>
        </div>
        {sub === 'stock' && (
          <SearchInput value={search} onChange={setSearch} placeholder="Search SKU, machine, branch…" style={{ flex: '1 1 200px', maxWidth: 280 }} />
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load warehouse inventory" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : sub === 'stock' ? (
        !warehouses.length ? (
          <div className="card">
            <EmptyState
              icon={<Building2 size={20} />}
              title="Set up your first warehouse or branch"
              description="Add branches like Dubai Al Quoz, Sharjah Industrial, Muscat, or Lahore to track stock per location, reserve machines for deals, and log transfers."
              action={isManager ? <Button variant="primary" onClick={() => setWhModal(true)}><Plus size={14} /> Add Warehouse</Button> : undefined}
            />
          </div>
        ) : !filteredStocks.length ? (
          <div className="card">
            <EmptyState
              icon={<PackageCheck size={20} />}
              title="No warehouse stock records yet"
              description="Use Adjust Stock to receive initial machines or spare parts into a branch warehouse."
              action={isManager && products.length ? <Button variant="primary" onClick={() => setAdjustModal({ warehouseId: selectedWh || warehouses[0]?.id })}><Plus size={14} /> Add Opening Stock</Button> : undefined}
            />
          </div>
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Machine / Product</th>
                    <th>Warehouse</th>
                    <th style={{ textAlign: 'right' }}>On Hand</th>
                    <th style={{ textAlign: 'right' }}>Reserved</th>
                    <th style={{ textAlign: 'right' }}>Available</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStocks.map(s => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.product.name}</div>
                        <div className="text-xs text-tertiary tabular">
                          {s.product.sku}{s.aisleBin ? ` · Bin ${s.aisleBin}` : ''}
                        </div>
                      </td>
                      <td>
                        <Badge color="#2563EB">{s.warehouse.code}</Badge>{' '}
                        <span className="text-xs text-secondary">{s.warehouse.name}</span>
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{s.quantity}</td>
                      <td className="tabular" style={{ textAlign: 'right', color: s.reservedQuantity > 0 ? '#D97706' : undefined, fontWeight: s.reservedQuantity > 0 ? 700 : 400 }}>
                        {s.reservedQuantity}
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: s.available > 0 ? '#16A34A' : '#DC2626' }}>
                        {s.available}
                      </td>
                      <td><Badge color={STATUS_COLOR[s.status] || '#64748B'}>{STATUS_LABEL[s.status] || s.status}</Badge></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {s.available > 0 && (
                            <Button size="sm" variant="secondary" onClick={() => setReserveTarget({ stock: s, mode: 'RESERVE' })} title="Reserve stock for active quotation">
                              <BookmarkCheck size={12} /> Reserve
                            </Button>
                          )}
                          {s.reservedQuantity > 0 && (
                            <Button size="sm" variant="ghost" onClick={() => setReserveTarget({ stock: s, mode: 'RELEASE' })} title="Release reservation or dispatch machine">
                              <Unlock size={12} /> Release
                            </Button>
                          )}
                          {isManager && warehouses.length >= 2 && s.available > 0 && (
                            <Button size="sm" variant="ghost" onClick={() => setTransferModal({ fromWarehouseId: s.warehouseId, productId: s.productId })} title="Transfer to another branch">
                              <ArrowLeftRight size={12} />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : !movements.length ? (
        <div className="card">
          <EmptyState icon={<History size={20} />} title="No stock movements recorded yet" description="Adjustments, reservations, dispatches, and branch transfers are logged automatically here." />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Product</th>
                  <th>From → To</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th>Reference / Notes</th>
                </tr>
              </thead>
              <tbody>
                {movements.map(m => (
                  <tr key={m.id}>
                    <td className="tabular text-xs" style={{ whiteSpace: 'nowrap' }}>{new Date(m.createdAt).toLocaleString()}</td>
                    <td><Badge color={MOVE_COLOR[m.type] || '#64748B'}>{MOVE_LABEL[m.type] || m.type}</Badge></td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{m.product.name}</div>
                      <div className="text-xs text-tertiary tabular">{m.product.sku}</div>
                    </td>
                    <td className="text-xs">
                      {m.fromWarehouse ? m.fromWarehouse.code : '—'} → {m.toWarehouse ? m.toWarehouse.code : '—'}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{m.quantity}</td>
                    <td className="text-xs text-secondary">
                      {m.reference ? <strong>{m.reference}</strong> : null}
                      {m.reference && m.notes ? ' · ' : ''}
                      {m.notes || (!m.reference ? '—' : '')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {whModal && <WarehouseModal onClose={() => setWhModal(false)} />}
      {adjustModal && <AdjustStockModal warehouses={warehouses} products={products} defaults={adjustModal} onClose={() => setAdjustModal(null)} />}
      {transferModal && <TransferStockModal warehouses={warehouses} products={products} defaults={transferModal} onClose={() => setTransferModal(null)} />}
      {reserveTarget && <ReserveModal target={reserveTarget} onClose={() => setReserveTarget(null)} />}
    </div>
  )
})

function WarehouseModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [city, setCity] = useState('')
  const [country, setCountry] = useState('UAE')
  const [address, setAddress] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (name.trim().length < 2) throw new Error('Please enter a warehouse name (at least 2 characters).')
      setError(null)
      return api.post('/inventory/warehouses', { name: name.trim(), code: code.trim() || undefined, city: city.trim() || undefined, country: country.trim() || undefined, address: address.trim() || undefined, isDefault }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Warehouse created')
      qc.invalidateQueries({ queryKey: ['inventory-overview'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="New Warehouse / Branch Depot"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Create Warehouse</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Warehouse Name *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g., Dubai Al Quoz Yard" /></Field>
        <Field label="Short Code"><input className="input" value={code} onChange={e => setCode(e.target.value)} placeholder="DXB-AQ" /></Field>
      </div>
      <div className="form-row">
        <Field label="City"><input className="input" value={city} onChange={e => setCity(e.target.value)} placeholder="Dubai" /></Field>
        <Field label="Country"><input className="input" value={country} onChange={e => setCountry(e.target.value)} placeholder="UAE" /></Field>
      </div>
      <Field label="Address"><input className="input" value={address} onChange={e => setAddress(e.target.value)} placeholder="Al Quoz Industrial Area 3" /></Field>
      <label className="check">
        <input type="checkbox" checked={isDefault} onChange={e => setIsDefault(e.target.checked)} />
        Set as primary default warehouse
      </label>
    </Modal>
  )
}

function AdjustStockModal({
  warehouses,
  products,
  defaults,
  onClose,
}: {
  warehouses: WarehouseRecord[]
  products: ProductLite[]
  defaults: { warehouseId?: string; productId?: string }
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [warehouseId, setWarehouseId] = useState(defaults.warehouseId || warehouses[0]?.id || '')
  const [productId, setProductId] = useState(defaults.productId || products[0]?.id || '')
  const [direction, setDirection] = useState<'ADJUST_IN' | 'ADJUST_OUT'>('ADJUST_IN')
  const [quantity, setQuantity] = useState('1')
  const [aisleBin, setAisleBin] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const qty = Number(quantity)
      if (!warehouseId || !productId) throw new Error('Please select both a warehouse and a product.')
      if (!Number.isInteger(qty) || qty < 1 || qty > 1_000_000) throw new Error('Quantity must be a whole number of at least 1.')
      setError(null)
      return api.post('/inventory/adjust', {
        warehouseId,
        productId,
        direction,
        quantity: qty,
        aisleBin: aisleBin.trim() || undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(direction === 'ADJUST_IN' ? 'Stock added to warehouse' : 'Stock reduced from warehouse')
      qc.invalidateQueries({ queryKey: ['inventory-overview'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Adjust Warehouse Stock"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Apply Adjustment</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Warehouse *">
        <Select className="input" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
        </Select>
      </Field>
      <Field label="Product / Machine *">
        <Select className="input" value={productId} onChange={e => setProductId(e.target.value)}>
          {products.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
        </Select>
      </Field>
      <div className="form-row">
        <Field label="Action">
          <Select className="input" value={direction} onChange={e => setDirection(e.target.value as 'ADJUST_IN' | 'ADJUST_OUT')}>
            <option value="ADJUST_IN">Stock In (+ Receive)</option>
            <option value="ADJUST_OUT">Stock Out (- Deduct)</option>
          </Select>
        </Field>
        <Field label="Quantity *">
          <input className="input tabular" type="number" min={1} step={1} value={quantity} onChange={e => setQuantity(e.target.value)} />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Aisle / Bay (optional)"><input className="input" value={aisleBin} onChange={e => setAisleBin(e.target.value)} placeholder="BAY-A4" /></Field>
        <Field label="Reference (PO / GRN)"><input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="GRN-2026-014" /></Field>
      </div>
      <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Container shipment / stock count" /></Field>
    </Modal>
  )
}

function TransferStockModal({
  warehouses,
  products,
  defaults,
  onClose,
}: {
  warehouses: WarehouseRecord[]
  products: ProductLite[]
  defaults: { fromWarehouseId?: string; productId?: string }
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [fromWarehouseId, setFromWarehouseId] = useState(defaults.fromWarehouseId || warehouses[0]?.id || '')
  const [toWarehouseId, setToWarehouseId] = useState(() => warehouses.find(w => w.id !== (defaults.fromWarehouseId || warehouses[0]?.id))?.id || '')
  const [productId, setProductId] = useState(defaults.productId || products[0]?.id || '')
  const [quantity, setQuantity] = useState('1')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const qty = Number(quantity)
      if (!fromWarehouseId || !toWarehouseId) throw new Error('Please select both source and destination warehouses.')
      if (fromWarehouseId === toWarehouseId) throw new Error('Source and destination warehouses must be different.')
      if (!Number.isInteger(qty) || qty < 1 || qty > 1_000_000) throw new Error('Transfer quantity must be a whole number of at least 1.')
      setError(null)
      return api.post('/inventory/transfer', {
        fromWarehouseId,
        toWarehouseId,
        productId,
        quantity: qty,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Branch stock transfer completed')
      qc.invalidateQueries({ queryKey: ['inventory-overview'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Branch-to-Branch Stock Transfer"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Transfer Stock</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="From Warehouse *">
          <Select className="input" value={fromWarehouseId} onChange={e => setFromWarehouseId(e.target.value)}>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
          </Select>
        </Field>
        <Field label="To Warehouse *">
          <Select className="input" value={toWarehouseId} onChange={e => setToWarehouseId(e.target.value)}>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Product / Machine *">
          <Select className="input" value={productId} onChange={e => setProductId(e.target.value)}>
            {products.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
          </Select>
        </Field>
        <Field label="Transfer Quantity *">
          <input className="input tabular" type="number" min={1} step={1} value={quantity} onChange={e => setQuantity(e.target.value)} />
        </Field>
      </div>
      <Field label="Transfer Reference"><input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="TRN-DXB-SHJ-01" /></Field>
      <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Driver / dispatch note" /></Field>
    </Modal>
  )
}

function ReserveModal({ target, onClose }: { target: { stock: StockRow; mode: 'RESERVE' | 'RELEASE' }; onClose: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<'RELEASE' | 'DISPATCH'>('RELEASE')
  const [quantity, setQuantity] = useState('1')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const isReserve = target.mode === 'RESERVE'
  const maxQty = isReserve ? target.stock.available : target.stock.reservedQuantity

  const save = useMutation({
    mutationFn: () => {
      const qty = Number(quantity)
      if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) {
        throw new Error(`Quantity must be a whole number between 1 and ${maxQty}.`)
      }
      setError(null)
      return isReserve
        ? api.post('/inventory/reserve', {
            warehouseId: target.stock.warehouseId,
            productId: target.stock.productId,
            quantity: qty,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
          }).then(r => r.data)
        : api.post('/inventory/release', {
            warehouseId: target.stock.warehouseId,
            productId: target.stock.productId,
            action,
            quantity: qty,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
          }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(isReserve ? 'Stock reserved' : action === 'DISPATCH' ? 'Reserved stock dispatched' : 'Reservation released')
      qc.invalidateQueries({ queryKey: ['inventory-overview'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={isReserve ? `Reserve Stock — ${target.stock.product.name}` : `Release / Dispatch — ${target.stock.product.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {isReserve ? 'Confirm Reservation' : action === 'DISPATCH' ? 'Dispatch Stock' : 'Release Reservation'}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>
        Branch: <strong>{target.stock.warehouse.name}</strong> · Max eligible: <strong>{maxQty} unit(s)</strong>
      </div>
      {!isReserve && (
        <Field label="Action">
          <Select className="input" value={action} onChange={e => setAction(e.target.value as 'RELEASE' | 'DISPATCH')}>
            <option value="RELEASE">Release back to Available Stock</option>
            <option value="DISPATCH">Dispatch to Customer (Deduct On-Hand &amp; Reserved)</option>
          </Select>
        </Field>
      )}
      <div className="form-row">
        <Field label="Quantity *">
          <input className="input tabular" type="number" min={1} max={maxQty} step={1} value={quantity} onChange={e => setQuantity(e.target.value)} />
        </Field>
        <Field label="Quotation / Deal Ref">
          <input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="QUO-2026-0012" />
        </Field>
      </div>
      <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Customer name or delivery schedule" /></Field>
    </Modal>
  )
}
