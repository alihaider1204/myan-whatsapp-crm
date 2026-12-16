'use client'

import { memo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save, Sliders } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { toast } from '@/store/toast.store'
import { Button, ErrorText, Field, Loading, QueryErrorCard, Select } from '@/components/ui'

export type CustomFieldEntity = 'CONTACT' | 'PRODUCT' | 'SERVICE_TICKET' | 'DEAL'

interface CustomFieldWithValue {
  id: string
  fieldKey: string
  label: string
  fieldType: 'TEXT' | 'NUMBER' | 'SELECT' | 'BOOLEAN' | 'DATE'
  options: string[]
  placeholder: string | null
  isRequired: boolean
  value: string
}

export const CustomFieldsRenderer = memo(function CustomFieldsRenderer({
  entityType,
  entityId,
}: {
  entityType: CustomFieldEntity
  entityId: string
}) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  const { data, isLoading, isError, error: qErr, refetch } = useQuery({
    queryKey: ['custom-field-values', entityType, entityId],
    enabled: Boolean(entityId),
    queryFn: () =>
      api
        .get<{ fields: CustomFieldWithValue[] }>(`/platform/custom-fields/values/${entityType}/${entityId}`)
        .then(r => r.data.fields || []),
  })

  const saveMut = useMutation({
    mutationFn: () => {
      const payload: Record<string, string> = {}
      for (const f of data || []) {
        payload[f.fieldKey] = draft[f.fieldKey] !== undefined ? draft[f.fieldKey] : f.value
      }
      setError(null)
      return api.put(`/platform/custom-fields/values/${entityType}/${entityId}`, { values: payload }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Custom field values saved')
      setDraft({})
      qc.invalidateQueries({ queryKey: ['custom-field-values', entityType, entityId] })
    },
    onError: e => setError(getErrorMessage(e)),
  })

  if (isLoading) return <Loading />
  if (isError) return <QueryErrorCard title="Could not load custom fields" message={getErrorMessage(qErr)} onRetry={() => refetch()} />
  if (!data?.length) return null

  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sliders size={14} color="var(--brand)" /> Custom Fields
        </div>
        <Button size="sm" variant="primary" loading={saveMut.isPending} onClick={() => saveMut.mutate()}>
          <Save size={12} /> Save Fields
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        {data.map(f => {
          const val = draft[f.fieldKey] !== undefined ? draft[f.fieldKey] : f.value
          return (
            <Field key={f.id} label={`${f.label}${f.isRequired ? ' *' : ''}`}>
              {f.fieldType === 'SELECT' ? (
                <Select className="input input-sm" value={val} onChange={e => setDraft(p => ({ ...p, [f.fieldKey]: e.target.value }))}>
                  <option value="">Select…</option>
                  {f.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </Select>
              ) : f.fieldType === 'BOOLEAN' ? (
                <Select className="input input-sm" value={val} onChange={e => setDraft(p => ({ ...p, [f.fieldKey]: e.target.value }))}>
                  <option value="">Not set</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </Select>
              ) : (
                <input
                  className="input input-sm"
                  type={f.fieldType === 'NUMBER' ? 'number' : f.fieldType === 'DATE' ? 'date' : 'text'}
                  placeholder={f.placeholder || ''}
                  value={val}
                  onChange={e => setDraft(p => ({ ...p, [f.fieldKey]: e.target.value }))}
                />
              )}
            </Field>
          )
        })}
      </div>
    </div>
  )
})
