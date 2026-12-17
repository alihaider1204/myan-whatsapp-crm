'use client'

import { useState, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import api, { getAccessToken, getRefreshToken } from '@/lib/api'
import { usePathname, useRouter } from 'next/navigation'
import { MailWarning } from 'lucide-react'
import Sidebar from './Sidebar'
import Navbar from './Navbar'
import PageLoader from './PageLoader'
import { useAuthStore, type AuthUser } from '@/store/auth.store'
import { setPref, usePref } from '@/lib/prefs'
import { useResendVerification } from '@/hooks/useAuth'
import { useSubscription } from '@/hooks/useBilling'
import { toast } from '@/store/toast.store'

function useIsMobile(breakpoint = 900) {
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`)
    const update = () => setMobile(mq.matches || window.innerWidth <= breakpoint)
    update()
    mq.addEventListener('change', update)
    window.addEventListener('resize', update)
    return () => {
      mq.removeEventListener('change', update)
      window.removeEventListener('resize', update)
    }
  }, [breakpoint])
  return mobile
}

function Banner({ tone, children }: { tone: 'warning' | 'danger'; children: ReactNode }) {
  return (
    <div role="status" className={`banner banner-${tone}`}>
      {children}
    </div>
  )
}

const emptySubscribe = () => () => {}

export default function Layout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const isMobile = useIsMobile()
  const isClient = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const user = useAuthStore(s => s.user)
  const hasCookie = isClient && (Boolean(getAccessToken()) || Boolean(getRefreshToken()))

  useEffect(() => {
    if (!getAccessToken() && !getRefreshToken()) {
      useAuthStore.getState().clearAuth()
      const next = pathname + (typeof window !== 'undefined' ? window.location.search : '')
      router.replace(`/login?next=${encodeURIComponent(next)}`)
    }
  }, [pathname, router])

  // Keep auth session synchronized across browser tabs (logout / account switch in another tab)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'chatflow-auth') return
      try {
        const parsed = e.newValue ? JSON.parse(e.newValue) : null
        const nextState = parsed?.state
        const current = useAuthStore.getState().user
        if (!nextState?.isAuthenticated || !nextState?.user) {
          useAuthStore.getState().clearAuth()
          toast.flash('info', 'Signed out in another tab')
          window.location.replace('/login')
          return
        }
        if (current && (nextState.user.id !== current.id || nextState.user.orgId !== current.orgId)) {
          window.location.reload()
        }
      } catch {
        window.location.reload()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const collapsed = usePref('chatflow-sidebar') === 'collapsed'
  const darkMode = usePref('chatflow-dark') === '1'
  // The mobile menu closes itself on navigation: it is only open on the page it was opened from
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null)
  const mobileOpen = menuOpenOn === pathname
  const resend = useResendVerification()
  const { data: billing } = useSubscription()
  const updateUser = useAuthStore(s => s.updateUser)

  // Keep role / verification status in sync with the server (e.g. after a role change)
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get<AuthUser>('/auth/me').then(r => r.data), enabled: hasCookie, staleTime: 5 * 60_000, meta: { silent: true } })
  useEffect(() => {
    if (me) updateUser({ role: me.role, emailVerified: me.emailVerified, firstName: me.firstName, lastName: me.lastName, avatarUrl: me.avatarUrl })
  }, [me, updateUser])

  if (!hasCookie) {
    return <PageLoader />
  }

  const toggleDark = (v: boolean) => {
    document.documentElement.classList.toggle('dark', v)
    setPref('chatflow-dark', v ? '1' : '0')
  }

  const toggleCollapsed = (v: boolean) => setPref('chatflow-sidebar', v ? 'collapsed' : 'open')

  const sidebarWidth = isMobile ? 0 : collapsed ? 66 : 254
  const sub = billing?.subscription
  const trialEnded = billing?.billingEnabled && sub?.status === 'TRIALING' && billing?.trialDaysLeft === 0
  const inactive = billing?.billingEnabled && !!sub && ['CANCELLED', 'INCOMPLETE', 'PAST_DUE'].includes(sub.status)

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--background)', maxWidth: '100vw', overflowX: 'hidden' }}>
      <Sidebar collapsed={collapsed} onCollapse={toggleCollapsed} mobileOpen={mobileOpen} onMobileClose={() => setMenuOpenOn(null)} isMobile={isMobile} />
      <div className="app-shell-main" style={{ flex: 1, marginLeft: sidebarWidth, transition: 'margin-left 0.2s ease', minWidth: 0 }}>
        <Navbar sidebarWidth={sidebarWidth} darkMode={darkMode} onDarkMode={toggleDark} onOpenMenu={() => setMenuOpenOn(pathname)} isMobile={isMobile} />
        <main style={{ paddingTop: 58, minHeight: '100vh' }}>
          {user && !user.emailVerified && (
            <Banner tone="warning">
              <MailWarning size={15} />
              <span style={{ flex: 1, minWidth: 200 }}>Please verify your email address ({user.email}).</span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={resend.isPending}
                onClick={() => resend.mutate(undefined, { onSuccess: d => toast.success(d?.message || 'Verification email sent') })}
              >
                Resend email
              </button>
            </Banner>
          )}
          {(trialEnded || inactive) && (
            <Banner tone="danger">
              <span style={{ flex: 1, minWidth: 200 }}>
                {trialEnded ? 'Your free trial has ended.' : sub?.status === 'PAST_DUE' ? 'Your last payment failed.' : 'Your subscription is not active.'} Sending messages and
                other changes are paused until you choose a plan.
              </span>
              <a href="/billing" className="btn btn-sm btn-danger">Go to billing</a>
            </Banner>
          )}
          <div className="page-enter">{children}</div>
        </main>
      </div>
    </div>
  )
}
