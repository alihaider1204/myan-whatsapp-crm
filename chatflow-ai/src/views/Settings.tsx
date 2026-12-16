'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { Building2, Clock, Key, FileText, User, Webhook, Sparkles, Tag, Lock, Copy, Trash2, Plus, Sliders } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import {
  useOrg, useUpdateOrg, useApiKeys, useCreateApiKey, useRevokeApiKey, useDeleteApiKey, useAuditLogs, useLabels, useCreateLabel, useDeleteLabel,
} from '@/hooks/useOrg'
import { useChangePassword } from '@/hooks/useAuth'
import { useAiStatus } from '@/hooks/useAi'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Button, Badge, ErrorText, Field, Loading, PageHeader, confirmDialog, formatDateTime, Select } from '@/components/ui'
import type { Organization } from '@/types/api'
import type { LucideIcon } from 'lucide-react'

const PlatformPowerPanel = dynamic(
  () => import('@/components/PlatformPowerPanel').then(m => ({ default: m.PlatformPowerPanel })),
  { loading: () => <Loading label="Loading power tools…" /> },
)

type SectionId = 'organization' | 'power' | 'hours' | 'webhooks' | 'ai' | 'labels' | 'api' | 'audit' | 'profile' | 'security'
const SECTIONS: Array<{ id: SectionId; icon: LucideIcon; label: string; admin?: boolean }> = [
  { id: 'organization', icon: Building2, label: 'Organization', admin: true },
  { id: 'power', icon: Sliders, label: 'Power Tools & Fields' },
  { id: 'hours', icon: Clock, label: 'Business hours', admin: true },
  { id: 'labels', icon: Tag, label: 'Labels' },
  { id: 'ai', icon: Sparkles, label: 'AI assistant', admin: true },
  { id: 'webhooks', icon: Webhook, label: 'Webhooks', admin: true },
  { id: 'api', icon: Key, label: 'API keys', admin: true },
  { id: 'audit', icon: FileText, label: 'Audit log', admin: true },
  { id: 'profile', icon: User, label: 'Profile' },
  { id: 'security', icon: Lock, label: 'Password' },
]
const DAYS: Array<[string, string]> = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']]
const CURRENCIES = ['AED', 'OMR', 'PKR', 'SAR', 'USD', 'EUR', 'GBP', 'QAR', 'KWD', 'BHD', 'INR', 'CAD', 'AUD']

function timezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Europe/London', 'America/New_York', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata']
  }
}

const card = { padding: 24, maxWidth: 820 } as const
const h2 = { fontSize: 16, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px', letterSpacing: '-0.01em' } as const
const sub = { fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px', lineHeight: 1.55 } as const

export default function Settings() {
  const router = useRouter()
  const params = useSearchParams()
  const user = useAuthStore(s => s.user)
  const isAdmin = hasRole(user, 'ADMIN')
  const available = SECTIONS.filter(s => !s.admin || isAdmin)
  const requested = params.get('section') as SectionId | null
  const active: SectionId = requested && available.some(s => s.id === requested) ? requested : available[0].id
  const go = (id: SectionId) => router.replace(`/settings?section=${id}`, { scroll: false })

  return (
    <div className="page">
      <PageHeader title="Settings" subtitle="Manage your workspace and account" />
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <nav className="side-nav" style={{ width: 200, flexShrink: 0 }} aria-label="Settings sections">
          {available.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" onClick={() => go(id)} className="side-nav-item" aria-current={active === id ? 'page' : undefined}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </nav>
        <div style={{ flex: '1 1 320px', minWidth: 0, maxWidth: '100%' }}>
          {active === 'organization' && <OrganizationSection />}
          {active === 'power' && <PlatformPowerPanel />}
          {active === 'hours' && <HoursSection />}
          {active === 'labels' && <LabelsSection canDelete={hasRole(user, 'MANAGER')} />}
          {active === 'ai' && <AiSection />}
          {active === 'webhooks' && <WebhooksSection />}
          {active === 'api' && <ApiKeysSection />}
          {active === 'audit' && <AuditSection />}
          {active === 'profile' && <ProfileSection />}
          {active === 'security' && <SecuritySection />}
        </div>
      </div>
    </div>
  )
}

// Forms take their initial values from the loaded org once, so a refetch (or saving another
// section) never overwrites edits in progress.
function OrganizationSection() {
  const { data: org, isLoading } = useOrg()
  if (isLoading || !org) return <Loading />
  return <OrganizationForm org={org} />
}

function validateWebsiteUrl(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: '' }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(normalized)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { ok: false, error: 'Website URL must start with http:// or https://' }
    }
    const host = parsed.hostname
    if (!host || !host.includes('.') || host.startsWith('.') || host.endsWith('.') || /\s/.test(trimmed)) {
      return { ok: false, error: 'Enter a valid website URL (e.g. https://myangroup.com)' }
    }
    return { ok: true, value: parsed.toString().replace(/\/$/, '') }
  } catch {
    return { ok: false, error: 'Enter a valid website URL (e.g. https://myangroup.com)' }
  }
}

function OrganizationForm({ org }: { org: Organization }) {
  const update = useUpdateOrg()
  const updateUser = useAuthStore(s => s.updateUser)
  const [form, setForm] = useState(() => ({
    name: org.name || '',
    website: org.website || '',
    timezone: org.timezone || 'UTC',
    currency: org.currency || 'AED',
    language: org.language || 'en',
    tradeLicenseNumber: org.tradeLicenseNumber || '',
    trn: org.trn || '',
    phone: org.phone || '',
    email: org.email || '',
    address: org.address || '',
    vatRate: String(org.vatRate ?? 5),
    exchangeRateToAed: String(org.exchangeRateToAed ?? 1),
    bankDetails: org.bankDetails || '',
  }))
  const [urlError, setUrlError] = useState('')
  const tzs = useMemo(() => timezones(), [])
  const handleSave = () => {
    const checked = validateWebsiteUrl(form.website)
    if (!checked.ok) {
      setUrlError(checked.error)
      return
    }
    setUrlError('')
    const payload = {
      name: form.name,
      website: checked.value,
      timezone: form.timezone,
      currency: form.currency,
      language: form.language,
      tradeLicenseNumber: form.tradeLicenseNumber.trim() || null,
      trn: form.trn.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      vatRate: Number(form.vatRate || 0),
      exchangeRateToAed: Number(form.exchangeRateToAed || 1),
      bankDetails: form.bankDetails.trim() || null,
    }
    update.mutate(payload, { onSuccess: d => { toast.success('Company settings saved'); updateUser({ orgName: d.name }) } })
  }
  return (
    <div className="card" style={card}>
      <h2 style={h2}>Company &amp; Tax Profile</h2>
      <p style={sub}>Legal, tax (TRN &amp; VAT %), AED exchange rate, and bank details printed on quotations and used for All-Companies executive rollups.</p>
      <Field label="Company legal name"><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} maxLength={120} /></Field>
      <div className="form-row">
        <Field label="Trade license number"><input className="input" value={form.tradeLicenseNumber} onChange={e => setForm({ ...form, tradeLicenseNumber: e.target.value })} placeholder="e.g. CN-1234567" /></Field>
        <Field label="Tax Registration Number (TRN)"><input className="input" value={form.trn} onChange={e => setForm({ ...form, trn: e.target.value })} placeholder="e.g. 100456789000003" /></Field>
      </div>
      <div className="form-row">
        <Field label="Company phone"><input className="input" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+971 4 000 0000" /></Field>
        <Field label="Company email"><input className="input" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="sales@company.com" /></Field>
      </div>
      <Field label="Address"><input className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Warehouse / Office address, Dubai, UAE" /></Field>
      <Field label="Website" error={urlError || undefined}>
        <input
          className="input"
          type="url"
          value={form.website}
          onChange={e => { setForm({ ...form, website: e.target.value }); if (urlError) setUrlError('') }}
          placeholder="https://myangroup.com"
        />
      </Field>
      <div className="form-row">
        <Field label="Timezone">
          <Select className="input" value={form.timezone} onChange={e => setForm({ ...form, timezone: e.target.value })}>
            {tzs.map(tz => <option key={tz} value={tz}>{tz}</option>)}
          </Select>
        </Field>
        <Field label="Currency">
          <Select className="input" value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}>
            {CURRENCIES.concat(CURRENCIES.includes(form.currency) ? [] : [form.currency]).map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Default VAT Rate (%)" hint="Applied on new quotations (e.g. 5 for UAE VAT)">
          <input className="input tabular" type="number" min={0} max={100} step={0.5} value={form.vatRate} onChange={e => setForm({ ...form, vatRate: e.target.value })} />
        </Field>
        <Field label={form.currency === 'AED' ? 'Exchange Rate to AED (Base = 1)' : `1 AED in ${form.currency}`} hint="Used to convert this company to AED in All-Companies view (1 for AED)">
          <input className="input tabular" type="number" min={0.0001} step="0.001" value={form.exchangeRateToAed} onChange={e => setForm({ ...form, exchangeRateToAed: e.target.value })} />
        </Field>
      </div>
      <Field label="Bank details (printed on Quotation PDFs)" hint="One detail per line: Bank Name, Account No, IBAN, SWIFT, Account Holder">
        <textarea
          className="input"
          rows={4}
          value={form.bankDetails}
          onChange={e => setForm({ ...form, bankDetails: e.target.value })}
          placeholder={'Bank: Emirates NBD\nAccount Name: MYQ Equipment Machinery Trading LLC\nIBAN: AE00 0000 0000 0000 0000 000\nSWIFT: EBILAEAD'}
        />
      </Field>
      <Button
        variant="primary"
        loading={update.isPending}
        disabled={!form.name.trim()}
        onClick={handleSave}
      >
        Save changes
      </Button>
    </div>
  )
}

type Slot = { start: string; end: string }
function HoursSection() {
  const { data: org, isLoading } = useOrg()
  if (isLoading || !org) return <Loading />
  return <HoursForm org={org} />
}

const WEEKDAY_HOURS: Record<string, Slot[]> = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, [{ start: '09:00', end: '18:00' }]]))

function HoursForm({ org }: { org: Organization }) {
  const update = useUpdateOrg()
  const bh = org.businessHours || {}
  const [enabled, setEnabled] = useState(() => !!bh.days && Object.keys(bh.days).length > 0 && bh.enabled !== false)
  const [days, setDays] = useState<Record<string, Slot[]>>(() => bh.days || WEEKDAY_HOURS)
  const [oooMessage, setOooMessage] = useState<string>(() => bh.oooMessage || '')
  const [timezone, setTimezone] = useState<string>(() => bh.timezone || org.timezone || 'UTC')
  const tzs = useMemo(() => timezones(), [])

  const setSlot = (day: string, i: number, key: keyof Slot, v: string) => setDays(d => ({ ...d, [day]: (d[day] || []).map((s, j) => (j === i ? { ...s, [key]: v } : s)) }))

  return (
    <div className="card" style={card}>
      <h2 style={h2}>Business hours</h2>
      <p style={sub}>Outside these hours customers get an automatic away message (once per day per conversation) and “Outside business hours” automations run.</p>
      <label className="check" style={{ marginBottom: 16 }}>
        <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Enable business hours
      </label>
      {enabled && (
        <>
          <Field label="Timezone">
            <Select className="input" value={timezone} onChange={e => setTimezone(e.target.value)}>
              {tzs.map(tz => <option key={tz} value={tz}>{tz}</option>)}
            </Select>
          </Field>
          {DAYS.map(([key, label]) => {
            const slots = days[key] || []
            return (
              <div key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
                <label style={{ width: 120, display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, paddingTop: 8 }}>
                  <input type="checkbox" checked={slots.length > 0} onChange={e => setDays(d => ({ ...d, [key]: e.target.checked ? [{ start: '09:00', end: '18:00' }] : [] }))} />
                  {label}
                </label>
                <div style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {!slots.length && <span style={{ fontSize: 13, color: 'var(--text-secondary)', paddingTop: 8 }}>Closed</span>}
                  {slots.map((s, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input className="input" type="time" value={s.start} onChange={e => setSlot(key, i, 'start', e.target.value)} style={{ width: 118 }} />
                      <span>–</span>
                      <input className="input" type="time" value={s.end} onChange={e => setSlot(key, i, 'end', e.target.value)} style={{ width: 118 }} />
                      {slots.length > 1 && <button type="button" className="icon-btn" aria-label="Remove time range" onClick={() => setDays(d => ({ ...d, [key]: d[key].filter((_, j) => j !== i) }))}><Trash2 size={13} /></button>}
                    </div>
                  ))}
                  {slots.length > 0 && slots.length < 3 && (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setDays(d => ({ ...d, [key]: [...d[key], { start: '13:00', end: '17:00' }] }))}>
                      <Plus size={12} /> Add range
                    </button>
                  )}
                </div>
              </div>
            )
          })}
          <Field label="Away message">
            <textarea className="input" rows={3} value={oooMessage} onChange={e => setOooMessage(e.target.value)} maxLength={1000} placeholder="Thanks for your message! We're currently closed and will reply as soon as we're back." />
          </Field>
        </>
      )}
      <Button
        variant="primary"
        loading={update.isPending}
        onClick={() =>
          update.mutate(
            { businessHours: enabled ? { enabled: true, timezone, days: Object.fromEntries(Object.entries(days).filter(([, v]) => v.length)), oooMessage } : null },
            { onSuccess: () => toast.success('Business hours saved') },
          )
        }
      >
        Save business hours
      </Button>
    </div>
  )
}

function LabelsSection({ canDelete }: { canDelete: boolean }) {
  const { data: labels = [], isLoading } = useLabels()
  const create = useCreateLabel()
  const del = useDeleteLabel()
  const [name, setName] = useState('')
  const [color, setColor] = useState('#6366F1')
  return (
    <div className="card" style={card}>
      <h2 style={h2}>Labels</h2>
      <p style={sub}>Labels help organise conversations in the inbox.</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="New label name" maxLength={40} />
        <input type="color" value={color} onChange={e => setColor(e.target.value)} aria-label="Label colour" style={{ width: 44, height: 42, border: 'none', background: 'none', cursor: 'pointer' }} />
        <Button variant="primary" disabled={!name.trim()} loading={create.isPending} onClick={() => create.mutate({ name: name.trim(), color }, { onSuccess: () => setName('') })}>Add</Button>
      </div>
      {isLoading ? <Loading /> : !labels.length ? <p className="hint">No labels yet.</p> : labels.map(l => (
        <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
          <span style={{ width: 14, height: 14, borderRadius: 4, background: l.color }} />
          <span style={{ flex: 1, fontSize: 14 }}>{l.name}</span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{l._count?.conversations ?? 0} conversations</span>
          {canDelete && (
            <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} aria-label={`Delete ${l.name}`} onClick={async () => (await confirmDialog({ title: `Delete label “${l.name}”?`, message: 'It will be removed from all conversations.', confirmLabel: 'Delete', danger: true })) && del.mutate(l.id)}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

function AiSection() {
  const { data: org } = useOrg()
  const { data: status } = useAiStatus()
  const update = useUpdateOrg()
  const enabled = !!org?.settings?.aiEnabled
  return (
    <div className="card" style={card}>
      <h2 style={h2}>AI assistant</h2>
      <p style={sub}>When enabled, agents can generate reply suggestions in the inbox. Conversation excerpts are sent to OpenAI to generate them.</p>
      {!status?.configured && <ErrorText>AI is not configured on this server (OPENAI_API_KEY is missing).</ErrorText>}
      {status?.usage && <p className="hint">Today (UTC): {status.usage.requests} / {status.usage.dailyLimit} AI requests · {status.usage.inputTokens} input tokens · {status.usage.outputTokens} output tokens. Failed attempts count toward the request limit.</p>}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={update.isPending || !status?.configured}
          onChange={e => update.mutate({ aiEnabled: e.target.checked }, { onSuccess: () => toast.success(e.target.checked ? 'AI enabled' : 'AI disabled') })}
        />
        Enable AI reply suggestions for this workspace
      </label>
    </div>
  )
}

function WebhooksSection() {
  const { data: org, isLoading } = useOrg()
  if (isLoading || !org) return <Loading />
  return <WebhooksForm org={org} />
}

function WebhooksForm({ org }: { org: Organization }) {
  const update = useUpdateOrg()
  const [url, setUrl] = useState<string>(() => org.settings?.webhookUrl || '')
  const [secret, setSecret] = useState<string>(() => org.settings?.webhookSecret || '')
  const events = ['message.inbound', 'message.outbound', 'conversation.assigned', 'conversation.resolved', 'lead.created', 'campaign.completed', 'order.event']
  return (
    <div className="card" style={card}>
      <h2 style={h2}>Webhooks</h2>
      <div style={sub}>
        <div>We POST a JSON event to this URL for:</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0 10px' }}>
          {events.map(e => (
            <code key={e}>{e}</code>
          ))}
        </div>
        <div>
          When a secret is set, requests include <code>X-ChatFlow-Timestamp</code> and <code>X-ChatFlow-Signature</code> = HMAC-SHA256(secret, timestamp + &quot;.&quot; + body).
        </div>
      </div>
      <Field label="Endpoint URL"><input className="input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com/webhooks/chatflow" /></Field>
      <Field label="Signing secret" hint="Leave the dots to keep the current secret">
        <input className="input" value={secret} onChange={e => setSecret(e.target.value)} placeholder="A long random string" />
      </Field>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button variant="primary" loading={update.isPending} onClick={() => update.mutate({ webhookUrl: url.trim() || null, webhookSecret: secret.trim() || null }, { onSuccess: () => toast.success('Webhook saved') })}>Save</Button>
        <Button onClick={() => setSecret(Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, '0')).join(''))}>Generate secret</Button>
      </div>
    </div>
  )
}

function ApiKeysSection() {
  const { data: keys = [], isLoading } = useApiKeys()
  const create = useCreateApiKey()
  const revoke = useRevokeApiKey()
  const del = useDeleteApiKey()
  const [name, setName] = useState('')
  const [created, setCreated] = useState<string | null>(null)
  return (
    <div className="card" style={card}>
      <h2 style={h2}>API keys</h2>
      <p style={sub}>
        Use API keys from your own systems with the <code>x-api-key</code> header. Keys can send messages and templates, manage contacts and leads, and post order events to{' '}
        <code>/api/v1/events/order</code>.
      </p>
      {created && (
        <div style={{ background: 'rgba(37,211,102,0.08)', border: '1px solid rgba(37,211,102,0.3)', borderRadius: 12, padding: 14, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Copy your new key now — it won&apos;t be shown again.</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <code style={{ flex: 1, padding: 8, background: 'var(--card)', borderRadius: 8, fontSize: 12, wordBreak: 'break-all' }}>{created}</code>
            <Button size="sm" onClick={() => navigator.clipboard.writeText(created).then(() => toast.success('Copied'))}><Copy size={13} /> Copy</Button>
          </div>
          <Button size="sm" variant="ghost" style={{ marginTop: 8 }} onClick={() => setCreated(null)}>I&apos;ve saved it</Button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Key name, e.g. Shopify store" maxLength={100} />
        <Button variant="primary" disabled={!name.trim()} loading={create.isPending} onClick={() => create.mutate({ name: name.trim() }, { onSuccess: d => { setCreated(d.key); setName('') } })}>Create key</Button>
      </div>
      {isLoading ? <Loading /> : !keys.length ? <p className="hint">No API keys yet.</p> : keys.map(k => (
        <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{k.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}><code>{k.keyPrefix}</code> · created {formatDateTime(k.createdAt)} · {k.lastUsedAt ? `last used ${formatDateTime(k.lastUsedAt)}` : 'never used'}</div>
          </div>
          <Badge color={k.isActive ? '#16A34A' : '#94A3B8'}>{k.isActive ? 'Active' : 'Revoked'}</Badge>
          {k.isActive && <Button size="sm" onClick={async () => (await confirmDialog({ title: 'Revoke key?', message: 'Requests using it will stop working immediately.', confirmLabel: 'Revoke', danger: true })) && revoke.mutate(k.id)}>Revoke</Button>}
          <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} aria-label="Delete key" onClick={async () => (await confirmDialog({ title: 'Delete key permanently?', confirmLabel: 'Delete', danger: true })) && del.mutate(k.id)}><Trash2 size={14} /></button>
        </div>
      ))}
    </div>
  )
}

function AuditSection() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const { data, isLoading } = useAuditLogs(page, { search: search.trim() || undefined, action: actionFilter || undefined })
  const rows = data?.data ?? []
  return (
    <div className="card" style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h2 style={h2}>Activity &amp; Audit Logs</h2>
          <p style={{ ...sub, marginBottom: 0 }}>Complete trail of changes made in this workspace, newest first.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input input-sm"
            style={{ width: 200 }}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1) }}
            placeholder="Search user or module…"
            aria-label="Search audit logs"
          />
          <Select
            className="input input-sm"
            style={{ width: 130 }}
            value={actionFilter}
            onChange={e => { setActionFilter(e.target.value); setPage(1) }}
            aria-label="Filter action"
          >
            <option value="">All actions</option>
            <option value="POST">Create (POST)</option>
            <option value="PATCH">Update (PATCH)</option>
            <option value="DELETE">Delete (DELETE)</option>
          </Select>
        </div>
      </div>
      {isLoading ? <Loading /> : !rows.length ? <p className="hint">No activity recorded yet.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Action &amp; Module</th><th className="hide-mobile">IP</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.createdAt)}</td>
                  <td>{r.user ? `${r.user.firstName} ${r.user.lastName}` : r.changes?.apiKeyId ? 'API key' : 'System'}</td>
                  <td><Badge color={r.action === 'DELETE' ? '#DC2626' : r.action === 'POST' ? '#16A34A' : '#2563EB'}>{r.action}</Badge> <code style={{ fontSize: 12 }}>{String(r.entity).replace('/api/v1', '')}</code></td>
                  <td className="hide-mobile" style={{ color: 'var(--text-secondary)' }}>{r.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(data?.totalPages ?? 1) > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 12 }}>
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>
          <Button size="sm" disabled={page >= (data?.totalPages ?? 1)} onClick={() => setPage(p => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  )
}

function ProfileSection() {
  const user = useAuthStore(s => s.user)
  const updateUser = useAuthStore(s => s.updateUser)
  const [firstName, setFirstName] = useState(user?.firstName || '')
  const [lastName, setLastName] = useState(user?.lastName || '')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try {
      const { data } = await api.patch('/users/me', { firstName: firstName.trim(), lastName: lastName.trim() })
      updateUser({ firstName: data.firstName, lastName: data.lastName })
      toast.success('Profile updated')
    } catch (err) {
      toast.error(err)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="card" style={card}>
      <h2 style={h2}>Profile</h2>
      <p style={sub}>Your name is shown to teammates. Your email is {user?.email}.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="First name"><input className="input" value={firstName} onChange={e => setFirstName(e.target.value)} maxLength={80} /></Field>
        <Field label="Last name"><input className="input" value={lastName} onChange={e => setLastName(e.target.value)} maxLength={80} /></Field>
      </div>
      <Button variant="primary" loading={saving} disabled={!firstName.trim()} onClick={save}>Save profile</Button>
    </div>
  )
}

function SecuritySection() {
  const change = useChangePassword()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    setError(null)
    if (next !== confirm) return setError('New passwords do not match')
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(next)) return setError('Use at least 8 characters with a letter and a number')
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: d => {
          if (d?.accessToken) useAuthStore.getState().setSession(d)
          toast.success(d?.message || 'Password changed')
          setCurrent('')
          setNext('')
          setConfirm('')
        },
        onError: e => setError(getErrorMessage(e)),
      },
    )
  }
  return (
    <div className="card" style={card}>
      <h2 style={h2}>Change password</h2>
      <p style={sub}>Changing your password signs you out on other devices.</p>
      <ErrorText>{error}</ErrorText>
      <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
      <Field label="New password"><input className="input" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
      <Field label="Confirm new password"><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
      <Button variant="primary" loading={change.isPending} disabled={!current || !next} onClick={submit}>Update password</Button>
    </div>
  )
}
