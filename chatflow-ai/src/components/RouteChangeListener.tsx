'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useLoadingStore } from '@/store/loading.store'

let patched = false

/**
 * Detects client-side route transitions (Next.js App Router uses the
 * History API internally) and drives the global TopLoader accordingly.
 * Mounted once near the root of the app.
 */
export default function RouteChangeListener() {
  const pathname = usePathname()
  const prevPathname = useRef(pathname)
  const safetyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (patched) return
    patched = true

    const { start } = useLoadingStore.getState()

    const getNextPathname = (url: unknown): string | null => {
      if (!url) return null
      try {
        return new URL(String(url), window.location.origin).pathname
      } catch {
        return null
      }
    }

    const originalPush = window.history.pushState.bind(window.history)
    const originalReplace = window.history.replaceState.bind(window.history)

    window.history.pushState = function (...args) {
      const nextPath = getNextPathname(args[2])
      if (nextPath && nextPath !== window.location.pathname) start()
      return originalPush(...args)
    }
    window.history.replaceState = function (...args) {
      const nextPath = getNextPathname(args[2])
      if (nextPath && nextPath !== window.location.pathname) start()
      return originalReplace(...args)
    }

    const onPopState = () => {
      if (window.location.pathname !== prevPathname.current) start()
    }
    window.addEventListener('popstate', onPopState)

    return () => {
      window.removeEventListener('popstate', onPopState)
    }
  }, [])

  // When the pathname actually changes, the new route has committed —
  // finish the loading bar shortly after so it feels intentional, not instant.
  useEffect(() => {
    if (prevPathname.current !== pathname) {
      prevPathname.current = pathname
      const t = setTimeout(() => useLoadingStore.getState().done(), 180)
      return () => clearTimeout(t)
    }
  }, [pathname])

  // Safety net: never let the bar get stuck if navigation is cancelled/errors.
  useEffect(() => {
    const unsub = useLoadingStore.subscribe(state => {
      if (state.isLoading) {
        if (safetyTimeout.current) clearTimeout(safetyTimeout.current)
        safetyTimeout.current = setTimeout(() => useLoadingStore.getState().reset(), 6000)
      } else if (safetyTimeout.current) {
        clearTimeout(safetyTimeout.current)
        safetyTimeout.current = null
      }
    })
    return () => unsub()
  }, [])

  return null
}
