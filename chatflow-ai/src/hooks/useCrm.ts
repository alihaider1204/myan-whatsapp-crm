'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Deal, DealPage, Lead, LeadStatus, Paginated, QueryParams, Task } from '@/types/api'

export function useLeads(params?: QueryParams) {
  return useQuery({ queryKey: ['leads', params], queryFn: () => api.get<Paginated<Lead>>('/crm/leads', { params }).then(r => r.data) })
}

export function useDeals(params?: QueryParams) {
  return useQuery({ queryKey: ['deals', params], queryFn: () => api.get<DealPage>('/crm/deals', { params }).then(r => r.data) })
}

export function useTasks(params?: QueryParams) {
  return useQuery({ queryKey: ['tasks', params], queryFn: () => api.get<Paginated<Task>>('/crm/tasks', { params }).then(r => r.data) })
}

export type LeadInput = { title?: string; status?: LeadStatus; value?: number | null; notes?: string | null; contactId?: string | null }
export type DealInput = { title?: string; value?: number | null; stage?: string; leadId?: string | null }
export type TaskInput = {
  title?: string
  taskType?: string
  priority?: string
  description?: string | null
  dueAt?: string | null
  reminderAt?: string | null
  isDone?: boolean
  completionNotes?: string | null
  leadId?: string | null
  contactId?: string | null
  quotationId?: string | null
  assigneeId?: string | null
}

function useCrmMutation<T, R>(key: string, fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [key] })
      if (key === 'leads') qc.invalidateQueries({ queryKey: ['contact'] })
    },
  })
}

export const useCreateLead = () => useCrmMutation('leads', (data: LeadInput) => api.post<Lead>('/crm/leads', data).then(r => r.data))
export const useUpdateLead = () => useCrmMutation('leads', ({ id, ...data }: LeadInput & { id: string }) => api.patch<Lead>(`/crm/leads/${id}`, data).then(r => r.data))
export const useDeleteLead = () => useCrmMutation('leads', (id: string) => api.delete(`/crm/leads/${id}`).then(r => r.data))

export const useCreateDeal = () => useCrmMutation('deals', (data: DealInput) => api.post<Deal>('/crm/deals', data).then(r => r.data))
export const useUpdateDeal = () => useCrmMutation('deals', ({ id, ...data }: DealInput & { id: string }) => api.patch<Deal>(`/crm/deals/${id}`, data).then(r => r.data))
export const useDeleteDeal = () => useCrmMutation('deals', (id: string) => api.delete(`/crm/deals/${id}`).then(r => r.data))

export const useCreateTask = () => useCrmMutation('tasks', (data: TaskInput) => api.post<Task>('/crm/tasks', data).then(r => r.data))
export const useUpdateTask = () => useCrmMutation('tasks', ({ id, ...data }: TaskInput & { id: string }) => api.patch<Task>(`/crm/tasks/${id}`, data).then(r => r.data))
export const useDeleteTask = () => useCrmMutation('tasks', (id: string) => api.delete(`/crm/tasks/${id}`).then(r => r.data))
