'use client'

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import api, { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, Field, Select } from './ui'
import type { Config, Paginated } from '@/types/api'

export type Condition = { field: string; operator: string; value?: string | number | boolean }
export type ConditionGroup = { mode: 'all' | 'any'; rules: Condition[] }
type FieldDefinition = { key: string; label: string; type: 'string' | 'number' | 'boolean' | 'tags'; operators: string[] }
type Catalog = { fields: FieldDefinition[]; variables: string[] }
const names: Record<string, string> = { equals: 'equals', notEquals: 'does not equal', contains: 'contains', notContains: 'does not contain', isSet: 'has a value', isNotSet: 'has no value', greaterThan: 'is greater than', lessThan: 'is less than' }
const emptyValue = (field: FieldDefinition) => field.type === 'boolean' ? true : field.type === 'number' ? 0 : ''

function useCatalog() { return useQuery({ queryKey: ['automation-fields'], queryFn: () => api.get<Catalog>('/automations/fields').then(r => r.data), staleTime: 300_000 }) }

export function AutomationConditions({ value, onChange }: { value: ConditionGroup; onChange: (value: ConditionGroup) => void }) {
  const { data, error } = useCatalog()
  const changeRule = (index: number, rule: Condition) => onChange({ ...value, rules: value.rules.map((item, i) => i === index ? rule : item) })
  return <div style={{ display: 'grid', gap: 12, marginTop: 20 }}>
    <strong style={{ fontSize: 13 }}>Only continue when</strong>
    <ErrorText>{error ? getErrorMessage(error) : null}</ErrorText>
    <label className="text-sm">Match <Select className="input" aria-label="Condition match mode" value={value.mode} onChange={e => onChange({ ...value, mode: e.target.value as 'all' | 'any' })}><option value="all">all conditions</option><option value="any">any condition</option></Select></label>
    {value.rules.map((rule, index) => {
      const field = data?.fields.find(field => field.key === rule.field)
      return <div key={index} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <Select className="input" style={{ flex: 1, minWidth: 160 }} aria-label={`Condition ${index + 1} field`} value={rule.field} onChange={e => {
          const next = data?.fields.find(field => field.key === e.target.value)
          if (next) changeRule(index, { field: next.key, operator: next.operators[0], value: emptyValue(next) })
        }}>{data?.fields.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}</Select>
        <Select className="input" style={{ flex: 1, minWidth: 140 }} aria-label={`Condition ${index + 1} comparison`} value={rule.operator} onChange={e => changeRule(index, { ...rule, operator: e.target.value, value: ['isSet', 'isNotSet'].includes(e.target.value) ? undefined : rule.value ?? (field ? emptyValue(field) : '') })}>{field?.operators.map(op => <option key={op} value={op}>{names[op]}</option>)}</Select>
        {!['isSet', 'isNotSet'].includes(rule.operator) && (field?.type === 'boolean'
          ? <Select className="input" style={{ width: 110 }} aria-label={`Condition ${index + 1} value`} value={String(rule.value)} onChange={e => changeRule(index, { ...rule, value: e.target.value === 'true' })}><option value="true">Yes</option><option value="false">No</option></Select>
          : <input className="input" style={{ flex: 1, minWidth: 130 }} aria-label={`Condition ${index + 1} value`} type={field?.type === 'number' ? 'number' : 'text'} maxLength={500} value={typeof rule.value === 'boolean' ? '' : rule.value ?? ''} onChange={e => changeRule(index, { ...rule, value: field?.type === 'number' ? e.target.value === '' ? undefined : Number(e.target.value) : e.target.value })} />)}
        <Button size="sm" aria-label={`Remove condition ${index + 1}`} onClick={() => onChange({ ...value, rules: value.rules.filter((_, i) => i !== index) })}>Remove</Button>
      </div>
    })}
    <div><Button size="sm" disabled={!data || value.rules.length >= 20} onClick={() => {
      const field = data?.fields[0]
      if (field) onChange({ ...value, rules: [...value.rules, { field: field.key, operator: field.operators[0], value: emptyValue(field) }] })
    }}>Add condition</Button></div>
    <p className="hint">No conditions means every matching trigger can continue. Text ignores letter case and surrounding spaces; tags match whole tags. Missing fields only match “has no value.”</p>
    <p className="hint">Personalize message text, task titles and template values with: {data?.variables.map(variable => `{{${variable}}}`).join(', ')}. A missing variable stops the action with a visible error.</p>
  </div>
}

type Choice = { id: string; name?: string | null; phone?: string | null; title?: string | null; channel?: string; contact?: { name?: string | null; phone?: string | null } }
type PreviewResult = { triggerMatched: boolean; conditionsMatched: boolean; wouldRun: boolean; results: Array<{ field: string; operator: string; matched: boolean; missing: boolean }>; note: string; definition?: { source: string; number?: number; revision?: number }; trace?: Array<{ index: number; type: string; outcome: string; elapsedMinutes: number; error?: string; config?: unknown }> }

export function AutomationPreview({ triggers, conditions, workflow }: { triggers: Array<{ type: string; config: Config }>; conditions: ConditionGroup; workflow?: { id: string; versionId?: string; versionNumber?: number; disabled?: boolean } }) {
  const [open, setOpen] = useState(false)
  const [eventType, setEventType] = useState('MESSAGE_INBOUND')
  const [message, setMessage] = useState('')
  const [search, setSearch] = useState('')
  const [contactId, setContactId] = useState('')
  const [conversationId, setConversationId] = useState('')
  const [leadId, setLeadId] = useState('')
  const [dealId, setDealId] = useState('')
  const [detail, setDetail] = useState('')
  const [attempt, setAttempt] = useState<{ input: string; result?: PreviewResult; error?: string } | null>(null)
  const event = { type: eventType, message, contactId, conversationId, leadId, dealId, ...(eventType === 'LEAD_STATUS_CHANGED' ? { leadStatus: detail } : eventType === 'DEAL_STAGE_CHANGED' ? { dealStage: detail } : eventType === 'TAG_ADDED' ? { tag: detail } : eventType === 'ORDER_EVENT' ? { orderType: detail } : { campaignId: detail }) }
  const [waitOutcomes, setWaitOutcomes] = useState<Record<string, string>>({})
  const saved = useQuery({ queryKey: ['simulation-definition', workflow?.id, workflow?.versionId], queryFn: () => workflow?.versionId ? api.get<{ definition: { actions: Array<{ type: string; config: Config }> } }>(`/automations/${workflow.id}/versions/${workflow.versionId}`).then(r => r.data.definition) : api.get<{ actions: Array<{ type: string; config: Config }> }>(`/automations/${workflow!.id}`).then(r => r.data), enabled: open && !!workflow })
  const input = JSON.stringify(workflow ? { event, versionId: workflow.versionId, waitOutcomes } : { triggers, conditions, event })
  const test = useMutation({ mutationFn: (input: string) => api.post<PreviewResult>(workflow ? `/automations/${workflow.id}/test` : '/automations/preview', JSON.parse(input)).then(r => r.data), meta: { silent: true } })
  const { data: contacts, error: contactError } = useQuery({ queryKey: ['automation-preview-contacts', search], queryFn: () => api.get<Paginated<Choice>>('/contacts', { params: { search, limit: 20 } }).then(r => r.data), enabled: open })
  const { data: conversations, error: conversationError } = useQuery({ queryKey: ['automation-preview-conversations', contactId], queryFn: () => api.get<Paginated<Choice>>('/conversations', { params: { contactId: contactId || undefined, status: 'ALL', limit: 100 } }).then(r => r.data), enabled: open })
  const { data: leads, error: leadError } = useQuery({ queryKey: ['automation-preview-leads'], queryFn: () => api.get<Paginated<Choice>>('/crm/leads', { params: { limit: 100 } }).then(r => r.data), enabled: open })
  const { data: deals, error: dealError } = useQuery({ queryKey: ['automation-preview-deals'], queryFn: () => api.get<Paginated<Choice>>('/crm/deals', { params: { limit: 100 } }).then(r => r.data), enabled: open })
  const recordError = contactError || conversationError || leadError || dealError
  const result = attempt?.input === input ? attempt.result : undefined
  const choice = (title: string, value: string, set: (value: string) => void, rows: Choice[] = []) => <Field label={title}><Select className="input" value={value} onChange={e => set(e.target.value)}><option value="">None</option>{rows.map(row => <option key={row.id} value={row.id}>{row.name || row.title || row.contact?.name || row.phone || row.contact?.phone || 'Conversation'}{row.channel ? ` (${row.channel})` : ''}</option>)}</Select></Field>
  return <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16, marginTop: 24 }}>
    <Button onClick={() => setOpen(!open)}>{open ? 'Hide test panel' : workflow ? `Simulate ${workflow.versionNumber ? `published v${workflow.versionNumber}` : 'saved draft'}` : 'Test triggers and conditions'}</Button>
    {open && <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
      <p className="hint">This test reads saved data only. It sends no messages and changes no records. Optional records must refer to the same customer.</p>
      <ErrorText>{recordError ? getErrorMessage(recordError, 'Could not load sample records') : null}</ErrorText>
      <Field label="Sample event"><Select className="input" value={eventType} onChange={e => { setEventType(e.target.value); setDetail('') }}>{['MESSAGE_INBOUND', 'NEW_CONVERSATION', 'LEAD_STATUS_CHANGED', 'DEAL_STAGE_CHANGED', 'TAG_ADDED', 'OUTSIDE_BUSINESS_HOURS', 'ORDER_EVENT', 'CAMPAIGN_REPLIED'].map(type => <option key={type} value={type}>{type.replaceAll('_', ' ').toLowerCase()}</option>)}</Select></Field>
      <Field label="Sample message"><textarea className="input" maxLength={4096} value={message} onChange={e => setMessage(e.target.value)} /></Field>
      {!['MESSAGE_INBOUND', 'NEW_CONVERSATION', 'OUTSIDE_BUSINESS_HOURS'].includes(eventType) && <Field label="Event value (status, stage, tag, order type or campaign)"><input className="input" maxLength={200} value={detail} onChange={e => setDetail(e.target.value)} /></Field>}
      <Field label="Find contact"><input className="input" value={search} onChange={e => { setSearch(e.target.value); setContactId(''); setConversationId(''); setLeadId(''); setDealId('') }} placeholder="Search by name, phone or email" /></Field>
      {choice('Contact', contactId, value => { setContactId(value); setConversationId(''); setLeadId(''); setDealId('') }, contacts?.data)}
      {choice('Conversation (optional)', conversationId, setConversationId, conversations?.data)}
      {choice('Lead (optional)', leadId, setLeadId, leads?.data)}
      {choice('Deal (optional)', dealId, setDealId, deals?.data)}
      {workflow && saved.data?.actions.map((action, index) => action.type === 'WAIT' && <Field key={index} label={`Action ${index + 1}: simulated ${String(action.config.kind || '').toLowerCase()} wait`}><Select className="input" value={waitOutcomes[index] || ''} onChange={e => setWaitOutcomes(previous => { const next = { ...previous }; if (e.target.value) next[index] = e.target.value; else delete next[index]; return next })}><option value="">Stop here and show waiting</option><option value="SUCCESS">Matching event occurs</option><option value="TIMEOUT">Timeout expires</option></Select></Field>)}
      {workflow?.disabled && <p className="hint">Save the draft before simulating it. Historical versions can be tested independently.</p>}
      <ErrorText>{saved.error ? getErrorMessage(saved.error) : null}</ErrorText>
      <Button disabled={workflow?.disabled} loading={test.isPending} onClick={() => test.mutate(input, { onSuccess: result => setAttempt({ input, result }), onError: error => setAttempt({ input, error: getErrorMessage(error) }) })}>Run test</Button>
      <ErrorText>{attempt?.input === input ? attempt.error : null}</ErrorText>
      {result && <div role="status" className="callout"><strong>{result.wouldRun ? 'Triggers and conditions match' : 'This sample does not match'}</strong><p className="text-sm">Trigger: {result.triggerMatched ? 'matched' : 'not matched'}</p>{result.results.map((rule, i) => <div key={i} className="text-sm">{rule.matched ? '✓' : '✗'} {rule.field} {names[rule.operator]}{rule.missing ? ' (field missing)' : ''}</div>)}<p className="hint">{result.note}</p></div>}
      {result?.trace && <div className="callout"><strong>Execution trace · {result.definition?.source === 'version' ? `v${result.definition.number}` : `draft revision ${result.definition?.revision}`}</strong>{result.trace.map((item, i) => <div key={i} style={{ paddingTop: 8 }} className="text-sm">Action {item.index + 1}: {item.type.replaceAll('_', ' ').toLowerCase()} · {item.outcome.replaceAll('_', ' ')} · +{item.elapsedMinutes} min{item.error && <ErrorText>{item.error}</ErrorText>}{item.config !== undefined && <details><summary>Rendered configuration</summary><pre style={{ fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(item.config, null, 2)}</pre></details>}</div>)}</div>}
      {attempt && attempt.input !== input && <p className="hint">The sample or rule changed. Run the test again.</p>}
    </div>}
  </div>
}
