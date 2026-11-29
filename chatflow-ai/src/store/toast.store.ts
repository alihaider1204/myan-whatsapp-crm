'use client'

import { create } from 'zustand'
import { getErrorMessage } from '@/lib/api'

export type ToastKind = 'success' | 'error' | 'info'
export type Toast = { id: number; kind: ToastKind; message: string }

interface ToastState {
  toasts: Toast[]
  push: (kind: ToastKind, message: string) => void
  dismiss: (id: number) => void
}

let seq = 0

export const useToastStore = create<ToastState>(set => ({
  toasts: [],
  push: (kind, message) => {
    const id = ++seq
    set(s => ({ toasts: [...s.toasts.slice(-4), { id, kind, message }] }))
    setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'error' ? 6000 : 3500)
  },
  dismiss: id => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
}))

export const toast = {
  success: (message: string) => useToastStore.getState().push('success', message),
  info: (message: string) => useToastStore.getState().push('info', message),
  error: (errOrMessage: unknown, fallback?: string) =>
    useToastStore.getState().push('error', typeof errOrMessage === 'string' ? errOrMessage : getErrorMessage(errOrMessage, fallback)),
}
