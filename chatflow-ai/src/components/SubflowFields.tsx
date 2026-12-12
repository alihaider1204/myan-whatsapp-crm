'use client'

import { useQuery } from '@tanstack/react-query'
import { useChatbotFlows } from '@/hooks/useChatbot'
import api, { getErrorMessage } from '@/lib/api'
import { ErrorText, Field, Select } from '@/components/ui'
import type { FlowNode, Paginated } from '@/types/api'
import { useState } from 'react'
import { useHasRole } from '@/store/auth.store'

type Version = { id: string; number: number; name: string }
export default function SubflowFields({ parentId, data, onChange }: { parentId: string; data: NonNullable<FlowNode['data']>; onChange: (data: FlowNode['data']) => void }) {
  const [flowPage, setFlowPage] = useState(1)
  const [search, setSearch] = useState('')
  const flows = useChatbotFlows(flowPage, search, true)
  const canManage = useHasRole('MANAGER')
  const [page, setPage] = useState(1)
  const versions = useQuery({ queryKey: ['subflow-versions', data.flowId, page], enabled: canManage && !!data.flowId, queryFn: () => api.get<Paginated<Version>>(`/chatbot/flows/${data.flowId}/versions`, { params: { page, limit: 20 } }).then(r => r.data) })
  const definition = useQuery({ queryKey: ['subflow-version', data.flowId, data.versionId], enabled: canManage && !!data.flowId && !!data.versionId, queryFn: () => api.get<Version & { definition: { nodes: FlowNode[] } }>(`/chatbot/flows/${data.flowId}/versions/${data.versionId}`).then(r => r.data) })
  const choices = (flows.data?.data || []).filter(f => f.id !== parentId && f.publishedVersionId)
  const answers = [...new Set((definition.data?.definition.nodes || []).map(n => n.data?.variableName).filter(Boolean))]
  return <>
    <ErrorText>{flows.error || versions.error || definition.error ? getErrorMessage(flows.error || versions.error || definition.error) : null}</ErrorText>
    <Field label="Find a reusable flow"><input className="input" type="search" value={search} maxLength={120} onChange={e => { setSearch(e.target.value); setFlowPage(1) }} /></Field>
    <Field label="Reusable flow" hint="Publish a flow first. Reusable-only flows never start from customer keywords."><Select className="input" value={data.flowId || ''} onChange={e => { setPage(1); onChange({ flowId: e.target.value, versionId: undefined }) }}><option value="">Choose a published flow</option>{data.flowId && !choices.some(f => f.id === data.flowId) && <option value={data.flowId}>Saved flow reference</option>}{choices.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
    <div style={{ display: 'flex', gap: 8 }}><button type="button" className="btn btn-sm" disabled={flowPage === 1} onClick={() => setFlowPage(p => p - 1)}>Previous flows</button><button type="button" className="btn btn-sm" disabled={!flows.data || flowPage >= flows.data.totalPages} onClick={() => setFlowPage(p => p + 1)}>More flows</button></div>
    <Field label="Pinned version" hint="This exact version is copied into the caller when published. Later edits, pausing or deletion of the reusable flow do not change the caller."><Select className="input" value={data.versionId || ''} disabled={!data.flowId} onChange={e => onChange({ versionId: e.target.value })}><option value="">Choose a version</option>{data.versionId && !versions.data?.data.some(v => v.id === data.versionId) && <option value={data.versionId}>{definition.data ? `v${definition.data.number}: ${definition.data.name}` : 'Saved version'}</option>}{versions.data?.data.map(v => <option key={v.id} value={v.id}>v{v.number}: {v.name}</option>)}</Select></Field>
    {data.flowId && <div style={{ display: 'flex', gap: 8 }}><button type="button" className="btn btn-sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Newer versions</button><button type="button" className="btn btn-sm" disabled={(versions.data?.data.length || 0) < 20} onClick={() => setPage(p => p + 1)}>Older versions</button></div>}
    <Field label="Answer prefix" hint="Give each call a unique prefix. Child answers become prefix_variable (40 characters maximum)."><input className="input" value={data.variablePrefix || ''} maxLength={25} onChange={e => onChange({ variablePrefix: e.target.value })} placeholder="customer" /></Field>
    {answers.length > 0 && <div className="hint">Answer names: {answers.map(v => `${data.variablePrefix || 'prefix'}_${v}`).join(', ')}. A later message may use an answer only if every returning path collects it.</div>}
    <div className="hint">Normal endings, including timeout paths that end, return to the caller. A handover stops the entire flow. The child’s trigger and priority are ignored during the call.</div>
  </>
}
