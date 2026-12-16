'use client'

import { memo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bookmark, CheckSquare, Download, Mail, MessageSquare, Plus, Send, Sliders, Sparkles, Tag, Trash2,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, StatCard, confirmDialog, formatMoney,
} from '@/components/ui'
import { RecordCommentsWidget, type CommentEntityType } from '@/components/RecordCommentsWidget'

interface CeoDigestResponse {
  generatedAt: string
  periodLabel: string
  scheduleNote: string
  companyNames: string[]
  currency: string
  acceptedSalesCount: number
  acceptedSalesTotal: number
  overdueInvoicesCount: number
  overdueInvoicesTotal: number
  pendingApprovalsCount: number
  expiringDocumentsCount: number
  expiringAmcsCount: number
  lowStockItemsCount: number
  maturingPdcsCount: number
  maturingPdcsTotal: number
  previewText: string
}

interface SavedViewRecord {
  id: string
  entityType: string
  name: string
  filters: Record<string, string>
  isShared: boolean
  user?: { firstName: string; lastName: string; email: string }
}

interface CustomFieldRecord {
  id: string
  entityType: 'CONTACT' | 'PRODUCT' | 'SERVICE_TICKET' | 'DEAL'
  fieldKey: string
  label: string
  fieldType: 'TEXT' | 'NUMBER' | 'SELECT' | 'BOOLEAN' | 'DATE'
  options: string[]
  placeholder: string | null
  isRequired: boolean
}

interface SimpleContact {
  id: string
  name: string | null
  company: string | null
  phone: string | null
  lifecycleStage: string | null
  tags: string[]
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

export const PlatformPowerPanel = memo(function PlatformPowerPanel() {
  const sp = useSearchParams()
  const isAdmin = useHasRole('ADMIN')
  const reqTab = sp?.get('sub')
  const [sub, setSub] = useState<'digest' | 'mentions' | 'bulk' | 'fields'>(() => {
    if (reqTab === 'mentions' || reqTab === 'bulk' || reqTab === 'fields') return reqTab
    if (reqTab === 'digest' && isAdmin) return 'digest'
    return isAdmin ? 'digest' : 'mentions'
  })

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div className="tabs">
        {isAdmin && (
          <button type="button" className={`tab${sub === 'digest' ? ' active' : ''}`} onClick={() => setSub('digest')}>
            <Mail size={13} style={{ marginRight: 5 }} /> CEO Weekly Digest
          </button>
        )}
        <button type="button" className={`tab${sub === 'mentions' ? ' active' : ''}`} onClick={() => setSub('mentions')}>
          <MessageSquare size={13} style={{ marginRight: 5 }} /> @mentions &amp; Activity
        </button>
        <button type="button" className={`tab${sub === 'bulk' ? ' active' : ''}`} onClick={() => setSub('bulk')}>
          <CheckSquare size={13} style={{ marginRight: 5 }} /> Bulk Actions &amp; Saved Views
        </button>
        <button type="button" className={`tab${sub === 'fields' ? ' active' : ''}`} onClick={() => setSub('fields')}>
          <Sliders size={13} style={{ marginRight: 5 }} /> Custom Fields Builder
        </button>
      </div>

      {sub === 'digest' && isAdmin && <CeoDigestSection />}
      {sub === 'mentions' && <MentionsTimelineSection />}
      {sub === 'bulk' && <BulkAndViewsSection />}
      {sub === 'fields' && <CustomFieldsBuilderSection />}
    </div>
  )
})

function CeoDigestSection() {
  const isOwner = useHasRole('OWNER')
  const [scopeAll, setScopeAll] = useState(isOwner)
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['ceo-weekly-digest', scopeAll],
    queryFn: () =>
      api
        .get<CeoDigestResponse>('/platform/ceo-digest', { params: scopeAll ? { scope: 'all' } : undefined })
        .then(r => r.data),
  })

  const sendMut = useMutation({
    mutationFn: (channel: 'email' | 'whatsapp') =>
      api
        .post<{ whatsappUrl?: string; message?: string }>('/platform/ceo-digest/send', {
          channel,
          scope: scopeAll ? 'all' : undefined,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
        })
        .then(r => r.data),
    onSuccess: (res, channel) => {
      if (channel === 'whatsapp' && res.whatsappUrl) {
        window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer')
        toast.success('Opened WhatsApp CEO Weekly Digest')
      } else {
        toast.success(res.message || 'Weekly digest dispatched')
      }
    },
    onError: e => toast.error(e),
  })

  if (isLoading) return <Loading />
  if (isError) return <QueryErrorCard title="Could not compute CEO Weekly Digest" message={getErrorMessage(error)} onRetry={() => refetch()} />
  if (!data) return null

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Scheduled CEO Weekly Executive Digest</div>
            <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
              {data.scheduleNote} · Scope: {data.companyNames.join(', ')}
            </div>
          </div>
          {isOwner && (
            <label className="check" style={{ alignItems: 'center' }}>
              <input type="checkbox" checked={scopeAll} onChange={e => setScopeAll(e.target.checked)} />
              All MYAN Group Companies
            </label>
          )}
        </div>

        <div className="grid-stats" style={{ marginBottom: 14 }}>
          <StatCard label="Accepted Sales (7d)" value={formatMoney(data.acceptedSalesTotal, data.currency)} sub={`${data.acceptedSalesCount} accepted quote(s)`} />
          <StatCard label="Overdue Invoices" value={formatMoney(data.overdueInvoicesTotal, data.currency)} sub={`${data.overdueInvoicesCount} overdue invoice(s)`} />
          <StatCard label="Pending Approvals" value={String(data.pendingApprovalsCount)} sub="Discount approvals waiting" />
          <StatCard label="Expiring Docs / AMCs" value={`${data.expiringDocumentsCount} / ${data.expiringAmcsCount}`} sub="Within next 30 days" />
          <StatCard label="Low Stock / PDCs (7d)" value={`${data.lowStockItemsCount} / ${data.maturingPdcsCount}`} sub={`PDC ${formatMoney(data.maturingPdcsTotal, data.currency)}`} />
        </div>

        <div className="form-row" style={{ marginBottom: 10 }}>
          <Field label="Recipient Email (defaults to your login email)">
            <input className="input input-sm" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="ceo@myangroup.com" />
          </Field>
          <Field label="Recipient WhatsApp Number (optional)">
            <input className="input input-sm" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+971 50 000 0000" />
          </Field>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" loading={sendMut.isPending} onClick={() => sendMut.mutate('whatsapp')}>
            <Send size={13} /> Send via WhatsApp
          </Button>
          <Button size="sm" variant="secondary" loading={sendMut.isPending} onClick={() => sendMut.mutate('email')}>
            <Mail size={13} /> Send Digest Email Now
          </Button>
        </div>
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div className="text-xs text-secondary" style={{ fontWeight: 600, marginBottom: 6 }}>WEEKLY DIGEST MESSAGE PREVIEW</div>
        <pre style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', fontFamily: 'inherit', color: 'var(--text)' }}>
          {data.previewText}
        </pre>
      </div>
    </div>
  )
}

function MentionsTimelineSection() {
  const [entityType, setEntityType] = useState<CommentEntityType>('QUOTATION')
  const [entityId, setEntityId] = useState('general')

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div className="card" style={{ padding: 14 }}>
        <div className="form-row">
          <Field label="Record Type">
            <Select className="input input-sm" value={entityType} onChange={e => setEntityType(e.target.value as CommentEntityType)}>
              <option value="QUOTATION">Quotations</option>
              <option value="DEAL">Deals / Pipeline</option>
              <option value="INVOICE">Commercial Invoices</option>
              <option value="SERVICE_TICKET">Service Tickets</option>
              <option value="CONTACT">Contacts</option>
              <option value="PURCHASE_ORDER">Purchase Orders</option>
            </Select>
          </Field>
          <Field label="Record Reference / ID" hint="Tag @ceo, @manager, @admin, or teammate first name">
            <input className="input input-sm" value={entityId} onChange={e => setEntityId(e.target.value)} placeholder="Quote # / Deal ID / Ticket #" />
          </Field>
        </div>
      </div>

      <RecordCommentsWidget
        entityType={entityType}
        entityId={entityId.trim() || 'general'}
        title={`Internal Activity & @mentions — ${entityType.replace(/_/g, ' ')} (${entityId || 'general'})`}
      />
    </div>
  )
}

function BulkAndViewsSection() {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [viewName, setViewName] = useState('')
  const [exporting, setExporting] = useState(false)

  const { data: contactsRes, isLoading } = useQuery({
    queryKey: ['bulk-contacts', search],
    queryFn: () =>
      api
        .get<{ data: SimpleContact[] }>('/contacts', { params: { limit: 60, ...(search.trim() ? { search: search.trim() } : {}) } })
        .then(r => r.data.data || []),
  })

  const { data: views = [] } = useQuery({
    queryKey: ['saved-views', 'CONTACTS'],
    queryFn: () => api.get<{ data: SavedViewRecord[] }>('/platform/saved-views', { params: { entityType: 'CONTACTS' } }).then(r => r.data.data || []),
  })

  const bulkMut = useMutation({
    mutationFn: (action: 'ADD_TAG' | 'REMOVE_TAG') =>
      api.post('/platform/bulk/contacts', { ids: selectedIds, action, tag: tagInput.trim() }).then(r => r.data),
    onSuccess: (res: { updated: number; tag: string }, action) => {
      toast.success(`${action === 'ADD_TAG' ? 'Tagged' : 'Untagged'} ${res.updated} contact(s) with "${res.tag}"`)
      setTagInput('')
      setSelectedIds([])
      qc.invalidateQueries({ queryKey: ['bulk-contacts'] })
    },
    onError: e => toast.error(e),
  })

  const saveViewMut = useMutation({
    mutationFn: () =>
      api.post('/platform/saved-views', { entityType: 'CONTACTS', name: viewName.trim(), filters: { search }, isShared: true }).then(r => r.data),
    onSuccess: () => {
      toast.success('Saved filter view')
      setViewName('')
      qc.invalidateQueries({ queryKey: ['saved-views'] })
    },
    onError: e => toast.error(e),
  })

  const delViewMut = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/saved-views/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-views'] }),
  })

  const handleExport = async (entityType: 'CONTACTS' | 'DEALS' | 'INVOICES') => {
    setExporting(true)
    try {
      const res = await api.get<Blob>('/platform/bulk/export', {
        params: {
          entityType,
          ...(entityType === 'CONTACTS' && selectedIds.length ? { ids: selectedIds.join(',') } : {}),
          ...(entityType === 'CONTACTS' && search.trim() ? { search: search.trim() } : {}),
        },
        responseType: 'blob',
      })
      triggerBlobDownload(res.data, `crm-${entityType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.xlsx`)
      toast.success(`Exported ${entityType.toLowerCase()} Excel workbook`)
    } catch (e) {
      toast.error(e, 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const contacts = contactsRes || []
  const toggleAll = () => {
    setSelectedIds(prev => (prev.length === contacts.length ? [] : contacts.map(c => c.id)))
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      {/* Saved Views Bar */}
      <div className="card" style={{ padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Bookmark size={14} color="var(--brand)" /> Saved Filter Views &amp; Excel Exports
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" loading={exporting} onClick={() => handleExport('CONTACTS')}>
              <Download size={12} /> Export Contacts (.xlsx)
            </Button>
            <Button size="sm" variant="secondary" loading={exporting} onClick={() => handleExport('DEALS')}>
              <Download size={12} /> Export Leads (.xlsx)
            </Button>
            <Button size="sm" variant="secondary" loading={exporting} onClick={() => handleExport('INVOICES')}>
              <Download size={12} /> Export Invoices (.xlsx)
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <input className="input input-sm" style={{ flex: '1 1 200px', maxWidth: 260 }} placeholder="Filter contacts by name, company, phone…" value={search} onChange={e => setSearch(e.target.value)} />
          <input className="input input-sm" style={{ width: 190 }} placeholder="New saved view name…" value={viewName} onChange={e => setViewName(e.target.value)} />
          <Button size="sm" variant="primary" disabled={viewName.trim().length < 2} loading={saveViewMut.isPending} onClick={() => saveViewMut.mutate()}>
            <Plus size={12} /> Save View
          </Button>
        </div>

        {views.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {views.map(v => (
              <span key={v.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <button type="button" className="pill" onClick={() => setSearch(v.filters?.search || '')}>
                  {v.name}
                </button>
                <button type="button" className="icon-btn" aria-label={`Delete ${v.name}`} onClick={() => delViewMut.mutate(v.id)}>
                  <Trash2 size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Bulk Action Bar + Multi-select Table */}
      <div className="card" style={{ padding: 14 }}>
        {isManager && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <span className="text-xs text-secondary"><strong>{selectedIds.length}</strong> contact(s) selected</span>
            <input className="input input-sm" style={{ width: 170 }} placeholder="Tag (e.g., VIP-Buyer)" value={tagInput} onChange={e => setTagInput(e.target.value)} />
            <Button size="sm" variant="primary" disabled={!selectedIds.length || !tagInput.trim()} loading={bulkMut.isPending} onClick={() => bulkMut.mutate('ADD_TAG')}>
              <Tag size={12} /> Bulk Add Tag
            </Button>
            <Button size="sm" variant="secondary" disabled={!selectedIds.length || !tagInput.trim()} loading={bulkMut.isPending} onClick={() => bulkMut.mutate('REMOVE_TAG')}>
              Remove Tag
            </Button>
          </div>
        )}

        {isLoading ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input type="checkbox" checked={contacts.length > 0 && selectedIds.length === contacts.length} onChange={toggleAll} aria-label="Select all contacts" />
                  </th>
                  <th>Contact / Company</th>
                  <th>Phone</th>
                  <th>Tags</th>
                </tr>
              </thead>
              <tbody>
                {contacts.slice(0, 25).map(c => (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={() => setSelectedIds(p => (p.includes(c.id) ? p.filter(x => x !== c.id) : [...p, c.id]))}
                        aria-label={`Select ${c.company || c.name || c.id}`}
                      />
                    </td>
                    <td style={{ fontWeight: 500 }}>{c.company || c.name || 'Unnamed'}</td>
                    <td className="tabular text-secondary">{c.phone || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {(c.tags || []).map(t => <Badge key={t} color="#2563EB">{t}</Badge>)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function CustomFieldsBuilderSection() {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const [entityFilter, setEntityFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['custom-field-defs', entityFilter],
    queryFn: () =>
      api
        .get<{ data: CustomFieldRecord[] }>('/platform/custom-fields', { params: entityFilter ? { entityType: entityFilter } : undefined })
        .then(r => r.data.data || []),
  })

  const presetMut = useMutation({
    mutationFn: () => api.post('/platform/custom-fields/presets').then(r => r.data),
    onSuccess: (res: { seeded: number }) => {
      toast.success(`Loaded ${res.seeded} UAE machinery custom field presets`)
      qc.invalidateQueries({ queryKey: ['custom-field-defs'] })
    },
    onError: e => toast.error(e),
  })

  const delMut = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/custom-fields/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Custom field removed')
      qc.invalidateQueries({ queryKey: ['custom-field-defs'] })
    },
    onError: e => toast.error(e),
  })

  const rows = data || []

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ width: 200 }}>
          <Select className="input input-sm" value={entityFilter} onChange={e => setEntityFilter(e.target.value)} aria-label="Filter custom fields entity">
            <option value="">All modules</option>
            <option value="CONTACT">Contacts</option>
            <option value="PRODUCT">Products / Machines</option>
            <option value="SERVICE_TICKET">Service Tickets</option>
            <option value="DEAL">Deals</option>
          </Select>
        </div>
        {isAdmin && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" loading={presetMut.isPending} onClick={() => presetMut.mutate()}>
              <Sparkles size={13} /> Load Machinery Presets
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={13} /> New Custom Field
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load custom fields" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Sliders size={20} />}
          title="No custom fields defined"
          description="Define extra fields on Contacts, Products, Service Tickets, or Deals (e.g., Factory Power 3-Phase, Machine Voltage, Industry Sector)."
          action={isAdmin ? <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> New Custom Field</Button> : undefined}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Field Label</th>
                  <th>Key</th>
                  <th>Type / Options</th>
                  {isAdmin && <th style={{ textAlign: 'right' }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(f => (
                  <tr key={f.id}>
                    <td><Badge color="#7C3AED">{f.entityType.replace(/_/g, ' ')}</Badge></td>
                    <td style={{ fontWeight: 600 }}>
                      {f.label} {f.isRequired && <span style={{ color: '#DC2626' }}>*</span>}
                    </td>
                    <td className="tabular text-xs text-secondary">{f.fieldKey}</td>
                    <td className="text-xs text-secondary">
                      <strong>{f.fieldType}</strong>
                      {f.options?.length ? ` (${f.options.join(', ')})` : ''}
                    </td>
                    {isAdmin && (
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Delete ${f.label}`}
                          onClick={async () => (await confirmDialog({ title: `Delete "${f.label}"?`, message: 'Stored values for this custom field will also be removed.', confirmLabel: 'Delete', danger: true })) && delMut.mutate(f.id)}
                        >
                          <Trash2 size={13} color="var(--danger)" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && <CreateCustomFieldModal onClose={() => setCreateOpen(false)} />}
    </>
  )
}

function CreateCustomFieldModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [entityType, setEntityType] = useState<'CONTACT' | 'PRODUCT' | 'SERVICE_TICKET' | 'DEAL'>('CONTACT')
  const [label, setLabel] = useState('')
  const [fieldType, setFieldType] = useState<'TEXT' | 'NUMBER' | 'SELECT' | 'BOOLEAN' | 'DATE'>('TEXT')
  const [optionsText, setOptionsText] = useState('')
  const [placeholder, setPlaceholder] = useState('')
  const [isRequired, setIsRequired] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (label.trim().length < 2) throw new Error('Field label must be at least 2 characters.')
      const options = optionsText.split(',').map(s => s.trim()).filter(Boolean)
      if (fieldType === 'SELECT' && !options.length) throw new Error('Enter comma-separated options for a Dropdown field.')
      setError(null)
      return api.post('/platform/custom-fields', {
        entityType,
        label: label.trim(),
        fieldType,
        options,
        placeholder: placeholder.trim() || undefined,
        isRequired,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Custom field created')
      qc.invalidateQueries({ queryKey: ['custom-field-defs'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="New Custom Field"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Create Field</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Target Module *">
          <Select className="input" value={entityType} onChange={e => setEntityType(e.target.value as CustomFieldRecord['entityType'])}>
            <option value="CONTACT">Contacts</option>
            <option value="PRODUCT">Products / Machines</option>
            <option value="SERVICE_TICKET">Service Tickets</option>
            <option value="DEAL">Deals</option>
          </Select>
        </Field>
        <Field label="Field Type *">
          <Select className="input" value={fieldType} onChange={e => setFieldType(e.target.value as CustomFieldRecord['fieldType'])}>
            <option value="TEXT">Text</option>
            <option value="NUMBER">Number</option>
            <option value="SELECT">Dropdown (Select)</option>
            <option value="BOOLEAN">Yes / No</option>
            <option value="DATE">Date</option>
          </Select>
        </Field>
      </div>
      <Field label="Field Label *"><input className="input" value={label} onChange={e => setLabel(e.target.value)} placeholder="Factory Power (3-Phase) / Machine Voltage" /></Field>
      {fieldType === 'SELECT' && (
        <Field label="Dropdown Options (comma-separated) *">
          <input className="input" value={optionsText} onChange={e => setOptionsText(e.target.value)} placeholder="380V 3-Phase, 415V 3-Phase, 220V Single-Phase" />
        </Field>
      )}
      <Field label="Placeholder (optional)"><input className="input" value={placeholder} onChange={e => setPlaceholder(e.target.value)} placeholder="Helper text shown inside input" /></Field>
      <label className="check" style={{ marginTop: 4 }}>
        <input type="checkbox" checked={isRequired} onChange={e => setIsRequired(e.target.checked)} />
        Required field
      </label>
    </Modal>
  )
}
