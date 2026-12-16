'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Plan, SubscriptionInfo } from '@/types/api'

export function useSubscription() {
  return useQuery({
    queryKey: ['subscription'],
    queryFn: () => api.get<SubscriptionInfo>('/billing/subscription').then(r => r.data),
    staleTime: 5 * 60_000,
    meta: { silent: true },
  })
}

export function usePlans() {
  return useQuery({ queryKey: ['plans'], queryFn: () => api.get<Plan[]>('/billing/plans').then(r => r.data), staleTime: 10 * 60_000 })
}

export function useCreateCheckout() {
  return useMutation({
    mutationFn: (plan: string) =>
      api
        .post<{ url?: string }>('/billing/checkout', {
          plan,
          successUrl: `${window.location.origin}/billing?success=1`,
          cancelUrl: `${window.location.origin}/billing?cancelled=1`,
        })
        .then(r => r.data),
    onSuccess: data => {
      if (data?.url) window.location.href = data.url
    },
  })
}

export function useBillingPortal() {
  return useMutation({
    mutationFn: () => api.post<{ url?: string }>('/billing/portal').then(r => r.data),
    onSuccess: data => {
      if (data?.url) window.location.href = data.url
    },
  })
}
