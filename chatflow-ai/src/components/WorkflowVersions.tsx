'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api, { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, Loading, Modal, formatDateTime } from '@/components/ui'
import type { Paginated } from '@/types/api'

export type VersionChoice = { id: string; number: number }
type Version = VersionChoice & { name: string; createdAt: string; restoredFromId?: string; checksum: string }

export default function WorkflowVersions({ kind, id, revision, publishedVersion, publishedVersionId, hasDraft, dirty = false, active, onChanged, onTestVersion }: {
  kind: 'FLOW' | 'RULE'; id: string; revision: number; publishedVersion: number; publishedVersionId: string | null; hasDraft: boolean; dirty?: boolean; active: boolean
  onChanged?: (row: unknown) => void; onTestVersion?: (version: VersionChoice | null) => void
}) {
  const qc = useQueryClient()
  const base = kind === 'FLOW' ? `/chatbot/flows/${id}` : `/automations/${id}`
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const [viewing, setViewing] = useState<Version | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['workflow-versions', kind, id, page], queryFn: () => api.get<Paginated<Version>>(`${base}/versions`, { params: { page, limit: 10 } }).then(r => r.data), enabled: expanded })
  const detail = useQuery({ queryKey: ['workflow-version', viewing?.id], queryFn: () => api.get<{ definition: unknown }>(`${base}/versions/${viewing!.id}`).then(r => r.data), enabled: !!viewing })
  const action = useMutation({
    mutationFn: (versionId: string | null) => api.post(versionId ? `${base}/versions/${versionId}/rollback` : `${base}/publish`, { expectedRevision: revision }),
    onSuccess: response => {
      for (const key of ['workflow-versions', 'chatbot-flows', 'chatbot-flow', 'automations', 'conversation-automation']) qc.invalidateQueries({ queryKey: [key] })
      onChanged?.(response.data)
    },
  })
  return <section style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 10, margin: '16px 0' }} aria-label="Publishing and versions">
    <div className="text-sm"><strong>{active ? `Live v${publishedVersion}` : publishedVersion ? `Paused · last published v${publishedVersion}` : 'Draft · never published'}</strong>{hasDraft && <span className="text-secondary"> · Unpublished draft changes</span>}</div>
    <p className="hint">Save a draft, test it, then publish. New executions use the published version; work already running keeps its original version.</p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <Button size="sm" variant="primary" loading={action.isPending} disabled={dirty || (!hasDraft && active)} onClick={() => action.mutate(null)}>Publish saved draft</Button>
      <Button size="sm" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? 'Hide versions' : 'Version history'}</Button>
      {onTestVersion && <Button size="sm" disabled={dirty} onClick={() => onTestVersion(null)}>Test saved draft</Button>}
    </div>
    {dirty && <p className="hint">Save your changes before publishing or testing the draft.</p>}
    <ErrorText>{action.error ? getErrorMessage(action.error) : error ? getErrorMessage(error) : null}</ErrorText>
    {expanded && <div style={{ marginTop: 14 }}>
      <p className="hint">Rolling back publishes a new version from a previous one and preserves your current saved draft.</p>
      {isLoading ? <Loading /> : !data?.data.length ? <p className="text-sm text-secondary">No published versions yet.</p> : data.data.map(version => <div key={version.id} style={{ padding: '10px 0', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 170 }}><strong className="text-sm">v{version.number}: {version.name}</strong><div className="text-xs text-secondary">{formatDateTime(version.createdAt)}{version.id === publishedVersionId ? ' · Selected version' : ''}{version.restoredFromId ? ' · Restored publication' : ''}</div></div>
        <Button size="sm" onClick={() => setViewing(version)}>View</Button>
        {onTestVersion && <Button size="sm" onClick={() => onTestVersion(version)}>Test</Button>}
        {version.id !== publishedVersionId && <Button size="sm" disabled={dirty || action.isPending} onClick={() => action.mutate(version.id)}>Roll back to v{version.number}</Button>}
      </div>)}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}><Button size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="text-xs">Page {page} of {Math.max(1, data?.totalPages || 1)}</span><Button size="sm" disabled={!data || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button></div>
    </div>}
    {viewing && <Modal open onClose={() => setViewing(null)} title={`Published v${viewing.number}: ${viewing.name}`}>
      <p className="hint">This saved definition is immutable. Restore it through rollback to use it for new executions.</p>
      <ErrorText>{detail.error ? getErrorMessage(detail.error) : null}</ErrorText>
      {detail.isLoading ? <Loading /> : <pre style={{ maxHeight: 450, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{JSON.stringify(detail.data?.definition, null, 2)}</pre>}
    </Modal>}
  </section>
}
