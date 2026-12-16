'use client'

import { useEffect } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[AppErrorBoundary]', error)
  }, [error])

  return (
    <div style={{ minHeight: '70vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div className="card" style={{ maxWidth: 420, width: '100%', padding: 28, textAlign: 'center' }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            margin: '0 auto 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(220, 38, 38, 0.1)',
            color: '#DC2626',
          }}
        >
          <AlertCircle size={22} />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>Something went wrong</h2>
        <p className="text-sm text-secondary" style={{ margin: '0 0 20px', lineHeight: 1.5 }}>
          An unexpected error interrupted this screen. Your saved data is unaffected.
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <Button variant="primary" onClick={() => reset()}>
            <RefreshCw size={14} /> Try again
          </Button>
          <Button variant="secondary" onClick={() => window.location.assign('/dashboard')}>
            Back to Dashboard
          </Button>
        </div>
      </div>
    </div>
  )
}
