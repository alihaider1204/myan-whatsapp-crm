'use client'

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api, { getErrorMessage } from '@/lib/api'
import { Badge, Button, ErrorText, Loading, Modal, formatDate } from './ui'
import type { Paginated } from '@/types/api'

type Enrollment = { id: string; contactId: string; contact: { name?: string; phone?: string }; status: string; currentStep: number; nextRunAt?: string; lastOutcome?: string; lastError?: string }

export default function SequenceEnrollments({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [page, setPage] = useState(1)
  const qc = useQueryClient()
  const key = ['sequence-enrollments', id]
  const { data, isLoading, error } = useQuery({ queryKey: [...key, page], queryFn: () => api.get<Paginated<Enrollment>>(`/sequences/${id}/enrollments`, { params: { page, limit: 20 } }).then(r => r.data), refetchInterval: 10_000 })
  const stop = useMutation({ mutationFn: (contactId: string) => api.delete(`/sequences/${id}/enrollments/${contactId}`), onSuccess: () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['sequences'] }) } })
  return <Modal open title={`${name}: enrollments`} onClose={onClose} width={720}>
    <ErrorText>{error ? getErrorMessage(error) : stop.error ? getErrorMessage(stop.error) : null}</ErrorText>
    {isLoading ? <Loading /> : !data?.data.length ? <p>No enrolled contacts.</p> : data.data.map(row => <div key={row.id} style={{ padding: '12px 0', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1, minWidth: 180 }}><strong>{row.contact.name || row.contact.phone || 'Contact'}</strong>
        <div className="text-xs text-secondary">{row.currentStep} steps processed{row.lastOutcome ? ` · ${row.lastOutcome.replaceAll('_', ' ').toLowerCase()}` : ''}</div>
        {row.nextRunAt && <div className="text-xs text-secondary">Next: {formatDate(row.nextRunAt)}</div>}
        {row.lastError && <div className="text-sm" style={{ color: 'var(--danger)' }}>{row.lastError}</div>}
      </div>
      <Badge>{row.status}</Badge>
      {row.status === 'ACTIVE' && <Button size="sm" loading={stop.isPending} onClick={() => stop.mutate(row.contactId)}>Stop</Button>}
    </div>)}
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
      <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <span>Page {page}</span>
      <Button disabled={!data || page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
  </Modal>
}
