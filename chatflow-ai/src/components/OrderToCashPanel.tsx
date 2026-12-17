'use client'

import { memo, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, ClipboardList, Copy, Download, FileCheck2, FileText, Languages, Link2, PackageCheck, Receipt, ShieldCheck, Truck, Upload, XCircle,
} from 'lucide-react'
import api from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, Field, Loading, Modal, QueryErrorCard, Select, StatCard, confirmDialog, formatDate, formatMoney,
} from '@/components/ui'

interface SalesOrderItem {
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

interface DeliveryOrderRecord {
  id: string
  doNumber: string
  gatePassNumber: string | null
  status: string
  vehiclePlate: string | null
  driverName: string | null
  driverPhone: string | null
  dispatchedAt: string | null
  deliveredAt: string | null
  podToken: string
  podSignedByName: string | null
  podSignedAt: string | null
  items: Array<{ sku?: string | null; name: string; quantity: number; serialNumbers?: string | null }>
}

interface SalesOrderRecord {
  id: string
  soNumber: string
  status: 'DRAFT' | 'CONFIRMED' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'INVOICED' | 'CANCELLED'
  currency: string
  exchangeRateToAed: number
  customerName: string | null
  customerCompany: string | null
  customerPhone: string | null
  customerTrn: string | null
  lpoNumber: string | null
  lpoFileUrl: string | null
  advancePercent: number
  advanceAmount: number
  totalExclVat: number
  vatAmount: number
  total: number
  stockReserved: boolean
  warehouseId: string | null
  warehouse?: { id: string; name: string; code: string } | null
  quotation?: { id: string; quoteNumber: string } | null
  items: SalesOrderItem[]
  deliveryOrders: DeliveryOrderRecord[]
  invoices: Array<{ id: string; invoiceNumber: string; type: string; status: string; total: number; balanceDue: number; currency: string }>
  createdAt: string
}

const SO_COLOR: Record<string, string> = {
  DRAFT: '#64748B',
  CONFIRMED: '#2563EB',
  PARTIALLY_DELIVERED: '#D97706',
  DELIVERED: '#059669',
  INVOICED: '#7C3AED',
  CANCELLED: '#DC2626',
}

async function openProtectedPdf(path: string, fileName: string) {
  const res = await api.get<Blob>(path, { responseType: 'blob' })
  const url = URL.createObjectURL(res.data)
  const w = window.open(url, '_blank', 'noopener,noreferrer')
  if (!w) {
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const OrderToCashPanel = memo(function OrderToCashPanel({
  currency,
  onInvoiceCreated,
}: {
  currency: string
  onInvoiceCreated?: () => void
}) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState('')

  // Modals
  const [lpoSo, setLpoSo] = useState<SalesOrderRecord | null>(null)
  const [lpoNumber, setLpoNumber] = useState('')
  const [lpoFileUrl, setLpoFileUrl] = useState<string>('')

  const [confirmSo, setConfirmSo] = useState<SalesOrderRecord | null>(null)
  const [confirmWhId, setConfirmWhId] = useState('')

  const [proformaSo, setProformaSo] = useState<SalesOrderRecord | null>(null)
  const [proformaPct, setProformaPct] = useState('30')

  const [dispatchSo, setDispatchSo] = useState<SalesOrderRecord | null>(null)
  const [vehiclePlate, setVehiclePlate] = useState('')
  const [driverName, setDriverName] = useState('')
  const [driverPhone, setDriverPhone] = useState('')
  const [dispatchNotes, setDispatchNotes] = useState('')
  const [dispatchQtyMap, setDispatchQtyMap] = useState<Record<number, string>>({})
  const [dispatchSerialMap, setDispatchSerialMap] = useState<Record<number, string>>({})

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['sales-orders', statusFilter, search],
    queryFn: () =>
      api
        .get<{ data: SalesOrderRecord[]; summary: { total: number; confirmed: number; delivered: number; reservedOrders: number; totalValue: number } }>(
          '/order-to-cash/sales-orders',
          { params: { status: statusFilter !== 'ALL' ? statusFilter : undefined, search: search.trim() || undefined } },
        )
        .then(r => r.data),
  })

  const { data: whData } = useQuery({
    queryKey: ['warehouses-for-so'],
    queryFn: () => api.get<{ data: Array<{ id: string; name: string; code: string }> }>('/inventory/warehouses').then(r => r.data.data || []),
    staleTime: 2 * 60_000,
    meta: { silent: true },
  })
  const warehouses = useMemo(() => whData || [], [whData])

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['sales-orders'] })
    qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
    qc.invalidateQueries({ queryKey: ['warehouses'] })
    qc.invalidateQueries({ queryKey: ['warehouse-stocks'] })
  }

  const uploadLpoMut = useMutation({
    mutationFn: () => api.patch(`/order-to-cash/sales-orders/${lpoSo!.id}/lpo`, { lpoNumber: lpoNumber.trim(), lpoFileUrl: lpoFileUrl || undefined }).then(r => r.data),
    onSuccess: () => {
      toast.success('Customer LPO saved')
      setLpoSo(null)
      invalidateAll()
    },
  })

  const confirmMut = useMutation({
    mutationFn: ({ id, warehouseId }: { id: string; warehouseId?: string }) =>
      api.post(`/order-to-cash/sales-orders/${id}/confirm`, { warehouseId: warehouseId || undefined }).then(r => r.data),
    onSuccess: () => {
      toast.success('Sales Order confirmed & warehouse stock reserved')
      setConfirmSo(null)
      invalidateAll()
    },
  })

  const cancelMut = useMutation({
    mutationFn: (id: string) => api.post(`/order-to-cash/sales-orders/${id}/cancel`).then(r => r.data),
    onSuccess: () => {
      toast.info('Sales Order cancelled and reserved stock released')
      invalidateAll()
    },
  })

  const proformaMut = useMutation({
    mutationFn: ({ id, advancePercent }: { id: string; advancePercent: number }) =>
      api.post(`/order-to-cash/sales-orders/${id}/proforma`, { advancePercent }).then(r => r.data),
    onSuccess: inv => {
      toast.success(`Proforma Invoice ${inv.invoiceNumber} issued`)
      setProformaSo(null)
      invalidateAll()
    },
  })

  const dispatchMut = useMutation({
    mutationFn: () => {
      const items = (dispatchSo?.items || [])
        .map((it, idx) => ({
          index: idx,
          quantity: Math.max(0, Number(dispatchQtyMap[idx] ?? 0)),
          serialNumbers: dispatchSerialMap[idx] || undefined,
        }))
        .filter(x => x.quantity > 0)
      return api
        .post(`/order-to-cash/sales-orders/${dispatchSo!.id}/delivery-orders`, {
          vehiclePlate: vehiclePlate.trim() || undefined,
          driverName: driverName.trim() || undefined,
          driverPhone: driverPhone.trim() || undefined,
          notes: dispatchNotes.trim() || undefined,
          items,
        })
        .then(r => r.data)
    },
    onSuccess: d => {
      toast.success(`Delivery Order ${d.doNumber} / Gate Pass ${d.gatePassNumber} dispatched`)
      setDispatchSo(null)
      invalidateAll()
    },
  })

  const toInvoiceMut = useMutation({
    mutationFn: (id: string) => api.post(`/order-to-cash/sales-orders/${id}/invoice`, {}).then(r => r.data),
    onSuccess: inv => {
      toast.success(`Final Tax Invoice ${inv.invoiceNumber} created`)
      invalidateAll()
      onInvoiceCreated?.()
    },
  })

  const openDispatchModal = (so: SalesOrderRecord) => {
    setDispatchSo(so)
    setVehiclePlate('')
    setDriverName('')
    setDriverPhone('')
    setDispatchNotes('')
    const qMap: Record<number, string> = {}
    const sMap: Record<number, string> = {}
    ;(so.items || []).forEach((it, idx) => {
      const rem = Math.max(0, Number(it.quantity) - Number(it.deliveredQty || 0))
      qMap[idx] = String(rem)
      sMap[idx] = ''
    })
    setDispatchQtyMap(qMap)
    setDispatchSerialMap(sMap)
  }

  const handleLpoFile = (file?: File | null) => {
    if (!file) return
    if (file.size > 2.5 * 1024 * 1024) {
      toast.error('LPO file must be under 2.5 MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setLpoFileUrl(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const copyPodLink = (token: string) => {
    const url = `${window.location.origin}/pod/${token}`
    navigator.clipboard.writeText(url).then(() => toast.success('Mobile POD sign link copied')).catch(() => toast.info(url))
  }

  if (isLoading) return <Loading label="Loading Sales Orders & Gate Passes…" />
  if (isError) return <QueryErrorCard title="Could not load Sales Orders" onRetry={() => refetch()} />

  const orders = data?.data || []
  const sum = data?.summary || { total: 0, confirmed: 0, delivered: 0, reservedOrders: 0, totalValue: 0 }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="grid-stats">
        <StatCard label="Total Sales Orders" value={sum.total} icon={<ClipboardList size={15} />} />
        <StatCard label="Confirmed / Stock Reserved" value={sum.reservedOrders} sub={`${sum.confirmed} in fulfillment`} icon={<ShieldCheck size={15} />} />
        <StatCard label="Delivered / Invoiced" value={sum.delivered} icon={<PackageCheck size={15} />} />
        <StatCard label="Active Order Pipeline" value={formatMoney(sum.totalValue, currency)} icon={<Truck size={15} />} />
      </div>

      <div className="toolbar">
        <input
          className="input search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search SO #, Customer LPO #, or company…"
        />
        <div style={{ width: 200 }}>
          <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="CONFIRMED">Confirmed (Reserved)</option>
            <option value="PARTIALLY_DELIVERED">Partially Delivered</option>
            <option value="DELIVERED">Delivered</option>
            <option value="INVOICED">Invoiced</option>
            <option value="CANCELLED">Cancelled</option>
          </Select>
        </div>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={22} />}
          title="No Sales Orders yet"
          description="Open the Quotations tab and click 'Sales Order' on any approved quotation to reserve warehouse stock, issue a Proforma Invoice, dispatch Gate Pass / Delivery Orders, and capture customer POD signatures."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {orders.map(so => {
            const totalUnits = (so.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0)
            const delivUnits = (so.items || []).reduce((s, i) => s + Number(i.deliveredQty || 0), 0)
            return (
              <div key={so.id} className="card" style={{ padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 15 }}>{so.soNumber}</span>
                      <Badge color={SO_COLOR[so.status] || '#64748B'}>{so.status.replace(/_/g, ' ')}</Badge>
                      {so.stockReserved && <Badge color="#059669">Stock Reserved</Badge>}
                      {so.lpoNumber && <Badge color="#2563EB">LPO: {so.lpoNumber}</Badge>}
                      {so.quotation && <span className="text-xs text-secondary">from {so.quotation.quoteNumber}</span>}
                    </div>
                    <div className="text-sm" style={{ marginTop: 4, fontWeight: 600 }}>
                      {so.customerCompany || so.customerName || 'Customer'}
                      {so.warehouse && <span className="text-xs text-secondary" style={{ fontWeight: 400 }}> · Warehouse: {so.warehouse.name}</span>}
                    </div>
                    <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                      Created {formatDate(so.createdAt)} · Dispatched {delivUnits} / {totalUnits} units · Total{' '}
                      <strong>{formatMoney(so.total, so.currency)}</strong>
                      {so.currency !== 'AED' && ` (FX 1 ${so.currency} = ${so.exchangeRateToAed} AED)`}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      onClick={() => {
                        setLpoSo(so)
                        setLpoNumber(so.lpoNumber || '')
                        setLpoFileUrl(so.lpoFileUrl || '')
                      }}
                    >
                      <Upload size={13} /> {so.lpoNumber ? 'Update LPO' : 'Attach LPO'}
                    </Button>

                    {isManager && so.status === 'DRAFT' && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setConfirmSo(so)
                          setConfirmWhId(so.warehouseId || warehouses[0]?.id || '')
                        }}
                      >
                        <ShieldCheck size={13} /> Confirm &amp; Reserve Stock
                      </Button>
                    )}

                    {isManager && so.status !== 'CANCELLED' && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setProformaSo(so)
                          setProformaPct(String(so.advancePercent || 30))
                        }}
                      >
                        <FileText size={13} /> Proforma ({so.advancePercent || 30}%)
                      </Button>
                    )}

                    {isManager && ['CONFIRMED', 'PARTIALLY_DELIVERED'].includes(so.status) && delivUnits < totalUnits && (
                      <Button size="sm" variant="primary" onClick={() => openDispatchModal(so)}>
                        <Truck size={13} /> Dispatch / Gate Pass
                      </Button>
                    )}

                    {isManager && ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(so.status) && (
                      <Button
                        size="sm"
                        loading={toInvoiceMut.isPending}
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: `Issue Final Tax Invoice for ${so.soNumber}?`,
                            message: `Creates a UAE FTA Tax Invoice for ${formatMoney(so.total, so.currency)} and marks this Sales Order as Invoiced.`,
                            confirmLabel: 'Create Tax Invoice',
                          })
                          if (ok) toInvoiceMut.mutate(so.id)
                        }}
                      >
                        <Receipt size={13} /> Final Tax Invoice
                      </Button>
                    )}

                    {isManager && ['DRAFT', 'CONFIRMED', 'PARTIALLY_DELIVERED'].includes(so.status) && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: `Cancel ${so.soNumber}?`,
                            message: 'Any remaining reserved warehouse stock will be released immediately.',
                            confirmLabel: 'Cancel SO',
                            danger: true,
                          })
                          if (ok) cancelMut.mutate(so.id)
                        }}
                      >
                        <XCircle size={13} /> Cancel
                      </Button>
                    )}
                  </div>
                </div>

                {/* Line Items Summary */}
                <div className="table-wrap" style={{ marginBottom: so.deliveryOrders.length || so.invoices.length ? 12 : 0 }}>
                  <table className="table table-compact">
                    <thead>
                      <tr>
                        <th>Item / Machine</th>
                        <th style={{ textAlign: 'right' }}>Ordered</th>
                        <th style={{ textAlign: 'right' }}>Reserved</th>
                        <th style={{ textAlign: 'right' }}>Delivered</th>
                        <th style={{ textAlign: 'right' }}>Remaining</th>
                        <th style={{ textAlign: 'right' }}>Line Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(so.items || []).map((it, i) => {
                        const rem = Math.max(0, Number(it.quantity) - Number(it.deliveredQty || 0))
                        return (
                          <tr key={i}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{it.name}</div>
                              {it.sku && <div className="text-xs text-secondary">{it.sku}</div>}
                            </td>
                            <td className="tabular" style={{ textAlign: 'right' }}>{it.quantity}</td>
                            <td className="tabular" style={{ textAlign: 'right', color: it.reservedQty > 0 ? '#059669' : 'var(--text-tertiary)' }}>{it.reservedQty || 0}</td>
                            <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{it.deliveredQty || 0}</td>
                            <td className="tabular" style={{ textAlign: 'right', color: rem > 0 ? '#D97706' : '#059669' }}>{rem}</td>
                            <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(it.netAmount, so.currency)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Delivery Orders / Gate Passes */}
                {so.deliveryOrders.length > 0 && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <div className="eyebrow" style={{ marginBottom: 8 }}>Delivery Orders, Gate Passes &amp; Customer POD</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {so.deliveryOrders.map(d => (
                        <div
                          key={d.id}
                          style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                            padding: '10px 12px', borderRadius: 8, background: 'var(--muted)',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 700, fontSize: 13 }}>{d.doNumber}</span>
                              {d.gatePassNumber && <Badge color="#0F172A">{d.gatePassNumber}</Badge>}
                              <Badge color={d.status === 'DELIVERED' ? '#059669' : '#D97706'}>{d.status}</Badge>
                              {d.podSignedByName && (
                                <span className="text-xs" style={{ color: '#059669', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                  <CheckCircle2 size={12} /> POD Signed by {d.podSignedByName}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-secondary" style={{ marginTop: 3 }}>
                              {d.vehiclePlate ? `Truck: ${d.vehiclePlate}` : 'No plate'} · {d.driverName || 'Driver N/A'}
                              {d.driverPhone ? ` (${d.driverPhone})` : ''} · {d.items?.reduce((s, x) => s + Number(x.quantity || 0), 0) || 0} unit(s)
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Button size="sm" onClick={() => openProtectedPdf(`/order-to-cash/delivery-orders/${d.id}/pdf`, `${d.doNumber}.pdf`)}>
                              <Download size={12} /> Gate Pass PDF
                            </Button>
                            <Button size="sm" onClick={() => openProtectedPdf(`/order-to-cash/delivery-orders/${d.id}/pdf?lang=en_ar`, `${d.doNumber}-AR.pdf`)}>
                              <Languages size={12} /> EN/AR
                            </Button>
                            <Button size="sm" onClick={() => copyPodLink(d.podToken)}>
                              <Copy size={12} /> Mobile POD Link
                            </Button>
                            <a
                              href={`/pod/${d.podToken}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm btn-secondary"
                            >
                              <Link2 size={12} /> Open POD
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Linked Proformas & Tax Invoices */}
                {so.invoices.length > 0 && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="eyebrow">Linked Invoices:</span>
                    {so.invoices.map(inv => (
                      <Badge key={inv.id} color={inv.type === 'PROFORMA' ? '#2563EB' : '#059669'}>
                        <FileCheck2 size={11} /> {inv.invoiceNumber} ({inv.type === 'PROFORMA' ? 'Proforma' : 'Tax'}) · {inv.status}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Attach LPO Modal */}
      <Modal
        open={Boolean(lpoSo)}
        onClose={() => setLpoSo(null)}
        title={`Customer LPO — ${lpoSo?.soNumber || ''}`}
        footer={
          <>
            <Button onClick={() => setLpoSo(null)}>Cancel</Button>
            <Button variant="primary" loading={uploadLpoMut.isPending} onClick={() => uploadLpoMut.mutate()}>Save LPO</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Customer LPO / Purchase Order #">
            <input className="input" value={lpoNumber} onChange={e => setLpoNumber(e.target.value)} placeholder="e.g. LPO-DXB-2026-884" />
          </Field>
          <Field label="Upload Customer LPO Document (PDF / PNG / JPG, max 2.5 MB)">
            <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="input" style={{ paddingTop: 6 }} onChange={e => handleLpoFile(e.target.files?.[0])} />
          </Field>
          {lpoFileUrl && <div className="text-xs" style={{ color: '#059669', fontWeight: 600 }}>LPO file attached and ready to save.</div>}
        </div>
      </Modal>

      {/* Confirm & Reserve Stock Modal */}
      <Modal
        open={Boolean(confirmSo)}
        onClose={() => setConfirmSo(null)}
        title={`Confirm & Reserve Stock — ${confirmSo?.soNumber || ''}`}
        footer={
          <>
            <Button onClick={() => setConfirmSo(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={confirmMut.isPending}
              onClick={() => confirmMut.mutate({ id: confirmSo!.id, warehouseId: confirmWhId || undefined })}
            >
              Confirm &amp; Reserve Stock
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="text-sm text-secondary">
            Confirming locks stock inside the selected warehouse so no other salesman can oversell the same machines.
          </p>
          <Field label="Fulfillment Warehouse">
            <Select value={confirmWhId} onChange={e => setConfirmWhId(e.target.value)}>
              <option value="">No warehouse stock check (non-stock / custom order)</option>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>

      {/* Proforma Invoice Modal */}
      <Modal
        open={Boolean(proformaSo)}
        onClose={() => setProformaSo(null)}
        title={`Issue Proforma Invoice — ${proformaSo?.soNumber || ''}`}
        footer={
          <>
            <Button onClick={() => setProformaSo(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={proformaMut.isPending}
              onClick={() => proformaMut.mutate({ id: proformaSo!.id, advancePercent: Number(proformaPct || 100) })}
            >
              Issue Proforma
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="text-sm text-secondary">
            Issue a Proforma Invoice for an advance deposit (e.g. 30% or 50% for bank transfer / LC) or 100% full value.
          </p>
          <Field label="Proforma Percentage (%)">
            <Select value={proformaPct} onChange={e => setProformaPct(e.target.value)}>
              <option value="30">30% Advance Deposit</option>
              <option value="40">40% Advance Deposit</option>
              <option value="50">50% Advance Deposit</option>
              <option value="100">100% Full Order Proforma</option>
            </Select>
          </Field>
        </div>
      </Modal>

      {/* Dispatch Delivery Order / Gate Pass Modal */}
      <Modal
        open={Boolean(dispatchSo)}
        onClose={() => setDispatchSo(null)}
        title={`Dispatch Delivery Order & Gate Pass — ${dispatchSo?.soNumber || ''}`}
        footer={
          <>
            <Button onClick={() => setDispatchSo(null)}>Cancel</Button>
            <Button variant="primary" loading={dispatchMut.isPending} onClick={() => dispatchMut.mutate()}>
              <Truck size={14} /> Dispatch &amp; Generate Gate Pass
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-row">
            <Field label="Truck / Vehicle Plate #">
              <input className="input" value={vehiclePlate} onChange={e => setVehiclePlate(e.target.value)} placeholder="e.g. DXB A 45821" />
            </Field>
            <Field label="Driver Name">
              <input className="input" value={driverName} onChange={e => setDriverName(e.target.value)} placeholder="e.g. Rashid Khan" />
            </Field>
          </div>
          <Field label="Driver Mobile">
            <input className="input" value={driverPhone} onChange={e => setDriverPhone(e.target.value)} placeholder="+971 50 000 0000" />
          </Field>
          <div>
            <div className="label" style={{ marginBottom: 6 }}>Dispatch Quantities (Supports Partial Delivery)</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(dispatchSo?.items || []).map((it, idx) => {
                const rem = Math.max(0, Number(it.quantity) - Number(it.deliveredQty || 0))
                if (rem <= 0) return null
                return (
                  <div key={idx} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8, display: 'grid', gridTemplateColumns: '1fr 84px 160px', gap: 8, alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{it.name}</div>
                      <div className="text-xs text-secondary">Remaining: {rem} of {it.quantity}</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={rem}
                      className="input"
                      value={dispatchQtyMap[idx] ?? String(rem)}
                      onChange={e => setDispatchQtyMap(m => ({ ...m, [idx]: e.target.value }))}
                    />
                    <input
                      className="input"
                      value={dispatchSerialMap[idx] ?? ''}
                      onChange={e => setDispatchSerialMap(m => ({ ...m, [idx]: e.target.value }))}
                      placeholder="Serial #(s) optional"
                    />
                  </div>
                )
              })}
            </div>
          </div>
          <Field label="Gate Pass / Dispatch Notes">
            <input className="input" value={dispatchNotes} onChange={e => setDispatchNotes(e.target.value)} placeholder="Loading dock, crane requirement, security gate instructions…" />
          </Field>
        </div>
      </Modal>
    </div>
  )
})

export default OrderToCashPanel
