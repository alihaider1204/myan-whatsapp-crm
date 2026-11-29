'use client'

import { useEffect, useState } from 'react'
import { useLoadingStore } from '@/store/loading.store'

/**
 * Slim animated progress bar shown at the top of the viewport during
 * route transitions and async navigation — similar to Vercel/Linear/GitHub.
 */
export default function TopLoader() {
  const [visible, setVisible] = useState(() => useLoadingStore.getState().isLoading)
  const [progress, setProgress] = useState(() => (useLoadingStore.getState().isLoading ? 12 : 0))
  const [finishing, setFinishing] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    let hideTimeout: ReturnType<typeof setTimeout> | undefined
    let shown = useLoadingStore.getState().isLoading

    const creep = () => {
      clearInterval(timer)
      timer = setInterval(() => {
        setProgress(p => {
          if (p >= 88) return p
          // Ease out — fast at first, slows near the cap
          const increment = Math.max(0.5, (88 - p) * 0.06)
          return Math.min(88, p + increment)
        })
      }, 90)
    }

    const start = () => {
      clearTimeout(hideTimeout)
      shown = true
      setFinishing(false)
      setVisible(true)
      setProgress(12)
      creep()
    }

    // Finish the bar to 100%, then fade out
    const finish = () => {
      if (!shown) return
      clearInterval(timer)
      setProgress(100)
      setFinishing(true)
      hideTimeout = setTimeout(() => {
        shown = false
        setVisible(false)
        setFinishing(false)
        setProgress(0)
      }, 300)
    }

    if (shown) creep()
    const unsubscribe = useLoadingStore.subscribe((state, prev) => {
      if (state.isLoading !== prev.isLoading) (state.isLoading ? start : finish)()
    })
    return () => {
      unsubscribe()
      clearInterval(timer)
      clearTimeout(hideTimeout)
    }
  }, [])

  if (!visible) return null

  return (
    <div
      aria-hidden
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        height: 2,
        zIndex: 999,
        pointerEvents: 'none',
        background: 'transparent',
      }}
    >
      <div
        style={{
          height: '100%',
          width: `${progress}%`,
          background: 'var(--primary)',
          transition: finishing
            ? 'width 0.2s ease-out, opacity 0.3s ease-in 0.15s'
            : 'width 0.2s ease-out',
          opacity: finishing ? 0 : 1,
        }}
      />
    </div>
  )
}
