'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, Edit, Workflow, ListOrdered, UserPlus, Play, Pause, X, Zap, Sparkles, RefreshCw, CheckCircle2 } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import ExecutionHistory from '@/components/ExecutionHistory'
import WorkflowVersions, { type VersionChoice } from '@/components/WorkflowVersions'
import SequenceEnrollments from '@/components/SequenceEnrollments'
import { AutomationConditions, AutomationPreview, type ConditionGroup } from '@/components/AutomationConditions'
import { useMembers, useLabels } from '@/hooks/useOrg'
import { useApprovedTemplates, templateVariableCount } from '@/hooks/useTemplates'
import { useContactTags } from '@/hooks/useContacts'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Button, Badge, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatDate, Select } from '@/components/ui'
import type { Automation as AutomationRow, CampaignPage, Config, ConfigValue, Paginated, Sequence } from '@/types/api'

const TRIGGERS: Record<string, string> = {
  KEYWORD: 'Message contains keyword',
  NEW_CONVERSATION: 'New conversation started',
  OUTSIDE_BUSINESS_HOURS: 'Message outside business hours',
  TAG_ADDED: 'Tag added to contact',
  LEAD_STATUS_CHANGED: 'Lead status changed',
  DEAL_STAGE_CHANGED: 'Deal stage changed',
  ORDER_EVENT: 'Order event received',
  CAMPAIGN_REPLIED: 'Contact replied to a campaign',
  QUOTATION_CREATED: 'Quotation created (optional min AED)',
  QUOTATION_STATUS_CHANGED: 'Quotation status changed (Sent / Accepted / Declined)',
  QUOTATION_STALE: 'Scheduled: Unanswered quotation (after N days)',
  INVOICE_OVERDUE: 'Scheduled: Commercial invoice overdue (N days)',
  INVOICE_PAID: 'Commercial invoice paid in full',
  PDC_MATURING_SOON: 'Scheduled: PDC cheque maturing soon (within N days)',
  DELIVERY_POD_SIGNED: 'Delivery POD signed by customer',
  LOW_STOCK_ALERT: 'Scheduled: Warehouse stock hit reorder point',
  SERVICE_TICKET_CREATED: 'Service / breakdown ticket created',
  DEAL_STALE: 'Scheduled: Open deal idle in stage (N days)',
  DOCUMENT_EXPIRING: 'Scheduled: Employee Visa / PRO License expiring (within N days)',
}
const ACTIONS: Record<string, string> = {
  SEND_TEXT: 'Send a WhatsApp text message',
  SEND_TEMPLATE: 'Send a WhatsApp template',
  ASSIGN_AGENT: 'Assign conversation',
  ADD_LABEL: 'Add conversation label',
  ADD_TAG: 'Add contact tag',
  REMOVE_TAG: 'Remove contact tag',
  UPDATE_CONTACT: 'Update contact profile (VIP / city / terms)',
  CREATE_TASK: 'Create a follow-up task',
  CREATE_DEAL: 'Create a CRM deal',
  UPDATE_LEAD: 'Update lead status',
  UPDATE_DEAL: 'Move deal to stage',
  NOTIFY_TEAM: 'Send in-app notification to team / CEO',
  CREATE_SERVICE_TICKET: 'Auto-create REMACH / Service ticket',
  ADD_INTERNAL_COMMENT: 'Post internal audit comment on record',
  ENROLL_SEQUENCE: 'Enroll in drip sequence',
  STOP_CHATBOT: 'Stop the chatbot',
  WEBHOOK: 'Call an external webhook',
  WAIT: 'Wait for an event or business hours',
  END: 'End this execution',
}
const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED']
const TICKET_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT']
const TICKET_TYPES = ['BREAKDOWN', 'PREVENTIVE_PM', 'INSTALLATION', 'COMMISSIONING', 'WARRANTY_CLAIM', 'SPARE_PARTS']
const AUDIENCES: Array<[string, string]> = [
  ['OWNERS', 'CEO / Owners Only'],
  ['MANAGERS', 'Owners, Admins & Managers'],
  ['ALL_STAFF', 'All Active Team Members'],
]
const LEAD_STATUSES = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST']
const DEAL_STAGES = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
const ORDER_TYPES = ['order.confirmed', 'order.shipped', 'order.delivered', 'payment.reminder', 'payment.confirmed', 'cart.abandoned']
/** Config values are free-form JSON; inputs only take the string ones. */
const str = (v: ConfigValue) => (typeof v === 'string' ? v : undefined)
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/[._]/g, ' ')

type Trigger = { type: string; config: Config }
type Action = { type: string; config: Config; delayMinutes: number }
type Step = { delayHours: number; templateId: string | null; bodyText: string }

function useAutomations() {
  return useQuery({ queryKey: ['automations'], queryFn: () => api.get<Paginated<AutomationRow>>('/automations', { params: { limit: 100 } }).then(r => r.data) })
}
function useSequences(enabled = true) {
  return useQuery({ queryKey: ['sequences'], queryFn: () => api.get<Paginated<Sequence>>('/sequences', { params: { limit: 100 } }).then(r => r.data), enabled })
}
function useInvalidating<T, R>(key: string, fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: [key] }) })
}

interface PlaybookRow {
  id: string
  name: string
  category: string
  badge: string
  description: string
  triggers: Trigger[]
  actions: Action[]
  cooldownMinutes: number
  priority: number
}

export default function Automation() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'automations' | 'playbooks' | 'sequences' | 'history'>('automations')
  const canManage = useHasRole('MANAGER')

  const runSweeps = useMutation({
    mutationFn: () =>
      api.post<{ totalTriggered: number; checked: boolean; message?: string }>('/automations/run-sweeps').then(r => r.data),
    onSuccess: res => {
      if (!res.checked) {
        toast.info(res.message || 'Activate a scheduled playbook first (e.g. Overdue Invoice, Stale Quote, PDC, or Low Stock)')
      } else {
        toast.success(`Scheduled CRM sweep finished — ${res.totalTriggered} automation run(s) triggered`)
      }
      qc.invalidateQueries({ queryKey: ['automation-runs'] })
    },
    onError: e => toast.error(e),
  })

  return (
    <div className="page">
      <PageHeader
        title="CRM Automation Hub"
        subtitle="100% zero-AI-key workflows: auto-escalate quotes, overdue invoices, PDC cheques, REMACH service tickets, low stock & UAE compliance."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canManage && (
              <Button loading={runSweeps.isPending} onClick={() => runSweeps.mutate()}>
                <RefreshCw size={14} /> Run Scheduled Sweeps Now
              </Button>
            )}
            <a className="btn btn-secondary" href="/chatbot">Build conversation flow</a>
          </div>
        }
      />
      <div role="tablist" className="tabs-line" style={{ marginBottom: 20 }}>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'automations'} onClick={() => setTab('automations')}>
          <Workflow size={14} /> Active Rules
        </button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'playbooks'} onClick={() => setTab('playbooks')}>
          <Sparkles size={14} /> 1-Click CRM Playbooks (12)
        </button>
        <button type="button" role="tab" className="tab-line" aria-selected={tab === 'sequences'} onClick={() => setTab('sequences')}>
          <ListOrdered size={14} /> Drip Sequences
        </button>
        {canManage && (
          <button type="button" role="tab" className="tab-line" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
            Execution History
          </button>
        )}
      </div>
      {tab === 'automations' ? (
        <AutomationsList onOpenPlaybooks={() => setTab('playbooks')} />
      ) : tab === 'playbooks' ? (
        <PlaybooksGallery onInstalled={() => setTab('automations')} />
      ) : tab === 'sequences' ? (
        <SequencesList />
      ) : canManage ? (
        <ExecutionHistory kind="automations" />
      ) : null}
    </div>
  )
}

function PlaybooksGallery({ onInstalled }: { onInstalled: () => void }) {
  const qc = useQueryClient()
  const canManage = useHasRole('MANAGER')
  const [cat, setCat] = useState('ALL')
  const { data: playbooksRes, isLoading } = useQuery({
    queryKey: ['automation-playbooks'],
    queryFn: () => api.get<{ data: PlaybookRow[] }>('/automations/playbooks').then(r => r.data),
    staleTime: 5 * 60_000,
  })
  const { data: existingRes } = useAutomations()
  const existingNames = useMemo(() => new Set((existingRes?.data || []).map(a => a.name)), [existingRes?.data])

  const install = useMutation({
    mutationFn: (playbookId: string) =>
      api.post<{ installed: boolean; activated: boolean; automation: AutomationRow }>(`/automations/playbooks/${playbookId}/install`, { autoActivate: true }).then(r => r.data),
    onSuccess: res => {
      toast.success(res.installed ? `Installed & activated "${res.automation.name}"` : `Activated "${res.automation.name}"`)
      qc.invalidateQueries({ queryKey: ['automations'] })
      onInstalled()
    },
    onError: e => toast.error(e),
  })

  if (isLoading) return <Loading label="Loading ready-to-use CRM playbooks…" />
  const playbooks = playbooksRes?.data || []
  const categories = ['ALL', ...Array.from(new Set(playbooks.map(p => p.category)))]
  const filtered = cat === 'ALL' ? playbooks : playbooks.filter(p => p.category === cat)

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {categories.map(c => (
            <button
              key={c}
              type="button"
              className="chip"
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
            >
              {c === 'ALL' ? `All Playbooks (${playbooks.length})` : c}
            </button>
          ))}
        </div>
        <span className="text-xs text-secondary">Zero OpenAI key required · 1-click install &amp; activate</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 14 }}>
        {filtered.map(pb => {
          const isInstalled = existingNames.has(pb.name)
          return (
            <div key={pb.id} className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Badge color="#059669">{pb.badge}</Badge>
                <span className="text-xs text-tertiary">{pb.category}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }}>{pb.name}</div>
              <div className="text-xs text-secondary" style={{ lineHeight: 1.5, flex: 1 }}>{pb.description}</div>
              <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-subtle)', fontSize: 11.5, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                <div><strong>When:</strong> {pb.triggers.map(t => TRIGGERS[t.type] || t.type).join(' or ')}</div>
                <div><strong>Then:</strong> {pb.actions.map(a => ACTIONS[a.type] || a.type).join(' → ')}</div>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant={isInstalled ? 'secondary' : 'primary'}
                  loading={install.isPending && install.variables === pb.id}
                  onClick={() => install.mutate(pb.id)}
                >
                  {isInstalled ? <><CheckCircle2 size={13} /> Already Installed (Activate)</> : <><Zap size={13} /> 1-Click Install &amp; Activate</>}
                </Button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Automations ─────────────────────────────────

function AutomationsList({ onOpenPlaybooks }: { onOpenPlaybooks: () => void }) {
  const canManage = useHasRole('MANAGER')
  const { data, isLoading } = useAutomations()
  const toggle = useInvalidating('automations', ({ id, isActive }: { id: string; isActive: boolean }) => api.post(`/automations/${id}/toggle`, { isActive }).then(r => r.data))
  const remove = useInvalidating('automations', (id: string) => api.delete(`/automations/${id}`).then(r => r.data))
  const [editing, setEditing] = useState<AutomationRow | 'new' | null>(null)
  const list = data?.data ?? []

  return (
    <>
      {canManage && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <p className="text-sm text-secondary">Run zero-AI CRM rules automatically across WhatsApp, Quotations, Invoices, PDCs, Warehouses, Service &amp; HR.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button onClick={onOpenPlaybooks}><Sparkles size={14} /> Browse 12 Playbooks</Button>
            <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> New Custom Rule</Button>
          </div>
        </div>
      )}
      {isLoading ? (
        <Loading />
      ) : !list.length ? (
        <EmptyState
          icon={<Workflow size={20} />}
          title="No automations yet"
          description="For example: when a message contains “price”, send your price list and tag the contact as interested."
          action={canManage && <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> Create automation</Button>}
        />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {list.map(a => (
            <div key={a.id} className="card" style={{ padding: '16px 18px', display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap', opacity: a.isActive ? 1 : 0.8 }}>
              <span className="stat-icon" style={{ width: 32, height: 32, color: a.isActive ? 'var(--primary)' : undefined, background: a.isActive ? 'var(--primary-soft)' : undefined }}><Zap size={15} /></span>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{a.name}</span>
                  <Badge color={a.isActive ? '#16A34A' : '#94A3B8'} dot>{a.isActive ? `Live v${a.publishedVersion}` : a.publishedVersion ? 'Paused' : 'Draft'}</Badge>
                  {a.hasDraft && <span className="text-xs text-secondary">Unpublished changes</span>}
                </div>
                {a.description && <div className="text-sm text-secondary" style={{ marginTop: 2 }}>{a.description}</div>}
                {!!a.conditions?.rules.length && <div className="text-xs text-secondary" style={{ marginTop: 6 }}>Match {a.conditions.mode} of {a.conditions.rules.length} conditions{a.recheckConditions ? ' · recheck before each action' : ' · check on entry'}</div>}
                {a.cooldownMinutes > 0 && <div className="text-xs text-secondary">Re-entry cooldown: {a.cooldownMinutes} minutes</div>}
                <div style={{ display: 'grid', gap: 6, marginTop: 12, fontSize: 13 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                    <span className="eyebrow" style={{ width: 40, flexShrink: 0 }}>When</span>
                    <span>{a.triggers.map(t => TRIGGERS[t.type] || t.type).join(' or ')}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                    <span className="eyebrow" style={{ width: 40, flexShrink: 0 }}>Then</span>
                    <span>{a.actions.map(x => `${ACTIONS[x.type] || x.type}${x.delayMinutes ? ` (after ${x.delayMinutes} min)` : ''}`).join(' → ')}</span>
                  </div>
                </div>
              </div>
              {canManage && (
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <Button size="sm" disabled={!a.publishedVersionId} title={!a.publishedVersionId ? 'Save and publish the draft first' : undefined} onClick={() => toggle.mutate({ id: a.id, isActive: !a.isActive }, { onSuccess: () => toast.success(a.isActive ? 'Automation paused' : 'Published version activated') })}>
                    {a.isActive ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Activate</>}
                  </Button>
                  <button type="button" className="icon-btn" aria-label="Edit automation" title="Edit" onClick={() => setEditing(a)}><Edit size={14} /></button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ color: 'var(--danger)' }}
                    aria-label="Delete automation"
                    title="Delete"
                    onClick={async () => {
                      if (await confirmDialog({ title: `Delete “${a.name}”?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }))
                        remove.mutate(a.id, { onSuccess: () => toast.success('Automation deleted') })
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {editing && <AutomationModal automation={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

type AutomationInput = { name: string; description: string; triggers: Trigger[]; actions: Action[]; conditions: ConditionGroup; cooldownMinutes: number; recheckConditions: boolean; priority: number; expectedRevision?: number }

function AutomationModal({ automation, onClose }: { automation: AutomationRow | 'new'; onClose: () => void }) {
  const existing = automation === 'new' ? null : automation
  const isNew = !existing
  const [name, setName] = useState<string>(existing?.name || '')
  const [description, setDescription] = useState<string>(existing?.description || '')
  const [conditions, setConditions] = useState<ConditionGroup>(existing?.conditions || { mode: 'all', rules: [] })
  const [cooldownMinutes, setCooldownMinutes] = useState(existing?.cooldownMinutes || 0)
  const [recheckConditions, setRecheckConditions] = useState(existing?.recheckConditions || false)
  const [priority, setPriority] = useState(existing?.priority ?? 50)
  const [testVersion, setTestVersion] = useState<VersionChoice | null>(null)
  const [triggers, setTriggers] = useState<Trigger[]>(
    existing?.triggers.map(t => ({ type: t.type, config: t.config || {} })) || [{ type: 'KEYWORD', config: { keywords: '' } }],
  )
  const [actions, setActions] = useState<Action[]>(
    existing?.actions.map(a => ({ type: a.type, config: a.config || {}, delayMinutes: a.delayMinutes || 0 })) || [{ type: 'SEND_TEXT', config: { text: '' }, delayMinutes: 0 }],
  )
  const [error, setError] = useState<string | null>(null)
  const removeAction = (index: number) => setActions(actions.filter((_, j) => j !== index).map(a => {
    if (a.type !== 'WAIT') return a
    const config = { ...a.config }
    for (const key of ['successAction', 'timeoutAction']) {
      const target = config[key]
      if (typeof target === 'number' && target >= index) config[key] = target === index ? -1 : target - 1
    }
    return { ...a, config }
  }))
  const save = useInvalidating('automations', (body: AutomationInput) =>
    (existing ? api.patch<AutomationRow>(`/automations/${existing.id}`, body) : api.post<AutomationRow>('/automations', body)).then(r => r.data),
  )

  const submit = () => {
    setError(null)
    if (!name.trim()) return setError('Give the automation a name')
    save.mutate(
      { name: name.trim(), description: description.trim(), triggers, actions, conditions, cooldownMinutes, recheckConditions, priority, expectedRevision: existing?.draftRevision },
      { onSuccess: () => { toast.success(isNew ? 'Draft created' : 'Draft saved'); onClose() }, onError: e => setError(getErrorMessage(e, 'Could not save the automation')) },
    )
  }

  const dirty = !!existing && JSON.stringify({ name, description, triggers, actions, conditions, cooldownMinutes, recheckConditions, priority }) !== JSON.stringify({ name: existing.name, description: existing.description || '', triggers: existing.triggers.map(t => ({ type: t.type, config: t.config || {} })), actions: existing.actions.map(a => ({ type: a.type, config: a.config || {}, delayMinutes: a.delayMinutes || 0 })), conditions: existing.conditions, cooldownMinutes: existing.cooldownMinutes, recheckConditions: existing.recheckConditions, priority: existing.priority })
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'New automation' : 'Edit automation'}
      description="Choose what starts the automation, then the actions to run in order."
      width={700}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={submit}>{isNew ? 'Create draft' : 'Save draft'}</Button></>}
    >
      <ErrorText>{error}</ErrorText>
      {existing && <WorkflowVersions kind="RULE" id={existing.id} revision={existing.draftRevision} publishedVersion={existing.publishedVersion} publishedVersionId={existing.publishedVersionId} hasDraft={existing.hasDraft} active={existing.isActive} dirty={dirty} onChanged={onClose} onTestVersion={setTestVersion} />}
      <Field label="Name"><input className="input" value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="Send price list" /></Field>
      <Field label="Description (optional)"><input className="input" value={description} maxLength={500} onChange={e => setDescription(e.target.value)} /></Field>
      <Field label="Conversation priority" hint="0–1000 for rules that send messages. Higher wins; equal priority keeps the current owner. Guided flows default to 100, rules to 50, and sequence steps to 10."><input className="input" type="number" min={0} max={1000} step={1} value={priority} onChange={e => setPriority(Number(e.target.value))} /></Field>

      <SectionTitle icon={<Zap size={13} />}>When any of these happen</SectionTitle>
      {triggers.map((t, i) => (
        <Row key={i} index={i > 0 ? 'or' : undefined} onRemove={triggers.length > 1 ? () => setTriggers(triggers.filter((_, j) => j !== i)) : undefined}>
          <Select className="input" value={t.type} aria-label="Trigger" onChange={e => setTriggers(triggers.map((x, j) => (j === i ? { type: e.target.value, config: {} } : x)))}>
            {Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <TriggerConfig trigger={t} onChange={config => setTriggers(triggers.map((x, j) => (j === i ? { ...x, config } : x)))} />
        </Row>
      ))}
      {triggers.length < 10 && <Button size="sm" variant="ghost" style={{ marginTop: 8 }} onClick={() => setTriggers([...triggers, { type: 'NEW_CONVERSATION', config: {} }])}><Plus size={13} /> Add trigger</Button>}

      <AutomationConditions value={conditions} onChange={setConditions} />
      <label className="text-sm" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '12px 0' }}><input type="checkbox" checked={recheckConditions} onChange={e => setRecheckConditions(e.target.checked)} /> Recheck these conditions before every action</label>
      <p className="hint">When enabled, stop if the saved customer data stops matching. An earlier action can also change a matching field, so leave this off for entry-only filters such as “does not have this tag.”</p>
      <p className="hint">After any wait, conditions and subscription status are always checked again before the next action.</p>
      <Field label="Cooldown in minutes" hint="Limit repeated enrollment for the same conversation or customer. Zero allows immediate re-entry; repeated event IDs are still ignored.">
        <input className="input" type="number" min={0} max={1440} step={1} value={cooldownMinutes} onChange={e => setCooldownMinutes(Number(e.target.value))} />
      </Field>

      <SectionTitle icon={<ListOrdered size={13} />}>Then do these actions, in order</SectionTitle>
      {actions.map((a, i) => (
        <Row key={i} index={i + 1} onRemove={actions.length > 1 ? () => removeAction(i) : undefined}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Select className="input" style={{ flex: 1, minWidth: 200 }} value={a.type} aria-label="Action" onChange={e => setActions(actions.map((x, j) => (j === i ? { ...x, type: e.target.value, config: e.target.value === 'WAIT' ? { kind: 'REPLY', timeoutMinutes: 60 } : {} } : x)))}>
              {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
              after
              <input className="input tabular" type="number" min={0} max={43200} style={{ width: 84 }} value={a.delayMinutes} aria-label="Delay in minutes" onChange={e => setActions(actions.map((x, j) => (j === i ? { ...x, delayMinutes: Math.max(0, Number(e.target.value) || 0) } : x)))} />
              min
            </label>
          </div>
          {a.type === 'WAIT' ? <WaitConfigEditor config={a.config} index={i} actions={actions} onChange={config => setActions(actions.map((x, j) => j === i ? { ...x, config } : x))} /> : <ActionConfig action={a} onChange={config => setActions(actions.map((x, j) => (j === i ? { ...x, config } : x)))} />}
        </Row>
      ))}
      {actions.length < 20 && <Button size="sm" variant="ghost" style={{ marginTop: 8 }} onClick={() => setActions([...actions, { type: 'ADD_TAG', config: {}, delayMinutes: 0 }])}><Plus size={13} /> Add action</Button>}
      <AutomationPreview triggers={triggers} conditions={conditions} />
      {existing && <AutomationPreview key={testVersion?.id || 'draft'} triggers={triggers} conditions={conditions} workflow={{ id: existing.id, versionId: testVersion?.id, versionNumber: testVersion?.number, disabled: dirty && !testVersion }} />}
    </Modal>
  )
}

function SectionTitle({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="editor-section" style={{ marginTop: 24 }}>
      {icon && <span className="stat-icon" style={{ width: 22, height: 22 }}>{icon}</span>}
      <span style={{ fontSize: 13, fontWeight: 600 }}>{children}</span>
    </div>
  )
}

function Row({ children, onRemove, index }: { children: React.ReactNode; onRemove?: () => void; index?: number | string }) {
  return (
    <div className="editor-row">
      {index !== undefined && <span className="editor-index" style={{ width: typeof index === 'string' ? 'auto' : 22, padding: typeof index === 'string' ? '0 6px' : 0, borderRadius: 999 }}>{index}</span>}
      <div className="editor-row-body">{children}</div>
      {onRemove && <button type="button" className="icon-btn" title="Remove" aria-label="Remove" onClick={onRemove}><X size={14} /></button>}
    </div>
  )
}

function TriggerConfig({ trigger, onChange }: { trigger: Trigger; onChange: (c: Config) => void }) {
  const cfg = trigger.config
  const { data: tags = [] } = useContactTags()
  const { data: campaigns } = useQuery({ queryKey: ['campaigns', { limit: 100 }], queryFn: () => api.get<CampaignPage>('/campaigns', { params: { limit: 100 } }).then(r => r.data), enabled: trigger.type === 'CAMPAIGN_REPLIED' })
  switch (trigger.type) {
    case 'KEYWORD':
      return <input className="input" placeholder="Keywords, separated by commas (e.g. price, cost, rates)" value={str(cfg.keywords) || ''} onChange={e => onChange({ keywords: e.target.value })} />
    case 'TAG_ADDED':
      return (
        <>
          <input className="input" list="automation-tags" placeholder="Any tag (or type a specific one)" value={str(cfg.tag) || ''} onChange={e => onChange({ tag: e.target.value || undefined })} />
          <datalist id="automation-tags">{tags.map(t => <option key={t.tag} value={t.tag} />)}</datalist>
        </>
      )
    case 'LEAD_STATUS_CHANGED':
      return <OptionSelect value={str(cfg.status)} onChange={v => onChange({ status: v })} any="Any status" options={LEAD_STATUSES.map(s => [s, label(s)])} />
    case 'DEAL_STAGE_CHANGED':
      return <OptionSelect value={str(cfg.stage)} onChange={v => onChange({ stage: v })} any="Any stage" options={DEAL_STAGES.map(s => [s, label(s)])} />
    case 'ORDER_EVENT':
      return <OptionSelect value={str(cfg.orderType)} onChange={v => onChange({ orderType: v })} any="Any order event" options={ORDER_TYPES.map(s => [s, label(s)])} />
    case 'CAMPAIGN_REPLIED':
      return <OptionSelect value={str(cfg.campaignId)} onChange={v => onChange({ campaignId: v })} any="Any campaign" options={(campaigns?.data ?? []).map(c => [c.id, c.name])} />
    case 'QUOTATION_CREATED':
      return (
        <input
          className="input"
          type="number"
          min={0}
          placeholder="Optional min quotation amount (e.g. 50000 AED)"
          value={typeof cfg.minAmount === 'number' ? String(cfg.minAmount) : ''}
          onChange={e => onChange({ ...cfg, minAmount: e.target.value ? Number(e.target.value) : undefined })}
        />
      )
    case 'QUOTATION_STATUS_CHANGED':
      return <OptionSelect value={str(cfg.status)} onChange={v => onChange({ ...cfg, status: v })} any="Any quotation status" options={QUOTE_STATUSES.map(s => [s, label(s)])} />
    case 'QUOTATION_STALE':
    case 'INVOICE_OVERDUE':
    case 'DEAL_STALE':
      return (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
          Trigger after
          <input
            className="input"
            type="number"
            min={1}
            max={365}
            style={{ width: 90 }}
            value={typeof cfg.days === 'number' ? cfg.days : 3}
            onChange={e => onChange({ ...cfg, days: Math.max(1, Number(e.target.value) || 3) })}
          />
          days
        </label>
      )
    case 'PDC_MATURING_SOON':
    case 'DOCUMENT_EXPIRING':
      return (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
          Trigger within
          <input
            className="input"
            type="number"
            min={1}
            max={180}
            style={{ width: 90 }}
            value={typeof cfg.days === 'number' ? cfg.days : 30}
            onChange={e => onChange({ ...cfg, days: Math.max(1, Number(e.target.value) || 30) })}
          />
          days of expiry / maturity
        </label>
      )
    case 'SERVICE_TICKET_CREATED':
      return <OptionSelect value={str(cfg.priority)} onChange={v => onChange({ ...cfg, priority: v })} any="Any priority" options={TICKET_PRIORITIES.map(s => [s, label(s)])} />
    default:
      return null
  }
}

function ActionConfig({ action, onChange }: { action: Action; onChange: (c: Config) => void }) {
  const cfg = action.config
  const { data: members } = useMembers()
  const { data: labels = [] } = useLabels()
  const { data: tpl } = useApprovedTemplates()
  const { data: seq } = useSequences(action.type === 'ENROLL_SEQUENCE')
  const agents = (members || []).filter(m => m.status === 'ACTIVE').map(m => [m.userId, `${m.user.firstName} ${m.user.lastName}`.trim()] as [string, string])
  const templates = tpl?.data ?? []

  switch (action.type) {
    case 'SEND_TEXT':
      return (
        <Field hint="WhatsApp only delivers free-form text within 24 hours of the customer's last message. Use a template otherwise.">
          <textarea className="input" rows={3} maxLength={4096} placeholder="Message text" value={str(cfg.text) || ''} onChange={e => onChange({ text: e.target.value })} />
        </Field>
      )
    case 'SEND_TEMPLATE': {
      const t = templates.find(x => x.id === str(cfg.templateId))
      const n = templateVariableCount(t)
      const vars = Array.isArray(cfg.variables) ? cfg.variables : []
      return (
        <>
          <OptionSelect value={str(cfg.templateId)} onChange={v => onChange({ templateId: v, variables: [] })} any={templates.length ? 'Choose an approved template' : 'No approved templates yet'} options={templates.map(x => [x.id, `${x.name} (${x.language})`])} />
          {Array.from({ length: n }, (_, i) => (
            <input key={i} className="input" placeholder={`Value for {{${i + 1}}}`} value={vars[i] || ''} onChange={e => { const next = [...vars]; next[i] = e.target.value; onChange({ ...cfg, variables: next }) }} />
          ))}
        </>
      )
    }
    case 'ASSIGN_AGENT':
      return <OptionSelect value={str(cfg.userId)} onChange={v => onChange({ userId: v })} any="Auto-assign (using assignment rules)" options={agents} />
    case 'ADD_LABEL':
      return <OptionSelect value={str(cfg.labelId)} onChange={v => onChange({ labelId: v })} any={labels.length ? 'Choose a label' : 'Create labels in Settings first'} options={labels.map(l => [l.id, l.name])} />
    case 'ADD_TAG':
    case 'REMOVE_TAG':
      return <input className="input" placeholder="Tag name (e.g. Client, Overdue AR, VIP)" maxLength={50} value={str(cfg.tag) || ''} onChange={e => onChange({ tag: e.target.value })} />
    case 'NOTIFY_TEAM':
      return (
        <div style={{ display: 'grid', gap: 8 }}>
          <OptionSelect value={str(cfg.audience) || 'MANAGERS'} onChange={v => onChange({ ...cfg, audience: v || 'MANAGERS' })} any="Owners, Admins & Managers" options={AUDIENCES} />
          <input className="input" placeholder="Notification title (supports {{event.reference}}, {{event.amount}})" maxLength={180} value={str(cfg.title) || ''} onChange={e => onChange({ ...cfg, title: e.target.value })} />
          <textarea className="input" rows={2} maxLength={500} placeholder="Notification message body…" value={str(cfg.text) || ''} onChange={e => onChange({ ...cfg, text: e.target.value })} />
        </div>
      )
    case 'CREATE_DEAL':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <input className="input" placeholder="Deal title (e.g. Quote {{event.reference}})" maxLength={160} value={str(cfg.title) || ''} onChange={e => onChange({ ...cfg, title: e.target.value })} />
          <OptionSelect value={str(cfg.stage) || 'new'} onChange={v => onChange({ ...cfg, stage: v || 'new' })} any="Stage: New" options={DEAL_STAGES.map(s => [s, label(s)])} />
        </div>
      )
    case 'UPDATE_CONTACT':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <input className="input" placeholder="Customer category (e.g. VIP, Active Client)" maxLength={60} value={str(cfg.customerCategory) || ''} onChange={e => onChange({ ...cfg, customerCategory: e.target.value || undefined })} />
          <input className="input" placeholder="Payment terms (e.g. Net 30)" maxLength={80} value={str(cfg.paymentTerms) || ''} onChange={e => onChange({ ...cfg, paymentTerms: e.target.value || undefined })} />
        </div>
      )
    case 'CREATE_SERVICE_TICKET':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <OptionSelect value={str(cfg.ticketType) || 'COMMISSIONING'} onChange={v => onChange({ ...cfg, ticketType: v || 'COMMISSIONING' })} any="Type: Commissioning" options={TICKET_TYPES.map(s => [s, label(s)])} />
          <OptionSelect value={str(cfg.priority) || 'HIGH'} onChange={v => onChange({ ...cfg, priority: v || 'HIGH' })} any="Priority: High" options={TICKET_PRIORITIES.map(s => [s, label(s)])} />
          <input className="input" placeholder="Ticket title (supports {{event.reference}})" maxLength={180} value={str(cfg.title) || ''} onChange={e => onChange({ ...cfg, title: e.target.value })} />
        </div>
      )
    case 'ADD_INTERNAL_COMMENT':
      return <textarea className="input" rows={2} maxLength={1000} placeholder="Internal comment logged onto the record timeline…" value={str(cfg.text) || ''} onChange={e => onChange({ ...cfg, text: e.target.value })} />
    case 'CREATE_TASK':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <input className="input" placeholder="Task title" maxLength={300} value={str(cfg.title) || ''} onChange={e => onChange({ ...cfg, title: e.target.value })} />
          <OptionSelect value={str(cfg.assigneeId)} onChange={v => onChange({ ...cfg, assigneeId: v })} any="Unassigned" options={agents} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
            due in <input className="input" type="number" min={1} style={{ width: 80 }} value={typeof cfg.dueInHours === 'number' ? cfg.dueInHours : 24} onChange={e => onChange({ ...cfg, dueInHours: Math.max(1, Number(e.target.value) || 24) })} /> h
          </label>
        </div>
      )
    case 'UPDATE_LEAD':
      return <OptionSelect value={str(cfg.status)} onChange={v => onChange({ status: v })} any="Choose a status" options={LEAD_STATUSES.map(s => [s, label(s)])} />
    case 'UPDATE_DEAL':
      return <OptionSelect value={str(cfg.stage)} onChange={v => onChange({ stage: v })} any="Choose a stage" options={DEAL_STAGES.map(s => [s, label(s)])} />
    case 'ENROLL_SEQUENCE':
      return <OptionSelect value={str(cfg.sequenceId)} onChange={v => onChange({ sequenceId: v })} any="Choose a sequence" options={(seq?.data ?? []).map(s => [s.id, s.name])} />
    case 'WEBHOOK':
      return (
        <Field hint="Leave empty to send to the outbound webhook configured in Settings. Must be a public https:// URL.">
          <input className="input" type="url" placeholder="https://example.com/hook" value={str(cfg.url) || ''} onChange={e => onChange({ url: e.target.value || undefined })} />
        </Field>
      )
    default:
      return null
  }
}

function WaitConfigEditor({ config, index, actions, onChange }: { config: Config; index: number; actions: Action[]; onChange: (c: Config) => void }) {
  const kind = str(config.kind) || 'REPLY'
  const set = (patch: Config) => onChange({ ...config, ...patch })
  return <>
    <Field label="Wait for">
      <Select className="input" value={kind} onChange={e => onChange({ kind: e.target.value, timeoutMinutes: config.timeoutMinutes || 60, successAction: config.successAction, timeoutAction: config.timeoutAction })}>
        <option value="REPLY">Customer reply in this conversation</option>
        <option value="PAYMENT">Confirmed payment for this order</option>
        <option value="DEAL_STAGE">Deal reaches a stage</option>
        <option value="BUSINESS_HOURS">Business hours open</option>
      </Select>
    </Field>
    {kind === 'REPLY' && <Field label="Reply keyword (optional)" hint="Only replies received after this wait becomes active count. Leave empty to accept any reply, including media. Requires a conversation in the triggering event."><input className="input" maxLength={100} value={str(config.keyword) || ''} onChange={e => set({ keyword: e.target.value })} placeholder="Any reply" /></Field>}
    {kind === 'PAYMENT' && <Field label="Order ID (optional)" hint="Defaults to the triggering order ID. The confirmation must match both this customer and this exact order; payment reminders do not count."><input className="input" maxLength={100} value={str(config.orderId) || ''} onChange={e => set({ orderId: e.target.value })} placeholder="Use the triggering order" /></Field>}
    {kind === 'DEAL_STAGE' && <>
      <Field label="Deal ID (optional)" hint="Defaults to the deal in the triggering event."><input className="input" maxLength={100} value={str(config.dealId) || ''} onChange={e => set({ dealId: e.target.value })} /></Field>
      <Field label="Target stage"><OptionSelect value={str(config.stage)} onChange={stage => set({ stage })} any="Choose a stage" options={DEAL_STAGES.map(s => [s, label(s)])} /></Field>
    </>}
    {kind === 'BUSINESS_HOURS' && <p className="hint">Uses your workspace schedule and timezone from Settings. Continues immediately when open or when no schedule is configured.</p>}
    <Field label="Timeout in minutes" hint="1 minute to 30 days. The clock starts when this step becomes active."><input className="input" type="number" min={1} max={43200} step={1} value={typeof config.timeoutMinutes === 'number' ? config.timeoutMinutes : 60} onChange={e => set({ timeoutMinutes: Number(e.target.value) })} /></Field>
    {(['successAction', 'timeoutAction'] as const).map(key => <Field key={key} label={key === 'successAction' ? 'When matched' : 'When timed out'}>
      <Select className="input" value={typeof config[key] === 'number' ? String(config[key]) : ''} onChange={e => set({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })}>
        <option value="">{key === 'successAction' ? 'Continue to the next action' : 'End this execution'}</option>
        <option value="-1">End this execution</option>
        {actions.map((a, j) => j > index && <option key={j} value={j}>Action {j + 1}: {ACTIONS[a.type] || a.type}</option>)}
      </Select>
    </Field>)}
    <p className="hint">Choose later actions to create separate success and timeout paths. Add “End this execution” after each branch to stop it falling through to the other branch. Removing a path’s destination changes that path to End.</p>
  </>
}

function OptionSelect({ value, onChange, options, any }: { value?: string; onChange: (v: string | undefined) => void; options: Array<[string, string]>; any: string }) {
  return (
    <Select className="input" value={value || ''} onChange={e => onChange(e.target.value || undefined)}>
      <option value="">{any}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </Select>
  )
}

// ── Sequences ───────────────────────────────────

function SequencesList() {
  const canManage = useHasRole('MANAGER')
  const { data, isLoading } = useSequences()
  const update = useInvalidating('sequences', ({ id, ...body }: { id: string; isActive: boolean }) => api.patch<Sequence>(`/sequences/${id}`, body).then(r => r.data))
  const remove = useInvalidating('sequences', (id: string) => api.delete(`/sequences/${id}`).then(r => r.data))
  const [editing, setEditing] = useState<Sequence | 'new' | null>(null)
  const [enrolling, setEnrolling] = useState<Sequence | null>(null)
  const [inspecting, setInspecting] = useState<Sequence | null>(null)
  const list = data?.data ?? []

  return (
    <>
      {canManage && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <p className="text-sm text-secondary">Send a series of timed messages, such as an onboarding drip or a quote follow-up.</p>
          <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> New sequence</Button>
        </div>
      )}
      {isLoading ? (
        <Loading />
      ) : !list.length ? (
        <EmptyState
          icon={<ListOrdered size={20} />}
          title="No sequences yet"
          description="A sequence sends a series of messages over days or weeks, such as an onboarding drip or a follow-up after a quote. It stops automatically when the contact replies."
          action={canManage && <Button variant="primary" onClick={() => setEditing('new')}><Plus size={15} /> Create sequence</Button>}
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Sequence</th><th style={{ textAlign: 'right' }}>Steps</th><th className="hide-mobile" style={{ textAlign: 'right' }}>Active / completed</th><th className="hide-mobile">Updated</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {list.map(s => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 500 }}>{s.name}</span>
                        <Badge color={s.isActive ? '#16A34A' : '#94A3B8'} dot>{s.isActive ? 'Active' : 'Paused'}</Badge>
                      </div>
                      {s.stopOnReply && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Stops when the contact replies</div>}
                    </td>
                    <td>{s.steps.length}</td>
                    <td className="hide-mobile">{s.enrollmentStats?.ACTIVE || 0} / {s.enrollmentStats?.COMPLETED || 0}</td>
                    <td className="hide-mobile" style={{ color: 'var(--text-secondary)' }}>{formatDate(s.updatedAt)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                        <Button size="sm" disabled={!s.isActive || !s.steps.length} title={!s.isActive ? 'Activate the sequence first' : undefined} onClick={() => setEnrolling(s)}><UserPlus size={13} /> Enroll</Button>
                        <Button size="sm" onClick={() => setInspecting(s)}>History</Button>
                        {canManage && (
                          <>
                            <button type="button" className="icon-btn" title={s.isActive ? 'Pause' : 'Activate'} aria-label={s.isActive ? 'Pause sequence' : 'Activate sequence'} onClick={() => update.mutate({ id: s.id, isActive: !s.isActive })}>
                              {s.isActive ? <Pause size={14} /> : <Play size={14} />}
                            </button>
                            <button type="button" className="icon-btn" title="Edit" aria-label="Edit sequence" onClick={() => setEditing(s)}><Edit size={14} /></button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete"
                              aria-label="Delete sequence"
                              onClick={async () => {
                                if (await confirmDialog({ title: `Delete “${s.name}”?`, message: 'Contacts currently enrolled will stop receiving its messages.', confirmLabel: 'Delete', danger: true }))
                                  remove.mutate(s.id, { onSuccess: () => toast.success('Sequence deleted') })
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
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
      {editing && <SequenceModal sequence={editing} onClose={() => setEditing(null)} />}
      {enrolling && <EnrollModal sequence={enrolling} onClose={() => setEnrolling(null)} />}
      {inspecting && <SequenceEnrollments id={inspecting.id} name={inspecting.name} onClose={() => setInspecting(null)} />}
    </>
  )
}

type SequenceInput = { name: string; description: string; stopOnReply: boolean; steps: Array<{ delayHours: number; templateId: string | null; bodyText: string | null }> }

function SequenceModal({ sequence, onClose }: { sequence: Sequence | 'new'; onClose: () => void }) {
  const existing = sequence === 'new' ? null : sequence
  const isNew = !existing
  const [name, setName] = useState<string>(existing?.name || '')
  const [description, setDescription] = useState<string>(existing?.description || '')
  const [stopOnReply, setStopOnReply] = useState<boolean>(existing?.stopOnReply ?? true)
  const [steps, setSteps] = useState<Step[]>(
    existing?.steps.map(s => ({ delayHours: s.delayHours, templateId: s.templateId || null, bodyText: s.bodyText || '' })) || [{ delayHours: 0, templateId: null, bodyText: '' }],
  )
  const [error, setError] = useState<string | null>(null)
  const { data: tpl } = useApprovedTemplates()
  const templates = tpl?.data ?? []
  const save = useInvalidating('sequences', (body: SequenceInput) =>
    (existing ? api.patch<Sequence>(`/sequences/${existing.id}`, body) : api.post<Sequence>('/sequences', body)).then(r => r.data),
  )

  const setStep = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const submit = () => {
    setError(null)
    if (!name.trim()) return setError('Give the sequence a name')
    if (steps.some(s => !s.templateId && !s.bodyText.trim())) return setError('Every step needs a template or a message')
    save.mutate(
      { name: name.trim(), description: description.trim(), stopOnReply, steps: steps.map(s => ({ delayHours: s.delayHours, templateId: s.templateId, bodyText: s.templateId ? null : s.bodyText.trim() })) },
      { onSuccess: () => { toast.success(isNew ? 'Sequence created' : 'Sequence saved'); onClose() }, onError: e => setError(getErrorMessage(e, 'Could not save the sequence')) },
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'New sequence' : 'Edit sequence'}
      width={640}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={submit}>{isNew ? 'Create sequence' : 'Save changes'}</Button></>}
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Name"><input className="input" value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="New customer onboarding" /></Field>
      <Field label="Description (optional)"><input className="input" value={description} maxLength={500} onChange={e => setDescription(e.target.value)} /></Field>
      <label className="check">
        <input type="checkbox" checked={stopOnReply} onChange={e => setStopOnReply(e.target.checked)} /> Stop the sequence when the contact replies
      </label>

      <SectionTitle icon={<ListOrdered size={13} />}>Steps</SectionTitle>
      {steps.map((s, i) => (
        <Row key={i} index={i + 1} onRemove={steps.length > 1 ? () => setSteps(steps.filter((_, j) => j !== i)) : undefined}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
            Send
            <input className="input tabular" type="number" min={0} max={2160} style={{ width: 84 }} value={s.delayHours} aria-label="Delay in hours" onChange={e => setStep(i, { delayHours: Math.max(0, Number(e.target.value) || 0) })} />
            hours {i === 0 ? 'after enrollment' : 'after the previous step'}
          </label>
          <Select className="input" value={s.templateId || ''} aria-label="Message type" onChange={e => setStep(i, { templateId: e.target.value || null })}>
            <option value="">Free-form text (only delivered within 24h of the contact&apos;s last message)</option>
            {templates.map(t => <option key={t.id} value={t.id}>Template: {t.name} ({t.language})</option>)}
          </Select>
          {!s.templateId && <textarea className="input" rows={2} maxLength={4096} placeholder="Message text" value={s.bodyText} onChange={e => setStep(i, { bodyText: e.target.value })} />}
        </Row>
      ))}
      {steps.length < 30 && <Button size="sm" variant="ghost" style={{ marginTop: 8 }} onClick={() => setSteps([...steps, { delayHours: 24, templateId: null, bodyText: '' }])}><Plus size={13} /> Add step</Button>}
    </Modal>
  )
}

function EnrollModal({ sequence, onClose }: { sequence: Sequence; onClose: () => void }) {
  const { data: tags = [] } = useContactTags()
  const [selected, setSelected] = useState<string[]>([])
  const enroll = useInvalidating('sequences', (body: { tags: string[] }) =>
    api.post<{ message: string; count: number }>(`/sequences/${sequence.id}/enroll`, body).then(r => r.data),
  )
  const total = useMemo(() => tags.filter(t => selected.includes(t.tag)).reduce((n, t) => n + t.count, 0), [tags, selected])

  return (
    <Modal
      open
      onClose={onClose}
      title={`Enroll contacts in “${sequence.name}”`}
      description="Unsubscribed contacts and contacts already in this sequence are skipped."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!selected.length}
            loading={enroll.isPending}
            onClick={() => enroll.mutate({ tags: selected }, { onSuccess: d => { toast.success(d?.message || 'Contacts enrolled'); onClose() } })}
          >
            Enroll contacts
          </Button>
        </>
      }
    >
      <p className="text-sm text-secondary" style={{ marginBottom: 14, lineHeight: 1.55 }}>
        Choose the tags to enroll. You can also enroll contacts automatically with an automation.
      </p>
      {!tags.length ? (
        <div className="callout">No tagged contacts yet. Add tags to contacts on the Contacts page.</div>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {tags.map(t => {
            const on = selected.includes(t.tag)
            return (
              <button key={t.tag} type="button" className="chip" aria-pressed={on} onClick={() => setSelected(on ? selected.filter(x => x !== t.tag) : [...selected, t.tag])}>
                {t.tag} <span className="chip-count tabular">{t.count}</span>
              </button>
            )
          })}
        </div>
      )}
      {selected.length > 0 && <div className="text-sm tabular" style={{ marginTop: 14 }}>Up to <strong>{total.toLocaleString()}</strong> contacts will be enrolled</div>}
    </Modal>
  )
}
