'use client'

import { useEffect, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSocketStore } from '@/store/socket.store'
import { useAuthStore } from '@/store/auth.store'
import { toast } from '@/store/toast.store'

export function SocketProvider({ children }: { children: ReactNode }) {
  const connect = useSocketStore(s => s.connect)
  const disconnect = useSocketStore(s => s.disconnect)
  const socket = useSocketStore(s => s.socket)
  const isAuthenticated = useAuthStore(s => s.isAuthenticated)
  const orgId = useAuthStore(s => s.user?.orgId)
  const qc = useQueryClient()

  useEffect(() => {
    if (isAuthenticated) connect()
    else disconnect()
  }, [isAuthenticated, orgId, connect, disconnect])

  // Reconnect with the new workspace's token when switching organisations
  useEffect(() => {
    return () => disconnect()
  }, [orgId, disconnect])

  useEffect(() => {
    if (!socket) return
    const onRevoked = (data: { orgId: string }) => {
      if (data?.orgId && data.orgId !== useAuthStore.getState().user?.orgId) return
      toast.error('Your access to this workspace was removed.')
      useAuthStore.getState().clearAuth()
      window.location.href = '/login'
    }
    const onPresence = () => qc.invalidateQueries({ queryKey: ['members'] })
    const onUnreadChange = () => qc.invalidateQueries({ queryKey: ['unread-count'] })
    socket.on('session:revoked', onRevoked)
    socket.on('presence:updated', onPresence)
    socket.on('message:inbound', onUnreadChange)
    socket.on('conversation:updated', onUnreadChange)
    socket.on('conversation:read', onUnreadChange)
    return () => {
      socket.off('session:revoked', onRevoked)
      socket.off('presence:updated', onPresence)
      socket.off('message:inbound', onUnreadChange)
      socket.off('conversation:updated', onUnreadChange)
      socket.off('conversation:read', onUnreadChange)
    }
  }, [socket, qc])

  return <>{children}</>
}
