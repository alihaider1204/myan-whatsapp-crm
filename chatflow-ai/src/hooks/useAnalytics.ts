'use client'

import { useQuery, keepPreviousData } from '@tanstack/react-query'
import api from '@/lib/api'
import type { CampaignStatusStats, ConversationStatusStats, DashboardAnalytics } from '@/types/api'

export type AnalyticsRange = 'today' | '7d' | '30d' | '90d'

export function useDashboardAnalytics(range: AnalyticsRange = '7d') {
  return useQuery({
    queryKey: ['analytics', 'dashboard', range],
    queryFn: () => api.get<DashboardAnalytics>('/analytics/dashboard', { params: { range } }).then(r => r.data),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
}

export function useCampaignStats(range: AnalyticsRange = '30d') {
  return useQuery({ queryKey: ['analytics', 'campaigns', range], queryFn: () => api.get<CampaignStatusStats[]>('/analytics/campaigns', { params: { range } }).then(r => r.data) })
}

export function useConversationStats(range: AnalyticsRange = '30d') {
  return useQuery({ queryKey: ['analytics', 'conversations', range], queryFn: () => api.get<ConversationStatusStats[]>('/analytics/conversations', { params: { range } }).then(r => r.data) })
}
