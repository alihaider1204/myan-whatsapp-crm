'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Campaign, CampaignPage, CampaignRecipient, CampaignStats, Paginated, QueryParams } from '@/types/api'

export function useCampaigns(params?: QueryParams) {
  return useQuery({
    queryKey: ['campaigns', params],
    queryFn: () => api.get<CampaignPage>('/campaigns', { params }).then(r => r.data),
    refetchInterval: q => (q.state.data?.data.some(c => c.status === 'RUNNING') ? 5000 : false),
  })
}

export function useCampaignStats(id: string | null) {
  return useQuery({
    queryKey: ['campaign-stats', id],
    queryFn: () => api.get<CampaignStats>(`/campaigns/${id}/stats`).then(r => r.data),
    enabled: !!id,
    refetchInterval: q => (q.state.data?.campaign.status === 'RUNNING' ? 4000 : false),
  })
}

export function useCampaignRecipients(id: string | null, params: QueryParams) {
  return useQuery({
    queryKey: ['campaign-recipients', id, params],
    queryFn: () => api.get<Paginated<CampaignRecipient>>(`/campaigns/${id}/recipients`, { params }).then(r => r.data),
    enabled: !!id,
  })
}

export type CampaignAudience = { contactIds?: string[]; tags?: string[]; leadStatus?: string; all?: boolean }
export type CampaignInput = { name?: string; templateId?: string; variables?: string[]; audience?: CampaignAudience }

function useCampaignMutation<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['campaigns'] })
      qc.invalidateQueries({ queryKey: ['campaign-stats'] })
    },
  })
}

export const useCreateCampaign = () => useCampaignMutation((data: CampaignInput) => api.post<Campaign>('/campaigns', data).then(r => r.data))
export const useUpdateCampaign = () => useCampaignMutation(({ id, ...data }: CampaignInput & { id: string }) => api.patch<Campaign>(`/campaigns/${id}`, data).then(r => r.data))
export const useSendCampaign = () => useCampaignMutation((id: string) => api.post(`/campaigns/${id}/send`).then(r => r.data))
export const usePauseCampaign = () => useCampaignMutation((id: string) => api.post(`/campaigns/${id}/pause`).then(r => r.data))
export const useResumeCampaign = () => useCampaignMutation((id: string) => api.post(`/campaigns/${id}/resume`).then(r => r.data))
export const useCancelCampaign = () => useCampaignMutation((id: string) => api.post(`/campaigns/${id}/cancel`).then(r => r.data))
export const useDeleteCampaign = () => useCampaignMutation((id: string) => api.delete(`/campaigns/${id}`).then(r => r.data))
export const useUnscheduleCampaign = () => useCampaignMutation((id: string) => api.post(`/campaigns/${id}/unschedule`).then(r => r.data))
export const useScheduleCampaign = () =>
  useCampaignMutation(({ id, scheduledAt }: { id: string; scheduledAt: string }) => api.post(`/campaigns/${id}/schedule`, { scheduledAt }).then(r => r.data))
export const useAddCampaignAudience = () =>
  useCampaignMutation(({ id, ...audience }: CampaignAudience & { id: string }) =>
    api.post(`/campaigns/${id}/contacts`, audience).then(r => r.data),
  )
