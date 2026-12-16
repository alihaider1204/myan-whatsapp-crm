'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Wrench, ShieldCheck, FileCheck, Plus, MapPin, RefreshCw, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useContacts } from '@/hooks/useContacts'
import { useMembers, useOrg } from '@/hooks/useOrg'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, QueryErrorCard, SearchInput, Select, StatCard, confirmDialog, formatMoney } from '@/components/ui'

interface AssetRecord {
  id: string
  serialNumber: string
  machineName: string
  modelNumber?: string | null
  brand?: string | null
  installDate?: string | null
  warrantyMonths: number
  warrantyExpiry?: string | null
  locationAddress?: string | null
  contact?: { id: string; name?: string | null; company?: string | null; phone?: string | null } | null
  warrantyStatus?: { state: string; daysRemaining: number | null }
  _count?: { tickets: number; amcContracts: number }
}

interface AmcRecord {
  id: string
  contractNumber: string
  title: string
  startDate: string
  endDate: string
  annualValue: number
  currency: string
  visitsIncluded: number
  visitsCompleted: number
  status: string
  contact?: { id: string; name?: string | null; company?: string | null } | null
  asset?: { id: string; serialNumber: string; machineName: string } | null
  expiryStatus?: { state: string; daysRemaining: number | null }
}

interface TicketRecord {
  id: string
  ticketNumber: string
  title: string
  description?: string | null
  issueType: string
  priority: string
  status: string
  scheduledAt?: string | null
  gpsLat?: number | null
  gpsLng?: number | null
  gpsAddress?: string | null
  checkedInAt?: string | null
  laborCharge: number
  partsCharge: number
  isUnderWarranty: boolean
  totalBillable: number
  resolutionNotes?: string | null
  contact?: { id: string; name?: string | null; company?: string | null } | null
  asset?: { id: string; serialNumber: string; machineName: string } | null
  amc?: { id: string; contractNumber: string; title: string } | null
}

const TICKET_STATUS_COLOR: Record<string, string> = {
  OPEN: '#D97706',
  ASSIGNED: '#2563EB',
  IN_PROGRESS: '#7C3AED',
  WAITING_PARTS: '#EA580C',
  COMPLETED: '#16A34A',
  CANCELLED: '#64748B',
}
const PRI_COLOR: Record<string, string> = { LOW: '#64748B', MEDIUM: '#2563EB', HIGH: '#EA580C', URGENT: '#DC2626' }
const EXP_COLOR: Record<string, string> = { ACTIVE: '#16A34A', EXPIRING_SOON: '#D97706', EXPIRED: '#DC2626', RENEWED: '#2563EB', NONE: '#64748B' }

export default function ServiceView() {
  const qc = useQueryClient()
  const { data: org } = useOrg()
  const currency = org?.currency || 'AED'
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')

  const [tab, setTab] = useState<'tickets' | 'assets' | 'amc'>('tickets')
  const [search, setSearch] = useState('')
  const [ticketStatus, setTicketStatus] = useState('')
  const [newTicketOpen, setNewTicketOpen] = useState(false)
  const [newAssetOpen, setNewAssetOpen] = useState(false)
  const [newAmcOpen, setNewAmcOpen] = useState(false)

  const { data: summary } = useQuery({
    queryKey: ['service-summary'],
    queryFn: () => api.get<{ totalAssets: number; expiringWarranties: number; activeAmcs: number; expiringAmcs: number; openTickets: number; urgentTickets: number; completedTickets: number }>('/service/summary').then(r => r.data),
  })
  const { data: ticketsRes, isLoading: ticketsLoading, isError: ticketsError, error: ticketsErr, refetch: refetchTickets } = useQuery({
    queryKey: ['service-tickets', ticketStatus, search],
    queryFn: () => api.get<{ data: TicketRecord[] }>('/service/tickets', { params: { ...(ticketStatus ? { status: ticketStatus } : {}), ...(search.trim() ? { search: search.trim() } : {}) } }).then(r => r.data),
    enabled: tab === 'tickets',
  })
  const { data: assetsRes, isLoading: assetsLoading, isError: assetsError, error: assetsErr, refetch: refetchAssets } = useQuery({
    queryKey: ['service-assets', search],
    queryFn: () => api.get<{ data: AssetRecord[] }>('/service/assets', { params: search.trim() ? { search: search.trim() } : {} }).then(r => r.data),
    enabled: tab === 'assets' || newTicketOpen || newAmcOpen,
  })
  const { data: amcsRes, isLoading: amcsLoading, isError: amcsError, error: amcsErr, refetch: refetchAmcs } = useQuery({
    queryKey: ['service-amc', search],
    queryFn: () => api.get<{ data: AmcRecord[] }>('/service/amc', { params: search.trim() ? { search: search.trim() } : {} }).then(r => r.data),
    enabled: tab === 'amc' || newTicketOpen,
  })

  const updateTicketStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch(`/service/tickets/${id}`, { status }).then(r => r.data),
    onSuccess: () => {
      toast.success('Ticket status updated')
      qc.invalidateQueries({ queryKey: ['service-tickets'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
      qc.invalidateQueries({ queryKey: ['service-amc'] })
    },
    onError: e => toast.error(e),
  })

  const checkIn = useMutation({
    mutationFn: async (id: string) => {
      let coords: { lat?: number; lng?: number } = {}
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        coords = await new Promise(resolve => {
          navigator.geolocation.getCurrentPosition(
            pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
            () => resolve({}),
            { timeout: 5000 },
          )
        })
      }
      return api.post(`/service/tickets/${id}/checkin`, { ...coords, address: coords.lat ? 'GPS Verified Site Visit' : 'Manual Site Check-In' }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Technician site check-in recorded')
      qc.invalidateQueries({ queryKey: ['service-tickets'] })
    },
    onError: e => toast.error(e),
  })

  const renewAmc = useMutation({
    mutationFn: (id: string) => api.post(`/service/amc/${id}/renew`).then(r => r.data),
    onSuccess: () => {
      toast.success('AMC renewed for 1 year')
      qc.invalidateQueries({ queryKey: ['service-amc'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
    },
    onError: e => toast.error(e),
  })

  const deleteTicket = useMutation({
    mutationFn: (id: string) => api.delete(`/service/tickets/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Ticket deleted')
      qc.invalidateQueries({ queryKey: ['service-tickets'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
    },
    onError: e => toast.error(e),
  })

  const tickets = ticketsRes?.data ?? []
  const assets = assetsRes?.data ?? []
  const amcs = amcsRes?.data ?? []

  return (
    <div className="page">
      <PageHeader
        title="Service & Maintenance"
        subtitle="Service tickets, installed equipment, warranties, and maintenance contracts."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {tab === 'tickets' && <Button variant="primary" onClick={() => setNewTicketOpen(true)}><Plus size={14} /> New Service Ticket</Button>}
            {tab === 'assets' && <Button variant="primary" onClick={() => setNewAssetOpen(true)}><Plus size={14} /> Register Machine</Button>}
            {tab === 'amc' && <Button variant="primary" onClick={() => setNewAmcOpen(true)}><Plus size={14} /> New AMC Contract</Button>}
          </div>
        }
      />

      {summary && (
        <div className="grid-stats" style={{ marginBottom: 18 }}>
          <StatCard label="Open Service Tickets" icon={<Wrench size={14} />} value={summary.openTickets} sub={`${summary.urgentTickets} urgent · ${summary.completedTickets} completed`} />
          <StatCard label="Active AMC Contracts" icon={<FileCheck size={14} />} value={summary.activeAmcs} sub={summary.expiringAmcs > 0 ? `${summary.expiringAmcs} expiring <30d` : 'All healthy'} />
          <StatCard label="Installed Machines" icon={<ShieldCheck size={14} />} value={summary.totalAssets} sub={summary.expiringWarranties > 0 ? `${summary.expiringWarranties} warranties expiring <30d` : 'Tracked by serial #'} />
          <StatCard label="Urgent Breakdowns" icon={<AlertTriangle size={14} />} value={summary.urgentTickets} sub="Requires immediate dispatch" />
        </div>
      )}

      <div role="tablist" className="tabs-line" style={{ marginBottom: 16 }}>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'tickets'} onClick={() => setTab('tickets')}>
          <Wrench size={14} /> Service Tickets ({summary ? summary.openTickets + summary.completedTickets : tickets.length})
        </button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'assets'} onClick={() => setTab('assets')}>
          <ShieldCheck size={14} /> Installed Equipment ({summary?.totalAssets ?? assets.length})
        </button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'amc'} onClick={() => setTab('amc')}>
          <FileCheck size={14} /> AMC Contracts ({summary?.activeAmcs ?? amcs.length})
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search ticket #, serial #, machine, contract…" style={{ flex: '1 1 240px', maxWidth: 360 }} />
        {tab === 'tickets' && (
          <Select className="input" style={{ width: 160 }} value={ticketStatus} onChange={e => setTicketStatus(e.target.value)} aria-label="Filter ticket status">
            <option value="">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="WAITING_PARTS">Waiting Parts</option>
            <option value="COMPLETED">Completed</option>
          </Select>
        )}
      </div>

      {tab === 'tickets' && (
        ticketsLoading ? <Loading /> : ticketsError ? (
          <QueryErrorCard title="Could not load service tickets" message={getErrorMessage(ticketsErr)} onRetry={() => refetchTickets()} />
        ) : tickets.length === 0 ? (
          <EmptyState icon={<Wrench size={20} />} title="No service tickets yet" description="Log breakdown calls, installations, commissioning, or scheduled AMC preventive maintenance visits." action={<Button variant="primary" onClick={() => setNewTicketOpen(true)}><Plus size={14} /> New Service Ticket</Button>} />
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ticket #</th>
                    <th>Customer &amp; Machine</th>
                    <th>Type / Priority</th>
                    <th>Site Check-In</th>
                    <th style={{ textAlign: 'right' }}>Billable</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map(t => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.ticketNumber}</div>
                        <div className="text-xs text-secondary">{t.title}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{t.contact?.company || t.contact?.name || '—'}</div>
                        <div className="text-xs text-secondary">{t.asset ? `${t.asset.machineName} (${t.asset.serialNumber})` : t.amc ? t.amc.contractNumber : '—'}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <Badge color="#64748B">{t.issueType.replace('_', ' ')}</Badge>
                          <Badge color={PRI_COLOR[t.priority] || '#64748B'}>{t.priority}</Badge>
                        </div>
                      </td>
                      <td className="text-xs">
                        {t.checkedInAt ? (
                          <span style={{ color: '#16A34A', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <CheckCircle2 size={12} /> {new Date(t.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        ) : (
                          <Button size="sm" loading={checkIn.isPending} onClick={() => checkIn.mutate(t.id)}>
                            <MapPin size={12} /> GPS Check-In
                          </Button>
                        )}
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>
                        {t.isUnderWarranty ? <Badge color="#16A34A">Warranty (0)</Badge> : formatMoney(t.totalBillable, currency)}
                      </td>
                      <td>
                        <Select
                          className="input input-sm"
                          style={{ width: 138 }}
                          aria-label={`Status for ${t.ticketNumber}`}
                          value={t.status}
                          onChange={e => updateTicketStatus.mutate({ id: t.id, status: e.target.value })}
                        >
                          {Object.keys(TICKET_STATUS_COLOR).map(st => <option key={st} value={st}>{st.replace('_', ' ')}</option>)}
                        </Select>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {isAdmin && (
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Delete ticket"
                            onClick={async () => (await confirmDialog({ title: `Delete ${t.ticketNumber}?`, confirmLabel: 'Delete', danger: true })) && deleteTicket.mutate(t.id)}
                          >
                            <Trash2 size={13} color="var(--danger)" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'assets' && (
        assetsLoading ? <Loading /> : assetsError ? (
          <QueryErrorCard title="Could not load installed equipment" message={getErrorMessage(assetsErr)} onRetry={() => refetchAssets()} />
        ) : assets.length === 0 ? (
          <EmptyState icon={<ShieldCheck size={20} />} title="No installed machines registered" description="Register sold machinery by serial number to track warranty expiries, AMC coverage, and service history." action={<Button variant="primary" onClick={() => setNewAssetOpen(true)}><Plus size={14} /> Register Machine</Button>} />
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Serial #</th>
                    <th>Machine / Model</th>
                    <th>Customer</th>
                    <th>Installed</th>
                    <th>Warranty Status</th>
                    <th>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map(a => {
                    const st = a.warrantyStatus?.state || 'NONE'
                    const days = a.warrantyStatus?.daysRemaining
                    return (
                      <tr key={a.id}>
                        <td style={{ fontWeight: 700, fontFamily: 'monospace' }}>{a.serialNumber}</td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{a.machineName}</div>
                          <div className="text-xs text-secondary">{[a.brand, a.modelNumber].filter(Boolean).join(' · ') || '—'}</div>
                        </td>
                        <td>{a.contact?.company || a.contact?.name || '—'}</td>
                        <td className="text-xs text-secondary">{a.installDate ? new Date(a.installDate).toLocaleDateString() : '—'}</td>
                        <td>
                          <Badge color={EXP_COLOR[st] || '#64748B'}>
                            {st === 'ACTIVE' ? `Under Warranty (${days}d)` : st === 'EXPIRING_SOON' ? `Expiring in ${days}d` : st === 'EXPIRED' ? 'Warranty Expired' : 'No Warranty'}
                          </Badge>
                        </td>
                        <td className="text-xs text-secondary">{a.locationAddress || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'amc' && (
        amcsLoading ? <Loading /> : amcsError ? (
          <QueryErrorCard title="Could not load AMC contracts" message={getErrorMessage(amcsErr)} onRetry={() => refetchAmcs()} />
        ) : amcs.length === 0 ? (
          <EmptyState icon={<FileCheck size={20} />} title="No AMC contracts yet" description="Create Annual Maintenance Contracts to track scheduled preventive maintenance visits and automatic 30-day renewal alerts." action={<Button variant="primary" onClick={() => setNewAmcOpen(true)}><Plus size={14} /> New AMC Contract</Button>} />
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Contract #</th>
                    <th>Customer &amp; Machine</th>
                    <th>Term</th>
                    <th>PM Visits</th>
                    <th style={{ textAlign: 'right' }}>Annual Value</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {amcs.map(c => {
                    const st = c.expiryStatus?.state || c.status
                    const days = c.expiryStatus?.daysRemaining
                    return (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.contractNumber}</div>
                          <div className="text-xs text-secondary">{c.title}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{c.contact?.company || c.contact?.name || '—'}</div>
                          <div className="text-xs text-secondary">{c.asset ? `${c.asset.machineName} (${c.asset.serialNumber})` : 'General Fleet'}</div>
                        </td>
                        <td className="text-xs text-secondary">
                          {new Date(c.startDate).toLocaleDateString()} → {new Date(c.endDate).toLocaleDateString()}
                        </td>
                        <td className="tabular" style={{ fontWeight: 600 }}>{c.visitsCompleted} / {c.visitsIncluded}</td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(c.annualValue, c.currency)}</td>
                        <td>
                          <Badge color={EXP_COLOR[st] || '#64748B'}>
                            {st === 'EXPIRING_SOON' ? `Expiring in ${days}d` : st}
                          </Badge>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {isManager && c.status === 'ACTIVE' && (
                            <Button size="sm" loading={renewAmc.isPending} onClick={() => renewAmc.mutate(c.id)}>
                              <RefreshCw size={12} /> Renew +1 Yr
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {newTicketOpen && <NewTicketModal assets={assets} amcs={amcs} onClose={() => setNewTicketOpen(false)} />}
      {newAssetOpen && <NewAssetModal onClose={() => setNewAssetOpen(false)} />}
      {newAmcOpen && <NewAmcModal assets={assets} currency={currency} onClose={() => setNewAmcOpen(false)} />}
    </div>
  )
}

function NewTicketModal({ assets, amcs, onClose }: { assets: AssetRecord[]; amcs: AmcRecord[]; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: contactsRes } = useContacts({ limit: 50 })
  const { data: members } = useMembers()
  const [form, setForm] = useState({
    title: '', issueType: 'BREAKDOWN', priority: 'MEDIUM', contactId: '', assetId: '', amcId: '',
    assignedToId: '', laborCharge: '0', partsCharge: '0', isUnderWarranty: false, description: '',
  })
  const [error, setError] = useState<string | null>(null)
  const create = useMutation({
    mutationFn: () => api.post('/service/tickets', {
      ...form,
      contactId: form.contactId || undefined,
      assetId: form.assetId || undefined,
      amcId: form.amcId || undefined,
      assignedToId: form.assignedToId || undefined,
      laborCharge: Number(form.laborCharge || 0),
      partsCharge: Number(form.partsCharge || 0),
    }).then(r => r.data),
    onSuccess: () => {
      toast.success('Service ticket created')
      qc.invalidateQueries({ queryKey: ['service-tickets'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })
  return (
    <Modal open onClose={onClose} title="New Service Ticket" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!form.title.trim()} onClick={() => create.mutate()}>Create Ticket</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Issue Summary *"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Hydraulic pressure drop on Edge Bander P6" autoFocus /></Field>
      <div className="form-row">
        <Field label="Issue Type">
          <Select className="input" value={form.issueType} onChange={e => setForm({ ...form, issueType: e.target.value })}>
            <option value="BREAKDOWN">Breakdown Repair</option>
            <option value="PREVENTIVE_PM">Preventive Maintenance (AMC)</option>
            <option value="INSTALLATION">Installation</option>
            <option value="COMMISSIONING">Commissioning</option>
            <option value="WARRANTY_CLAIM">Warranty Claim</option>
            <option value="SPARE_PARTS">Spare Parts Replacement</option>
          </Select>
        </Field>
        <Field label="Priority">
          <Select className="input" value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
            <option value="URGENT">Urgent</option>
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Customer">
          <Select searchable className="input" value={form.contactId} onChange={e => setForm({ ...form, contactId: e.target.value })}>
            <option value="">Select customer…</option>
            {(contactsRes?.data || []).map(c => <option key={c.id} value={c.id}>{c.company || c.name || c.phone}</option>)}
          </Select>
        </Field>
        <Field label="Installed Machine">
          <Select searchable className="input" value={form.assetId} onChange={e => setForm({ ...form, assetId: e.target.value })}>
            <option value="">None</option>
            {assets.map(a => <option key={a.id} value={a.id}>{a.serialNumber} — {a.machineName}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Linked AMC Contract">
          <Select className="input" value={form.amcId} onChange={e => setForm({ ...form, amcId: e.target.value })}>
            <option value="">None</option>
            {amcs.filter(c => c.status === 'ACTIVE').map(c => <option key={c.id} value={c.id}>{c.contractNumber} — {c.title}</option>)}
          </Select>
        </Field>
        <Field label="Assign Technician">
          <Select className="input" value={form.assignedToId} onChange={e => setForm({ ...form, assignedToId: e.target.value })}>
            <option value="">Unassigned</option>
            {(members || []).filter(m => m.status === 'ACTIVE').map(m => <option key={m.userId} value={m.userId}>{m.user.firstName} {m.user.lastName}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Labor Charge"><input className="input tabular" type="number" min="0" value={form.laborCharge} onChange={e => setForm({ ...form, laborCharge: e.target.value })} /></Field>
        <Field label="Spare Parts Charge"><input className="input tabular" type="number" min="0" value={form.partsCharge} onChange={e => setForm({ ...form, partsCharge: e.target.value })} /></Field>
      </div>
      <label className="check" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={form.isUnderWarranty} onChange={e => setForm({ ...form, isUnderWarranty: e.target.checked })} /> Covered under Warranty / AMC (AED 0 billable)
      </label>
      <Field label="Details / Fault Notes"><textarea className="input" rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
    </Modal>
  )
}

function NewAssetModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data: contactsRes } = useContacts({ limit: 50 })
  const [form, setForm] = useState({ serialNumber: '', machineName: '', modelNumber: '', brand: '', contactId: '', installDate: new Date().toISOString().slice(0, 10), warrantyMonths: '12', locationAddress: '' })
  const [error, setError] = useState<string | null>(null)
  const create = useMutation({
    mutationFn: () => api.post('/service/assets', { ...form, contactId: form.contactId || undefined, warrantyMonths: Number(form.warrantyMonths || 12) }).then(r => r.data),
    onSuccess: () => {
      toast.success('Installed machine registered')
      qc.invalidateQueries({ queryKey: ['service-assets'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })
  return (
    <Modal open onClose={onClose} title="Register Installed Machine" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!form.serialNumber.trim() || !form.machineName.trim()} onClick={() => create.mutate()}>Register</Button></>}>
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Serial Number *"><input className="input" value={form.serialNumber} onChange={e => setForm({ ...form, serialNumber: e.target.value })} placeholder="e.g. MYQ-2026-SN091" autoFocus /></Field>
        <Field label="Machine Name *"><input className="input" value={form.machineName} onChange={e => setForm({ ...form, machineName: e.target.value })} placeholder="e.g. Edge Banding Machine P6" /></Field>
      </div>
      <div className="form-row">
        <Field label="Brand"><input className="input" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} placeholder="e.g. AMUZAM / MYQ" /></Field>
        <Field label="Model Number"><input className="input" value={form.modelNumber} onChange={e => setForm({ ...form, modelNumber: e.target.value })} placeholder="e.g. EB-35PS" /></Field>
      </div>
      <Field label="Customer">
        <Select searchable className="input" value={form.contactId} onChange={e => setForm({ ...form, contactId: e.target.value })}>
          <option value="">Select customer…</option>
          {(contactsRes?.data || []).map(c => <option key={c.id} value={c.id}>{c.company || c.name || c.phone}</option>)}
        </Select>
      </Field>
      <div className="form-row">
        <Field label="Install Date"><input className="input" type="date" value={form.installDate} onChange={e => setForm({ ...form, installDate: e.target.value })} /></Field>
        <Field label="Warranty (Months)"><input className="input tabular" type="number" min="0" max="120" value={form.warrantyMonths} onChange={e => setForm({ ...form, warrantyMonths: e.target.value })} /></Field>
      </div>
      <Field label="Site / Factory Address"><input className="input" value={form.locationAddress} onChange={e => setForm({ ...form, locationAddress: e.target.value })} placeholder="e.g. Al Quoz Industrial Area 3, Dubai" /></Field>
    </Modal>
  )
}

function NewAmcModal({ assets, currency, onClose }: { assets: AssetRecord[]; currency: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: contactsRes } = useContacts({ limit: 50 })
  const [form, setForm] = useState(() => {
    const now = Date.now()
    return {
      title: '',
      contactId: '',
      assetId: '',
      startDate: new Date(now).toISOString().slice(0, 10),
      endDate: new Date(now + 365 * 86_400_000).toISOString().slice(0, 10),
      annualValue: '6000',
      visitsIncluded: '4',
      notes: '',
    }
  })
  const [error, setError] = useState<string | null>(null)
  const create = useMutation({
    mutationFn: () => api.post('/service/amc', { ...form, contactId: form.contactId || undefined, assetId: form.assetId || undefined, annualValue: Number(form.annualValue || 0), visitsIncluded: Number(form.visitsIncluded || 4), currency }).then(r => r.data),
    onSuccess: () => {
      toast.success('AMC contract created')
      qc.invalidateQueries({ queryKey: ['service-amc'] })
      qc.invalidateQueries({ queryKey: ['service-summary'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })
  return (
    <Modal open onClose={onClose} title="New Annual Maintenance Contract (AMC)" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!form.title.trim()} onClick={() => create.mutate()}>Create AMC</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Contract Title *"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Annual Preventive Maintenance — Carpentry Line" autoFocus /></Field>
      <div className="form-row">
        <Field label="Customer">
          <Select searchable className="input" value={form.contactId} onChange={e => setForm({ ...form, contactId: e.target.value })}>
            <option value="">Select customer…</option>
            {(contactsRes?.data || []).map(c => <option key={c.id} value={c.id}>{c.company || c.name || c.phone}</option>)}
          </Select>
        </Field>
        <Field label="Machine (optional)">
          <Select searchable className="input" value={form.assetId} onChange={e => setForm({ ...form, assetId: e.target.value })}>
            <option value="">All customer machines</option>
            {assets.map(a => <option key={a.id} value={a.id}>{a.serialNumber} — {a.machineName}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Start Date"><input className="input" type="date" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label="End Date"><input className="input" type="date" value={form.endDate} onChange={e => setForm({ ...form, endDate: e.target.value })} /></Field>
      </div>
      <div className="form-row">
        <Field label={`Annual Value (${currency})`}><input className="input tabular" type="number" min="0" value={form.annualValue} onChange={e => setForm({ ...form, annualValue: e.target.value })} /></Field>
        <Field label="Included PM Visits / Yr"><input className="input tabular" type="number" min="1" max="365" value={form.visitsIncluded} onChange={e => setForm({ ...form, visitsIncluded: e.target.value })} /></Field>
      </div>
      <Field label="Scope / Notes"><textarea className="input" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
    </Modal>
  )
}
