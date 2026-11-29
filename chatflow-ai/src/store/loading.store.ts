'use client'

import { create } from 'zustand'

interface LoadingState {
  activeCount: number
  isLoading: boolean
  start: () => void
  done: () => void
  reset: () => void
}

// Some callers (e.g. patched history.pushState) may run inside React's
// insertion-effect timing, where synchronous state updates are disallowed.
// Deferring via a microtask keeps this store safe to call from anywhere.
const defer = (fn: () => void) => queueMicrotask(fn)

export const useLoadingStore = create<LoadingState>((set, get) => ({
  activeCount: 0,
  isLoading: false,

  start: () => {
    defer(() => set(state => ({ activeCount: state.activeCount + 1, isLoading: true })))
  },

  done: () => {
    defer(() => {
      const next = Math.max(0, get().activeCount - 1)
      set({ activeCount: next, isLoading: next > 0 })
    })
  },

  reset: () => defer(() => set({ activeCount: 0, isLoading: false })),
}))
