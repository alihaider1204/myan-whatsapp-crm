'use client'

import { useState, FormEvent } from 'react'
import Link from 'next/link'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { ArrowRight, MailCheck } from 'lucide-react'
import { authActions } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import api, { getErrorMessage } from '@/lib/api'
import AuthShell, { authStyles } from '@/components/AuthShell'
import { Button, ErrorText, Field } from '@/components/ui'

type Mode = 'login' | 'register' | 'forgot'

const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/

function PasswordInput({ name, placeholder, autoComplete }: { name: string; placeholder: string; autoComplete: string }) {
  const [show, setShow] = useState(false)
  return (
    <div style={{ position: 'relative' }}>
      <input id={name} name={name} type={show ? 'text' : 'password'} placeholder={placeholder} autoComplete={autoComplete} className="input" style={{ paddingRight: 72 }} required />
      <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="auth-pw-toggle">
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}

export default function Auth() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const mode: Mode = pathname === '/register' ? 'register' : pathname === '/forgot' ? 'forgot' : 'login'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (loading) return
    const form = new FormData(e.currentTarget)
    const get = (k: string) => String(form.get(k) || '').trim()
    const email = get('email')
    const EMAIL_RULE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
    if (!EMAIL_RULE.test(email)) {
      setError('Please enter a valid email address (e.g. name@company.com).')
      return
    }
    setError(null)
    setLoading(true)
    let navigating = false
    try {
      if (mode === 'login') {
        const session = await authActions.login(email, String(form.get('password') || ''))
        const firstName = session?.user?.firstName?.trim()
        toast.success(firstName ? `Welcome back, ${firstName}` : 'Signed in successfully')
        const next = params.get('next')
        navigating = true
        router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard')
        return
      }
      if (mode === 'register') {
        const password = String(form.get('password') || '')
        if (!PASSWORD_RULE.test(password)) {
          setError('Password must be at least 8 characters and include a letter and a number.')
          return
        }
        if (!form.get('terms')) {
          setError('Please accept the Terms of Service and Privacy Policy.')
          return
        }
        await authActions.register({ email, password, firstName: get('firstName'), lastName: get('lastName'), orgName: get('company') })
        toast.success('Workspace created — check your email to verify')
        setDone(email)
        return
      }
      await api.post('/auth/forgot-password', { email })
      toast.info('If that email is registered, a password reset link has been sent')
      setDone(email)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      if (!navigating) setLoading(false)
    }
  }

  if (done && mode !== 'login') {
    return (
      <AuthShell variant={mode === 'register' ? 'register' : 'login'}>
        <div className="fade-in" style={{ textAlign: 'center' }}>
          <div style={{ width: 64, height: 64, borderRadius: 18, background: 'rgba(18,184,122,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
            <MailCheck size={28} color="#0A7B54" />
          </div>
          <h1 style={authStyles.h1}>Check your email</h1>
          <p style={authStyles.sub}>
            {mode === 'register' ? (
              <>Your account is ready. We sent a verification link to <strong>{done}</strong>. You can sign in now and verify later.</>
            ) : (
              <>If an account exists for <strong>{done}</strong>, you&apos;ll receive a link to reset your password within a few minutes.</>
            )}
          </p>
          <Button variant="primary" style={authStyles.submit} onClick={() => router.push('/login')}>
            Continue to sign in <ArrowRight size={18} strokeWidth={2.4} />
          </Button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell variant={mode === 'register' ? 'register' : 'login'}>
      {mode === 'login' && (
        <div className="fade-in">
          <h1 style={authStyles.h1}>Welcome back</h1>
          <p style={authStyles.sub}>Sign in to your workspace</p>
          <form onSubmit={onSubmit}>
            <ErrorText>{error}</ErrorText>
            <div className="field">
              <label htmlFor="email" className="label">Email address</label>
              <input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" className="input" required autoFocus />
            </div>
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="password" className="label">Password</label>
                <Link href="/forgot" className="auth-link" style={{ fontSize: 14, fontWeight: 600 }}>Forgot password?</Link>
              </div>
              <PasswordInput name="password" placeholder="Enter your password" autoComplete="current-password" />
            </div>
            <Button type="submit" variant="primary" loading={loading} style={authStyles.submit}>
              Sign in <ArrowRight size={18} strokeWidth={2.4} />
            </Button>
          </form>
          <div className="auth-switch" style={{ marginTop: 32, paddingTop: 28 }}>
            Don&apos;t have an account? <Link href="/register" className="auth-link">Start free trial</Link>
          </div>
        </div>
      )}

      {mode === 'register' && (
        <div className="fade-in">
          <h1 style={authStyles.h1}>Create your workspace</h1>
          <p style={authStyles.sub}>14-day free trial — no credit card required</p>
          <form onSubmit={onSubmit}>
            <ErrorText>{error}</ErrorText>
            <div className="form-row">
              <Field label="First name"><input name="firstName" autoComplete="given-name" className="input" required maxLength={80} /></Field>
              <Field label="Last name"><input name="lastName" autoComplete="family-name" className="input" required maxLength={80} /></Field>
            </div>
            <Field label="Work email"><input name="email" type="email" autoComplete="email" placeholder="you@company.com" className="input" required /></Field>
            <Field label="Company name"><input name="company" autoComplete="organization" placeholder="Acme Inc." className="input" required maxLength={120} /></Field>
            <Field label="Password" hint="At least 8 characters with a letter and a number.">
              <PasswordInput name="password" placeholder="Create a password" autoComplete="new-password" />
            </Field>
            <label className="auth-check">
              <input type="checkbox" name="terms" />
              <span>
                I agree to the <Link href="/terms" target="_blank" className="auth-link">Terms of Service</Link> and{' '}
                <Link href="/privacy" target="_blank" className="auth-link">Privacy Policy</Link>
              </span>
            </label>
            <Button type="submit" variant="primary" loading={loading} style={authStyles.submit}>
              Create account <ArrowRight size={18} strokeWidth={2.4} />
            </Button>
          </form>
          <div className="auth-switch">
            Already have an account? <Link href="/login" className="auth-link">Sign in</Link>
          </div>
        </div>
      )}

      {mode === 'forgot' && (
        <div className="fade-in">
          <h1 style={authStyles.h1}>Reset your password</h1>
          <p style={authStyles.sub}>Enter your email and we&apos;ll send you a reset link.</p>
          <form onSubmit={onSubmit}>
            <ErrorText>{error}</ErrorText>
            <Field label="Email address"><input name="email" type="email" autoComplete="email" placeholder="you@company.com" className="input" required autoFocus /></Field>
            <Button type="submit" variant="primary" loading={loading} style={authStyles.submit}>Send reset link</Button>
          </form>
          <div className="auth-switch">
            <Link href="/login" className="auth-link">← Back to sign in</Link>
          </div>
        </div>
      )}
    </AuthShell>
  )
}
