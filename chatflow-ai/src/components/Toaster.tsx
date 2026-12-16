'use client'

import { useEffect, useRef } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'
import { consumeFlashToast, toast, useToastStore } from '@/store/toast.store'

const STYLES = {
  success: { icon: CheckCircle2, color: 'var(--success)' },
  error: { icon: AlertCircle, color: 'var(--danger)' },
  info: { icon: Info, color: 'var(--info)' },
}

export default function Toaster() {
  const toasts = useToastStore(s => s.toasts)
  const dismiss = useToastStore(s => s.dismiss)
  const wasOffline = useRef(false)

  useEffect(() => {
    consumeFlashToast()
    const onOffline = () => {
      wasOffline.current = true
      toast.error('You are offline. Changes will wait until your connection returns.')
    }
    const onOnline = () => {
      if (wasOffline.current) {
        wasOffline.current = false
        toast.success('Connection restored')
      }
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  return (
    <div
      aria-live="polite"
      data-testid="toast-container"
      style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 1000, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 'calc(100vw - 40px)', width: 360 }}
    >
      {toasts.map(t => {
        const { icon: Icon, color } = STYLES[t.kind]
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            data-toast-kind={t.kind}
            className="fade-in"
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 10, padding: '11px 12px 11px 14px',
              background: 'var(--card)', color: 'var(--text-primary)', border: '1px solid var(--border)',
              borderLeft: `3px solid ${color}`,
              borderRadius: 10, boxShadow: 'var(--shadow-lg)', fontSize: 13, lineHeight: 1.45,
            }}
          >
            <Icon size={16} color={color} style={{ flexShrink: 0, marginTop: 1 }} />
            <span style={{ flex: 1, whiteSpace: 'pre-line', wordBreak: 'break-word' }}>{t.message}</span>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="icon-btn" style={{ width: 22, height: 22, borderRadius: 5, margin: '-2px -2px -2px 0' }}>
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
