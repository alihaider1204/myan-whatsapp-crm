'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { BotState, ChatbotFlow, ChatbotTestResult, FlowNode, FlowTriggerType, FlowEdge, Paginated } from '@/types/api'

export function useChatbotFlows(page = 1, search = '', reusable = false) {
  return useQuery({ queryKey: ['chatbot-flows', page, search, reusable], queryFn: () => api.get<Paginated<ChatbotFlow>>('/chatbot/flows', { params: { page, limit: 20, search, reusable: reusable ? 'true' : undefined } }).then(r => r.data) })
}

export function useChatbotFlow(id: string | null) {
  return useQuery({ queryKey: ['chatbot-flow', id], queryFn: () => api.get<ChatbotFlow>(`/chatbot/flows/${id}`).then(r => r.data), enabled: !!id })
}

export type FlowInput = { name?: string; expectedRevision?: number; priority?: number; description?: string | null; triggerType?: FlowTriggerType; triggerValue?: string | null; nodes?: FlowNode[]; edges?: FlowEdge[] }
export type BusinessTemplate = { id: string; name: string; description: string; notes: string; definition: FlowInput }
export const useBusinessTemplates = () => useQuery({ queryKey: ['flow-templates'], queryFn: () => api.get<BusinessTemplate[]>('/chatbot/flows/templates').then(r => r.data) })
export const useCreateTemplateFlow = () => useFlowMutation((templateId: string) => api.post<ChatbotFlow>(`/chatbot/flows/templates/${templateId}`, {}).then(r => r.data))

function useFlowMutation<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['chatbot-flows'] })
      qc.invalidateQueries({ queryKey: ['chatbot-flow'] })
    },
  })
}

export const useCreateFlow = () => useFlowMutation((data: FlowInput) => api.post<ChatbotFlow>('/chatbot/flows', data).then(r => r.data))
export const useUpdateFlow = () => useFlowMutation(({ id, ...data }: FlowInput & { id: string }) => api.patch<ChatbotFlow>(`/chatbot/flows/${id}`, data).then(r => r.data))
export const usePublishFlow = () => useFlowMutation(({ id, expectedRevision }: { id: string; expectedRevision: number }) => api.post(`/chatbot/flows/${id}/publish`, { expectedRevision }).then(r => r.data))
export const useUnpublishFlow = () => useFlowMutation((id: string) => api.post(`/chatbot/flows/${id}/unpublish`).then(r => r.data))
export const useDeleteFlow = () => useFlowMutation((id: string) => api.delete(`/chatbot/flows/${id}`).then(r => r.data))

export function useTestFlow() {
  return useMutation({
    mutationFn: ({ id, message, state, timeout, versionId }: { id: string; message: string; state?: BotState | null; timeout?: boolean; versionId?: string }) =>
      api.post<ChatbotTestResult>(`/chatbot/flows/${id}/test`, { message, state, timeout, versionId }).then(r => r.data),
  })
}
