'use client'

import { useSyncExternalStore } from 'react'

// Per-browser UI preferences in localStorage. Values written this session are also kept
// in memory so toggles still work when storage is blocked (private mode, disabled cookies).
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** Current value of a stored preference; null on the server and until set. */
export function usePref(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null)
}

export function setPref(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {}
  listeners.forEach(l => l())
}
