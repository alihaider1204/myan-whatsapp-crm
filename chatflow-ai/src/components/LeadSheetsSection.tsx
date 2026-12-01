'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, Plus, RefreshCw, Trash2, Edit, Send, Copy } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, confirmDialog, formatDate } from './ui'

interface LeadSheetSource {
  id: string
  name: string
  sheetUrl: string
  columnMapping: Record<string, string>
  greetingTemplate: string
  webhookSecret?: string | null
  autoStartWhatsapp: boolean
  autoAssign: boolean
  isActive: boolean
  lastSyncedAt?: string | null
  lastSyncError?: string | null
  totalImported: number
  createdAt: string
}

interface LeadSheetRow {
  id: string
  sourceId: string
  name: string | null
  phone: string
  email: string | null
  interest: string | null
  assignedUserId: string | null
  whatsappSent: boolean
  whatsappError: string | null
  createdAt: string
}

const DEFAULT_GREETING =
  'Hello {{name}}, thank you for your inquiry about {{interest}}! Our sales specialist from {{company}} is reviewing your request and will assist you shortly.'

export default function LeadSheetsSection() {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')

  const { data: sources = [], isLoading } = useQuery({
    queryKey: ['lead-sheets'],
    queryFn: () => api.get<LeadSheetSource[]>('/lead-sheets').then(r => r.data),
    enabled: isManager,
  })

  const { data: rows = [] } = useQuery({
    queryKey: ['lead-sheet-rows'],
    queryFn: () => api.get<LeadSheetRow[]>('/lead-sheets/rows', { params: { limit: 20 } }).then(r => r.data),
    enabled: isManager,
  })

  const [editing, setEditing] = useState<LeadSheetSource | 'new' | null>(null)
  const [testing, setTesting] = useState<LeadSheetSource | null>(null)

  const sync = useMutation({
    mutationFn: (id: string) => api.post<{ scanned: number; imported: number; skipped: number }>(`/lead-sheets/${id}/sync`).then(r => r.data),
    onSuccess: d => {
      toast.success(`Synced: ${d.imported} new lead(s), ${d.skipped} existing skipped`)
      qc.invalidateQueries({ queryKey: ['lead-sheets'] })
      qc.invalidateQueries({ queryKey: ['lead-sheet-rows'] })
    },
    onError: e => {
      toast.error(e)
      qc.invalidateQueries({ queryKey: ['lead-sheets'] })
    },
  })

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/lead-sheets/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Google Sheet removed')
      qc.invalidateQueries({ queryKey: ['lead-sheets'] })
      qc.invalidateQueries({ queryKey: ['lead-sheet-rows'] })
    },
    onError: e => toast.error(e),
  })

  if (!isManager) return null

  return (
    <div style={{ marginTop: 32 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="section-title" style={{ marginBottom: 2 }}>
            <FileSpreadsheet size={16} /> Google Sheets Lead Intake (Instagram Lead Ads)
          </h2>
          <p className="text-xs text-secondary">
            Automatically sync leads from Google Sheets, assign them alternately to salesmen, and start the WhatsApp conversation.
          </p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="primary" onClick={() => setEditing('new')}>
            <Plus size={14} /> Connect Google Sheet
          </Button>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : !sources.length ? (
        <div className="card">
          <EmptyState
            icon={<FileSpreadsheet size={20} />}
            title="No Google Sheets connected"
            description="Connect your Instagram Lead Form Google Sheet to auto-assign leads and start WhatsApp chats automatically."
          />
        </div>
      ) : (
        <div className="card" style={{ marginBottom: 16 }}>
          {sources.map(s => (
            <div key={s.id} className="list-row" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{s.name}</span>
                  <Badge color={s.isActive ? '#16A34A' : '#94A3B8'} dot>{s.isActive ? 'Active' : 'Paused'}</Badge>
                  {s.autoAssign && <Badge color="#2563EB">Alternating Assign</Badge>}
                  {s.autoStartWhatsapp && <Badge color="#16A34A">Auto-Start WhatsApp</Badge>}
                </div>
                <div className="text-xs text-secondary truncate" style={{ marginTop: 3 }}>{s.sheetUrl}</div>
                <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                  Imported: <strong>{s.totalImported}</strong>
                  {s.lastSyncedAt ? ` · Last synced ${formatDate(s.lastSyncedAt)}` : ' · Not synced yet'}
                </div>
                {s.lastSyncError && <div className="text-xs text-danger" style={{ marginTop: 2 }}>{s.lastSyncError}</div>}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button size="sm" loading={sync.isPending && sync.variables === s.id} onClick={() => sync.mutate(s.id)}>
                  <RefreshCw size={13} /> Sync Now
                </Button>
                {isAdmin && (
                  <>
                    <Button size="sm" onClick={() => setTesting(s)}>
                      <Send size={13} /> Test Lead
                    </Button>
                    <button type="button" className="icon-btn" title="Configure" aria-label="Configure sheet" onClick={() => setEditing(s)}>
                      <Edit size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ color: 'var(--danger)' }}
                      title="Delete"
                      aria-label="Delete sheet"
                      onClick={async () => (await confirmDialog({ title: `Remove "${s.name}"?`, confirmLabel: 'Remove', danger: true })) && del.mutate(s.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {rows.length > 0 && (
        <div className="card">
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13 }}>
            Recent Sheet Leads ({rows.length})
          </div>
          <div className="table-wrap">
            <table className="table table-compact" style={{ fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Phone / Email</th>
                  <th>Interest</th>
                  <th>WhatsApp Start</th>
                  <th>Imported</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 500 }}>{r.name || '—'}</td>
                    <td className="tabular">
                      <div>+{r.phone}</div>
                      {r.email && <div className="text-xs text-secondary">{r.email}</div>}
                    </td>
                    <td>{r.interest || '—'}</td>
                    <td>
                      {r.whatsappSent ? (
                        <Badge color="#16A34A">Sent</Badge>
                      ) : r.whatsappError ? (
                        <span title={r.whatsappError}><Badge color="#DC2626">Failed</Badge></span>
                      ) : (
                        <Badge color="#64748B">Skipped</Badge>
                      )}
                    </td>
                    <td className="text-secondary" style={{ whiteSpace: 'nowrap' }}>{formatDate(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && <SheetModal source={editing} onClose={() => setEditing(null)} />}
      {testing && <TestLeadModal source={testing} onClose={() => setTesting(null)} />}
    </div>
  )
}

function SheetModal({ source, onClose }: { source: LeadSheetSource | 'new'; onClose: () => void }) {
  const qc = useQueryClient()
  const isNew = source === 'new'
  const [name, setName] = useState(isNew ? '' : source.name)
  const [sheetUrl, setSheetUrl] = useState(isNew ? '' : source.sheetUrl)
  const [colName, setColName] = useState(isNew ? 'full_name' : source.columnMapping?.name || 'full_name')
  const [colPhone, setColPhone] = useState(isNew ? 'phone_number' : source.columnMapping?.phone || 'phone_number')
  const [colEmail, setColEmail] = useState(isNew ? 'email' : source.columnMapping?.email || 'email')
  const [colInterest, setColInterest] = useState(isNew ? 'interested_in' : source.columnMapping?.interest || 'interested_in')
  const [greetingTemplate, setGreetingTemplate] = useState(isNew ? DEFAULT_GREETING : source.greetingTemplate)
  const [autoAssign, setAutoAssign] = useState(isNew ? true : source.autoAssign)
  const [autoStartWhatsapp, setAutoStartWhatsapp] = useState(isNew ? true : source.autoStartWhatsapp)
  const [isActive, setIsActive] = useState(isNew ? true : source.isActive)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        sheetUrl: sheetUrl.trim(),
        columnMapping: { name: colName.trim(), phone: colPhone.trim(), email: colEmail.trim(), interest: colInterest.trim() },
        greetingTemplate: greetingTemplate.trim() || DEFAULT_GREETING,
        autoAssign,
        autoStartWhatsapp,
        isActive,
      }
      return isNew
        ? api.post('/lead-sheets', payload).then(r => r.data)
        : api.patch(`/lead-sheets/${source.id}`, payload).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(isNew ? 'Google Sheet connected' : 'Google Sheet updated')
      qc.invalidateQueries({ queryKey: ['lead-sheets'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '')

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Connect Google Sheet' : `Configure ${source.name}`}
      width={620}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!name.trim() || !sheetUrl.trim()} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Source Name"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Instagram Excavator Lead Form" /></Field>
      <Field label="Google Sheet URL or Published CSV URL" hint="Paste the Google Sheet link (set sharing to 'Anyone with link can view' or File → Share → Publish to web as CSV)">
        <input className="input" value={sheetUrl} onChange={e => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0" />
      </Field>
      <div className="form-row">
        <Field label="Name Column"><input className="input" value={colName} onChange={e => setColName(e.target.value)} /></Field>
        <Field label="Phone Column"><input className="input" value={colPhone} onChange={e => setColPhone(e.target.value)} /></Field>
      </div>
      <div className="form-row">
        <Field label="Email Column"><input className="input" value={colEmail} onChange={e => setColEmail(e.target.value)} /></Field>
        <Field label="Interested In Column"><input className="input" value={colInterest} onChange={e => setColInterest(e.target.value)} /></Field>
      </div>
      <Field label="Opening WhatsApp Message" hint="Variables: {{name}}, {{interest}}, {{company}}">
        <textarea className="input" rows={3} value={greetingTemplate} onChange={e => setGreetingTemplate(e.target.value)} />
      </Field>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}>
        <label className="check"><input type="checkbox" checked={autoAssign} onChange={e => setAutoAssign(e.target.checked)} /> Auto-assign alternately (Salesman 1 → 2)</label>
        <label className="check"><input type="checkbox" checked={autoStartWhatsapp} onChange={e => setAutoStartWhatsapp(e.target.checked)} /> Auto-start WhatsApp chat</label>
        <label className="check"><input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} /> Active (poll every 2 min)</label>
      </div>
      {!isNew && source.webhookSecret && (
        <div className="callout">
          <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>Instant Push Webhook (Optional: Apps Script / Zapier / Make)</div>
          <div className="copy-field" style={{ alignItems: 'center' }}>
            <input className="input input-sm" readOnly value={`${apiBase}/lead-sheets/webhook/${source.id}`} />
            <Button size="sm" onClick={() => navigator.clipboard.writeText(`${apiBase}/lead-sheets/webhook/${source.id}`).then(() => toast.success('Copied'))}><Copy size={12} /></Button>
          </div>
          <div className="text-xs text-secondary" style={{ marginTop: 4, wordBreak: 'break-all' }}>Header: <code>x-sheet-secret: {source.webhookSecret}</code></div>
        </div>
      )}
    </Modal>
  )
}

function TestLeadModal({ source, onClose }: { source: LeadSheetSource; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('Tariq Al-Mansoor')
  const [phone, setPhone] = useState('+971501239876')
  const [email, setEmail] = useState('tariq@example.com')
  const [interest, setInterest] = useState('21-Ton Hydraulic Excavator')
  const [error, setError] = useState<string | null>(null)

  const submit = useMutation({
    mutationFn: () => api.post<{ created: boolean; reason?: string; row?: LeadSheetRow }>(`/lead-sheets/${source.id}/ingest`, { name, phone, email, interest }).then(r => r.data),
    onSuccess: d => {
      if (!d.created) toast.info(`Skipped (${d.reason})`)
      else toast.success(d.row?.whatsappSent ? 'Lead imported, assigned & WhatsApp started!' : 'Lead imported & assigned!')
      qc.invalidateQueries({ queryKey: ['lead-sheets'] })
      qc.invalidateQueries({ queryKey: ['lead-sheet-rows'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Test Lead Intake — ${source.name}`}
      description="Simulates a new Instagram Lead Ad row arriving from your Google Sheet."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={submit.isPending} onClick={() => submit.mutate()}>Inject &amp; Process Lead</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Customer Name"><input className="input" value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="form-row">
        <Field label="WhatsApp Phone"><input className="input" value={phone} onChange={e => setPhone(e.target.value)} /></Field>
        <Field label="Email"><input className="input" value={email} onChange={e => setEmail(e.target.value)} /></Field>
      </div>
      <Field label="Interested Equipment"><input className="input" value={interest} onChange={e => setInterest(e.target.value)} /></Field>
    </Modal>
  )
}
