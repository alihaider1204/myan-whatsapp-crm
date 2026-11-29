'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api, { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, Loading, Badge, confirmDialog, formatDate } from '@/components/ui'
import type { Paginated } from '@/types/api'

type Row = { id: string; name?: string; versionNumber?: number; event?: string; destination?: string; status: string; nextAction?: number; attempts?: number; responseCode?: number; error?: string; createdAt: string; nextRunAt?: string; nextAttemptAt?: string; waits?: Array<{ actionIndex: number; kind: string; status: string; outcome?: string; deadline: string }> }

export default function ExecutionHistory({ kind }: { kind: 'automations' | 'deliveries' }) {
  const [page, setPage] = useState(1)
  const qc = useQueryClient()
  const base = kind === 'automations' ? '/automations/runs' : '/integrations/deliveries'
  const key = ['execution-history', kind, page]
  const { data, isLoading, error } = useQuery({ queryKey: key, queryFn: () => api.get<Paginated<Row>>(base, { params: { page, limit: 20 } }).then(r => r.data), refetchInterval: 10_000 })
  const action = useMutation({
    mutationFn: ({ id, command }: { id: string; command: string }) => api.post(`${base}/${id}/${command}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['execution-history', kind] }),
  })
  return <section className="card" style={{ padding: 18 }}>
    <p className="text-sm text-secondary">{kind === 'automations' ? 'Each execution keeps its published version. Draft edits, publishing and rollback affect future executions. Pausing cancels pending work; an action already running may finish.' : 'Delivery retries use increasing delays. The destination can use the delivery ID to avoid processing duplicate requests.'}</p>
    <ErrorText>{error ? getErrorMessage(error) : action.error ? getErrorMessage(action.error) : null}</ErrorText>
    {isLoading ? <Loading /> : !data?.data.length ? <p className="text-sm text-secondary">No execution history yet.</p> : data.data.map(row => <div key={row.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
      <div style={{ flex: 1, minWidth: 200 }}>
        <strong>{row.name || row.event}</strong>{row.versionNumber && <span className="text-sm text-secondary"> · v{row.versionNumber}</span>}{row.destination && <span className="text-sm text-secondary"> · {row.destination}</span>}
        <div className="text-xs text-secondary">{formatDate(row.createdAt)} · {kind === 'automations' ? `Action position: ${(row.nextAction || 0) + (['COMPLETED', 'CANCELLED'].includes(row.status) ? 0 : 1)}` : `${row.attempts || 0} attempts${row.responseCode ? ` · HTTP ${row.responseCode}` : ''}`}</div>
        {row.waits?.map(wait => <div key={wait.actionIndex} className="text-xs text-secondary">Action {wait.actionIndex + 1} · {wait.kind.replace(/_/g, ' ').toLowerCase()} · {wait.status === 'WAITING' ? `waiting until ${formatDate(wait.deadline)}` : wait.outcome?.toLowerCase()}</div>)}
        {row.error && <div className="text-sm" style={{ color: 'var(--danger)', overflowWrap: 'anywhere' }}>{row.error}</div>}
        {row.status === 'PENDING' && (row.nextRunAt || row.nextAttemptAt) && <div className="text-xs text-secondary">Next attempt: {formatDate((row.nextRunAt || row.nextAttemptAt)!)}</div>}
      </div>
      <Badge color={row.status === 'FAILED' ? '#DC2626' : ['PENDING', 'WAITING'].includes(row.status) ? '#D97706' : '#059669'}>{row.status}</Badge>
      {row.status === 'FAILED' && <Button size="sm" loading={action.isPending} onClick={async () => {
        if (await confirmDialog({ title: 'Retry this execution?', message: 'If a previous attempt reached the destination before failing, retrying may repeat its effect.', confirmLabel: 'Retry' })) action.mutate({ id: row.id, command: 'retry' })
      }}>Retry</Button>}
      {kind === 'automations' && ['PENDING', 'FAILED', 'WAITING'].includes(row.status) && <Button size="sm" loading={action.isPending} onClick={() => action.mutate({ id: row.id, command: 'cancel' })}>Cancel</Button>}
    </div>)}
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14 }}>
      <Button size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <span className="text-sm">Page {page} of {Math.max(1, data?.totalPages || 1)}</span>
      <Button size="sm" disabled={!data || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
  </section>
}
