'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import api, { clearTokens, getRefreshToken, setLoggingOut, storeTokens } from '@/lib/api'
import { queryClient } from '@/lib/query-client'

export interface AuthUser {
  id: string
  email: string
  firstName: string
  lastName: string
  avatarUrl?: string | null
  emailVerified: boolean
  role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT' | string
  orgId: string
  orgName: string
  orgSlug: string
}

interface AuthState {
  user: AuthUser | null
  isAuthenticated: boolean
  setSession: (data: { user: AuthUser; accessToken: string; refreshToken: string }) => void
  clearAuth: () => void
  updateUser: (partial: Partial<AuthUser>) => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    set => ({
      user: null,
      isAuthenticated: false,

      setSession: ({ user, accessToken, refreshToken }) => {
        storeTokens(accessToken, refreshToken)
        // Never show cached data from a previous user/workspace
        queryClient.cancelQueries().catch(() => undefined)
        queryClient.clear()
        set({ user, isAuthenticated: true })
      },

      clearAuth: () => {
        clearTokens()
        queryClient.clear()
        set({ user: null, isAuthenticated: false })
      },

      updateUser: partial => set(state => ({ user: state.user ? { ...state.user, ...partial } : null })),
    }),
    {
      name: 'chatflow-auth',
      partialize: state => ({ user: state.user, isAuthenticated: state.isAuthenticated }),
    },
  ),
)

const ROLE_LEVEL: Record<string, number> = { OWNER: 4, ADMIN: 3, MANAGER: 2, AGENT: 1 }

/** True when the signed-in user has at least the given role. */
export function hasRole(user: AuthUser | null | undefined, role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT') {
  return (ROLE_LEVEL[user?.role || ''] || 0) >= ROLE_LEVEL[role]
}

export function useHasRole(role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT') {
  return useAuthStore(s => hasRole(s.user, role))
}

export const authActions = {
  async login(email: string, password: string) {
    setLoggingOut(false)
    const { data } = await api.post('/auth/login', { email, password })
    useAuthStore.getState().setSession(data)
    return data
  },

  async register(payload: { email: string; password: string; firstName: string; lastName: string; orgName: string }) {
    setLoggingOut(false)
    const { data } = await api.post('/auth/register', payload)
    return data
  },

  async acceptInvite(payload: { token: string; password: string; firstName?: string; lastName?: string }) {
    setLoggingOut(false)
    const { data } = await api.post('/auth/accept-invite', payload)
    useAuthStore.getState().setSession(data)
    return data
  },

  async switchOrg(orgId: string) {
    const { data } = await api.post('/auth/switch-org', { orgId })
    useAuthStore.getState().setSession(data)
    return data
  },

  async logout() {
    setLoggingOut(true)
    const refreshToken = getRefreshToken()
    await queryClient.cancelQueries().catch(() => undefined)
    try {
      await api.post('/auth/logout', { refreshToken })
    } catch {}
    useAuthStore.getState().clearAuth()
  },
}
