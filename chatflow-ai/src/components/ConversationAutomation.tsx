'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, formatDateTime } from '@/components/ui'

type State = {
  mode: 'AUTO' | 'HUMAN' | 'STOPPED'
  owner: { kind: string; id: string; priority: number } | null
  session: { status: string; flowName: string; versionNumber?: number; nodeId: string; nodeType?: string; prompt?: string; subflow?: { name: string; versionNumber: number; nodeId: string } | null; variables: Record<string, string | number>; deadlineReady: boolean; expiresAt: string; retries: number } | null
  runs: Array<{ id: string; name: string; status: string; nextAction: number; error: string | null; waits: Array<{ kind: string; deadline: string }> }>
  turns: Array<{ id: string; status: string; error: string | null }>
}

export default function ConversationAutomation({ conversationId }: { conversationId: string }) {
  const qc = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const key = ['conversation-automation', conversationId]
  const { data, error, isLoading } = useQuery({ queryKey: key, queryFn: () => api.get<State>(`/conversations/${conversationId}/automation`).then(r => r.data), refetchInterval: 10_000 })
  const control = useMutation({
    mutationFn: (command: 'takeover' | 'stop' | 'resume') => api.post(`/conversations/${conversationId}/automation/${command}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key })
      qc.invalidateQueries({ queryKey: ['conversation', conversationId] })
      qc.invalidateQueries({ queryKey: ['conversations'] })
    },
  })
  const title = data?.mode === 'HUMAN' ? 'Agent has control' : data?.mode === 'STOPPED' ? 'Automation stopped' : data?.owner ? 'Automation active' : 'Automation ready'
  return <section aria-label="Conversation automation" style={{ borderBottom: '1px solid var(--border)', padding: '8px 16px', flexShrink: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Bot size={16} />
      <strong className="text-sm" style={{ flex: 1 }}>{isLoading ? 'Loading automation…' : title}</strong>
      {data && <>
        {data.mode !== 'HUMAN' && <Button size="sm" disabled={control.isPending} onClick={() => control.mutate('takeover')}>Take over</Button>}
        {data.mode !== 'STOPPED' && <Button size="sm" disabled={control.isPending} onClick={() => control.mutate('stop')}>Stop</Button>}
        {data.mode !== 'AUTO' && <Button size="sm" disabled={control.isPending} onClick={() => control.mutate('resume')}>Resume automation</Button>}
        <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Hide details' : 'Flow & answers'}</Button>
      </>}
    </div>
    <ErrorText>{error ? getErrorMessage(error, 'Could not load automation') : control.error ? getErrorMessage(control.error) : null}</ErrorText>
    {data && data.mode !== 'AUTO' && <div className="hint">Future automatic replies are paused. Resume enables new triggers; cancelled messages and sequences stay cancelled.</div>}
    {expanded && data && <div style={{ maxHeight: 250, overflowY: 'auto', paddingTop: 10 }}>
      {data.owner && <p className="text-xs text-secondary">Active {data.owner.kind.toLowerCase()} · Priority {data.owner.priority}</p>}
      {data.session ? <>
        <div className="text-sm"><strong>{data.session.flowName}</strong>{data.session.versionNumber ? ` · v${data.session.versionNumber}` : ''} · {data.session.status.toLowerCase()}</div>
        {data.session.subflow && <div className="text-xs text-secondary">Reusable flow: {data.session.subflow.name} · v{data.session.subflow.versionNumber} · {data.session.subflow.nodeId}</div>}
        {data.session.status === 'WAITING' && <>
          <p className="text-sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{data.session.prompt || data.session.nodeType || 'Waiting for customer'}</p>
          <div className="text-xs text-secondary">{data.session.deadlineReady ? `Reply deadline: ${formatDateTime(data.session.expiresAt)}` : 'Question queued for delivery'} · Invalid attempts: {data.session.retries}</div>
        </>}
        {!!Object.keys(data.session.variables || {}).length && <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 1fr) 2fr', gap: '4px 12px', marginTop: 10, fontSize: 13 }}>
          {Object.entries(data.session.variables).map(([name, value]) => <div key={name} style={{ display: 'contents' }}><dt style={{ color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{name.replace(/_/g, ' ')}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{String(value)}</dd></div>)}
        </dl>}
      </> : <p className="text-sm text-secondary">No guided answers collected yet.</p>}
      {data.runs.map(run => <div key={run.id} className="text-sm" style={{ marginTop: 8 }}>{run.name} · {run.status.toLowerCase()} · Action {run.nextAction + 1}{run.waits.map(wait => <div key={wait.kind} className="text-xs text-secondary">Waiting for {wait.kind.replace(/_/g, ' ').toLowerCase()} until {formatDateTime(wait.deadline)}</div>)}{run.error && <ErrorText>{run.error}</ErrorText>}</div>)}
      {data.turns.filter(turn => turn.status === 'FAILED').map(turn => <ErrorText key={turn.id}>{turn.error || 'An automatic reply failed.'}</ErrorText>)}
      <p className="hint">Take over assigns this conversation to you and cancels pending conversation automation. A message already being sent may still arrive.</p>
    </div>}
  </section>
}
