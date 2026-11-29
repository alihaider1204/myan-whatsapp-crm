'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Paginated, QueryParams, Template, TemplateButton, TemplateCategory } from '@/types/api'

export function useTemplates(params?: QueryParams) {
  return useQuery({ queryKey: ['templates', params], queryFn: () => api.get<Paginated<Template>>('/templates', { params }).then(r => r.data) })
}

export function useApprovedTemplates() {
  return useTemplates({ status: 'APPROVED', limit: 100 })
}

/** The editor's fields; the API builds the WhatsApp components from them. */
export type TemplateInput = {
  name: string
  category: TemplateCategory
  language: string
  headerText: string
  body: string
  bodyExamples: string[]
  footer: string
  buttons: TemplateButton[]
}

function useTemplateMutation<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['templates'] }) })
}

export const useCreateTemplate = () => useTemplateMutation((data: TemplateInput) => api.post<Template>('/templates', data).then(r => r.data))
export const useUpdateTemplate = () => useTemplateMutation(({ id, ...data }: TemplateInput & { id: string }) => api.patch<Template>(`/templates/${id}`, data).then(r => r.data))
export const useSubmitTemplate = () => useTemplateMutation((id: string) => api.post(`/templates/${id}/submit`).then(r => r.data))
export const useSyncTemplate = () => useTemplateMutation((id: string) => api.post(`/templates/${id}/sync`).then(r => r.data))
export const useSyncAllTemplates = () => useTemplateMutation(() => api.post('/templates/sync').then(r => r.data))
export const useDeleteTemplate = () => useTemplateMutation((id: string) => api.delete(`/templates/${id}`).then(r => r.data))

/** Number of {{n}} variables in a template body. */
export function templateVariableCount(template: Pick<Template, 'components'> | null | undefined): number {
  const body = templateBody(template)
  const nums = (body.match(/\{\{\s*(\d+)\s*\}\}/g) || []).map((m: string) => Number(m.replace(/\D/g, '')))
  return nums.length ? Math.max(...nums) : 0
}

export function templateBody(template: Pick<Template, 'components'> | null | undefined): string {
  return (template?.components || []).find(c => String(c?.type).toUpperCase() === 'BODY')?.text || ''
}
