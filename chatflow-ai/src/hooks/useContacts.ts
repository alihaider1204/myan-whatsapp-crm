'use client'

import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Contact, ContactDetail, ImportResult, Paginated, QueryParams, TagCount } from '@/types/api'

export function useContacts(params?: QueryParams, enabled = true) {
  return useQuery({
    queryKey: ['contacts', params],
    queryFn: () => api.get<Paginated<Contact>>('/contacts', { params }).then(r => r.data),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useContact(id: string | null) {
  return useQuery({ queryKey: ['contact', id], queryFn: () => api.get<ContactDetail>(`/contacts/${id}`).then(r => r.data), enabled: !!id })
}

export function useContactTags() {
  return useQuery({ queryKey: ['contact-tags'], queryFn: () => api.get<TagCount[]>('/contacts/tags').then(r => r.data) })
}

export type ContactInput = {
  phone?: string | null
  name?: string | null
  company?: string | null
  email?: string | null
  city?: string | null
  country?: string | null
  trn?: string | null
  address?: string | null
  website?: string | null
  industry?: string | null
  customerType?: string
  customerCategory?: string | null
  creditTerms?: string | null
  paymentTerms?: string | null
  notes?: string | null
  tags?: string[]
  subscribed?: boolean
}

function useContactMutation<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] })
      qc.invalidateQueries({ queryKey: ['contact'] })
      qc.invalidateQueries({ queryKey: ['contact-tags'] })
    },
  })
}

export const useCreateContact = () => useContactMutation((data: ContactInput) => api.post<Contact>('/contacts', data).then(r => r.data))
export const useUpdateContact = () => useContactMutation(({ id, ...data }: ContactInput & { id: string }) => api.patch<Contact>(`/contacts/${id}`, data).then(r => r.data))
export const useDeleteContact = () => useContactMutation((id: string) => api.delete(`/contacts/${id}`).then(r => r.data))
export const useBulkDeleteContacts = () => useContactMutation((ids: string[]) => api.post('/contacts/bulk-delete', { ids }).then(r => r.data))
export const useBulkTagContacts = () =>
  useContactMutation((data: { ids: string[]; add?: string[]; remove?: string[] }) => api.post('/contacts/bulk-tag', data).then(r => r.data))

export function useImportContacts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ file, tags, updateExisting }: { file: File; tags?: string; updateExisting?: boolean }) => {
      const form = new FormData()
      form.append('file', file)
      if (tags) form.append('tags', tags)
      form.append('updateExisting', String(!!updateExisting))
      return api.post<ImportResult>('/contacts/import', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300_000 }).then(r => r.data)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contacts'] })
      qc.invalidateQueries({ queryKey: ['contact-tags'] })
    },
  })
}

export async function exportContactsCsv(params?: QueryParams) {
  const res = await api.get('/contacts/export/csv', { params, responseType: 'blob', timeout: 300_000 })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.download = `contacts-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
