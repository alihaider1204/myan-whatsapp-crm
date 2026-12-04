'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Plus, Trash2, Edit, CheckCircle2, Circle, Briefcase, ListTodo, Target, CalendarClock, User, FileText } from 'lucide-react'
import {
  useDeals, useCreateDeal, useUpdateDeal, useDeleteDeal, useLeads, useCreateLead, useUpdateLead, useDeleteLead,
  useTasks, useCreateTask, useUpdateTask, useDeleteTask,
} from '@/hooks/useCrm'
import { useOrg, useMembers } from '@/hooks/useOrg'
import { useContacts, useContact } from '@/hooks/useContacts'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Avatar, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, Pagination, Tabs, confirmDialog, formatDate, formatMoney, formatPhone,
} from '@/components/ui'
import { getErrorMessage } from '@/lib/api'
import type { Deal, Lead, LeadStatus, Task } from '@/types/api'

const DEAL_STAGES = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
const LEAD_STATUSES: LeadStatus[] = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST']
const TABS = ['deals', 'leads', 'tasks'] as const
type CrmTab = (typeof TABS)[number]
const isTab = (v: string | null): v is CrmTab => TABS.includes(v as CrmTab)
const STAGE_COLORS: Record<string, string> = { new: '#64748B', qualified: '#2563EB', proposal: '#7C3AED', negotiation: '#D97706', won: '#16A34A', lost: '#DC2626' }
const LEAD_COLORS: Record<string, string> = { NEW: '#64748B', QUALIFIED: '#2563EB', NURTURING: '#D97706', WON: '#16A34A', LOST: '#DC2626' }
const TAB_META: Record<CrmTab, { label: string; icon: typeof Target }> = {
  deals: { label: 'Deals', icon: Target },
  leads: { label: 'Leads', icon: Briefcase },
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
  const [tab, setTab] = useState<CrmTab>(isTab(tabParam) ? tabParam : 'deals')
  const prefillContact = params.get('contact')
  const [dealModal, setDealModal] = useState<Deal | 'new' | null>(null)
  const [leadModal, setLeadModal] = useState<Lead | 'new' | null>(prefillContact ? 'new' : null)
  const [taskModal, setTaskModal] = useState<Task | 'new' | null>(null)
  const { data: org } = useOrg()
  const currency = org?.currency || 'USD'

  return (
    <div className="page" style={{ maxWidth: tab === 'deals' ? 1480 : undefined }}>
      <PageHeader
        title="CRM"
        subtitle="Track leads, deals and follow-up tasks"
        actions={
          <Button variant="primary" onClick={() => (tab === 'deals' ? setDealModal('new') : tab === 'leads' ? setLeadModal('new') : setTaskModal('new'))}>
            <Plus size={15} /> New {tab.slice(0, -1)}
          </Button>
        }
      />
      <div role="tablist" className="tabs-line" style={{ marginBottom: 20 }}>
        {TABS.map(t => {
          const Icon = TAB_META[t].icon
          return (
            <button key={t} type="button" role="tab" className="tab-line" aria-selected={tab === t} onClick={() => setTab(t)}>
              <Icon size={14} /> {TAB_META[t].label}
            </button>
          )
        })}
      </div>
      {tab === 'deals' && <DealsBoard currency={currency} onEdit={setDealModal} />}
      {tab === 'leads' && <LeadsTable currency={currency} onEdit={setLeadModal} />}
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
                      <select
                        className="input input-sm"
                        style={{ width: 140, color: STAGE_COLORS[d.stage] || undefined, fontWeight: 500 }}
                        value={d.stage}
                        aria-label="Stage"
                        onChange={e => updateDeal.mutate({ id: d.id, stage: e.target.value })}
                      >
                        {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                      </select>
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
                style={isDropTarget ? { borderColor: 'var(--primary)', boxShadow: '0 0 0 2px var(--ring)' } : undefined}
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
                    <select className="input input-sm" value={d.stage} aria-label="Stage" onChange={e => updateDeal.mutate({ id: d.id, stage: e.target.value })}>
                      {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                    </select>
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
                    <select className="input input-sm" value={l.status} aria-label="Lead status" onChange={e => updateLead.mutate({ id: l.id, status: e.target.value as LeadStatus })}>
                      {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                    </select>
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
                      <select
                        className="input input-sm"
                        style={{ width: 136, color: LEAD_COLORS[l.status], fontWeight: 500 }}
                        value={l.status}
                        aria-label="Lead status"
                        onChange={e => updateLead.mutate({ id: l.id, status: e.target.value as LeadStatus })}
                      >
                        {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                      </select>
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

function TasksList({ onEdit }: { onEdit: (t: Task | 'new') => void }) {
  const isManager = useHasRole('MANAGER')
  const [filter, setFilter] = useState<'open' | 'mine' | 'done' | 'all'>('open')
  const userId = useAuthStore(s => s.user?.id)
  const { data: members } = useMembers()
  const params = filter === 'open' ? { status: 'open' } : filter === 'done' ? { status: 'done' } : filter === 'mine' ? { status: 'open', assigneeId: 'me' } : {}
  const { data, isLoading } = useTasks({ ...params, limit: 100 })
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const tasks = data?.data ?? []
  const memberName = (id: string) => {
    const m = (members || []).find(x => x.userId === id)
    return m ? `${m.user.firstName} ${m.user.lastName}`.trim() : null
  }
  return (
    <>
      <Tabs
        value={filter}
        onChange={setFilter}
        items={[{ id: 'open', label: 'Open' }, { id: 'mine', label: 'Assigned to me' }, { id: 'done', label: 'Done' }, { id: 'all', label: 'All' }]}
        ariaLabel="Task filter"
        style={{ marginBottom: 14 }}
      />
      {isLoading ? (
        <Loading />
      ) : !tasks.length ? (
        <EmptyState icon={<ListTodo size={20} />} title="No tasks here" description="Create follow-up tasks. The assignee gets a reminder when a task is due." action={<Button variant="primary" onClick={() => onEdit('new')}><Plus size={15} /> New task</Button>} />
      ) : (
        <div className="card">
          {tasks.map(t => {
            const state = dueState(t)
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
                  <div style={{ fontSize: 13.5, fontWeight: 500, textDecoration: t.isDone ? 'line-through' : 'none', color: t.isDone ? 'var(--text-tertiary)' : 'var(--text-primary)' }}>{t.title}</div>
                  <div className="text-xs" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 3, color: 'var(--text-secondary)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: state === 'overdue' ? 'var(--danger)' : state === 'today' ? 'var(--warning)' : undefined, fontWeight: state ? 500 : 400 }}>
                      <CalendarClock size={12} />
                      {t.dueAt ? `${state === 'overdue' ? 'Overdue · ' : state === 'today' ? 'Today · ' : ''}${new Date(t.dueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'No due date'}
                    </span>
                    {t.assigneeId && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <User size={12} /> {memberName(t.assigneeId) || 'Former member'}{t.assigneeId === userId ? ' (you)' : ''}
                      </span>
                    )}
                    {t.lead && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Briefcase size={12} /> {t.lead.title}</span>}
                  </div>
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
    deal !== 'new' ? { title: deal.title, value: deal.value != null ? String(deal.value) : '', stage: deal.stage, leadId: deal.leadId || '' } : { title: '', value: '', stage: 'new', leadId: '' },
  )
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    const chosenLeadId = form.leadId || (!isManager && leads?.data?.[0]?.id ? leads.data[0].id : '')
    const payload = { title: form.title, value: form.value === '' ? null : Number(form.value), stage: form.stage, leadId: chosenLeadId || null }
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
          <select className="input" value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })}>
            {DEAL_STAGES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Lead" hint={isManager ? 'Optional' : 'Required — select one of your assigned leads'}>
        <select className="input" value={effectiveLeadId} onChange={e => setForm({ ...form, leadId: e.target.value })}>
          {isManager ? <option value="">No lead</option> : !(leads?.data?.length) && <option value="">Create a lead first…</option>}
          {(leads?.data || []).map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select>
      </Field>
    </Modal>
  )
}

function ContactPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const { data } = useContacts({ search: search || undefined, limit: 10 })
  const { data: selected } = useContact(value || null)
  const options = useMemo(() => {
    const list = data?.data || []
    return selected && !list.some(c => c.id === selected.id) ? [selected, ...list] : list
  }, [data, selected])
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 3fr)', gap: 8 }}>
      <input className="input" placeholder="Search contacts…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search contacts" />
      <select className="input" value={value} onChange={e => onChange(e.target.value)} aria-label="Contact">
        <option value="">No contact</option>
        {options.map(c => <option key={c.id} value={c.id}>{c.name || formatPhone(c.phone)}{c.name && c.phone ? ` · ${formatPhone(c.phone)}` : ''}</option>)}
      </select>
    </div>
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
          <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value as LeadStatus })}>
            {LEAD_STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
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
  const userId = useAuthStore(s => s.user?.id)
  const [form, setForm] = useState(() =>
    task !== 'new' ? { title: task.title, dueAt: toLocalInput(task.dueAt), assigneeId: task.assigneeId || '' } : { title: '', dueAt: '', assigneeId: userId || '' },
  )
  const [error, setError] = useState<string | null>(null)
  const isNew = task === 'new'
  const save = () => {
    const payload = { title: form.title, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null, assigneeId: isManager ? (form.assigneeId || null) : (userId || null) }
    const opts = { onSuccess: () => { toast.success(isNew ? 'Task created' : 'Task updated'); onClose() }, onError: (e: unknown) => setError(getErrorMessage(e)) }
    if (task === 'new') create.mutate(payload, opts)
    else update.mutate({ id: task.id, ...payload }, opts)
  }
  return (
    <Modal open onClose={onClose} title={isNew ? 'New task' : 'Edit task'} description={isNew ? 'The assignee gets a reminder when the task is due.' : undefined} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={!form.title.trim()}>Save</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Task"><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} autoFocus maxLength={300} placeholder="Call back about the quote" /></Field>
      <div className="form-row">
        <Field label="Due"><input className="input" type="datetime-local" value={form.dueAt} onChange={e => setForm({ ...form, dueAt: e.target.value })} /></Field>
        {isManager && (
          <Field label="Assignee">
            <select className="input" value={form.assigneeId} onChange={e => setForm({ ...form, assigneeId: e.target.value })}>
              <option value="">Unassigned</option>
              {(members || []).filter(m => m.status === 'ACTIVE').map(m => (
                <option key={m.userId} value={m.userId}>{m.user.firstName} {m.user.lastName}</option>
              ))}
            </select>
          </Field>
        )}
      </div>
    </Modal>
  )
}
