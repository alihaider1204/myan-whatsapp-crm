'use client'

import { useState } from 'react'
import { Plus, Bot, Trash2, Save, Square, ArrowLeft, ArrowUp, ArrowDown, Send, RotateCcw, MessageSquare, ListChecks, GitBranch, UserRound, X } from 'lucide-react'
import {
  useChatbotFlows, useChatbotFlow, useCreateFlow, useUpdateFlow, useUnpublishFlow, useDeleteFlow, useTestFlow, useBusinessTemplates, useCreateTemplateFlow,
} from '@/hooks/useChatbot'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { getErrorMessage } from '@/lib/api'
import WorkflowVersions, { type VersionChoice } from '@/components/WorkflowVersions'
import FlowCanvas from '@/components/FlowCanvas'
import SubflowFields from '@/components/SubflowFields'
import { normalizeFlowGraph, removeFlowNode } from '@/lib/flow-graph'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatDate, Select } from '@/components/ui'
import type { BotState, ChatbotFlow, FlowNode, FlowTriggerType as TriggerType, MenuOption } from '@/types/api'

/** A `next` pointing at no step ends the flow (the engine finds no node and stops). */
const END = '__end'
const STEP_INFO: Record<string, { label: string; icon: typeof Bot; color: string; help: string }> = {
  text: { label: 'Message', icon: MessageSquare, color: '#059669', help: 'Sends a message, then continues.' },
  menu: { label: 'Menu', icon: ListChecks, color: '#4F46E5', help: 'Sends numbered options and waits for the customer to pick one.' },
  question: { label: 'Question', icon: MessageSquare, color: '#0284C7', help: 'Collects a validated answer and saves it to a variable or contact field.' },
  condition: { label: 'Condition', icon: GitBranch, color: '#D97706', help: 'Branches on whether the latest customer message contains a keyword.' },
  handover: { label: 'Hand over to agent', icon: UserRound, color: '#DC2626', help: 'Sends a message and stops the bot so a person can take over.' },
  subflow: { label: 'Reusable flow', icon: GitBranch, color: '#7C3AED', help: 'Calls an exact published version and returns to the next step.' },
}
const TRIGGER_LABEL: Record<TriggerType, string> = { keyword: 'Message contains keyword', exact: 'Message is exactly', all: 'Welcome (first message of a conversation)', manual: 'Reusable only (called by another flow)' }

const newId = (type: string) => `${type}_${Math.random().toString(36).slice(2, 8)}`

export default function ChatbotBuilder() {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  return selectedId ? <FlowEditorLoader id={selectedId} onBack={() => setSelectedId(null)} /> : <FlowList onOpen={setSelectedId} />
}

// ── Flow list ───────────────────────────────────

const AI_AGENT_TEMPLATES: Array<{
  id: string
  title: string
  badge: string
  color: string
  description: string
  triggerType: TriggerType
  nodes: FlowNode[]
}> = [
  {
    id: 'receptionist',
    title: 'Receptionist',
    badge: 'Lead Routing',
    color: '#2563EB',
    description: 'Greets every new contact, asks whether they are buying, browsing, or an existing customer, and routes them to your team.',
    triggerType: 'all',
    nodes: [
      { id: 'start', type: 'start', next: 'greet' },
      {
        id: 'greet',
        type: 'menu',
        data: {
          text: 'Welcome! How can we help you today?',
          options: [
            { label: 'Request a Quotation', keywords: '1, quote, price', next: 'handover_sales' },
            { label: 'Equipment Catalog & Specs', keywords: '2, catalog, specs', next: 'handover_sales' },
            { label: 'Existing Order / Support', keywords: '3, support, help', next: 'handover_support' },
          ],
        },
      },
      { id: 'handover_sales', type: 'handover', data: { text: 'Connecting you with our sales specialist right away.' } },
      { id: 'handover_support', type: 'handover', data: { text: 'Connecting you with our support team now.' } },
    ],
  },
  {
    id: 'sales-agent',
    title: 'Sales Agent',
    badge: 'Sales & Quotes',
    color: '#16A34A',
    description: 'Greets buyers, collects their company name & equipment requirement, and hands over to a salesman ready to issue a quotation.',
    triggerType: 'all',
    nodes: [
      { id: 'start', type: 'start', next: 'welcome' },
      { id: 'welcome', type: 'text', next: 'handover_quote', data: { text: 'Hi! Thanks for reaching out to our sales team. Please share your company name and the equipment you are looking for.' } },
      { id: 'handover_quote', type: 'handover', data: { text: 'Thank you! Our sales executive is preparing your quotation now.' } },
    ],
  },
  {
    id: 'support-agent',
    title: 'Support Agent',
    badge: '24/7 Support',
    color: '#7C3AED',
    description: 'Answers common service questions, collects issue details outside business hours, and escalates to a human agent when needed.',
    triggerType: 'all',
    nodes: [
      { id: 'start', type: 'start', next: 'ask_issue' },
      { id: 'ask_issue', type: 'text', next: 'handover_team', data: { text: 'Hello! Please describe your service or maintenance request along with your machine model.' } },
      { id: 'handover_team', type: 'handover', data: { text: 'Got it — a support engineer has been notified and will follow up shortly.' } },
    ],
  },
]

function FlowList({ onOpen }: { onOpen: (id: string) => void }) {
  const canManage = useHasRole('MANAGER')
  const createFlow = useCreateFlow()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const { data, isLoading, error } = useChatbotFlows(page, search)
  const [createOpen, setCreateOpen] = useState(false)
  const [creatingTpl, setCreatingTpl] = useState<string | null>(null)
  const flows = data?.data ?? []

  const applyQuickTemplate = (tpl: (typeof AI_AGENT_TEMPLATES)[number]) => {
    setCreatingTpl(tpl.id)
    createFlow.mutate(
      { name: tpl.title, triggerType: tpl.triggerType, triggerValue: null, nodes: tpl.nodes },
      {
        onSuccess: f => {
          toast.success(`${tpl.title} template created`)
          setCreatingTpl(null)
          onOpen(f.id)
        },
        onError: e => {
          toast.error(e)
          setCreatingTpl(null)
        },
      },
    )
  }

  return (
    <div className="page">
      <PageHeader
        title="Chatbot & AI Agent Builder"
        subtitle="Launch a ready-made AI agent template or build custom automated flows with human handover."
        actions={canManage && <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> New flow</Button>}
      />
      {canManage && (
        <div style={{ marginBottom: 22 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Quick-Start AI Agent Templates</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
            {AI_AGENT_TEMPLATES.map(tpl => (
              <div key={tpl.id} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, justifyContent: 'space-between' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{tpl.title}</span>
                    <Badge color={tpl.color}>{tpl.badge}</Badge>
                  </div>
                  <p className="text-xs text-secondary" style={{ margin: 0, lineHeight: 1.5 }}>{tpl.description}</p>
                </div>
                <Button size="sm" variant="secondary" loading={creatingTpl === tpl.id} onClick={() => applyQuickTemplate(tpl)}>
                  Use template
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
      <Field label="Find a flow"><input className="input" type="search" value={search} maxLength={120} onChange={e => { setSearch(e.target.value); setPage(1) }} /></Field>
      <ErrorText>{error ? getErrorMessage(error) : null}</ErrorText>
      {isLoading ? (
        <Loading />
      ) : !flows.length ? (
        <EmptyState
          icon={<Bot size={20} />}
          title={search ? 'No flows match this search' : 'No chatbot flows yet'}
          description="Start with a welcome flow that greets new customers with a menu, such as 1. Prices 2. Opening hours 3. Talk to a person."
          action={canManage && <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> Create a flow</Button>}
        />
      ) : (
        <div className="grid-cards">
          {flows.map(f => (
            <button key={f.id} type="button" className="card card-interactive" onClick={() => onOpen(f.id)} style={{ padding: 18, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="stat-icon" style={{ width: 32, height: 32 }}><Bot size={16} /></span>
                <span className="truncate" style={{ fontWeight: 600, flex: 1 }}>{f.name}</span>
                <Badge color={f.isPublished ? '#16A34A' : '#94A3B8'} dot>{f.isPublished ? 'Live' : 'Draft'}</Badge>
              </div>
              <div className="text-sm text-secondary">
                {f.triggerType === 'manual' ? 'Reusable flow · starts only when called' : f.triggerType === 'all' ? 'Welcome flow · first message of a conversation' : `${f.triggerType === 'exact' ? 'Message is exactly' : 'Message contains'}: ${f.triggerValue || '—'}`}
              </div>
              <div className="text-xs text-tertiary" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>{(() => { const n = (f.nodes || []).filter(x => x.type !== 'start').length; return `${n} step${n === 1 ? '' : 's'}` })()} · Updated {formatDate(f.updatedAt)}</div>
            </button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 16 }}><Button size="sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</Button><span className="text-xs">Page {page} of {Math.max(1, data?.totalPages || 1)}</span><Button size="sm" disabled={!data || page >= data.totalPages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {createOpen && <CreateFlowModal onClose={() => setCreateOpen(false)} onCreated={onOpen} />}
    </div>
  )
}

function CreateFlowModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const create = useCreateFlow()
  const templates = useBusinessTemplates()
  const createTemplate = useCreateTemplateFlow()
  const [templateId, setTemplateId] = useState('')
  const [name, setName] = useState('')
  const [triggerType, setTriggerType] = useState<TriggerType>('all')
  const [triggerValue, setTriggerValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    setError(null)
    if (templateId) return createTemplate.mutate(templateId, { onSuccess: f => { onClose(); onCreated(f.id) }, onError: e => setError(getErrorMessage(e)) })
    if (!name.trim()) return setError('Give the flow a name')
    if (!['all', 'manual'].includes(triggerType) && !triggerValue.trim()) return setError('Enter at least one keyword')
    const nodes: FlowNode[] = [
      { id: 'start', type: 'start', data: { next: 'welcome' } },
      { id: 'welcome', type: 'text', data: { text: 'Hello! How can we help you?', next: END } },
    ]
    create.mutate(
      { name: name.trim(), triggerType, triggerValue: ['all', 'manual'].includes(triggerType) ? null : triggerValue.trim(), nodes, edges: [] },
      { onSuccess: f => { onClose(); if (f?.id) onCreated(f.id) }, onError: e => setError(getErrorMessage(e)) },
    )
  }

  return (
    <Modal open onClose={onClose} title="New chatbot flow" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending || createTemplate.isPending} onClick={submit}>Create draft</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Starting point"><Select className="input" value={templateId} onChange={e => setTemplateId(e.target.value)}><option value="">Blank flow</option>{templates.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      {templates.error && <ErrorText>{getErrorMessage(templates.error)}</ErrorText>}
      {templateId ? <div className="callout"><strong>{templates.data?.find(t => t.id === templateId)?.description}</strong><p>{templates.data?.find(t => t.id === templateId)?.notes}</p><span className="hint">Creates an editable draft. Review it, test its paths and publish when ready.</span></div> : <>
      <Field label="Name"><input className="input" autoFocus value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="Welcome menu" /></Field>
      <TriggerFields type={triggerType} value={triggerValue} onType={setTriggerType} onValue={setTriggerValue} />
      </>}
    </Modal>
  )
}

function TriggerFields({ type, value, onType, onValue, disabled }: { type: TriggerType; value: string; onType: (t: TriggerType) => void; onValue: (v: string) => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      <Field label="Starts when">
        <Select className="input" value={type} disabled={disabled} onChange={e => onType(e.target.value as TriggerType)}>
          {(Object.keys(TRIGGER_LABEL) as TriggerType[]).map(t => <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>)}
        </Select>
      </Field>
      {!['all', 'manual'].includes(type) && (
        <Field label="Keywords" hint="Separate several with commas. Matches whole words, ignoring case.">
          <input className="input" value={value} disabled={disabled} maxLength={1000} onChange={e => onValue(e.target.value)} placeholder="price, cost" />
        </Field>
      )}
    </div>
  )
}

// ── Flow editor ─────────────────────────────────

function FlowEditorLoader({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: flow, isLoading, error } = useChatbotFlow(id)
  if (isLoading) return <div className="page"><Loading /></div>
  if (error || !flow) return <div className="page"><ErrorText>{getErrorMessage(error, 'Flow not found')}</ErrorText><Button onClick={onBack}><ArrowLeft size={15} /> Back</Button></div>
  return <FlowEditor key={flow.id} flow={flow} onBack={onBack} />
}

function FlowEditor({ flow: latestFlow, onBack }: { flow: ChatbotFlow; onBack: () => void }) {
  const [flow, setFlow] = useState(latestFlow)
  const published = latestFlow.draftRevision >= flow.draftRevision ? latestFlow : flow
  const canManage = useHasRole('MANAGER')
  const update = useUpdateFlow()
  const unpublish = useUnpublishFlow()
  const remove = useDeleteFlow()

  const [name, setName] = useState<string>(flow.name || '')
  const [triggerType, setTriggerType] = useState<TriggerType>(flow.triggerType || 'keyword')
  const [triggerValue, setTriggerValue] = useState<string>(flow.triggerValue || '')
  const [priority, setPriority] = useState(flow.priority ?? 100)
  const [testVersion, setTestVersion] = useState<VersionChoice | null>(null)
  const [nodes, setNodes] = useState<FlowNode[]>(() => {
    const n: FlowNode[] = Array.isArray(flow.nodes) && flow.nodes.length ? flow.nodes : [{ id: 'start', type: 'start' }]
    return normalizeFlowGraph(n.some(x => x.type === 'start') ? n : [{ id: 'start', type: 'start' }, ...n], flow.edges || [])
  })
  const [selectedNode, setSelectedNode] = useState(flow.nodes.find(n => n.type !== 'start')?.id || 'start')
  const [editorMode, setEditorMode] = useState<'canvas' | 'list'>('canvas')
  const [undo, setUndo] = useState<FlowNode[][]>([])
  const [redo, setRedo] = useState<FlowNode[][]>([])
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const steps = nodes.filter(n => n.type !== 'start')
  const change = (next: FlowNode[]) => { setUndo(history => [...history, nodes].slice(-50)); setRedo([]); setNodes(next); setDirty(true) }
  const patchNode = (id: string, data: FlowNode['data']) => change(nodes.map(n => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)))
  const move = (id: string, dir: -1 | 1) => {
    const i = nodes.findIndex(n => n.id === id)
    const j = i + dir
    if (j < 1 || j >= nodes.length) return
    const next = [...nodes]
    ;[next[i], next[j]] = [next[j], next[i]]
    change(next)
  }
  const addStep = (type: FlowNode['type']) => {
    const data: FlowNode['data'] =
      type === 'text' ? { text: '' } :
      type === 'menu' ? { text: '', options: [{ label: '' }, { label: '' }] } :
      type === 'question' ? { text: '', answerType: 'text', variableName: '', maxAttempts: 3, timeoutMinutes: 30 } :
      type === 'handover' ? { text: 'Thanks! A member of our team will reply shortly.' } :
      type === 'subflow' ? { variablePrefix: `part${nodes.filter(n => n.type === 'subflow').length + 1}`, next: END } :
      { keyword: '' }
    const id = newId(type)
    change([...nodes, ...normalizeFlowGraph([{ id, type, data }], [])]); setSelectedNode(id)
  }
  const removeStep = (id: string) => {
    change(removeFlowNode(nodes, id)); if (selectedNode === id) setSelectedNode('start')
  }

  const validate = (): string | null => {
    if (!name.trim()) return 'Give the flow a name'
    return null
  }

  const save = async (): Promise<boolean> => {
    setError(null)
    const problem = validate()
    if (problem) { setError(problem); return false }
    const cleanNodes = nodes.map(n => (n.type === 'menu' ? { ...n, data: { ...n.data, options: (n.data?.options || []).map(o => ({ ...o, label: o.label.trim() })) } } : n))
    try {
      const saved = await update.mutateAsync({ id: flow.id, expectedRevision: flow.draftRevision, name: name.trim(), priority, triggerType, triggerValue: ['all', 'manual'].includes(triggerType) ? null : triggerValue.trim(), nodes: cleanNodes, edges: [] })
      setFlow(saved)
      setName(saved.name); setNodes(normalizeFlowGraph(saved.nodes, saved.edges || []))
      setDirty(false)
      return true
    } catch (e) {
      setError(getErrorMessage(e))
      return false
    }
  }

  const targets = [...steps.map((s, i) => ({ id: s.id, label: `Step ${i + 1}: ${STEP_INFO[s.type]?.label}${s.data?.text ? ` – ${s.data.text.slice(0, 30)}` : ''}` })), ...nodes.filter(n => n.type === 'start').map(n => ({ id: n.id, label: 'Start' }))]

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 24 }}>
        <button type="button" className="icon-btn icon-btn-bordered" aria-label="Back to flows" title="Back to flows" onClick={async () => { if (!dirty || (await confirmDialog({ title: 'Discard unsaved changes?', confirmLabel: 'Discard', danger: true }))) onBack() }}><ArrowLeft size={16} /></button>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h1 className="page-title">{name || 'Untitled flow'}</h1>
            <Badge color={published.isPublished ? '#16A34A' : '#94A3B8'} dot>{published.isPublished ? `Live v${published.publishedVersion}` : 'Draft / paused'}</Badge>
          </div>
          <div className="page-subtitle">{dirty ? 'Unsaved changes' : 'All changes saved'}</div>
        </div>
        {canManage && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button onClick={() => save().then(ok => ok && toast.success('Flow saved'))} loading={update.isPending} disabled={!dirty}><Save size={14} /> Save</Button>
            {published.isPublished && <Button onClick={() => unpublish.mutate(flow.id, { onSuccess: updated => { const saved = updated as ChatbotFlow; if (saved.draftRevision === flow.draftRevision) setFlow(saved) } })} loading={unpublish.isPending}><Square size={14} /> Turn off</Button>}
            <button
              type="button"
              className="icon-btn"
              style={{ color: 'var(--danger)' }}
              aria-label="Delete flow"
              title="Delete flow"
              onClick={async () => {
                if (await confirmDialog({ title: `Delete “${flow.name}”?`, message: 'This stops direct executions of this flow. Published callers keep their copied subflow versions. Deleting the draft cannot be undone.', confirmLabel: 'Delete', danger: true }))
                  remove.mutate(flow.id, { onSuccess: () => { toast.success('Flow deleted'); onBack() } })
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <Button size="sm" aria-pressed={editorMode === 'canvas'} onClick={() => setEditorMode('canvas')}>Canvas</Button><Button size="sm" aria-pressed={editorMode === 'list'} onClick={() => setEditorMode('list')}>List editor</Button>
        <Button size="sm" disabled={!canManage || !undo.length} onClick={() => { setRedo(history => [...history, nodes]); setNodes(undo[undo.length - 1]); setUndo(history => history.slice(0, -1)); setDirty(true) }}>Undo</Button>
        <Button size="sm" disabled={!canManage || !redo.length} onClick={() => { setUndo(history => [...history, nodes]); setNodes(redo[redo.length - 1]); setRedo(history => history.slice(0, -1)); setDirty(true) }}>Redo</Button>
      </div>
      {editorMode === 'canvas' && <FlowCanvas nodes={nodes} selected={selectedNode} onSelect={setSelectedNode} onChange={change} disabled={!canManage} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 20, alignItems: 'start' }}>
        <div>
          <ErrorText>{error}</ErrorText>
          {latestFlow.draftRevision > flow.draftRevision && <div className="callout" style={{ marginBottom: 14 }}>Another saved revision is available. Your local edits are preserved.<Button size="sm" onClick={() => { setFlow(latestFlow); setName(latestFlow.name); setPriority(latestFlow.priority); setTriggerType(latestFlow.triggerType); setTriggerValue(latestFlow.triggerValue || ''); setNodes(normalizeFlowGraph(latestFlow.nodes, latestFlow.edges || [])); setUndo([]); setRedo([]); setDirty(false); setTestVersion(null) }}>Reload saved draft and discard local edits</Button></div>}
          {canManage && <WorkflowVersions kind="FLOW" id={flow.id} revision={flow.draftRevision} publishedVersion={published.publishedVersion} publishedVersionId={published.publishedVersionId} hasDraft={published.hasDraft} active={published.isPublished} dirty={dirty || latestFlow.draftRevision > flow.draftRevision} onChanged={updated => setFlow(updated as ChatbotFlow)} onTestVersion={setTestVersion} />}
          <div className="card" style={{ padding: 18, marginBottom: 20 }}>
            <div className="editor-section"><span className="eyebrow">Trigger</span></div>
            <Field label="Flow name"><input className="input" value={name} disabled={!canManage} maxLength={120} onChange={e => { setName(e.target.value); setDirty(true) }} /></Field>
            <Field label="Conversation priority" hint="0–1000 when starting a flow. Higher beats rules and sequence steps. Active questions keep collecting answers; agents always have control."><input className="input" type="number" min={0} max={1000} step={1} disabled={!canManage} value={priority} onChange={e => { setPriority(Number(e.target.value)); setDirty(true) }} /></Field>
            <TriggerFields type={triggerType} value={triggerValue} disabled={!canManage} onType={t => { setTriggerType(t); setDirty(true) }} onValue={v => { setTriggerValue(v); setDirty(true) }} />
            <div className="hint">The bot stays quiet once an agent replies in the conversation.</div>
          </div>

          {editorMode === 'list' && <fieldset disabled={!canManage} className="card" style={{ padding: 14, marginBottom: 12 }}><legend>Start</legend><NextSelect value={nodes.find(n => n.type === 'start')?.data?.next} targets={targets} selfIndex={-1} defaultLabel="End the flow" onChange={next => { const start = nodes.find(n => n.type === 'start'); if (start) patchNode(start.id, { next: next || END }) }} /></fieldset>}
          <div className="editor-section"><span className="eyebrow">{editorMode === 'canvas' ? 'Selected step settings' : 'Steps'}</span><span className="text-xs text-tertiary">{steps.length} in this flow</span></div>
          <div className="flow">
            {steps.map((s, i) => {
              if (editorMode === 'canvas' && selectedNode !== s.id) return null
              const info = STEP_INFO[s.type]
              return (
                <div key={s.id} className="card flow-step" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <span className="editor-index" style={{ marginTop: 0 }}>{i + 1}</span>
                    {info && (
                      <span className="step-chip" style={{ background: `${info.color}14`, color: info.color }}>
                        <info.icon size={13} /> {info.label}
                      </span>
                    )}
                    <span style={{ flex: 1 }} />
                    {canManage && (
                      <>
                        <button type="button" className="icon-btn" title="Move up in list (paths stay the same)" aria-label="Move up in list" disabled={i === 0} onClick={() => move(s.id, -1)}><ArrowUp size={14} /></button>
                        <button type="button" className="icon-btn" title="Move down in list (paths stay the same)" aria-label="Move down in list" disabled={i === steps.length - 1} onClick={() => move(s.id, 1)}><ArrowDown size={14} /></button>
                        <button type="button" className="icon-btn" title="Remove step" aria-label="Remove step" style={{ color: 'var(--danger)' }} onClick={() => removeStep(s.id)}><Trash2 size={14} /></button>
                      </>
                    )}
                  </div>
                  <fieldset disabled={!canManage} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                    <StepFields parentId={flow.id} step={s} index={i} targets={targets} onChange={d => patchNode(s.id, d)} />
                  </fieldset>
                </div>
              )
            })}
          </div>

          {canManage && (
            <div style={{ marginTop: 14, padding: 14, border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius-md)' }}>
              <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>Add a step, then connect a path to it before publishing.</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(['text', 'menu', 'question', 'condition', 'handover', 'subflow'] as const).map(t => {
                  const info = STEP_INFO[t]
                  return (
                    <Button key={t} size="sm" disabled={nodes.length >= 100} onClick={() => addStep(t)} title={info.help}>
                      <info.icon size={13} color={info.color} /> {info.label}
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <TestPanel key={testVersion?.id || `draft-${flow.draftRevision}`} flowId={flow.id} dirty={(dirty || latestFlow.draftRevision > flow.draftRevision) && !testVersion} version={testVersion} />
      </div>
    </div>
  )
}

function NextSelect({ value, targets, selfIndex, onChange, label = 'Then', defaultLabel }: { value?: string; targets: Array<{ id: string; label: string }>; selfIndex: number; onChange: (v: string | undefined) => void; label?: string; defaultLabel?: string }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
      <span style={{ flexShrink: 0, minWidth: 52 }}>{label}</span>
      <Select className="input input-sm" value={value || (defaultLabel === 'Hand over to the team' ? '' : END)} onChange={e => onChange(e.target.value || undefined)}>
        {defaultLabel === 'Hand over to the team' && <option value="">{defaultLabel}</option>}
        <option value={END}>End / return to caller</option>
        {value && value !== END && !targets.some(t => t.id === value) && <option value={value}>Saved target: {value}</option>}
        {targets.map((t, i) => <option key={t.id} value={t.id}>Go to {t.label}{i === selfIndex ? ' (this step)' : ''}</option>)}
      </Select>
    </label>
  )
}

function StepFields({ parentId, step, index, targets, onChange }: { parentId: string; step: FlowNode; index: number; targets: Array<{ id: string; label: string }>; onChange: (d: FlowNode['data']) => void }) {
  const d = step.data || {}
  switch (step.type) {
    case 'subflow':
      return <><SubflowFields parentId={parentId} data={d} onChange={onChange} /><NextSelect label="On return" value={d.next} targets={targets} selfIndex={index} onChange={next => onChange({ next })} /></>
    case 'question':
      return <>
        <Field label="Question"><textarea className="input" rows={2} maxLength={4000} value={d.text || ''} onChange={e => onChange({ text: e.target.value })} placeholder="What is your email address?" /></Field>
        <Field label="Answer type"><Select className="input" value={d.answerType || 'text'} onChange={e => onChange({ answerType: e.target.value as NonNullable<FlowNode['data']>['answerType'], contactField: undefined, min: undefined, max: undefined })}>{['text', 'email', 'phone', 'number', 'date'].map(type => <option key={type} value={type}>{type === 'date' ? 'Date (YYYY-MM-DD)' : type.charAt(0).toUpperCase() + type.slice(1)}</option>)}</Select></Field>
        <Field label="Save answer as" hint="Lowercase letters, numbers and underscores, starting with a letter. Example: customer_email."><input className="input" maxLength={40} value={d.variableName || ''} onChange={e => onChange({ variableName: e.target.value })} /></Field>
        <Field label="Also update contact field"><Select className="input" value={d.contactField || ''} onChange={e => onChange({ contactField: e.target.value as NonNullable<FlowNode['data']>['contactField'] || undefined })}><option value="">Variable only</option>{(d.answerType === 'email' ? ['email'] : d.answerType === 'text' ? ['name', 'city', 'country'] : []).map(field => <option key={field} value={field}>{field}</option>)}</Select></Field>
        {d.answerType === 'number' && <div style={{ display: 'flex', gap: 8 }}><Field label="Minimum (optional)"><input className="input" type="number" value={d.min ?? ''} onChange={e => onChange({ min: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field><Field label="Maximum (optional)"><input className="input" type="number" value={d.max ?? ''} onChange={e => onChange({ max: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field></div>}
        {d.answerType === 'text' && <Field label="Maximum answer length"><input className="input" type="number" min={1} max={1000} value={d.maxLength ?? 1000} onChange={e => onChange({ maxLength: Number(e.target.value) })} /></Field>}
        <QuestionOptions data={d} index={index} targets={targets} onChange={onChange} />
        <NextSelect label="On valid answer" value={d.successNodeId} targets={targets} selfIndex={index} onChange={successNodeId => onChange({ successNodeId })} />
        <div className="hint">Use saved answers in later messages: {'{{answers.' + (d.variableName || 'customer_email') + '}}'}. Answers are saved only after validation. Phone answers are stored as variables and cannot change the channel identity.</div>
      </>
    case 'text':
      return (
        <>
          <textarea className="input" aria-label="Message to send" rows={3} maxLength={4000} placeholder="Message to send" value={d.text || ''} onChange={e => onChange({ text: e.target.value })} />
          <NextSelect value={d.next} targets={targets} selfIndex={index} onChange={next => onChange({ next })} />
        </>
      )
    case 'menu': {
      const options = d.options || []
      const setOption = (i: number, patch: Partial<MenuOption>) => onChange({ options: options.map((o, j) => (j === i ? { ...o, ...patch } : o)) })
      return (
        <>
          <textarea className="input" aria-label="Menu prompt" rows={2} maxLength={4000} placeholder="Question, e.g. How can we help you?" value={d.text || ''} onChange={e => onChange({ text: e.target.value })} />
          {options.map((o, i) => (
            <div key={i} style={{ display: 'grid', gap: 6, padding: 10, background: 'var(--muted)', borderRadius: 'var(--radius)' }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="editor-index" style={{ marginTop: 0, background: 'var(--card)' }}>{i + 1}</span>
                <input className="input" aria-label={`Option ${i + 1} label`} style={{ flex: 1 }} placeholder="Option label" maxLength={100} value={o.label} onChange={e => setOption(i, { label: e.target.value })} />
                <button type="button" className="icon-btn" aria-label="Remove option" disabled={options.length <= 1} onClick={() => onChange({ options: options.filter((_, j) => j !== i) })}><X size={14} /></button>
              </div>
              <input className="input input-sm" aria-label={`Option ${i + 1} keywords`} maxLength={500} placeholder="Extra words that also pick this option (optional)" value={o.keywords || ''} onChange={e => setOption(i, { keywords: e.target.value })} />
              <NextSelect label="Goes to" value={o.next || d.successNodeId} targets={targets} selfIndex={index} onChange={next => setOption(i, { next })} />
            </div>
          ))}
          {options.length < 10 && <Button size="sm" onClick={() => onChange({ options: [...options, { label: '', next: d.successNodeId || END }] })}><Plus size={13} /> Add option</Button>}
          <Field label="Save selected label as (optional)"><input className="input" maxLength={40} value={d.variableName || ''} onChange={e => onChange({ variableName: e.target.value || undefined })} /></Field>
          <QuestionOptions data={d} index={index} targets={targets} onChange={onChange} />
        </>
      )
    }
    case 'condition':
      return (
        <>
          <input className="input" aria-label="Condition keywords" placeholder="If the customer's message contains… (e.g. urgent, refund)" value={d.keyword || ''} onChange={e => onChange({ keyword: e.target.value })} />
          <NextSelect label="Yes" value={d.yesNodeId} targets={targets} selfIndex={index} onChange={v => onChange({ yesNodeId: v })} />
          <NextSelect label="No" value={d.noNodeId} targets={targets} selfIndex={index} onChange={v => onChange({ noNodeId: v })} />
          <Field label="Reply timeout (minutes)"><input className="input" type="number" min={1} max={10080} value={d.timeoutMinutes ?? 30} onChange={e => onChange({ timeoutMinutes: Number(e.target.value) })} /></Field>
          <NextSelect label="On timeout" value={d.timeoutNodeId} targets={targets} selfIndex={index} onChange={timeoutNodeId => onChange({ timeoutNodeId })} />
          <div className="hint">If no step is chosen for a branch, the flow ends there.</div>
        </>
      )
    case 'handover':
      return <textarea className="input" aria-label="Message before handing over" rows={2} maxLength={4000} placeholder="Message before handing over" value={d.text || ''} onChange={e => onChange({ text: e.target.value })} />
    default:
      return null
  }
}

// ── Test panel ──────────────────────────────────

function QuestionOptions({ data, index, targets, onChange }: { data: NonNullable<FlowNode['data']>; index: number; targets: Array<{ id: string; label: string }>; onChange: (data: FlowNode['data']) => void }) {
  return <>
    <Field label="Maximum attempts"><input className="input" type="number" min={1} max={5} value={data.maxAttempts ?? 3} onChange={e => onChange({ maxAttempts: Number(e.target.value) })} /></Field>
    <Field label="Reply timeout (minutes)" hint="Starts after the question is sent. Invalid replies do not extend it. Automatic replies still follow the channel’s reply window."><input className="input" type="number" min={1} max={10080} value={data.timeoutMinutes ?? 30} onChange={e => onChange({ timeoutMinutes: Number(e.target.value) })} /></Field>
    <Field label="Invalid-answer message (optional)"><input className="input" maxLength={1000} value={data.fallbackText || ''} onChange={e => onChange({ fallbackText: e.target.value })} /></Field>
    <NextSelect label="Attempts exhausted" value={data.failureNodeId} targets={targets} selfIndex={index} onChange={failureNodeId => onChange({ failureNodeId })} defaultLabel="Hand over to the team" />
    <NextSelect label="On timeout" value={data.timeoutNodeId} targets={targets} selfIndex={index} onChange={timeoutNodeId => onChange({ timeoutNodeId })} defaultLabel="End the flow" />
  </>
}

function TestPanel({ flowId, dirty, version }: { flowId: string; dirty: boolean; version: VersionChoice | null }) {
  const test = useTestFlow()
  const [input, setInput] = useState('')
  const [chat, setChat] = useState<Array<{ from: 'user' | 'bot' | 'system'; text: string }>>([])
  const [state, setState] = useState<BotState | null>(null)
  const [answers, setAnswers] = useState<Record<string, string | number>>({})
  const [trace, setTrace] = useState<Array<{ nodeId: string; outcome: string; label?: string; callNodeId?: string }>>([])

  const send = async (timeout = false) => {
    const message = input.trim()
    if ((!message && !timeout) || dirty || test.isPending) return
    setInput('')
    setChat(c => [...c, { from: timeout ? 'system' : 'user', text: timeout ? 'Simulated reply deadline reached.' : message }])
    test.mutate(
      { id: flowId, message, state, timeout, versionId: version?.id },
      {
        onSuccess: r => {
          setState(r?.state || null)
          setAnswers(r.variables || {}); setTrace(previous => [...previous, ...(r.trace || [])].slice(-300))
          const replies = (r?.responses || []).map(t => ({ from: 'bot' as const, text: t }))
          const extra = r?.handover ? [{ from: 'system' as const, text: 'Handed over to your team. The bot stops here.' }] : !replies.length && !r?.state ? [{ from: 'system' as const, text: 'No reply. The flow has ended.' }] : []
          setChat(c => [...c, ...replies, ...extra])
        },
        onError: e => setChat(c => [...c, { from: 'system', text: getErrorMessage(e) }]),
      },
    )
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', height: 540, position: 'sticky', top: 76, overflow: 'hidden' }}>
      <div className="card-header">
        <div>
          <div className="card-title">{version ? `Test published v${version.number}` : 'Test saved draft'}</div>
          <div className="text-xs text-secondary">No messages or contact changes{dirty ? ' · save changes before testing' : ''}</div>
        </div>
        <button type="button" className="icon-btn" disabled={test.isPending} aria-label="Restart test" title="Restart" onClick={() => { setChat([]); setState(null); setAnswers({}); setTrace([]) }}><RotateCcw size={14} /></button>
      </div>
      {Object.keys(answers).length > 0 && <div className="text-xs" style={{ padding: 12, maxHeight: 100, overflowY: 'auto', overflowWrap: 'anywhere' }}><strong>Simulated answers</strong>{Object.entries(answers).map(([key, value]) => <div key={key}>{key}: {String(value)}</div>)}</div>}
      {trace.length > 0 && <details style={{ padding: '0 12px', fontSize: 12, maxHeight: 140, overflow: 'auto' }}><summary>Execution trace ({trace.length} entries)</summary>{trace.map((item, i) => <div key={i}>{i + 1}. {item.label || item.nodeId}{item.callNodeId ? ` (call ${item.callNodeId})` : ''}: {item.outcome}</div>)}</details>}
      <Button size="sm" disabled={!state || dirty || test.isPending} onClick={() => send(true)}>Simulate timeout</Button>
      <div className="mini-chat">
        {!chat.length && <div className="text-sm text-secondary" style={{ textAlign: 'center', marginTop: 48 }}>Type a message as if you were the customer.</div>}
        {chat.map((m, i) => (
          <div key={i} className={`mini-msg mini-msg-${m.from}`}>{m.text}</div>
        ))}
      </div>
      <form onSubmit={e => { e.preventDefault(); send() }} style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--border)' }}>
        <input className="input" placeholder="Type a message…" aria-label="Test message" value={input} onChange={e => setInput(e.target.value)} />
        <Button type="submit" variant="primary" loading={test.isPending} disabled={!input.trim() || dirty} aria-label="Send test message"><Send size={14} /></Button>
      </form>
    </div>
  )
}
