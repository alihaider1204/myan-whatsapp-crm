'use client'

import { create } from 'zustand'
import { io, Socket } from 'socket.io-client'
import { getAccessToken, refreshAccessToken } from '@/lib/api'

interface SocketState {
  socket: Socket | null
  connected: boolean
  connect: () => void
  disconnect: () => void
}

function socketUrl() {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL
  const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1'
  return api.replace(/\/api\/v1\/?$/, '')
}

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  connected: false,

  connect: () => {
    if (get().socket) return
    if (!getAccessToken() && typeof window === 'undefined') return

    const socket = io(socketUrl(), {
      // Read the token on every (re)connect so expired tokens are never reused
      auth: cb => cb({ token: getAccessToken() }),
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    })

    let refreshing = false
    const refreshAndReconnect = async () => {
      if (refreshing) return
      refreshing = true
      try {
        await refreshAccessToken()
        socket.connect()
      } catch {
        /* the API client redirects to login when the session is over */
      } finally {
        refreshing = false
      }
    }

    socket.on('connect', () => set({ connected: true }))
    socket.on('disconnect', reason => {
      set({ connected: false })
      // The server disconnects us when the token is invalid/expired
      if (reason === 'io server disconnect') refreshAndReconnect()
    })
    socket.on('auth:error', () => refreshAndReconnect())
    set({ socket })
  },

  disconnect: () => {
    get().socket?.disconnect()
    set({ socket: null, connected: false })
  },
}))
