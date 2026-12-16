'use client'

import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useSocketStore } from '@/store/socket.store'
import type { Conversation, ConversationPage, MessagePage, Note, QueryParams } from '@/types/api'

const PAGE_SIZE = 30

export function useConversations(params?: QueryParams) {
  const connected = useSocketStore(s => s.connected)
  return useInfiniteQuery({
    queryKey: ['conversations', params],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.get<ConversationPage>('/conversations', { params: { ...params, page: pageParam, limit: PAGE_SIZE } }).then(r => r.data),
    getNextPageParam: last => (last.page < last.totalPages ? last.page + 1 : undefined),
    staleTime: 15_000,
    refetchInterval: connected ? false : 30_000,
    refetchIntervalInBackground: false,
  })
}

/** Lightweight count for badges (open conversations with unread messages). */
export function useUnreadCount() {
  const connected = useSocketStore(s => s.connected)
  return useQuery({
    queryKey: ['conversations', 'unread-count'],
    queryFn: () => api.get<ConversationPage>('/conversations', { params: { limit: 1 } }).then(r => r.data.unreadTotal),
    staleTime: 60_000,
    refetchInterval: connected ? false : 120_000,
    refetchIntervalInBackground: false,
    meta: { silent: true },
  })
}

export function useConversation(id: string | null) {
  return useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api.get<Conversation>(`/conversations/${id}`).then(r => r.data),
    enabled: !!id,
    staleTime: 20_000,
  })
}

export function useMessages(conversationId: string | null) {
  const connected = useSocketStore(s => s.connected)
  return useInfiniteQuery({
    queryKey: ['messages', conversationId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<MessagePage>(`/conversations/${conversationId}/messages`, { params: { limit: 40, before: pageParam } }).then(r => r.data),
    // Pages go backwards in time: the "next" page is older history
    getNextPageParam: last => (last.hasMore && last.data.length ? last.data[0].id : undefined),
    enabled: !!conversationId,
    staleTime: 15_000,
    refetchInterval: connected ? false : 30_000,
    refetchIntervalInBackground: false,
  })
}

export function useNotes(conversationId: string | null) {
  return useQuery({
    queryKey: ['notes', conversationId],
    queryFn: () => api.get<Note[]>(`/conversations/${conversationId}/notes`).then(r => r.data),
    enabled: !!conversationId,
  })
}

function useInvalidateConversation() {
  const qc = useQueryClient()
  return (conversationId?: string) => {
    if (conversationId) qc.invalidateQueries({ queryKey: ['messages', conversationId] })
    qc.invalidateQueries({ queryKey: ['conversations'] })
    if (conversationId) qc.invalidateQueries({ queryKey: ['conversation', conversationId] })
  }
}

export function useSendMessage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ conversationId, body }: { conversationId: string; body: string }) =>
      api.post(`/conversations/${conversationId}/messages/text`, { body }).then(r => r.data),
    onSuccess: (message, { conversationId }) => {
      if (message?.id) {
        qc.setQueryData<{ pages: MessagePage[]; pageParams: unknown[] }>(['messages', conversationId], old => {
          if (!old?.pages?.length) return old
          if (old.pages.some(p => p.data.some(m => m.id === message.id))) return old
          const pages = old.pages.map((p, idx) => (idx === 0 ? { ...p, data: [...p.data, message] } : p))
          return { ...old, pages }
        })
      }
    },
  })
}

export function useSendTemplateMessage() {
  const invalidate = useInvalidateConversation()
  return useMutation({
    mutationFn: ({ conversationId, templateId, variables }: { conversationId: string; templateId: string; variables: string[] }) =>
      api.post(`/conversations/${conversationId}/messages/template`, { templateId, variables }).then(r => r.data),
    onSettled: (_d, _e, { conversationId }) => invalidate(conversationId),
  })
}

export function useUploadMedia() {
  const invalidate = useInvalidateConversation()
  return useMutation({
    mutationFn: ({ conversationId, file, caption }: { conversationId: string; file: File; caption?: string }) => {
      const form = new FormData()
      form.append('file', file)
      if (caption) form.append('caption', caption)
      return api
        .post(`/conversations/${conversationId}/messages/upload`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })
        .then(r => r.data)
    },
    onSettled: (_d, _e, { conversationId }) => invalidate(conversationId),
  })
}

export function useStartConversation() {
  const invalidate = useInvalidateConversation()
  return useMutation({
    mutationFn: (data: { contactId: string; templateId: string; variables: string[] }) =>
      api.post<{ conversationId: string }>('/conversations/start', data).then(r => r.data),
    onSuccess: res => invalidate(res?.conversationId),
  })
}

export function useSendNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ conversationId, body }: { conversationId: string; body: string }) =>
      api.post(`/conversations/${conversationId}/messages/note`, { body }).then(r => r.data),
    onSuccess: (_, { conversationId }) => qc.invalidateQueries({ queryKey: ['notes', conversationId] }),
  })
}

function useConversationAction<T, R>(fn: (v: T) => Promise<R>, idOf: (v: T) => string) {
  const invalidate = useInvalidateConversation()
  return useMutation({ mutationFn: fn, onSuccess: (_d, v) => invalidate(idOf(v)) })
}

export function useAssignConversation() {
  return useConversationAction(
    ({ id, assigneeId }: { id: string; assigneeId: string | null }) => api.patch(`/conversations/${id}/assign`, { assigneeId }).then(r => r.data),
    v => v.id,
  )
}

export function useResolveConversation() {
  return useConversationAction((id: string) => api.patch(`/conversations/${id}/resolve`).then(r => r.data), id => id)
}

export function useReopenConversation() {
  return useConversationAction((id: string) => api.patch(`/conversations/${id}/reopen`).then(r => r.data), id => id)
}

export function usePinConversation() {
  return useConversationAction(
    ({ id, pin }: { id: string; pin: boolean }) => api.patch(`/conversations/${id}/pin`, { pin }).then(r => r.data),
    v => v.id,
  )
}

export function useMarkConversationRead() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silent: true },
    mutationFn: (id: string) => api.patch(`/conversations/${id}/read`).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['conversations'] })
    },
  })
}

export function useAddConversationLabel() {
  return useConversationAction(
    ({ id, labelId }: { id: string; labelId: string }) => api.post(`/conversations/${id}/labels/${labelId}`).then(r => r.data),
    v => v.id,
  )
}

export function useRemoveConversationLabel() {
  return useConversationAction(
    ({ id, labelId }: { id: string; labelId: string }) => api.delete(`/conversations/${id}/labels/${labelId}`).then(r => r.data),
    v => v.id,
  )
}
