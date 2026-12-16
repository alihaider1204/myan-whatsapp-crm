'use client'

import { memo, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, Download, Edit3, Factory, Languages, PackageCheck, Plus, Search, Ship, ShieldCheck, Trash2, Truck,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, StatCard, confirmDialog, formatMoney,
} from '@/components/ui'

interface SupplierRecord {
  id: string
  name: string
  code: string
  supplierType: 'OVERSEAS_FACTORY' | 'LOCAL_VENDOR' | 'PARTS_DISTRIBUTOR'
  country: string
  city: string | null
  contactPerson: string | null
  phone: string | null
  email: string | null
  website: string | null
  trn: string | null
  paymentTerms: string | null
  defaultCurrency: string
  leadTimeDays: number
  bankDetails: string | null
  notes: string | null
  _count?: { purchaseOrders: number }
}

interface PoLineItem {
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

interface PurchaseOrderRecord {
  id: string
  poNumber: string
  status: 'DRAFT' | 'SENT' | 'IN_TRANSIT' | 'PARTIAL_RECEIVED' | 'RECEIVED' | 'CANCELLED'
  etaUrgency: 'ARRIVED' | 'DELAYED' | 'ARRIVING_SOON' | 'ON_TRACK'
  currency: string
  fxRateToBase: number
  incoterms: string
  orderDate: string
  expectedEta: string | null
  receivedAt: string | null
  containerNumber: string | null
  vesselOrCarrier: string | null
  portOfDischarge: string | null
  fobSubtotal: number
  shippingCost: number
  customsDuty: number
  otherLandedCost: number
  totalLandedBase: number
  notes: string | null
  items: PoLineItem[]
  supplier: { id: string; name: string; code: string; country: string; supplierType?: string }
  warehouse?: { id: string; name: string; code: string } | null
}

interface ProductOption {
  id: string
  sku: string
  name: string
  purchaseCost?: number | null
  sellingPrice: number
  stockQuantity: number
}

interface WarehouseOption {
  id: string
  name: string
  code: string
  isDefault: boolean
}

const SUPPLIER_TYPE_LABEL: Record<string, string> = {
  OVERSEAS_FACTORY: 'Overseas Factory',
  LOCAL_VENDOR: 'Local Vendor',
  PARTS_DISTRIBUTOR: 'Spare Parts Distributor',
}

const PO_STATUS_COLOR: Record<string, string> = {
  DRAFT: '#64748B',
  SENT: '#2563EB',
  IN_TRANSIT: '#7C3AED',
  PARTIAL_RECEIVED: '#D97706',
  RECEIVED: '#16A34A',
  CANCELLED: '#DC2626',
}

const DEFAULT_FX_MAP: Record<string, string> = {
  AED: '1',
  USD: '3.6725',
  EUR: '3.98',
  CNY: '0.51',
  TRY: '0.11',
  GBP: '4.68',
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export const ProcurementPanel = memo(function ProcurementPanel({ currency }: { currency: string }) {
  const isManager = useHasRole('MANAGER')
  const [sub, setSub] = useState<'pos' | 'suppliers'>('pos')

  if (!isManager) {
    return (
      <EmptyState
        icon={<ShieldCheck size={20} />}
        title="Manager or Procurement access required"
        description="Supplier directories, factory purchase orders, and landed cost pricing are restricted to Managers, Admins, and the CEO."
      />
    )
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div className="tabs">
        <button type="button" className={`tab${sub === 'pos' ? ' active' : ''}`} onClick={() => setSub('pos')}>
          <Ship size={13} style={{ marginRight: 5 }} /> Purchase Orders &amp; Shipments (GRN)
        </button>
        <button type="button" className={`tab${sub === 'suppliers' ? ' active' : ''}`} onClick={() => setSub('suppliers')}>
          <Factory size={13} style={{ marginRight: 5 }} /> Suppliers Directory
        </button>
      </div>

      {sub === 'pos' && <PurchaseOrdersSection currency={currency} />}
      {sub === 'suppliers' && <SuppliersSection />}
    </div>
  )
})

function PurchaseOrdersSection({ currency }: { currency: string }) {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [grnTarget, setGrnTarget] = useState<PurchaseOrderRecord | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['procurement-pos', statusFilter],
    queryFn: () =>
      api
        .get<{
          data: PurchaseOrderRecord[]
          summary: { totalCount: number; activeCount: number; inTransitCount: number; arrivingSoonCount: number; totalLandedActive: number }
        }>('/procurement/purchase-orders', { params: statusFilter ? { status: statusFilter } : undefined })
        .then(r => r.data),
  })

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/procurement/purchase-orders/${id}`, { status }).then(r => r.data),
    onSuccess: (_, vars) => {
      toast.success(`Purchase order marked ${vars.status.replace(/_/g, ' ').toLowerCase()}`)
      qc.invalidateQueries({ queryKey: ['procurement-pos'] })
    },
    onError: e => toast.error(e),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/procurement/purchase-orders/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Purchase order deleted')
      qc.invalidateQueries({ queryKey: ['procurement-pos'] })
    },
    onError: e => toast.error(e),
  })

  const handleDownloadPdf = async (po: PurchaseOrderRecord, docType: 'po' | 'grn', lang: 'EN' | 'EN_AR') => {
    setDownloading(`${po.id}-${docType}-${lang}`)
    try {
      const res = await api.get<Blob>(`/procurement/purchase-orders/${po.id}/pdf`, {
        params: { doc: docType, ...(lang === 'EN_AR' ? { lang: 'en_ar' } : {}) },
        responseType: 'blob',
      })
      triggerBlobDownload(res.data, `${docType.toUpperCase()}-${po.poNumber}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`)
    } catch (e) {
      toast.error(e, 'Could not download PDF')
    } finally {
      setDownloading(null)
    }
  }

  const rows = data?.data || []
  const summary = data?.summary || { totalCount: 0, activeCount: 0, inTransitCount: 0, arrivingSoonCount: 0, totalLandedActive: 0 }

  return (
    <>
      <div className="grid-stats">
        <StatCard label="Active POs" value={String(summary.activeCount)} sub="Draft, sent & partial" />
        <StatCard label="In Transit" value={String(summary.inTransitCount)} sub="Containers at sea / air" />
        <StatCard label="Arriving Soon / Delayed" value={String(summary.arrivingSoonCount)} sub="ETA within 7 days" />
        <StatCard label="Active Landed Value" value={formatMoney(summary.totalLandedActive, currency)} sub="FOB + freight + customs" />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ width: 200 }}>
          <Select className="input input-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter PO status">
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SENT">Sent to Factory</option>
            <option value="IN_TRANSIT">In Transit</option>
            <option value="PARTIAL_RECEIVED">Partial Received</option>
            <option value="RECEIVED">Received (GRN)</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
        </div>
        <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={13} /> New Purchase Order
        </Button>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load purchase orders" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Ship size={20} />}
          title="No purchase orders yet"
          description="Create factory purchase orders, track container ETA & landed costs, and receive goods directly into warehouse stock."
          action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> New Purchase Order</Button>}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>PO #</th>
                  <th>Supplier &amp; Origin</th>
                  <th>Shipment / Container ETA</th>
                  <th style={{ textAlign: 'right' }}>FOB Subtotal</th>
                  <th style={{ textAlign: 'right' }}>Landed Cost ({currency})</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(po => {
                  const canReceive = !['RECEIVED', 'CANCELLED'].includes(po.status)
                  const totalOrd = (po.items || []).reduce((s, it) => s + Number(it.qtyOrdered || 0), 0)
                  const totalRec = (po.items || []).reduce((s, it) => s + Number(it.qtyReceived || 0), 0)
                  return (
                    <tr key={po.id}>
                      <td>
                        <div className="tabular" style={{ fontWeight: 700 }}>{po.poNumber}</div>
                        <div className="text-xs text-tertiary">{po.incoterms} · {totalRec}/{totalOrd} units</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{po.supplier.name}</div>
                        <div className="text-xs text-secondary">{po.supplier.country} · {po.warehouse?.name || 'Main Warehouse'}</div>
                      </td>
                      <td>
                        <div className="tabular" style={{ fontSize: 12 }}>
                          {po.expectedEta ? `ETA ${new Date(po.expectedEta).toISOString().slice(0, 10)}` : 'ETA TBD'}
                        </div>
                        <div className="text-xs text-secondary">
                          {po.containerNumber || po.vesselOrCarrier || po.portOfDischarge || '—'}
                          {po.etaUrgency === 'DELAYED' && <span style={{ color: '#DC2626', fontWeight: 600, marginLeft: 6 }}>Delayed</span>}
                          {po.etaUrgency === 'ARRIVING_SOON' && <span style={{ color: '#D97706', fontWeight: 600, marginLeft: 6 }}>Arriving soon</span>}
                        </div>
                      </td>
                      <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(po.fobSubtotal, po.currency)}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(po.totalLandedBase, currency)}</td>
                      <td>
                        <Badge color={PO_STATUS_COLOR[po.status] || '#64748B'}>{po.status.replace(/_/g, ' ')}</Badge>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {po.status === 'DRAFT' && (
                            <Button size="sm" variant="secondary" onClick={() => statusMut.mutate({ id: po.id, status: 'SENT' })}>
                              Send
                            </Button>
                          )}
                          {(po.status === 'DRAFT' || po.status === 'SENT') && (
                            <Button size="sm" variant="secondary" onClick={() => statusMut.mutate({ id: po.id, status: 'IN_TRANSIT' })}>
                              <Truck size={12} /> In Transit
                            </Button>
                          )}
                          {canReceive && (
                            <Button size="sm" variant="primary" onClick={() => setGrnTarget(po)}>
                              <PackageCheck size={12} /> Receive (GRN)
                            </Button>
                          )}
                          <Button size="sm" loading={downloading === `${po.id}-po-EN`} onClick={() => handleDownloadPdf(po, 'po', 'EN')}>
                            <Download size={12} /> PO
                          </Button>
                          <Button size="sm" variant="secondary" loading={downloading === `${po.id}-po-EN_AR`} onClick={() => handleDownloadPdf(po, 'po', 'EN_AR')}>
                            <Languages size={12} /> EN/AR
                          </Button>
                          {(po.status === 'RECEIVED' || po.status === 'PARTIAL_RECEIVED') && (
                            <Button size="sm" variant="secondary" loading={downloading === `${po.id}-grn-EN`} onClick={() => handleDownloadPdf(po, 'grn', 'EN')}>
                              <CheckCircle2 size={12} /> GRN
                            </Button>
                          )}
                          {isAdmin && !['RECEIVED', 'PARTIAL_RECEIVED'].includes(po.status) && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Delete PO"
                              aria-label="Delete purchase order"
                              onClick={async () => (await confirmDialog({ title: `Delete ${po.poNumber}?`, message: 'This purchase order will be permanently removed.', confirmLabel: 'Delete', danger: true })) && deleteMut.mutate(po.id)}
                            >
                              <Trash2 size={13} color="var(--danger)" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && <CreatePurchaseOrderModal baseCurrency={currency} onClose={() => setCreateOpen(false)} />}
      {grnTarget && <ReceiveGoodsModal po={grnTarget} baseCurrency={currency} onClose={() => setGrnTarget(null)} />}
    </>
  )
}

function CreatePurchaseOrderModal({ baseCurrency, onClose }: { baseCurrency: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: supRes } = useQuery({
    queryKey: ['procurement-suppliers-select'],
    queryFn: () => api.get<{ data: SupplierRecord[] }>('/procurement/suppliers').then(r => r.data.data || []),
  })
  const { data: whRes } = useQuery({
    queryKey: ['warehouses-for-po'],
    queryFn: () => api.get<{ data: WarehouseOption[] }>('/inventory/warehouses').then(r => r.data.data || []),
  })
  const { data: prodRes } = useQuery({
    queryKey: ['products-for-po'],
    queryFn: () => api.get<{ data: ProductOption[] }>('/quotations/products?limit=250').then(r => r.data.data || []),
  })

  const suppliers = supRes || []
  const warehouses = whRes || []
  const products = prodRes || []

  const [supplierId, setSupplierId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [fxRate, setFxRate] = useState('3.6725')
  const [incoterms, setIncoterms] = useState('FOB')
  const [expectedEta, setExpectedEta] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10))
  const [containerNumber, setContainerNumber] = useState('')
  const [vesselOrCarrier, setVesselOrCarrier] = useState('')
  const [portOfDischarge, setPortOfDischarge] = useState('Jebel Ali, Dubai')
  const [shippingCost, setShippingCost] = useState('0')
  const [customsDuty, setCustomsDuty] = useState('0')
  const [otherLandedCost, setOtherLandedCost] = useState('0')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Array<{ productId: string; sku: string; name: string; qtyOrdered: string; unitPriceFob: string }>>([
    { productId: '', sku: '', name: '', qtyOrdered: '1', unitPriceFob: '' },
  ])
  const [error, setError] = useState<string | null>(null)

  const effectiveSupplierId = supplierId || suppliers[0]?.id || ''
  const effectiveWarehouseId = warehouseId || warehouses.find(w => w.isDefault)?.id || warehouses[0]?.id || ''

  const preview = useMemo(() => {
    const fx = Math.max(0.0001, Number(fxRate) || 1)
    const fob = lines.reduce((s, l) => s + (Math.max(0, Number(l.qtyOrdered) || 0) * Math.max(0, Number(l.unitPriceFob) || 0)), 0)
    const overhead = (Math.max(0, Number(shippingCost) || 0)) + (Math.max(0, Number(customsDuty) || 0)) + (Math.max(0, Number(otherLandedCost) || 0))
    return { fob, landedBase: fob * fx + overhead }
  }, [lines, fxRate, shippingCost, customsDuty, otherLandedCost])

  const updateLine = (idx: number, patch: Partial<(typeof lines)[number]>) => {
    setLines(prev => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  }

  const save = useMutation({
    mutationFn: () => {
      if (!effectiveSupplierId) throw new Error('Please add and select a supplier first.')
      const validLines = lines
        .filter(l => l.name.trim().length > 0)
        .map(l => ({
          productId: l.productId || undefined,
          sku: l.sku.trim(),
          name: l.name.trim(),
          qtyOrdered: Math.max(1, Math.round(Number(l.qtyOrdered) || 0)),
          unitPriceFob: Math.max(0, Number(l.unitPriceFob) || 0),
        }))
      if (!validLines.length) throw new Error('Add at least one machine or spare-part line item.')
      setError(null)
      return api.post('/procurement/purchase-orders', {
        supplierId: effectiveSupplierId,
        warehouseId: effectiveWarehouseId || undefined,
        currency,
        fxRateToBase: Number(fxRate) || 1,
        incoterms,
        expectedEta: expectedEta || undefined,
        containerNumber: containerNumber.trim() || undefined,
        vesselOrCarrier: vesselOrCarrier.trim() || undefined,
        portOfDischarge: portOfDischarge.trim() || undefined,
        shippingCost: Number(shippingCost) || 0,
        customsDuty: Number(customsDuty) || 0,
        otherLandedCost: Number(otherLandedCost) || 0,
        notes: notes.trim() || undefined,
        items: validLines,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Purchase order created')
      qc.invalidateQueries({ queryKey: ['procurement-pos'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="New Purchase Order (PO)"
      width={720}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!suppliers.length} onClick={() => save.mutate()}>
            Create Purchase Order
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {!suppliers.length ? (
        <div className="text-sm text-secondary">Add at least one supplier in the Suppliers Directory tab before creating a Purchase Order.</div>
      ) : (
        <>
          <div className="form-row">
            <Field label="Supplier / Factory *">
              <Select
                className="input"
                value={effectiveSupplierId}
                onChange={e => {
                  const id = e.target.value
                  setSupplierId(id)
                  const sup = suppliers.find(s => s.id === id)
                  if (sup?.defaultCurrency) {
                    setCurrency(sup.defaultCurrency)
                    setFxRate(DEFAULT_FX_MAP[sup.defaultCurrency] || '1')
                  }
                }}
              >
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name} ({s.country})</option>)}
              </Select>
            </Field>
            <Field label="Destination Warehouse">
              <Select className="input" value={effectiveWarehouseId} onChange={e => setWarehouseId(e.target.value)}>
                {!warehouses.length && <option value="">Default Main Warehouse</option>}
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
              </Select>
            </Field>
          </div>

          <div className="form-row">
            <Field label="PO Currency">
              <Select
                className="input"
                value={currency}
                onChange={e => {
                  setCurrency(e.target.value)
                  setFxRate(DEFAULT_FX_MAP[e.target.value] || '1')
                }}
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="CNY">CNY (¥)</option>
                <option value="AED">AED (Local)</option>
                <option value="TRY">TRY</option>
                <option value="GBP">GBP (£)</option>
              </Select>
            </Field>
            <Field label={`FX Rate (1 ${currency} → ${baseCurrency})`}>
              <input className="input tabular" type="number" step="0.0001" min="0.0001" value={fxRate} onChange={e => setFxRate(e.target.value)} />
            </Field>
            <Field label="Incoterms">
              <Select className="input" value={incoterms} onChange={e => setIncoterms(e.target.value)}>
                <option value="FOB">FOB</option>
                <option value="CIF">CIF</option>
                <option value="EXW">EXW</option>
                <option value="DDP">DDP</option>
                <option value="LOCAL">LOCAL</option>
              </Select>
            </Field>
            <Field label="Container ETA">
              <input className="input" type="date" value={expectedEta} onChange={e => setExpectedEta(e.target.value)} />
            </Field>
          </div>

          <div className="form-row">
            <Field label="Container #"><input className="input" value={containerNumber} onChange={e => setContainerNumber(e.target.value)} placeholder="MSCU4829104" /></Field>
            <Field label="Vessel / Carrier"><input className="input" value={vesselOrCarrier} onChange={e => setVesselOrCarrier(e.target.value)} placeholder="MSC / Maersk" /></Field>
            <Field label="Port of Discharge"><input className="input" value={portOfDischarge} onChange={e => setPortOfDischarge(e.target.value)} placeholder="Jebel Ali, Dubai" /></Field>
          </div>

          <div className="form-row">
            <Field label={`Sea / Air Freight (${baseCurrency})`}><input className="input tabular" type="number" min="0" step="10" value={shippingCost} onChange={e => setShippingCost(e.target.value)} /></Field>
            <Field label={`Customs Duty (${baseCurrency})`}><input className="input tabular" type="number" min="0" step="10" value={customsDuty} onChange={e => setCustomsDuty(e.target.value)} /></Field>
            <Field label={`Clearance / Other (${baseCurrency})`}><input className="input tabular" type="number" min="0" step="10" value={otherLandedCost} onChange={e => setOtherLandedCost(e.target.value)} /></Field>
          </div>

          <div style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label className="label">Machines / Spare Parts Line Items *</label>
              <Button size="sm" variant="secondary" onClick={() => setLines(prev => [...prev, { productId: '', sku: '', name: '', qtyOrdered: '1', unitPriceFob: '' }])}>
                <Plus size={12} /> Add Line
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 1.5fr) minmax(130px, 1.5fr) 74px 110px 30px', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                <Select
                  className="input input-sm"
                  value={line.productId}
                  onChange={e => {
                    const pid = e.target.value
                    const p = products.find(x => x.id === pid)
                    if (p) {
                      updateLine(idx, {
                        productId: p.id,
                        sku: p.sku,
                        name: p.name,
                        unitPriceFob: p.purchaseCost ? String(Number((p.purchaseCost / (Number(fxRate) || 1)).toFixed(2))) : line.unitPriceFob,
                      })
                    } else {
                      updateLine(idx, { productId: '' })
                    }
                  }}
                >
                  <option value="">Link catalog product…</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                </Select>
                <input className="input input-sm" placeholder="Item description" value={line.name} onChange={e => updateLine(idx, { name: e.target.value })} />
                <input className="input input-sm tabular" type="number" min="1" placeholder="Qty" value={line.qtyOrdered} onChange={e => updateLine(idx, { qtyOrdered: e.target.value })} />
                <input className="input input-sm tabular" type="number" min="0" step="0.01" placeholder={`FOB ${currency}`} value={line.unitPriceFob} onChange={e => updateLine(idx, { unitPriceFob: e.target.value })} />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove line"
                  disabled={lines.length === 1}
                  onClick={() => setLines(prev => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }} className="text-xs tabular">
            <span>FOB Subtotal: <strong>{formatMoney(preview.fob, currency)}</strong></span>
            <span>Estimated Total Landed ({baseCurrency}): <strong>{formatMoney(preview.landedBase, baseCurrency)}</strong></span>
          </div>

          <Field label="Notes">
            <input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="B/L instructions, pre-shipment inspection, voltage specs…" />
          </Field>
        </>
      )}
    </Modal>
  )
}

function ReceiveGoodsModal({ po, baseCurrency, onClose }: { po: PurchaseOrderRecord; baseCurrency: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: whRes } = useQuery({
    queryKey: ['warehouses-for-grn'],
    queryFn: () => api.get<{ data: WarehouseOption[] }>('/inventory/warehouses').then(r => r.data.data || []),
  })
  const warehouses = whRes || []
  const [warehouseId, setWarehouseId] = useState(po.warehouse?.id || '')
  const [qtys, setQtys] = useState<Record<number, string>>(() => {
    const init: Record<number, string> = {}
    ;(po.items || []).forEach((it, idx) => {
      init[idx] = String(Math.max(0, it.qtyOrdered - it.qtyReceived))
    })
    return init
  })
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const receive = useMutation({
    mutationFn: () => {
      const receipts = (po.items || [])
        .map((_, index) => ({ index, qtyToReceive: Math.max(0, Math.round(Number(qtys[index]) || 0)) }))
        .filter(r => r.qtyToReceive > 0)
      if (!receipts.length) throw new Error('Enter at least one quantity greater than 0 to receive.')
      setError(null)
      return api.post(`/procurement/purchase-orders/${po.id}/receive`, {
        warehouseId: warehouseId || undefined,
        receipts,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: (res: { totalReceivedThisBatch: number; stockedUpdates: unknown[] }) => {
      toast.success(`GRN posted: received ${res.totalReceivedThisBatch} unit(s) into warehouse stock & updated landed cost`)
      qc.invalidateQueries({ queryKey: ['procurement-pos'] })
      qc.invalidateQueries({ queryKey: ['inventory-warehouses'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Receive Goods (GRN) — ${po.poNumber}`}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={receive.isPending} onClick={() => receive.mutate()}>
            <PackageCheck size={14} /> Confirm Goods Receipt
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="text-xs text-secondary" style={{ marginBottom: 12 }}>
        Posting this Goods Receipt Note will automatically increment warehouse inventory and update product cost prices using weighted average landed cost ({baseCurrency}).
      </div>

      <Field label="Receive Into Warehouse">
        <Select className="input" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}>
          <option value="">Default Main Warehouse</option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
        </Select>
      </Field>

      <div className="table-wrap" style={{ marginBottom: 12 }}>
        <table className="table table-compact">
          <thead>
            <tr>
              <th>Item</th>
              <th style={{ textAlign: 'right' }}>Remaining</th>
              <th style={{ textAlign: 'right' }}>Landed Cost</th>
              <th style={{ textAlign: 'right', width: 100 }}>Receive Now</th>
            </tr>
          </thead>
          <tbody>
            {(po.items || []).map((it, idx) => {
              const rem = Math.max(0, it.qtyOrdered - it.qtyReceived)
              return (
                <tr key={idx}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{it.name}</div>
                    <div className="text-xs text-tertiary">{it.sku || 'Custom item'} · {it.qtyReceived}/{it.qtyOrdered} received</div>
                  </td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{rem}</td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(it.landedUnitCostBase, baseCurrency)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <input
                      className="input input-sm tabular"
                      type="number"
                      min="0"
                      max={rem}
                      disabled={rem === 0}
                      value={qtys[idx] ?? '0'}
                      onChange={e => setQtys(prev => ({ ...prev, [idx]: e.target.value }))}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <Field label="GRN / Inspection Remarks">
        <input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Container seal verified, zero transit damage" />
      </Field>
    </Modal>
  )
}

function SuppliersSection() {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [editing, setEditing] = useState<SupplierRecord | 'new' | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['procurement-suppliers', search, typeFilter],
    queryFn: () =>
      api
        .get<{ data: SupplierRecord[] }>('/procurement/suppliers', {
          params: {
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(typeFilter ? { supplierType: typeFilter } : {}),
          },
        })
        .then(r => r.data.data || []),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/procurement/suppliers/${id}`).then(r => r.data),
    onSuccess: (res: { message?: string }) => {
      toast.success(res?.message || 'Supplier removed')
      qc.invalidateQueries({ queryKey: ['procurement-suppliers'] })
    },
    onError: e => toast.error(e),
  })

  const rows = data || []

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '1 1 280px' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 280 }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-tertiary)' }} />
            <input
              className="input input-sm"
              style={{ paddingLeft: 30 }}
              placeholder="Search factories or vendors…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div style={{ width: 195 }}>
            <Select className="input input-sm" value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Filter supplier type">
              <option value="">All supplier types</option>
              <option value="OVERSEAS_FACTORY">Overseas Factory</option>
              <option value="LOCAL_VENDOR">Local UAE Vendor</option>
              <option value="PARTS_DISTRIBUTOR">Spare Parts Distributor</option>
            </Select>
          </div>
        </div>
        <Button size="sm" variant="primary" onClick={() => setEditing('new')}>
          <Plus size={13} /> Add Supplier
        </Button>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load suppliers" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Factory size={20} />}
          title="No suppliers in directory"
          description="Add your overseas machinery factories (China, Turkey, Europe) and local UAE spare-parts vendors."
          action={<Button variant="primary" onClick={() => setEditing('new')}><Plus size={14} /> Add Supplier</Button>}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Type &amp; Country</th>
                  <th>Contact</th>
                  <th>Terms / Currency</th>
                  <th style={{ textAlign: 'right' }}>POs</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(sup => (
                  <tr key={sup.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{sup.name}</div>
                      <div className="text-xs text-tertiary tabular">{sup.code} · Lead time {sup.leadTimeDays}d</div>
                    </td>
                    <td>
                      <Badge color={sup.supplierType === 'OVERSEAS_FACTORY' ? '#7C3AED' : '#2563EB'}>
                        {SUPPLIER_TYPE_LABEL[sup.supplierType] || sup.supplierType}
                      </Badge>
                      <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{[sup.city, sup.country].filter(Boolean).join(', ')}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: 12 }}>{sup.contactPerson || '—'}</div>
                      <div className="text-xs text-secondary">{sup.phone || sup.email || '—'}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: 12, fontWeight: 500 }}>{sup.defaultCurrency}</div>
                      <div className="text-xs text-secondary">{sup.paymentTerms || 'Standard TT'}</div>
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{sup._count?.purchaseOrders ?? 0}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <button type="button" className="icon-btn" title="Edit supplier" aria-label="Edit supplier" onClick={() => setEditing(sup)}>
                          <Edit3 size={13} />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete supplier"
                            aria-label="Delete supplier"
                            onClick={async () => (await confirmDialog({ title: `Remove ${sup.name}?`, message: 'Suppliers with purchase orders will be safely archived.', confirmLabel: 'Remove', danger: true })) && deleteMut.mutate(sup.id)}
                          >
                            <Trash2 size={13} color="var(--danger)" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && <SupplierFormModal supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function SupplierFormModal({ supplier, onClose }: { supplier: SupplierRecord | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(supplier?.name || '')
  const [code, setCode] = useState(supplier?.code || '')
  const [supplierType, setSupplierType] = useState(supplier?.supplierType || 'OVERSEAS_FACTORY')
  const [country, setCountry] = useState(supplier?.country || 'China')
  const [city, setCity] = useState(supplier?.city || '')
  const [contactPerson, setContactPerson] = useState(supplier?.contactPerson || '')
  const [phone, setPhone] = useState(supplier?.phone || '')
  const [email, setEmail] = useState(supplier?.email || '')
  const [defaultCurrency, setDefaultCurrency] = useState(supplier?.defaultCurrency || 'USD')
  const [leadTimeDays, setLeadTimeDays] = useState(String(supplier?.leadTimeDays ?? 30))
  const [paymentTerms, setPaymentTerms] = useState(supplier?.paymentTerms || '30% TT Advance / 70% Against B/L')
  const [notes, setNotes] = useState(supplier?.notes || '')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (name.trim().length < 2) throw new Error('Supplier name must be at least 2 characters.')
      setError(null)
      const payload = {
        name: name.trim(),
        code: code.trim() || undefined,
        supplierType,
        country: country.trim() || 'China',
        city: city.trim() || undefined,
        contactPerson: contactPerson.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        defaultCurrency,
        leadTimeDays: Number(leadTimeDays) || 30,
        paymentTerms: paymentTerms.trim() || undefined,
        notes: notes.trim() || undefined,
      }
      return supplier
        ? api.patch(`/procurement/suppliers/${supplier.id}`, payload).then(r => r.data)
        : api.post('/procurement/suppliers', payload).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(supplier ? 'Supplier updated' : 'Supplier added to directory')
      qc.invalidateQueries({ queryKey: ['procurement-suppliers'] })
      qc.invalidateQueries({ queryKey: ['procurement-suppliers-select'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? `Edit Supplier — ${supplier.name}` : 'Add Supplier / Factory'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {supplier ? 'Save Changes' : 'Add Supplier'}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Factory / Vendor Name *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Jinan Blue Elephant CNC" /></Field>
        <Field label="Supplier Code (optional)"><input className="input" value={code} onChange={e => setCode(e.target.value)} placeholder="SUP-JINAN" /></Field>
      </div>
      <div className="form-row">
        <Field label="Supplier Type">
          <Select className="input" value={supplierType} onChange={e => setSupplierType(e.target.value as SupplierRecord['supplierType'])}>
            <option value="OVERSEAS_FACTORY">Overseas Factory (China / Turkey / Europe)</option>
            <option value="LOCAL_VENDOR">Local UAE Vendor</option>
            <option value="PARTS_DISTRIBUTOR">Spare Parts Distributor</option>
          </Select>
        </Field>
        <Field label="Country *"><input className="input" value={country} onChange={e => setCountry(e.target.value)} placeholder="China / Turkey / Italy / UAE" /></Field>
      </div>
      <div className="form-row">
        <Field label="City"><input className="input" value={city} onChange={e => setCity(e.target.value)} placeholder="Jinan / Istanbul / Dubai" /></Field>
        <Field label="Contact Person"><input className="input" value={contactPerson} onChange={e => setContactPerson(e.target.value)} placeholder="Export Manager" /></Field>
      </div>
      <div className="form-row">
        <Field label="Phone / WhatsApp"><input className="input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+86 / +90 / +971" /></Field>
        <Field label="Email"><input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="sales@factory.com" /></Field>
      </div>
      <div className="form-row">
        <Field label="Default Currency">
          <Select className="input" value={defaultCurrency} onChange={e => setDefaultCurrency(e.target.value)}>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="CNY">CNY</option>
            <option value="AED">AED</option>
            <option value="TRY">TRY</option>
          </Select>
        </Field>
        <Field label="Lead Time (Days)"><input className="input tabular" type="number" min="0" max="365" value={leadTimeDays} onChange={e => setLeadTimeDays(e.target.value)} /></Field>
      </div>
      <Field label="Payment Terms"><input className="input" value={paymentTerms} onChange={e => setPaymentTerms(e.target.value)} /></Field>
      <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="CE certification, warranty spare parts included…" /></Field>
    </Modal>
  )
}
