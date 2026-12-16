'use client'

import { memo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, MessageSquare, Send, Trash2 } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Loading, QueryErrorCard, formatDateTime } from '@/components/ui'

export type CommentEntityType = 'QUOTATION' | 'DEAL' | 'INVOICE' | 'SERVICE_TICKET' | 'CONTACT' | 'PURCHASE_ORDER'

interface CommentRecord {
  id: string
  entityType: string
  entityId: string
  authorId: string
  body: string
  mentionedUserIds: string[]
  createdAt: string
  author: { id: string; firstName: string; lastName: string; email: string }
}

function authorName(a: CommentRecord['author']) {
  return `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email
}

export const RecordCommentsWidget = memo(function RecordCommentsWidget({
  entityType,
  entityId,
  title = 'Internal Notes & @mentions',
}: {
  entityType?: CommentEntityType
  entityId?: string
  title?: string
}) {
  const qc = useQueryClient()
  const me = useAuthStore(s => s.user)
  const isAdmin = useHasRole('ADMIN')
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)

  const { data, isLoading, isError, error: qErr, refetch } = useQuery({
    queryKey: ['platform-comments', entityType || 'ALL', entityId || 'ALL'],
    queryFn: () =>
      api
        .get<{ data: CommentRecord[] }>('/platform/comments', {
          params: {
            ...(entityType ? { entityType } : {}),
            ...(entityId ? { entityId } : {}),
            limit: '60',
          },
        })
        .then(r => r.data.data || []),
  })

  const postMut = useMutation({
    mutationFn: () => {
      if (!entityType || !entityId) throw new Error('Select a record before posting a comment.')
      if (!body.trim()) throw new Error('Enter a message first.')
      setError(null)
      return api.post('/platform/comments', { entityType, entityId, body: body.trim() }).then(r => r.data)
    },
    onSuccess: (res: { matchedLabels?: string[] }) => {
      setBody('')
      toast.success(
        res?.matchedLabels?.length
          ? `Posted & notified ${res.matchedLabels.join(', ')}`
          : 'Comment posted to activity timeline',
      )
      qc.invalidateQueries({ queryKey: ['platform-comments'] })
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const delMut = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/comments/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Comment deleted')
      qc.invalidateQueries({ queryKey: ['platform-comments'] })
    },
    onError: e => toast.error(e),
  })

  const insertTag = (tag: string) => {
    setBody(prev => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tag} `)
  }

  const rows = data || []

  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
          <MessageSquare size={14} color="var(--brand)" /> {title}
        </div>
        <span className="text-xs text-tertiary">{rows.length} note(s)</span>
      </div>

      {entityType && entityId && (
        <div style={{ marginBottom: 12 }}>
          <ErrorText>{error}</ErrorText>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <button type="button" className="pill" onClick={() => insertTag('@ceo')}>
              <AtSign size={11} /> ceo
            </button>
            <button type="button" className="pill" onClick={() => insertTag('@manager')}>
              <AtSign size={11} /> manager
            </button>
            <button type="button" className="pill" onClick={() => insertTag('@admin')}>
              <AtSign size={11} /> admin
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <textarea
              className="input"
              style={{ flex: '1 1 240px' }}
              rows={2}
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder="Write an internal note… Type @ceo or @manager to notify teammates instantly"
            />
            <Button size="sm" variant="primary" loading={postMut.isPending} onClick={() => postMut.mutate()}>
              <Send size={13} /> Post
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load comments" message={getErrorMessage(qErr)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<MessageSquare size={18} />}
          title="No internal notes yet"
          description="Use @ceo, @manager, or a teammate's name to collaborate directly on quotes, deals, invoices, and service tickets."
        />
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {rows.map(c => (
            <div key={c.id} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>{authorName(c.author)}</span>
                  <Badge color="#2563EB">{c.entityType.replace(/_/g, ' ')}</Badge>
                  <span className="text-xs text-tertiary">{formatDateTime(c.createdAt)}</span>
                </div>
                {(isAdmin || c.authorId === me?.id) && (
                  <button type="button" className="icon-btn" aria-label="Delete comment" onClick={() => delMut.mutate(c.id)}>
                    <Trash2 size={12} color="var(--danger)" />
                  </button>
                )}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{c.body}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
})
