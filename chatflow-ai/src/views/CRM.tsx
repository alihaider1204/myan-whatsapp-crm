'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Plus, Trash2, Edit, CheckCircle2, Circle, Briefcase, ListTodo, Target, CalendarClock, User, FileText,
  Inbox as InboxIcon, Check, X, ShieldAlert, Award, Sparkles, Coins,
} from 'lucide-react'
import {
  useDeals, useCreateDeal, useUpdateDeal, useDeleteDeal, useLeads, useCreateLead, useUpdateLead, useDeleteLead,
  useTasks, useCreateTask, useUpdateTask, useDeleteTask,
} from '@/hooks/useCrm'
import { useOrg, useMembers } from '@/hooks/useOrg'
import { useContacts, useContact } from '@/hooks/useContacts'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Avatar, Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, Pagination, Tabs, confirmDialog, formatDate, formatMoney, formatPhone, Select } from '@/components/ui'
import api, { getErrorMessage } from '@/lib/api'
import type { Deal, Lead, LeadStatus, Paginated, Task } from '@/types/api'

const SalesCommissionsPanel = dynamic(
  () => import('@/components/SalesCommissionsPanel').then(m => ({ default: m.SalesCommissionsPanel })),
  { loading: () => <Loading label="Loading commissions…" /> },
)

const DEAL_STAGES = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
const LOST_REASONS = [
  { id: 'PRICE', label: 'Price / Budget' },
  { id: 'NOT_INTERESTED', label: 'Not interested' },
  { id: 'COMPETITOR', label: 'Went with a competitor' },
  { id: 'NO_RESPONSE', label: 'No response' },
  { id: 'NOT_ELIGIBLE', label: 'Not eligible' },
  { id: 'WRONG_CONTACT', label: 'Wrong contact details' },
  { id: 'DELIVERY_TIME', label: 'Delivery / stock timing' },
  { id: 'OTHER', label: 'Other' },
]
const LEAD_STATUSES: LeadStatus[] = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST']
const TABS = ['deals', 'leads', 'incoming', 'targets', 'commissions', 'tasks'] as const
type CrmTab = (typeof TABS)[number]
const isTab = (v: string | null): v is CrmTab => TABS.includes(v as CrmTab)
const STAGE_COLORS: Record<string, string> = { new: '#64748B', qualified: '#2563EB', proposal: '#7C3AED', negotiation: '#D97706', won: '#16A34A', lost: '#DC2626' }
const LEAD_COLORS: Record<string, string> = { NEW: '#64748B', QUALIFIED: '#2563EB', NURTURING: '#D97706', WON: '#16A34A', LOST: '#DC2626' }
const TAB_META: Record<CrmTab, { label: string; icon: typeof Target }> = {
  deals: { label: 'Deals', icon: Target },
  leads: { label: 'Leads', icon: Briefcase },
  incoming: { label: 'Incoming Leads', icon: InboxIcon },
  targets: { label: 'Sales Targets', icon: Award },
  commissions: { label: 'Commissions', icon: Coins },
  tasks: { label: 'Tasks', icon: ListTodo },
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

function toLocalInput(value?: string | null) {
  if (!value) return ''
  const d = new Date(value)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export default function CRM() {
  const params = useSearchParams()
  const tabParam = params.get('tab')
  const urlTab: CrmTab = isTab(tabParam) ? tabParam : 'deals'
  const [tabOverride, setTabOverride] = useState<{ forUrl: string | null; value: CrmTab } | null>(null)
  const tab: CrmTab = tabOverride && tabOverride.forUrl === tabParam ? tabOverride.value : urlTab
  const setTab = (next: CrmTab) => setTabOverride({ forUrl: tabParam, value: next })
  const prefillContact = params.get('contact')
  const [dealModal, setDealModal] = useState<Deal | 'new' | null>(null)
  const [leadModal, setLeadModal] = useState<Lead | 'new' | null>(prefillContact ? 'new' : null)
  const [taskModal, setTaskModal] = useState<Task | 'new' | null>(null)
  const { data: org } = useOrg()
  const currency = org?.currency || 'USD'
  const [incomingOpen, setIncomingOpen] = useState(false)
  const { data: incomingCountData } = useQuery({
    queryKey: ['crm-incoming-badge'],
    queryFn: () => api.get<{ counts: { onHold: number } }>('/crm/incoming-leads', { params: { status: 'ON_HOLD' } }).then(r => r.data),
    staleTime: 60_000,
    meta: { silent: true },
  })
  const onHoldCount = incomingCountData?.counts?.onHold ?? 0

  return (
    <div className="page">
      <PageHeader
        title="CRM"
        subtitle="Pipeline deals, leads, targets, commissions, and follow-up tasks."
        actions={
          tab === 'incoming' ? (
            <Button variant="primary" onClick={() => setIncomingOpen(true)}>
              <Plus size={15} /> Log / Test Inquiry
            </Button>
          ) : tab === 'targets' || tab === 'commissions' ? undefined : (
            <Button variant="primary" onClick={() => (tab === 'deals' ? setDealModal('new') : tab === 'leads' ? setLeadModal('new') : setTaskModal('new'))}>
              <Plus size={15} /> New {tab.slice(0, -1)}
            </Button>
          )
        }
      />
      <div role="tablist" className="tabs-line" style={{ marginBottom: 20 }}>
        {TABS.map(t => {
          const Icon = TAB_META[t].icon
          return (
            <button key={t} type="button" role="tab" className="tab-line" aria-selected={tab === t} onClick={() => setTab(t)}>
              <Icon size={14} /> {TAB_META[t].label}
              {t === 'incoming' && onHoldCount > 0 && (
                <span style={{ marginLeft: 4, padding: '1px 6px', borderRadius: 99, fontSize: 11, fontWeight: 700, background: '#D97706', color: '#fff' }}>
                  {onHoldCount}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {tab === 'deals' && <DealsBoard currency={currency} onEdit={setDealModal} />}
      {tab === 'leads' && <LeadsTable currency={currency} onEdit={setLeadModal} />}
      {tab === 'incoming' && <IncomingLeadsTab openModal={incomingOpen} onCloseModal={() => setIncomingOpen(false)} />}
      {tab === 'targets' && <SalesTargetsTab currency={currency} />}
      {tab === 'commissions' && <SalesCommissionsPanel />}
      {tab === 'tasks' && <TasksList onEdit={setTaskModal} />}

      {dealModal && <DealModal key={dealModal === 'new' ? 'new' : dealModal.id} deal={dealModal} currency={currency} onClose={() => setDealModal(null)} />}
      {leadModal && <LeadModal key={leadModal === 'new' ? 'new' : leadModal.id} lead={leadModal} prefillContactId={prefillContact} onClose={() => setLeadModal(null)} />}
      {taskModal && <TaskModal key={taskModal === 'new' ? 'new' : taskModal.id} task={taskModal} onClose={() => setTaskModal(null)} />}
    </div>
  )
}

function DealsBoard({ currency, onEdit }: { currency: string; onEdit: (d: Deal | 'new') => void }) {
  const { data, isLoading } = useDeals({ limit: 500 })
  const updateDeal = useUpdateDeal()
  const [stageFilter, setStageFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'board' | 'table'>('board')
  const [dragDealId, setDragDealId] = useState<string | null>(null)
  const [dropStage, setDropStage] = useState<string | null>(null)

  const allDeals = data?.data ?? []
  const deals = allDeals.filter(d => {
    if (stageFilter && (d.stage || 'new') !== stageFilter) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return d.title.toLowerCase().includes(q) || (d.lead?.title || '').toLowerCase().includes(q)
    }
    return true
  })
  const totals = new Map((data?.stageTotals || []).map(t => [t.stage, t]))
  const filters = [{ id: '', label: 'All' }, ...DEAL_STAGES.map(s => ({ id: s, label: cap(s) }))]

  if (isLoading) return <Loading />
  if (!allDeals.length) {
    return <EmptyState icon={<Target size={20} />} title="No deals yet" description="Create deals to track revenue through your pipeline, from first contact to won." action={<Button variant="primary" onClick={() => onEdit('new')}><Plus size={15} /> New deal</Button>} />
  }
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <Tabs value={stageFilter} onChange={setStageFilter} items={filters} ariaLabel="Deal stage" />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input input-sm"
            style={{ width: 200 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search deals…"
            aria-label="Search deals"
          />
          <Tabs
            value={view}
            onChange={v => setView(v as 'board' | 'table')}
            items={[{ id: 'board', label: 'Board' }, { id: 'table', label: 'Table' }]}
            ariaLabel="Deals view"
          />
        </div>
      </div>

      {view === 'table' ? (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Deal</th><th>Linked Lead</th><th style={{ textAlign: 'right' }}>Value</th><th>Stage</th><th style={{ width: 64 }}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {deals.map(d => (
                  <tr key={d.id}>
                    <td style={{ fontWeight: 500 }}>{d.title}</td>
                    <td className="text-secondary">{d.lead?.title || '—'}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{d.value != null ? formatMoney(d.value, currency) : '—'}</td>
                    <td>
                      <Select
                        className="input input-sm"
                        style={{ width: 140, color: STAGE_COLORS[d.stage] || undefined, fontWeight: 500 }}
                        value={d.stage}
                        aria-label="Stage"
                        onChange={e => updateDeal.mutate({ id: d.id, stage: e.target.value })}
                      >
                        {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                      </Select>
                    </td>
                    <td>
                      <div className="table-actions">
                        <button type="button" className="icon-btn" aria-label={`Edit ${d.title}`} onClick={() => onEdit(d)}><Edit size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="board">
          {(stageFilter ? [stageFilter] : DEAL_STAGES).map(stage => {
            const col = deals.filter(d => (d.stage || 'new') === stage)
            const t = totals.get(stage)
            const isDropTarget = dropStage === stage
            return (
              <section
                key={stage}
                className="board-col"
                aria-label={`${cap(stage)} deals`}
                style={{
                  borderTop: `3px solid ${STAGE_COLORS[stage] || '#64748B'}`,
                  ...(isDropTarget ? { borderColor: 'var(--primary)', boxShadow: '0 0 0 2px var(--ring)' } : {}),
                }}
                onDragOver={e => { e.preventDefault(); if (dropStage !== stage) setDropStage(stage) }}
                onDragLeave={() => { if (dropStage === stage) setDropStage(null) }}
                onDrop={e => {
                  e.preventDefault()
                  const id = e.dataTransfer.getData('text/plain') || dragDealId
                  setDropStage(null)
                  setDragDealId(null)
                  if (id) {
                    const found = allDeals.find(x => x.id === id)
                    if (found && found.stage !== stage) updateDeal.mutate({ id, stage })
                  }
                }}
              >
                <div className="board-col-head">
                  <span className="board-col-title">
                    <span className="channel-dot" style={{ background: STAGE_COLORS[stage] }} />
                    {cap(stage)}
                    <span className="board-col-count">{search ? col.length : (t?.count ?? col.length)}</span>
                  </span>
                  <span className="board-col-total">{formatMoney(t?.value ?? 0, currency)}</span>
                </div>
                {col.map(d => (
                  <div
                    key={d.id}
                    className="card deal-card"
                    draggable
                    onDragStart={e => { setDragDealId(d.id); e.dataTransfer.setData('text/plain', d.id) }}
                    onDragEnd={() => { setDragDealId(null); setDropStage(null) }}
                    style={{ cursor: 'grab' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'flex-start' }}>
                      <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35, minWidth: 0, wordBreak: 'break-word' }}>{d.title}</div>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26, marginTop: -3, marginRight: -4 }} aria-label={`Edit ${d.title}`} onClick={() => onEdit(d)}><Edit size={13} /></button>
                    </div>
                    <div className="tabular" style={{ fontSize: 15, fontWeight: 600 }}>{d.value != null ? formatMoney(d.value, currency) : <span className="text-tertiary text-sm">No value</span>}</div>
                    {d.lead && <div className="text-xs text-secondary truncate">Lead · {d.lead.title}</div>}
                    <Select className="input input-sm" value={d.stage} aria-label="Stage" onChange={e => updateDeal.mutate({ id: d.id, stage: e.target.value })}>
                      {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                    </Select>
                  </div>
                ))}
                {!col.length && <div className="board-empty">No deals</div>}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

function LeadsTable({ currency, onEdit }: { currency: string; onEdit: (l: Lead | 'new') => void }) {
  const isManager = useHasRole('MANAGER')
  const [status, setStatus] = useState<'' | LeadStatus>('')
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'table' | 'board'>('table')
  const [page, setPage] = useState(1)
  const { data, isLoading } = useLeads({ status: status || undefined, page, limit: view === 'board' ? 100 : 25 })
  const updateLead = useUpdateLead()
  const deleteLead = useDeleteLead()
  const allLeads = data?.data ?? []
  const leads = search.trim()
    ? allLeads.filter(l => {
        const q = search.trim().toLowerCase()
        return l.title.toLowerCase().includes(q) || (l.contact?.name || '').toLowerCase().includes(q) || (l.contact?.phone || '').includes(q)
      })
    : allLeads
  const filters = [{ id: '' as const, label: 'All' }, ...LEAD_STATUSES.map(s => ({ id: s, label: cap(s) }))]
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <Tabs value={status} onChange={s => { setStatus(s); setPage(1) }} items={filters} ariaLabel="Lead status" />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input input-sm"
            style={{ width: 200 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search leads…"
            aria-label="Search leads"
          />
          <Tabs
            value={view}
            onChange={v => setView(v as 'table' | 'board')}
            items={[{ id: 'board', label: 'Board' }, { id: 'table', label: 'Table' }]}
            ariaLabel="Leads view"
          />
        </div>
      </div>
      {isLoading ? (
        <Loading />
      ) : !leads.length ? (
        <EmptyState icon={<Briefcase size={20} />} title={status ? `No ${cap(status).toLowerCase()} leads` : 'No leads yet'} description="Leads track potential customers. Link them to contacts to see them alongside their conversations." action={<Button variant="primary" onClick={() => onEdit('new')}><Plus size={15} /> New lead</Button>} />
      ) : view === 'board' ? (
        <div className="board">
          {(status ? [status] : LEAD_STATUSES).map(st => {
            const col = leads.filter(l => l.status === st)
            return (
              <section key={st} className="board-col" aria-label={`${cap(st)} leads`}>
                <div className="board-col-head">
                  <span className="board-col-title">
                    <span className="channel-dot" style={{ background: LEAD_COLORS[st] }} />
                    {cap(st)}
                    <span className="board-col-count">{col.length}</span>
                  </span>
                </div>
                {col.map(l => (
                  <div key={l.id} className="card deal-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'flex-start' }}>
                      <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35, minWidth: 0, wordBreak: 'break-word' }}>{l.title}</div>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26, marginTop: -3, marginRight: -4 }} aria-label={`Edit ${l.title}`} onClick={() => onEdit(l)}><Edit size={13} /></button>
                    </div>
                    <div className="tabular" style={{ fontSize: 15, fontWeight: 600 }}>{l.value != null ? formatMoney(l.value, currency) : <span className="text-tertiary text-sm">No value</span>}</div>
                    {l.contact && (
                      <div className="text-xs text-secondary truncate">
                        {l.contact.name || formatPhone(l.contact.phone)}
                        {l.contact.company ? ` · ${l.contact.company}` : ''}
                      </div>
                    )}
                    <Select className="input input-sm" value={l.status} aria-label="Lead status" onChange={e => updateLead.mutate({ id: l.id, status: e.target.value as LeadStatus })}>
                      {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                    </Select>
                    <Link
                      href={l.contact ? `/quotations?contactId=${l.contact.id}&leadId=${l.id}` : `/quotations?leadId=${l.id}&customerName=${encodeURIComponent(l.title)}`}
                      className="btn btn-secondary btn-sm"
                      style={{ justifyContent: 'center' }}
                    >
                      <FileText size={13} /> Make a Quotation
                    </Link>
                  </div>
                ))}
                {!col.length && <div className="board-empty">No leads</div>}
              </section>
            )
          })}
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Lead</th><th>Contact</th><th style={{ textAlign: 'right' }}>Value</th><th>Status</th><th className="hide-mobile">Created</th><th style={{ width: 84 }}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {leads.map(l => (
                  <tr key={l.id}>
                    <td style={{ fontWeight: 500 }}>{l.title}</td>
                    <td>
                      {l.contact ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Avatar name={l.contact.name || l.contact.phone} seed={l.contact.id} size={24} />
                          <span className="truncate" style={{ maxWidth: 180 }}>{l.contact.name || formatPhone(l.contact.phone)}</span>
                        </span>
                      ) : <span className="text-tertiary">—</span>}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{l.value != null ? formatMoney(l.value, currency) : <span className="text-tertiary">—</span>}</td>
                    <td>
                      <Select
                        className="input input-sm"
                        style={{ width: 136, color: LEAD_COLORS[l.status], fontWeight: 500 }}
                        value={l.status}
                        aria-label="Lead status"
                        onChange={e => updateLead.mutate({ id: l.id, status: e.target.value as LeadStatus })}
                      >
                        {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                      </Select>
                    </td>
                    <td className="hide-mobile text-secondary">{formatDate(l.createdAt)}</td>
                    <td>
                      <div className="table-actions">
                        <Link
                          href={l.contact ? `/quotations?contactId=${l.contact.id}&leadId=${l.id}` : `/quotations?leadId=${l.id}&customerName=${encodeURIComponent(l.title)}`}
                          className="btn btn-secondary btn-sm"
                          style={{ whiteSpace: 'nowrap' }}
                        >
                          <FileText size={13} /> Make a Quotation
                        </Link>
                        <button type="button" className="icon-btn" aria-label="Edit lead" title="Edit" onClick={() => onEdit(l)}><Edit size={14} /></button>
                        {isManager && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ color: 'var(--danger)' }}
                            aria-label="Delete lead"
                            title="Delete"
                            onClick={async () => (await confirmDialog({ title: 'Delete lead?', message: 'Linked deals and tasks are kept but unlinked.', confirmLabel: 'Delete', danger: true })) && deleteLead.mutate(l.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={data?.totalPages ?? 1} onChange={setPage} />
        </div>
      )}
    </>
  )
}

function dueState(t: Task) {
  if (t.isDone || !t.dueAt) return null
  const due = new Date(t.dueAt)
  const now = new Date()
  if (due < now) return 'overdue'
  if (due.toDateString() === now.toDateString()) return 'today'
  return null
}

const TASK_TYPES = [
  { id: 'CALL', label: 'Call' },
  { id: 'WHATSAPP', label: 'WhatsApp' },
  { id: 'MEETING', label: 'Meeting' },
  { id: 'EMAIL', label: 'Email' },
  { id: 'FOLLOW_UP', label: 'Follow-up' },
]

const TASK_PRIORITIES = [
  { id: 'HIGH', label: 'High', color: '#DC2626' },
  { id: 'MEDIUM', label: 'Medium', color: '#D97706' },
  { id: 'LOW', label: 'Low', color: '#64748B' },
]

function TasksList({ onEdit }: { onEdit: (t: Task | 'new') => void }) {
  const isManager = useHasRole('MANAGER')
  const [filter, setFilter] = useState<'open' | 'overdue' | 'mine' | 'done' | 'all'>('open')
  const [typeFilter, setTypeFilter] = useState('')
  const userId = useAuthStore(s => s.user?.id)
  const { data: members } = useMembers()
  const params: Record<string, string | number> = { limit: 100 }
  if (filter === 'open') params.status = 'open'
  else if (filter === 'overdue') params.status = 'overdue'
  else if (filter === 'done') params.status = 'done'
  else if (filter === 'mine') {
    params.status = 'open'
    params.assigneeId = 'me'
  }
  if (typeFilter) params.taskType = typeFilter
  const { data, isLoading } = useTasks(params)
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const tasks = data?.data ?? []
  const memberName = (id: string) => {
    const m = (members || []).find(x => x.userId === id)
    return m ? `${m.user.firstName} ${m.user.lastName}`.trim() : null
  }
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { id: 'open', label: 'Open' },
            { id: 'overdue', label: 'Overdue' },
            { id: 'mine', label: 'Assigned to me' },
            { id: 'done', label: 'Completed' },
            { id: 'all', label: 'All' },
          ]}
          ariaLabel="Task filter"
        />
        <Select
          className="input input-sm"
          style={{ width: 145 }}
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
          aria-label="Filter by task type"
        >
          <option value="">All types</option>
          {TASK_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
        </Select>
      </div>
      {isLoading ? (
        <Loading />
      ) : !tasks.length ? (
        <EmptyState icon={<ListTodo size={20} />} title="No tasks here" description="Create follow-up tasks linked to customers, leads, or quotations." action={<Button variant="primary" onClick={() => onEdit('new')}><Plus size={15} /> New task</Button>} />
      ) : (
        <div className="card">
          {tasks.map(t => {
            const state = dueState(t)
            const priMeta = TASK_PRIORITIES.find(p => p.id === (t.priority || 'MEDIUM')) || TASK_PRIORITIES[1]
            const typeMeta = TASK_TYPES.find(x => x.id === (t.taskType || 'CALL')) || TASK_TYPES[0]
            return (
              <div key={t.id} className="list-row" style={{ alignItems: 'flex-start' }}>
                <button
                  type="button"
                  aria-label={t.isDone ? 'Mark as not done' : 'Mark as done'}
                  aria-pressed={t.isDone}
                  onClick={() => updateTask.mutate({ id: t.id, isDone: !t.isDone })}
                  style={{ background: 'none', border: 'none', padding: 0, display: 'flex', marginTop: 1 }}
                >
                  {t.isDone ? <CheckCircle2 size={19} color="var(--primary)" /> : <Circle size={19} color="var(--border-strong)" />}
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 500, textDecoration: t.isDone ? 'line-through' : 'none', color: t.isDone ? 'var(--text-tertiary)' : 'var(--text-primary)' }}>
                      {t.title}
                    </span>
                    <Badge color="#2563EB">{typeMeta.label}</Badge>
                    <Badge color={priMeta.color}>{priMeta.label}</Badge>
                    {state === 'overdue' && !t.isDone && <Badge color="#DC2626">Overdue</Badge>}
                  </div>
                  {t.description && (
                    <div className="text-xs text-secondary" style={{ marginTop: 3 }}>{t.description}</div>
                  )}
                  <div className="text-xs" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 4, color: 'var(--text-secondary)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: state === 'overdue' ? 'var(--danger)' : state === 'today' ? 'var(--warning)' : undefined, fontWeight: state ? 500 : 400 }}>
                      <CalendarClock size={12} />
                      {t.dueAt ? `${state === 'overdue' ? 'Overdue · ' : state === 'today' ? 'Today · ' : ''}${new Date(t.dueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'No due date'}
                    </span>
                    {t.assigneeId && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <User size={12} /> {t.assignee?.name || memberName(t.assigneeId) || 'Former member'}{t.assigneeId === userId ? ' (you)' : ''}
                      </span>
                    )}
                    {t.contact && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        Customer: <strong>{t.contact.company || t.contact.name || t.contact.phone}</strong>
                      </span>
                    )}
                    {t.lead && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Briefcase size={12} /> {t.lead.title}</span>}
                    {t.quotation && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        Quote: <strong>{t.quotation.quoteNumber}</strong>
                      </span>
                    )}
                  </div>
                  {t.completionNotes && (
                    <div className="text-xs" style={{ marginTop: 4, color: 'var(--primary-text)' }}>
                      Outcome: {t.completionNotes}
                    </div>
                  )}
                </div>
                <div className="table-actions">
                  <button type="button" className="icon-btn" aria-label="Edit task" title="Edit" onClick={() => onEdit(t)}><Edit size={14} /></button>
                  {isManager && <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} aria-label="Delete task" title="Delete" onClick={() => deleteTask.mutate(t.id)}><Trash2 size={14} /></button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

// ── Modals ────────────────────────────────────

function DealModal({ deal, currency, onClose }: { deal: Deal | 'new'; currency: string; onClose: () => void }) {
  const isManager = useHasRole('MANAGER')
  const create = useCreateDeal()
  const update = useUpdateDeal()
  const del = useDeleteDeal()
  const { data: leads } = useLeads({ limit: 100 })
  const [form, setForm] = useState(() =>
    deal !== 'new'
      ? { title: deal.title, value: deal.value != null ? String(deal.value) : '', stage: deal.stage, lostReason: deal.lostReason || '', leadId: deal.leadId || '' }
      : { title: '', value: '', stage: 'new', lostReason: '', leadId: '' },
  )
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    const chosenLeadId = form.leadId || (!isManager && leads?.data?.[0]?.id ? leads.data[0].id : '')
    const payload = {
      title: form.title,
      value: form.value === '' ? null : Number(form.value),
      stage: form.stage,
      lostReason: form.stage === 'lost' ? form.lostReason || 'OTHER' : null,
      leadId: chosenLeadId || null,
    }
    const opts = { onSuccess: () => { toast.success(deal === 'new' ? 'Deal created' : 'Deal updated'); onClose() }, onError: (e: unknown) => setError(getErrorMessage(e)) }
    if (deal === 'new') create.mutate(payload, opts)
    else update.mutate({ id: deal.id, ...payload }, opts)
  }
  const effectiveLeadId = form.leadId || (!isManager && deal === 'new' ? (leads?.data?.[0]?.id || '') : '')
  return (
    <Modal
      open
      onClose={onClose}
      title={deal === 'new' ? 'New deal' : 'Edit deal'}
      footer={
        <>
          {deal !== 'new' && isManager && (
            <Button variant="ghost" style={{ marginRight: 'auto', color: 'var(--danger)' }} onClick={async () => (await confirmDialog({ title: 'Delete deal?', confirmLabel: 'Delete', danger: true })) && del.mutate(deal.id, { onSuccess: onClose })}>
              <Trash2 size={14} /> Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={!form.title.trim() || (!isManager && !effectiveLeadId)}>Save</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Title"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} autoFocus maxLength={200} placeholder="e.g. Annual plan for Acme" /></Field>
      <div className="form-row">
        <Field label={`Value (${currency})`}><input className="input tabular" type="number" min="0" step="0.01" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} /></Field>
        <Field label="Stage">
          <Select className="input" value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })}>
            {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </Select>
        </Field>
      </div>
      {form.stage === 'lost' && (
        <Field label="Why was this deal lost?" hint="Tracked in Reports → Why Deals Were Lost">
          <Select className="input" value={form.lostReason} onChange={e => setForm({ ...form, lostReason: e.target.value })}>
            <option value="">Select reason…</option>
            {LOST_REASONS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Lead" hint={isManager ? 'Optional' : 'Required — select one of your assigned leads'}>
        <Select className="input" value={effectiveLeadId} onChange={e => setForm({ ...form, leadId: e.target.value })}>
          {isManager ? <option value="">No lead</option> : !(leads?.data?.length) && <option value="">Create a lead first…</option>}
          {(leads?.data || []).map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
        </Select>
      </Field>
    </Modal>
  )
}

function ContactPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useContacts({ limit: 50 })
  const { data: selected } = useContact(value || null)
  const options = useMemo(() => {
    const list = data?.data || []
    return selected && !list.some(c => c.id === selected.id) ? [selected, ...list] : list
  }, [data, selected])
  return (
    <Select searchable className="input" value={value} onChange={e => onChange(e.target.value)} aria-label="Customer / Contact">
      <option value="">No contact</option>
      {options.map(c => (
        <option key={c.id} value={c.id}>
          {c.company ? `${c.company} — ` : ''}{c.name || formatPhone(c.phone)}{c.name && c.phone ? ` · ${formatPhone(c.phone)}` : ''}
        </option>
      ))}
    </Select>
  )
}

function LeadModal({ lead, prefillContactId, onClose }: { lead: Lead | 'new'; prefillContactId: string | null; onClose: () => void }) {
  const create = useCreateLead()
  const update = useUpdateLead()
  const [form, setForm] = useState<{ title: string; value: string; status: LeadStatus; notes: string; contactId: string }>(() =>
    lead !== 'new'
      ? { title: lead.title, value: lead.value != null ? String(lead.value) : '', status: lead.status, notes: lead.notes || '', contactId: lead.contactId || '' }
      : { title: '', value: '', status: 'NEW', notes: '', contactId: prefillContactId || '' },
  )
  const [error, setError] = useState<string | null>(null)
  const isNew = lead === 'new'
  const save = () => {
    const payload = { title: form.title, value: form.value === '' ? null : Number(form.value), status: form.status, notes: form.notes, contactId: form.contactId || null }
    const opts = { onSuccess: () => { toast.success(isNew ? 'Lead created' : 'Lead updated'); onClose() }, onError: (e: unknown) => setError(getErrorMessage(e)) }
    if (lead === 'new') create.mutate(payload, opts)
    else update.mutate({ id: lead.id, ...payload }, opts)
  }
  return (
    <Modal open onClose={onClose} title={isNew ? 'New lead' : 'Edit lead'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={!form.title.trim()}>Save</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Title"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} autoFocus maxLength={200} placeholder="e.g. Website redesign enquiry" /></Field>
      <Field label="Contact"><ContactPicker value={form.contactId} onChange={contactId => setForm({ ...form, contactId })} /></Field>
      <div className="form-row">
        <Field label="Estimated value"><input className="input tabular" type="number" min="0" step="0.01" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} /></Field>
        <Field label="Status">
          <Select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value as LeadStatus })}>
            {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Notes"><textarea className="input" rows={3} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
    </Modal>
  )
}

function TaskModal({ task, onClose }: { task: Task | 'new'; onClose: () => void }) {
  const isManager = useHasRole('MANAGER')
  const create = useCreateTask()
  const update = useUpdateTask()
  const { data: members } = useMembers()
  const { data: leadsRes } = useLeads({ limit: 50 })
  const { data: quotesRes } = useQuery({
    queryKey: ['quotations-for-tasks'],
    queryFn: () => api.get<Paginated<{ id: string; quoteNumber: string; customerCompany?: string | null }>>('/quotations', { params: { limit: 50 } }).then(r => r.data),
  })
  const userId = useAuthStore(s => s.user?.id)
  const [form, setForm] = useState(() =>
    task !== 'new'
      ? {
          title: task.title,
          taskType: task.taskType || 'CALL',
          priority: task.priority || 'MEDIUM',
          description: task.description || '',
          dueAt: toLocalInput(task.dueAt),
          reminderAt: toLocalInput(task.reminderAt || null),
          assigneeId: task.assigneeId || '',
          contactId: task.contactId || '',
          leadId: task.leadId || '',
          quotationId: task.quotationId || '',
          completionNotes: task.completionNotes || '',
        }
      : {
          title: '',
          taskType: 'CALL',
          priority: 'MEDIUM',
          description: '',
          dueAt: '',
          reminderAt: '',
          assigneeId: userId || '',
          contactId: '',
          leadId: '',
          quotationId: '',
          completionNotes: '',
        },
  )
  const [error, setError] = useState<string | null>(null)
  const isNew = task === 'new'
  const save = () => {
    const payload = {
      title: form.title,
      taskType: form.taskType,
      priority: form.priority,
      description: form.description.trim() || null,
      dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
      reminderAt: form.reminderAt ? new Date(form.reminderAt).toISOString() : null,
      assigneeId: isManager ? (form.assigneeId || null) : (userId || null),
      contactId: form.contactId || null,
      leadId: form.leadId || null,
      quotationId: form.quotationId || null,
      completionNotes: form.completionNotes.trim() || null,
    }
    const opts = { onSuccess: () => { toast.success(isNew ? 'Follow-up task created' : 'Task updated'); onClose() }, onError: (e: unknown) => setError(getErrorMessage(e)) }
    if (task === 'new') create.mutate(payload, opts)
    else update.mutate({ id: task.id, ...payload }, opts)
  }
  return (
    <Modal open onClose={onClose} title={isNew ? 'New follow-up task' : 'Edit follow-up task'} description="Link to a customer, lead, or quotation and set a due date & reminder." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={!form.title.trim()}>Save</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Task subject *"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} autoFocus maxLength={300} placeholder="Follow up on Edge Banding quotation" /></Field>
      <div className="form-row">
        <Field label="Task type">
          <Select className="input" value={form.taskType} onChange={e => setForm({ ...form, taskType: e.target.value })}>
            {TASK_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
        </Field>
        <Field label="Priority">
          <Select className="input" value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}>
            {TASK_PRIORITIES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Due date & time"><input className="input" type="datetime-local" value={form.dueAt} onChange={e => setForm({ ...form, dueAt: e.target.value })} /></Field>
        <Field label="Reminder"><input className="input" type="datetime-local" value={form.reminderAt} onChange={e => setForm({ ...form, reminderAt: e.target.value })} /></Field>
      </div>
      <Field label="Customer / Party"><ContactPicker value={form.contactId} onChange={contactId => setForm({ ...form, contactId })} /></Field>
      <div className="form-row">
        <Field label="Linked Lead">
          <Select className="input" value={form.leadId} onChange={e => setForm({ ...form, leadId: e.target.value })}>
            <option value="">None</option>
            {(leadsRes?.data || []).map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
          </Select>
        </Field>
        <Field label="Linked Quotation">
          <Select className="input" value={form.quotationId} onChange={e => setForm({ ...form, quotationId: e.target.value })}>
            <option value="">None</option>
            {(quotesRes?.data || []).map(q => <option key={q.id} value={q.id}>{q.quoteNumber}{q.customerCompany ? ` — ${q.customerCompany}` : ''}</option>)}
          </Select>
        </Field>
      </div>
      {isManager && (
        <Field label="Assigned to">
          <Select className="input" value={form.assigneeId} onChange={e => setForm({ ...form, assigneeId: e.target.value })}>
            <option value="">Unassigned</option>
            {(members || []).filter(m => m.status === 'ACTIVE').map(m => (
              <option key={m.userId} value={m.userId}>{m.user.firstName} {m.user.lastName}</option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Description"><textarea className="input" rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Agenda, machine model discussed, or call notes…" /></Field>
      {!isNew && (
        <Field label="Completion notes"><textarea className="input" rows={2} value={form.completionNotes} onChange={e => setForm({ ...form, completionNotes: e.target.value })} placeholder="Customer response / next action…" /></Field>
      )}
    </Modal>
  )
}

// ── Incoming Leads AI Triage Tab ────────────────────────────────────────

interface IncomingLeadRecord {
  id: string
  channel: string
  sourceLabel: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  company: string | null
  message: string
  status: 'ON_HOLD' | 'APPROVED' | 'REJECTED' | 'SPAM'
  aiConfidence: number
  aiVerdict: 'LEAD' | 'UNCERTAIN' | 'SPAM'
  aiReason: string | null
  leadId: string | null
  dealId: string | null
  createdAt: string
}

const CHANNEL_COLOR: Record<string, string> = {
  WHATSAPP: '#16A34A',
  EMAIL: '#D97706',
  META_ADS: '#2563EB',
  WEBSITE_CHAT: '#0891B2',
  WEBSITE_FORM: '#7C3AED',
  OTHER: '#64748B',
}

function IncomingLeadsTab({ openModal, onCloseModal }: { openModal: boolean; onCloseModal: () => void }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const [status, setStatus] = useState<'ALL' | 'ON_HOLD' | 'APPROVED' | 'REJECTED' | 'SPAM'>('ALL')
  const [search, setSearch] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['crm-incoming-leads', status, search],
    queryFn: () =>
      api
        .get<{
          data: IncomingLeadRecord[]
          counts: { all: number; onHold: number; approved: number; rejected: number; spam: number }
        }>('/crm/incoming-leads', {
          params: { status, ...(search.trim() ? { search: search.trim() } : {}) },
        })
        .then(r => r.data),
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['crm-incoming-leads'] })
    qc.invalidateQueries({ queryKey: ['crm-incoming-badge'] })
    qc.invalidateQueries({ queryKey: ['leads'] })
    qc.invalidateQueries({ queryKey: ['deals'] })
    qc.invalidateQueries({ queryKey: ['contacts'] })
  }

  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/crm/incoming-leads/${id}/approve`, { createDeal: true }).then(r => r.data),
    onSuccess: () => {
      toast.success('Approved — Contact, Lead & Deal created in CRM')
      invalidate()
    },
    onError: e => toast.error(e),
  })

  const reject = useMutation({
    mutationFn: ({ id, asSpam }: { id: string; asSpam: boolean }) => api.post(`/crm/incoming-leads/${id}/reject`, { asSpam }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.asSpam ? 'Marked as Spam' : 'Inquiry rejected')
      invalidate()
    },
    onError: e => toast.error(e),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/crm/incoming-leads/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Entry deleted')
      invalidate()
    },
    onError: e => toast.error(e),
  })

  const rows = data?.data || []
  const counts = data?.counts || { all: 0, onHold: 0, approved: 0, rejected: 0, spam: 0 }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="tabs">
          {(
            [
              ['ALL', `All (${counts.all})`],
              ['ON_HOLD', `On hold (${counts.onHold})`],
              ['APPROVED', `In CRM (${counts.approved})`],
              ['REJECTED', `Rejected (${counts.rejected})`],
              ['SPAM', `Spam (${counts.spam})`],
            ] as const
          ).map(([k, lbl]) => (
            <button key={k} type="button" className={`tab${status === k ? ' active' : ''}`} onClick={() => setStatus(k)}>
              {lbl}
            </button>
          ))}
        </div>
        <input
          className="input input-sm"
          style={{ width: 220 }}
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search sender, company, text…"
        />
      </div>

      {isLoading ? (
        <Loading />
      ) : !rows.length ? (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="Incoming lead triage queue is clear"
          description="AI automatically classifies WhatsApp, Email, Meta Ads, and Website inquiries — holding uncertain messages here for 1-click Approve or Reject."
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th className="hide-mobile">Received</th>
                  <th className="hide-mobile">Channel</th>
                  <th>Contact &amp; Message</th>
                  <th className="hide-mobile">Qualification</th>
                  <th>Status</th>
                  <th style={{ width: 110 }}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const stColor = r.status === 'APPROVED' ? '#16A34A' : r.status === 'ON_HOLD' ? '#D97706' : r.status === 'SPAM' ? '#DC2626' : '#64748B'
                  const aiColor = r.aiVerdict === 'LEAD' ? '#16A34A' : r.aiVerdict === 'SPAM' ? '#DC2626' : '#D97706'
                  return (
                    <tr key={r.id}>
                      <td className="hide-mobile text-xs text-secondary" style={{ whiteSpace: 'nowrap' }}>{formatDate(r.createdAt)}</td>
                      <td className="hide-mobile">
                        <Badge color={CHANNEL_COLOR[r.channel] || '#64748B'}>{r.channel.replace(/_/g, ' ')}</Badge>
                      </td>
                      <td style={{ maxWidth: 260 }}>
                        <div style={{ fontWeight: 500 }}>{r.contactName || r.company || r.contactPhone || r.contactEmail || 'Unknown sender'}</div>
                        <div className="text-xs text-secondary truncate">{[r.company, r.contactPhone, r.contactEmail].filter(Boolean).join(' · ')}</div>
                        <div className="text-xs" style={{ marginTop: 3, color: 'var(--text-primary)', opacity: 0.9 }}>{r.message.slice(0, 120)}{r.message.length > 120 ? '…' : ''}</div>
                      </td>
                      <td className="hide-mobile" style={{ maxWidth: 220 }}>
                        <Badge color={aiColor}>{r.aiConfidence}% {r.aiVerdict}</Badge>
                        {r.aiReason && <div className="text-xs text-secondary" style={{ marginTop: 3 }}>{r.aiReason}</div>}
                      </td>
                      <td>
                        <Badge color={stColor}>{r.status === 'APPROVED' ? 'In CRM' : r.status === 'ON_HOLD' ? 'On hold' : cap(r.status)}</Badge>
                      </td>
                      <td>
                        <div className="table-actions" style={{ gap: 4 }}>
                          {r.status !== 'APPROVED' && (
                            <Button size="sm" variant="primary" loading={approve.isPending && approve.variables === r.id} onClick={() => approve.mutate(r.id)}>
                              <Check size={12} /> Approve
                            </Button>
                          )}
                          {r.status === 'ON_HOLD' && (
                            <>
                              <button type="button" className="icon-btn" title="Reject" onClick={() => reject.mutate({ id: r.id, asSpam: false })}>
                                <X size={14} />
                              </button>
                              <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} title="Mark as Spam" onClick={() => reject.mutate({ id: r.id, asSpam: true })}>
                                <ShieldAlert size={14} />
                              </button>
                            </>
                          )}
                          {isManager && (
                            <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} title="Delete" onClick={() => remove.mutate(r.id)}>
                              <Trash2 size={13} />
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

      {openModal && <LogIncomingInquiryModal onClose={onCloseModal} onSuccess={invalidate} />}
    </div>
  )
}

function LogIncomingInquiryModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [channel, setChannel] = useState('WHATSAPP')
  const [contactName, setContactName] = useState('')
  const [company, setCompany] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [message, setMessage] = useState('')
  const [autoApprove, setAutoApprove] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = useMutation({
    mutationFn: () =>
      api.post('/crm/incoming-leads', { channel, contactName, company, contactPhone, contactEmail, message, autoApprove }).then(r => r.data),
    onSuccess: (res: IncomingLeadRecord) => {
      toast.success(`AI classified: ${res.aiVerdict} (${res.aiConfidence}% confidence)`)
      onSuccess()
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Log / Test Incoming Inquiry"
      description="AI analyzes the message to classify Lead vs Uncertain vs Spam before adding to your pipeline."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={submit.isPending} disabled={!message.trim()} onClick={() => submit.mutate()}>
            <Sparkles size={14} /> Classify &amp; Queue
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Channel">
          <Select className="input" value={channel} onChange={e => setChannel(e.target.value)}>
            <option value="WHATSAPP">WhatsApp</option>
            <option value="EMAIL">Email</option>
            <option value="META_ADS">Meta Lead Ads</option>
            <option value="WEBSITE_CHAT">Website Chat</option>
            <option value="WEBSITE_FORM">Website Form</option>
          </Select>
        </Field>
        <Field label="Sender Name"><input className="input" value={contactName} onChange={e => setContactName(e.target.value)} placeholder="Rashid Al Ameri" /></Field>
      </div>
      <div className="form-row">
        <Field label="Company"><input className="input" value={company} onChange={e => setCompany(e.target.value)} placeholder="Al Noor Contracting LLC" /></Field>
        <Field label="Phone"><input className="input" value={contactPhone} onChange={e => setContactPhone(e.target.value)} placeholder="+971 50 123 4567" /></Field>
      </div>
      <Field label="Email"><input className="input" type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} placeholder="rashid@company.ae" /></Field>
      <Field label="Inquiry Message *">
        <textarea className="input" rows={3} value={message} onChange={e => setMessage(e.target.value)} placeholder="Hi, we need a quotation for 2 CNC hydraulic press machines delivered to Sharjah..." />
      </Field>
      <label className="check">
        <input type="checkbox" checked={autoApprove} onChange={e => setAutoApprove(e.target.checked)} />
        <span className="text-xs">Auto-approve &amp; create CRM Deal if AI confidence &ge; 75%</span>
      </label>
    </Modal>
  )
}

// ── Monthly Sales Targets Tab ───────────────────────────────────────────

interface SalesTargetRow {
  userId: string
  name: string
  email: string
  role: string
  month: string
  currency: string
  targetAmount: number
  targetDeals: number
  wonAmount: number
  wonDeals: number
  progressPercent: number
}

function SalesTargetsTab({ currency }: { currency: string }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [editing, setEditing] = useState<SalesTargetRow | null>(null)
  const [amountInput, setAmountInput] = useState('')
  const [dealsInput, setDealsInput] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['crm-sales-targets', month],
    queryFn: () =>
      api
        .get<{
          month: string
          currency: string
          summary: { totalTarget: number; totalWon: number; overallProgress: number }
          data: SalesTargetRow[]
        }>('/crm/sales-targets', { params: { month } })
        .then(r => r.data),
  })

  const saveTarget = useMutation({
    mutationFn: () =>
      api
        .post('/crm/sales-targets', {
          userId: editing?.userId,
          month,
          targetAmount: Number(amountInput) || 0,
          targetDeals: Number(dealsInput) || 0,
        })
        .then(r => r.data),
    onSuccess: () => {
      toast.success('Sales target updated')
      qc.invalidateQueries({ queryKey: ['crm-sales-targets'] })
      setEditing(null)
    },
    onError: e => toast.error(e),
  })

  const rows = data?.data || []
  const sum = data?.summary || { totalTarget: 0, totalWon: 0, overallProgress: 0 }
  const cur = data?.currency || currency

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, flex: '1 1 260px', minWidth: 0 }}>
          <div className="card" style={{ padding: 14 }}>
            <div className="text-xs text-secondary">Team Monthly Target</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }} className="tabular">{formatMoney(sum.totalTarget, cur)}</div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="text-xs text-secondary">Won This Month</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: '#16A34A' }} className="tabular">{formatMoney(sum.totalWon, cur)}</div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="text-xs text-secondary">Attainment</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: sum.overallProgress >= 100 ? '#16A34A' : '#2563EB' }} className="tabular">{sum.overallProgress}%</div>
          </div>
        </div>
        <input className="input input-sm" type="month" style={{ width: 160 }} value={month} onChange={e => setMonth(e.target.value)} aria-label="Target month" />
      </div>

      {isLoading ? (
        <Loading />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Sales Member</th>
                  <th className="hide-mobile">Target Revenue</th>
                  <th>Won / Target</th>
                  <th className="hide-mobile">Deals (Won / Target)</th>
                  <th style={{ minWidth: 96 }}>Progress</th>
                  {isManager && <th style={{ width: 64 }}><span className="sr-only">Edit</span></th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.userId}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{r.name}</div>
                      <div className="text-xs text-secondary">{cap(r.role)}</div>
                    </td>
                    <td className="hide-mobile tabular">{r.targetAmount > 0 ? formatMoney(r.targetAmount, cur) : <span className="text-tertiary">Not set</span>}</td>
                    <td className="tabular">
                      <div style={{ fontWeight: 600, color: r.wonAmount > 0 ? '#16A34A' : undefined }}>{formatMoney(r.wonAmount, cur)}</div>
                      {r.targetAmount > 0 && <div className="text-xs text-secondary show-mobile">Goal: {formatMoney(r.targetAmount, cur)}</div>}
                    </td>
                    <td className="hide-mobile tabular">{r.wonDeals} / {r.targetDeals || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="progress" style={{ flex: 1 }}>
                          <span style={{ width: `${Math.min(100, r.progressPercent)}%`, background: r.progressPercent >= 100 ? '#16A34A' : undefined }} />
                        </div>
                        <span className="text-xs tabular" style={{ minWidth: 34, fontWeight: 600 }}>{r.progressPercent}%</span>
                      </div>
                    </td>
                    {isManager && (
                      <td>
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditing(r)
                            setAmountInput(String(r.targetAmount || ''))
                            setDealsInput(String(r.targetDeals || ''))
                          }}
                        >
                          <Edit size={12} /> Set
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <Modal
          open
          onClose={() => setEditing(null)}
          title={`Set Target — ${editing.name} (${month})`}
          footer={
            <>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="primary" loading={saveTarget.isPending} onClick={() => saveTarget.mutate()}>Save Target</Button>
            </>
          }
        >
          <div className="form-row">
            <Field label={`Monthly Revenue Target (${cur})`}>
              <input className="input tabular" type="number" min={0} step={500} value={amountInput} onChange={e => setAmountInput(e.target.value)} placeholder="150000" />
            </Field>
            <Field label="Target Closed Deals">
              <input className="input tabular" type="number" min={0} step={1} value={dealsInput} onChange={e => setDealsInput(e.target.value)} placeholder="8" />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
