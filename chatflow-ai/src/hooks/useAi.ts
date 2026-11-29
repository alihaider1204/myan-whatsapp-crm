'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import api from '@/lib/api'

export function useAiStatus() {
  return useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status').then(r => r.data), staleTime: 5 * 60_000, meta: { silent: true } })
}

export function useSuggestReply() {
  return useMutation({
    mutationFn: (conversationId: string) => api.post('/ai/suggest-reply', { conversationId }).then(r => r.data as string[]),
  })
}

export function useRewrite() {
  return useMutation({
    mutationFn: (data: { text: string; tone: string }) => api.post('/ai/rewrite', data).then(r => r.data.text as string),
  })
}

export function useTranslate() {
  return useMutation({
    mutationFn: (data: { text: string; language: string }) => api.post('/ai/translate', data).then(r => r.data.translation as string),
  })
}

export function useSummarize() {
  return useMutation({ mutationFn: (text: string) => api.post('/ai/summarize', { text }).then(r => r.data.summary as string) })
}
