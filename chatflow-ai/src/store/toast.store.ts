'use client'

import { create } from 'zustand'
import { getErrorMessage } from '@/lib/api'

export type ToastKind = 'success' | 'error' | 'info'
export type Toast = { id: number; kind: ToastKind; message: string }

export const FLASH_TOAST_KEY = 'chatflow-flash-toast'
const DEDUP_WINDOW_MS = 2000
const FLASH_MAX_AGE_MS = 15_000

interface ToastState {
  toasts: Toast[]
  push: (kind: ToastKind, message: string) => void
  dismiss: (id: number) => void
}

let seq = 0
const recentMessages = new Map<string, number>()
const activeTimers = new Map<number, ReturnType<typeof setTimeout>>()

export const useToastStore = create<ToastState>(set => ({
  toasts: [],
  push: (kind, rawMessage) => {
    const message = String(rawMessage || '').trim()
    if (!message) return
    const now = Date.now()
    const key = `${kind}:${message}`
    const lastSeen = recentMessages.get(key)
    if (lastSeen && now - lastSeen < DEDUP_WINDOW_MS) return
    recentMessages.set(key, now)
    if (recentMessages.size > 40) {
      for (const [k, ts] of recentMessages.entries()) {
        if (now - ts >= DEDUP_WINDOW_MS) recentMessages.delete(k)
      }
    }
    const id = ++seq
    set(s => ({ toasts: [...s.toasts.slice(-4), { id, kind, message }] }))
    const timer = setTimeout(() => {
      activeTimers.delete(id)
      set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }))
    }, kind === 'error' ? 6000 : 3800)
    activeTimers.set(id, timer)
  },
  dismiss: id => {
    const timer = activeTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      activeTimers.delete(id)
    }
    set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }))
  },
}))

export function consumeFlashToast() {
  if (typeof window === 'undefined') return
  try {
    const raw = sessionStorage.getItem(FLASH_TOAST_KEY)
    if (!raw) return
    sessionStorage.removeItem(FLASH_TOAST_KEY)
    const parsed = JSON.parse(raw) as { kind?: ToastKind; message?: string; ts?: number }
    const kind: ToastKind = parsed?.kind === 'success' || parsed?.kind === 'error' || parsed?.kind === 'info' ? parsed.kind : 'info'
    if (parsed?.message && (!parsed.ts || Date.now() - parsed.ts < FLASH_MAX_AGE_MS)) {
      useToastStore.getState().push(kind, parsed.message)
    }
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

export const toast = {
  success: (message: string) => useToastStore.getState().push('success', message),
  info: (message: string) => useToastStore.getState().push('info', message),
  error: (errOrMessage: unknown, fallback?: string) =>
    useToastStore.getState().push('error', typeof errOrMessage === 'string' ? errOrMessage : getErrorMessage(errOrMessage, fallback)),
  /** Persists a toast across full-page navigations (sign out, workspace switch, session expiry). */
  flash: (kind: ToastKind, message: string) => {
    if (typeof window === 'undefined') return
    try {
      sessionStorage.setItem(FLASH_TOAST_KEY, JSON.stringify({ kind, message, ts: Date.now() }))
    } catch {
      // Ignore storage errors
    }
  },
}
