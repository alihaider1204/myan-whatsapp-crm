'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import api from '@/lib/api'
import type { NotificationPage } from '@/types/api'
import { useSocketStore } from '@/store/socket.store'

export function useNotifications() {
  const qc = useQueryClient()
  const socket = useSocketStore(s => s.socket)
  const connected = useSocketStore(s => s.connected)

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<NotificationPage>('/notifications', { params: { limit: 30 } }).then(r => r.data),
    staleTime: 60_000,
    refetchInterval: connected ? false : 180_000,
    refetchIntervalInBackground: false,
    meta: { silent: true },
  })

  useEffect(() => {
    if (!socket) return
    const handler = () => qc.invalidateQueries({ queryKey: ['notifications'] })
    socket.on('notification:new', handler)
    return () => {
      socket.off('notification:new', handler)
    }
  }, [socket, qc])

  return query
}

export function useMarkNotificationRead() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silent: true },
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

export function useMarkAllRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.patch('/notifications/read-all').then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}
