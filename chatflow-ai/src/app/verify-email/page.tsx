'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { CheckCircle2, XCircle } from 'lucide-react'
import AuthShell, { authStyles } from '@/components/AuthShell'
import { Spinner } from '@/components/ui'
import { useVerifyEmail } from '@/hooks/useAuth'
import { getErrorMessage } from '@/lib/api'
import { useAuthStore } from '@/store/auth.store'
import { toast } from '@/store/toast.store'

function VerifyEmail() {
  const token = useSearchParams().get('token') || ''
  const verify = useVerifyEmail()
  const isAuthenticated = useAuthStore(s => s.isAuthenticated)
  const updateUser = useAuthStore(s => s.updateUser)
  const [state, setState] = useState<'pending' | 'ok' | 'error'>(token ? 'pending' : 'error')
  const [message, setMessage] = useState(token ? '' : 'This verification link is missing its token.')
  const started = useRef(false)

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    verify.mutate(token, {
      onSuccess: () => {
        setState('ok')
        updateUser({ emailVerified: true })
        toast.success('Email verified successfully')
      },
      onError: err => {
        setState('error')
        setMessage(getErrorMessage(err))
      },
    })
  }, [token, verify, updateUser])

  return (
    <div className="fade-in" style={{ textAlign: 'center' }}>
      {state === 'pending' && (
        <>
          <Spinner size={32} />
          <p style={authStyles.sub}>Verifying your email…</p>
        </>
      )}
      {state === 'ok' && (
        <>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: 'var(--primary-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <CheckCircle2 size={26} color="var(--primary-text)" />
          </div>
          <h1 style={authStyles.h1}>Email verified</h1>
          <p style={authStyles.sub}>Thanks! Your email address is confirmed.</p>
          <Link href={isAuthenticated ? '/dashboard' : '/login'} className="btn btn-primary">
            {isAuthenticated ? 'Go to dashboard' : 'Sign in'}
          </Link>
        </>
      )}
      {state === 'error' && (
        <>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: 'rgba(220,38,38,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <XCircle size={26} color="var(--danger)" />
          </div>
          <h1 style={authStyles.h1}>Verification failed</h1>
          <p style={authStyles.sub}>{message}</p>
          <Link href={isAuthenticated ? '/dashboard' : '/login'} className="btn btn-primary">
            {isAuthenticated ? 'Back to dashboard' : 'Sign in to resend'}
          </Link>
        </>
      )}
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <VerifyEmail />
      </Suspense>
    </AuthShell>
  )
}
