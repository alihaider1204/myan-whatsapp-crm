'use client'

import { memo, useEffect, useState } from 'react'
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react'
import { Button, Modal } from '@/components/ui'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'myan-pwa-dismissed-until'
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000 // 14 days

function isDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY)
    return raw ? Number(raw) > Date.now() : false
  } catch {
    return false
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return true
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return Boolean(nav.standalone) || window.matchMedia?.('(display-mode: standalone)').matches
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIos = /iPhone|iPad|iPod/i.test(ua)
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)
  return isIos && isSafari
}

export const PwaInstallManager = memo(function PwaInstallManager() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showIosBanner, setShowIosBanner] = useState(false)
  const [iosGuideOpen, setIosGuideOpen] = useState(false)
  const [offline, setOffline] = useState(false)
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    // Register network-first service worker for PWA installability & offline shell
    if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
    }

    const onOffline = () => setOffline(true)
    const onOnline = () => setOffline(false)
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)

    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      if (!isDismissedRecently() && !isStandaloneMode()) {
        setDeferredPrompt(e as BeforeInstallPromptEvent)
      }
    }
    const onAppInstalled = () => {
      setDeferredPrompt(null)
      setShowIosBanner(false)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onAppInstalled)

    // Schedule iOS Safari install prompt check asynchronously to avoid sync setState in effect
    let iosTimer: ReturnType<typeof setTimeout> | null = null
    if (isIosSafari() && !isStandaloneMode() && !isDismissedRecently()) {
      iosTimer = setTimeout(() => setShowIosBanner(true), 2500)
    }

    return () => {
      if (iosTimer) clearTimeout(iosTimer)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  const dismiss = () => {
    setDeferredPrompt(null)
    setShowIosBanner(false)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_TTL_MS))
    } catch {
      // ignore private browsing quota errors
    }
  }

  const handleInstall = async () => {
    if (!deferredPrompt) return
    setInstalling(true)
    try {
      await deferredPrompt.prompt()
      await deferredPrompt.userChoice
    } catch {
      // ignore user cancel
    } finally {
      setInstalling(false)
      setDeferredPrompt(null)
    }
  }

  return (
    <>
      {offline && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderRadius: 99,
            background: '#DC2626',
            color: '#FFFFFF',
            fontSize: 12.5,
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          }}
        >
          <WifiOff size={14} /> Offline — waiting for connection
        </div>
      )}

      {(deferredPrompt || showIosBanner) && !offline && (
        <div
          role="region"
          aria-label="Install MYAN CRM App"
          style={{
            position: 'fixed',
            bottom: 16,
            right: 16,
            zIndex: 85,
            maxWidth: 'calc(100vw - 32px)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'var(--card)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <Smartphone size={18} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.25, color: 'var(--text-primary)' }}>Install MYAN CRM</div>
            <div style={{ fontSize: 11.5, lineHeight: 1.3, color: 'var(--text-secondary)', marginTop: 1 }}>Quick GPS check-in &amp; field quotes</div>
          </div>
          {deferredPrompt ? (
            <Button size="sm" variant="primary" loading={installing} onClick={handleInstall}>
              <Download size={12} /> Install
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => setIosGuideOpen(true)}>
              <Share size={12} /> How to Add
            </Button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss install banner"
            onClick={dismiss}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <Modal
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title="Install MYAN CRM on iPhone / iPad"
        footer={<Button variant="primary" onClick={() => setIosGuideOpen(false)}>Got it</Button>}
      >
        <div style={{ display: 'grid', gap: 12 }} className="text-sm">
          <div>1. Tap the <strong>Share</strong> button at the bottom of Safari.</div>
          <div>2. Scroll down and tap <strong>Add to Home Screen</strong>.</div>
          <div>3. Tap <strong>Add</strong> — MYAN CRM will open full-screen like a native mobile app for instant GPS Check-In and Quotations.</div>
        </div>
      </Modal>
    </>
  )
})
