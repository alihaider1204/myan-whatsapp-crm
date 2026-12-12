'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Play, Pause, Trash2, Calendar, Send, XCircle, Megaphone, BarChart3, ArrowLeft, Clock } from 'lucide-react'
import {
  useCampaigns, useCampaignStats, useCampaignRecipients, useCreateCampaign, useSendCampaign, usePauseCampaign,
  useResumeCampaign, useCancelCampaign, useDeleteCampaign, useScheduleCampaign, useUnscheduleCampaign,
} from '@/hooks/useCampaigns'
import { useApprovedTemplates, templateBody, templateVariableCount } from '@/hooks/useTemplates'
import { useContactTags, useContacts } from '@/hooks/useContacts'
import { toast } from '@/store/toast.store'
import {
  Avatar, Button, Badge, Card, EmptyState, ErrorText, Field, Loading, PageHeader, Pagination, StatCard, Tabs, confirmDialog, formatDateTime, formatPhone, Select } from '@/components/ui'
import { getErrorMessage } from '@/lib/api'
import type { Campaign, CampaignTotals } from '@/types/api'

const STATUS: Record<string, { color: string; label: string }> = {
  DRAFT: { color: '#64748B', label: 'Draft' },
  SCHEDULED: { color: '#4F46E5', label: 'Scheduled' },
  RUNNING: { color: '#16A34A', label: 'Sending' },
  PAUSED: { color: '#D97706', label: 'Paused' },
  COMPLETED: { color: '#2563EB', label: 'Completed' },
  CANCELLED: { color: '#94A3B8', label: 'Cancelled' },
  FAILED: { color: '#DC2626', label: 'Failed' },
}
const FILTERS = ['ALL', 'DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'FAILED'] as const
type Filter = (typeof FILTERS)[number]

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—')

export default function Campaigns() {
  const router = useRouter()
  const params = useSearchParams()
  const [filter, setFilter] = useState<Filter>('ALL')
  const [creating, setCreating] = useState(params.get('new') === '1')
  const [statsId, setStatsId] = useState<string | null>(null)
  const { data, isLoading } = useCampaigns({ limit: 100, ...(filter !== 'ALL' ? { status: filter } : {}) })
  const campaigns = data?.data ?? []
  const totals: Partial<CampaignTotals> = data?.totals ?? {}

  const send = useSendCampaign()
  const pause = usePauseCampaign()
  const resume = useResumeCampaign()
  const cancel = useCancelCampaign()
  const del = useDeleteCampaign()
  const unschedule = useUnscheduleCampaign()

  if (creating) {
    return (
      <CampaignWizard
        onDone={() => {
          setCreating(false)
          if (params.get('new')) router.replace('/campaigns')
        }}
      />
    )
  }
  if (statsId) return <CampaignDetail id={statsId} onBack={() => setStatsId(null)} />

  const act = async (c: Campaign, action: 'send' | 'pause' | 'resume' | 'cancel' | 'delete' | 'unschedule') => {
    if (action === 'send') {
      const ok = await confirmDialog({ title: 'Send campaign now?', message: `“${c.name}” will be sent to ${c.totalCount.toLocaleString()} recipients.`, confirmLabel: 'Send now' })
      if (ok) send.mutate(c.id, { onSuccess: () => toast.success('Campaign is sending') })
    } else if (action === 'cancel') {
      const ok = await confirmDialog({ title: 'Cancel campaign?', message: 'Messages that have not been sent yet will not be sent.', confirmLabel: 'Cancel campaign', danger: true })
      if (ok) cancel.mutate(c.id)
    } else if (action === 'delete') {
      const ok = await confirmDialog({ title: 'Delete campaign?', message: 'Its statistics will be removed. Messages already sent stay in the inbox.', confirmLabel: 'Delete', danger: true })
      if (ok) del.mutate(c.id, { onSuccess: () => toast.success('Campaign deleted') })
    } else if (action === 'pause') pause.mutate(c.id)
    else if (action === 'resume') resume.mutate(c.id)
    else unschedule.mutate(c.id)
  }

  return (
    <div className="page">
      <PageHeader
        title="Campaigns"
        subtitle="Broadcast approved WhatsApp templates to your contacts"
        actions={<Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> New campaign</Button>}
      />

      <div className="grid-stats" style={{ marginBottom: 24 }}>
        <StatCard label="Campaigns" value={(data?.total ?? 0).toLocaleString()} />
        <StatCard label="Messages sent" value={(totals.sentCount ?? 0).toLocaleString()} />
        <StatCard label="Delivery rate" value={pct(totals.deliveredCount ?? 0, totals.sentCount ?? 0)} />
        <StatCard label="Read rate" value={pct(totals.readCount ?? 0, totals.deliveredCount ?? 0)} />
        <StatCard label="Reply rate" value={pct(totals.repliedCount ?? 0, totals.deliveredCount ?? 0)} />
      </div>

      <Tabs
        value={filter}
        onChange={setFilter}
        items={FILTERS.map(s => ({ id: s, label: s === 'ALL' ? 'All' : STATUS[s].label }))}
        ariaLabel="Campaign status"
        style={{ marginBottom: 16 }}
      />

      {isLoading ? (
        <Loading />
      ) : !campaigns.length ? (
        <EmptyState
          icon={<Megaphone size={20} />}
          title={filter === 'ALL' ? 'No campaigns yet' : `No ${STATUS[filter].label.toLowerCase()} campaigns`}
          description="Create a campaign to send an approved WhatsApp template to a group of subscribed contacts."
          action={<Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> New campaign</Button>}
        />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {campaigns.map(c => {
            const st = STATUS[c.status] || STATUS.DRAFT
            const progress = c.totalCount ? Math.round(((c.sentCount + c.failedCount) / c.totalCount) * 100) : 0
            const started = c.status !== 'DRAFT' && c.status !== 'SCHEDULED'
            return (
              <div key={c.id} className="card" style={{ padding: '16px 18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{c.name}</span>
                      <Badge color={st.color} dot>{st.label}</Badge>
                    </div>
                    <div className="text-xs text-secondary" style={{ marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span>Template: {c.template?.name || 'deleted'}</span>
                      <span className="tabular">{c.totalCount.toLocaleString()} recipients</span>
                      {c.status === 'SCHEDULED' && c.scheduledAt && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Calendar size={11} /> {formatDateTime(c.scheduledAt)}</span>}
                      {c.startedAt && c.status !== 'SCHEDULED' && <span>Started {formatDateTime(c.startedAt)}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Button size="sm" onClick={() => setStatsId(c.id)}><BarChart3 size={13} /> Report</Button>
                    {['DRAFT', 'SCHEDULED'].includes(c.status) && <Button size="sm" variant="primary" onClick={() => act(c, 'send')}><Send size={13} /> Send now</Button>}
                    {c.status === 'SCHEDULED' && <Button size="sm" onClick={() => act(c, 'unschedule')}>Unschedule</Button>}
                    {c.status === 'RUNNING' && <Button size="sm" onClick={() => act(c, 'pause')}><Pause size={13} /> Pause</Button>}
                    {c.status === 'PAUSED' && <Button size="sm" variant="primary" onClick={() => act(c, 'resume')}><Play size={13} /> Resume</Button>}
                    {['SCHEDULED', 'RUNNING', 'PAUSED'].includes(c.status) && <Button size="sm" onClick={() => act(c, 'cancel')}><XCircle size={13} /> Cancel</Button>}
                    {c.status !== 'RUNNING' && (
                      <button type="button" className="icon-btn" title="Delete" aria-label="Delete campaign" style={{ color: 'var(--danger)' }} onClick={() => act(c, 'delete')}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                {started && (
                  <>
                    {['RUNNING', 'PAUSED'].includes(c.status) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
                        <div className="progress" style={{ flex: 1 }}><span style={{ width: `${progress}%` }} /></div>
                        <span className="text-xs text-secondary tabular">{progress}%</span>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))', gap: 12, marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                      {([
                        ['Sent', c.sentCount],
                        ['Delivered', c.deliveredCount],
                        ['Read', c.readCount],
                        ['Replied', c.repliedCount],
                        ['Failed', c.failedCount],
                      ] as const).map(([label, v]) => (
                        <div key={label}>
                          <div className="tabular" style={{ fontSize: 15, fontWeight: 600, color: label === 'Failed' && v > 0 ? 'var(--danger)' : 'var(--text-primary)' }}>{v.toLocaleString()}</div>
                          <div className="text-xs text-secondary">{label}</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────

type AudienceType = 'all' | 'tags' | 'leadStatus' | 'contacts'

const AUDIENCE_TABS: Array<{ id: AudienceType; label: string }> = [
  { id: 'tags', label: 'By tag' },
  { id: 'leadStatus', label: 'By lead status' },
  { id: 'contacts', label: 'Pick contacts' },
  { id: 'all', label: 'All contacts' },
]
const STEPS = ['Message', 'Audience', 'Schedule']

function CampaignWizard({ onDone }: { onDone: () => void }) {
  const { data: tplData, isLoading: tplLoading } = useApprovedTemplates()
  const { data: tags = [] } = useContactTags()
  const templates = tplData?.data ?? []
  const create = useCreateCampaign()
  const send = useSendCampaign()
  const schedule = useScheduleCampaign()

  const [step, setStep] = useState(1)
  const [name, setName] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [vars, setVars] = useState<string[]>([])
  const [audienceType, setAudienceType] = useState<AudienceType>('tags')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [leadStatus, setLeadStatus] = useState('QUALIFIED')
  const [contactSearch, setContactSearch] = useState('')
  const [contactIds, setContactIds] = useState<string[]>([])
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const [scheduleAt, setScheduleAt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const template = templates.find(t => t.id === templateId)
  const { data: contactResults } = useContacts({ search: contactSearch || undefined, subscribed: 'true', limit: 20 }, audienceType === 'contacts')

  const preview = useMemo(
    () => templateBody(template).replace(/\{\{\s*(\d+)\s*\}\}/g, (_: string, n: string) => (vars[Number(n) - 1] || `{{${n}}}`).replace(/\{\{\s*contact\.name\s*\}\}/g, 'Jane')),
    [template, vars],
  )

  const chooseTemplate = (id: string) => {
    setTemplateId(id)
    const count = templateVariableCount(templates.find(t => t.id === id))
    setVars(Array.from({ length: count }, (_, i) => (i === 0 ? '{{contact.name}}' : '')))
  }

  const audience = () => {
    if (audienceType === 'all') return { all: true }
    if (audienceType === 'tags') return { tags: selectedTags }
    if (audienceType === 'leadStatus') return { leadStatus }
    return { contactIds }
  }

  const step1Valid = !!name.trim() && !!template && vars.every(v => v.trim())
  const step2Valid = audienceType === 'all' || (audienceType === 'tags' && selectedTags.length > 0) || audienceType === 'leadStatus' || (audienceType === 'contacts' && contactIds.length > 0)
  const audienceSummary =
    audienceType === 'all' ? 'All subscribed contacts'
      : audienceType === 'tags' ? (selectedTags.length ? `Tagged ${selectedTags.join(', ')}` : 'No tags chosen')
        : audienceType === 'leadStatus' ? `Contacts with a ${leadStatus.toLowerCase()} lead`
          : `${contactIds.length} selected contact${contactIds.length === 1 ? '' : 's'}`

  const finish = async () => {
    setError(null)
    if (when === 'later' && (!scheduleAt || new Date(scheduleAt).getTime() < Date.now() + 60_000)) {
      setError('Choose a time at least one minute in the future')
      return
    }
    setBusy(true)
    try {
      const campaign = await create.mutateAsync({ name: name.trim(), templateId, variables: vars, audience: audience() })
      if (!campaign.totalCount) {
        setError('No subscribed contacts with a phone number match this audience. The campaign was saved as a draft.')
        setBusy(false)
        return
      }
      if (when === 'now') {
        await send.mutateAsync(campaign.id)
        toast.success(`Sending to ${campaign.totalCount.toLocaleString()} contacts`)
      } else {
        await schedule.mutateAsync({ id: campaign.id, scheduledAt: new Date(scheduleAt).toISOString() })
        toast.success('Campaign scheduled')
      }
      onDone()
    } catch (err) {
      setError(getErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <button type="button" className="icon-btn icon-btn-bordered" aria-label="Back to campaigns" onClick={onDone}><ArrowLeft size={16} /></button>
        <div>
          <h1 className="page-title">New campaign</h1>
          <div className="page-subtitle">Step {step} of 3 · {STEPS[step - 1]}</div>
        </div>
      </div>

      <div className="steps" style={{ marginBottom: 20, maxWidth: 1000 }}>
        {STEPS.map((label, i) => (
          <div key={label} className="step" data-done={step > i} data-current={step === i + 1}>
            <div className="step-bar" />
            <div className="step-label">{i + 1}. {label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 20, alignItems: 'start', maxWidth: 1000 }}>
        <div className="card" style={{ gridColumn: 'span 2', minWidth: 0 }}>
          <div className="card-body">
            <ErrorText>{error}</ErrorText>
            {step === 1 && (
              <>
                <Field label="Campaign name"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. October newsletter" maxLength={150} autoFocus /></Field>
                {tplLoading ? (
                  <Loading />
                ) : !templates.length ? (
                  <div className="callout">
                    You need an <strong>approved</strong> WhatsApp template to send a campaign. <Link href="/templates?new=1" className="link">Create one</Link> and submit it for review.
                  </div>
                ) : (
                  <>
                    <Field label="Approved template">
                      <Select className="input" value={templateId} onChange={e => chooseTemplate(e.target.value)}>
                        <option value="">Choose a template…</option>
                        {templates.map(t => <option key={t.id} value={t.id}>{t.name} · {t.category.toLowerCase()} · {t.language}</option>)}
                      </Select>
                    </Field>
                    {vars.map((v, i) => (
                      <Field key={i} label={`Variable {{${i + 1}}}`} hint={i === 0 ? 'Use {{contact.name}} to personalise with each contact’s name.' : undefined}>
                        <input className="input" value={v} onChange={e => setVars(prev => prev.map((x, j) => (j === i ? e.target.value : x)))} />
                      </Field>
                    ))}
                  </>
                )}
              </>
            )}

            {step === 2 && (
              <>
                <p className="text-sm text-secondary" style={{ marginBottom: 14 }}>Only contacts who are subscribed and have a phone number will receive the campaign.</p>
                <Tabs value={audienceType} onChange={setAudienceType} items={AUDIENCE_TABS} ariaLabel="Audience" style={{ marginBottom: 16 }} />
                {audienceType === 'tags' && (
                  tags.length ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {tags.map(t => {
                        const on = selectedTags.includes(t.tag)
                        return (
                          <button key={t.tag} type="button" className="chip" aria-pressed={on} onClick={() => setSelectedTags(p => (on ? p.filter(x => x !== t.tag) : [...p, t.tag]))}>
                            {t.tag} <span className="chip-count tabular">{t.count}</span>
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="callout">No tags yet. Tag contacts on the Contacts page, or choose another option.</div>
                  )
                )}
                {audienceType === 'leadStatus' && (
                  <Field label="Contacts with a lead in status">
                    <Select className="input" value={leadStatus} onChange={e => setLeadStatus(e.target.value)}>
                      {['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST'].map(s => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
                    </Select>
                  </Field>
                )}
                {audienceType === 'contacts' && (
                  <>
                    <Field label={`Search contacts · ${contactIds.length} selected`}>
                      <input className="input" value={contactSearch} onChange={e => setContactSearch(e.target.value)} placeholder="Name or phone…" />
                    </Field>
                    <div className="option-list">
                      {(contactResults?.data || []).filter(c => c.phone).map(c => (
                        <label key={c.id} className="option-row">
                          <input type="checkbox" checked={contactIds.includes(c.id)} onChange={() => setContactIds(p => (p.includes(c.id) ? p.filter(x => x !== c.id) : [...p, c.id]))} />
                          <Avatar name={c.name || c.phone} seed={c.id} size={24} />
                          <span className="truncate" style={{ flex: 1, fontWeight: 500 }}>{c.name || formatPhone(c.phone)}</span>
                          <span className="text-xs text-secondary tabular">{formatPhone(c.phone)}</span>
                        </label>
                      ))}
                    </div>
                  </>
                )}
                {audienceType === 'all' && <div className="callout">The campaign will go to <strong>every subscribed contact</strong> in your workspace.</div>}
              </>
            )}

            {step === 3 && (
              <>
                <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
                  {([['now', 'Send now', 'Messages start sending as soon as you confirm.'], ['later', 'Schedule for later', 'Pick a date and time in your local time zone.']] as const).map(([v, title, desc]) => (
                    <label key={v} className="radio-card" data-checked={when === v}>
                      <input type="radio" name="when" checked={when === v} onChange={() => setWhen(v)} />
                      <span><span className="radio-card-title">{title}</span><span className="radio-card-desc" style={{ display: 'block' }}>{desc}</span></span>
                    </label>
                  ))}
                </div>
                {when === 'later' && (
                  <Field label="Send at">
                    <input className="input" type="datetime-local" value={scheduleAt} onChange={e => setScheduleAt(e.target.value)} />
                  </Field>
                )}
                <div className="callout">
                  WhatsApp charges per delivered marketing message. Make sure every recipient has opted in.
                </div>
              </>
            )}
          </div>
          <div className="card-footer" style={{ justifyContent: 'space-between' }}>
            <Button onClick={() => (step === 1 ? onDone() : setStep(step - 1))}>{step === 1 ? 'Cancel' : 'Back'}</Button>
            {step < 3 ? (
              <Button variant="primary" disabled={step === 1 ? !step1Valid : !step2Valid} onClick={() => setStep(step + 1)}>Continue</Button>
            ) : (
              <Button variant="primary" loading={busy} onClick={finish}>{when === 'now' ? <><Send size={14} /> Create & send</> : <><Clock size={14} /> Create & schedule</>}</Button>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 16, position: 'sticky', top: 76 }}>
          <Card title="Preview">
            <div className="wa-preview">
              {template ? <div className="wa-bubble">{preview}</div> : <div className="text-sm wa-placeholder" style={{ textAlign: 'center', padding: '24px 0' }}>Choose a template to see the message</div>}
            </div>
          </Card>
          <Card title="Summary" padded={false}>
            <div style={{ padding: '4px 18px 10px' }}>
              <div className="kv"><span className="kv-k">Name</span><span className="kv-v">{name.trim() || '—'}</span></div>
              <div className="kv"><span className="kv-k">Template</span><span className="kv-v">{template?.name || '—'}</span></div>
              <div className="kv"><span className="kv-k">Audience</span><span className="kv-v">{step > 1 ? audienceSummary : '—'}</span></div>
              <div className="kv"><span className="kv-k">Delivery</span><span className="kv-v">{when === 'now' ? 'Send now' : scheduleAt ? formatDateTime(scheduleAt) : 'Scheduled'}</span></div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────

const RECIPIENT_STATUSES = ['SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED'] as const
const RECIPIENT_COLOR: Record<string, string> = { FAILED: '#DC2626', READ: '#2563EB', DELIVERED: '#16A34A', SENT: '#64748B', SENDING: '#94A3B8' }

function CampaignDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, isLoading } = useCampaignStats(id)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const { data: recipients } = useCampaignRecipients(id, { status: status || undefined, page, limit: 25 })
  if (isLoading || !data) return <div className="page"><Loading /></div>
  const c = data.campaign
  const st = STATUS[c.status] || STATUS.DRAFT
  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
        <button type="button" className="icon-btn icon-btn-bordered" aria-label="Back to campaigns" onClick={onBack}><ArrowLeft size={16} /></button>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{c.name}</h1>
            <Badge color={st.color} dot>{st.label}</Badge>
          </div>
          <div className="page-subtitle">Template: {c.template?.name || 'deleted'}{c.startedAt ? ` · Started ${formatDateTime(c.startedAt)}` : ''}</div>
        </div>
      </div>
      <div className="grid-stats" style={{ marginBottom: 20 }}>
        <StatCard label="Recipients" value={c.totalCount.toLocaleString()} />
        <StatCard label="Sent" value={c.sentCount.toLocaleString()} sub={pct(c.sentCount, c.totalCount)} />
        <StatCard label="Delivered" value={c.deliveredCount.toLocaleString()} sub={`${pct(c.deliveredCount, c.sentCount)} of sent`} />
        <StatCard label="Read" value={c.readCount.toLocaleString()} sub={`${pct(c.readCount, c.deliveredCount)} of delivered`} />
        <StatCard label="Replied" value={c.repliedCount.toLocaleString()} sub={`${pct(c.repliedCount, c.deliveredCount)} of delivered`} />
        <StatCard label="Failed" value={c.failedCount.toLocaleString()} sub={pct(c.failedCount, c.totalCount)} />
      </div>
      {data.failures?.length > 0 && (
        <Card title="Failure reasons" style={{ marginBottom: 20 }} padded={false}>
          {data.failures.map(f => (
            <div key={f.errorCode ?? 'unknown'} className="list-row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
              <span className="text-secondary">{f.errorCode === 'UNSUBSCRIBED' ? 'Contact opted out' : f.errorCode === 'NO_PHONE' ? 'No phone number' : f.errorCode || 'Unknown'}</span>
              <span className="tabular" style={{ fontWeight: 600 }}>{f._count.errorCode}</span>
            </div>
          ))}
        </Card>
      )}
      <Card
        title="Recipients"
        padded={false}
        actions={
          <Select className="input input-sm" style={{ width: 160 }} value={status} aria-label="Filter recipients by status" onChange={e => { setStatus(e.target.value); setPage(1) }}>
            <option value="">All statuses</option>
            {RECIPIENT_STATUSES.map(s => <option key={s} value={s}>{s === 'SENDING' ? 'Pending' : s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
          </Select>
        }
      >
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Contact</th><th>Status</th><th className="hide-mobile">Sent</th><th className="hide-mobile">Replied</th><th className="hide-mobile">Error</th></tr></thead>
            <tbody>
              {!(recipients?.data || []).length && (
                <tr><td colSpan={5} className="text-secondary" style={{ textAlign: 'center', padding: 24 }}>No recipients{status ? ' with this status' : ''}.</td></tr>
              )}
              {(recipients?.data || []).map(r => (
                <tr key={r.id}>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Avatar name={r.contact?.name || r.contact?.phone} seed={r.contactId} size={24} />
                      {r.contact?.name || formatPhone(r.contact?.phone)}
                    </span>
                  </td>
                  <td><Badge color={RECIPIENT_COLOR[r.status] || '#64748B'}>{r.status === 'SENDING' ? 'Pending' : r.status.charAt(0) + r.status.slice(1).toLowerCase()}</Badge></td>
                  <td className="hide-mobile text-secondary">{r.sentAt ? formatDateTime(r.sentAt) : '—'}</td>
                  <td className="hide-mobile text-secondary">{r.repliedAt ? formatDateTime(r.repliedAt) : '—'}</td>
                  <td className="hide-mobile" style={{ color: 'var(--danger)', fontSize: 12, maxWidth: 260 }}>{r.errorCode || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} totalPages={recipients?.totalPages ?? 1} onChange={setPage} />
      </Card>
    </div>
  )
}
