'use client'

import { Suspense, useState, FormEvent } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import AuthShell, { authStyles } from '@/components/AuthShell'
import { Button, ErrorText, Field, Loading } from '@/components/ui'
import api, { getErrorMessage } from '@/lib/api'
import { authActions } from '@/store/auth.store'
import { toast } from '@/store/toast.store'

function AcceptInvite() {
  const token = useSearchParams().get('token') || ''
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.get(`/auth/invite/${token}`).then(r => r.data),
    enabled: !!token,
    retry: false,
    meta: { silent: true },
  })

  if (!token) return <p style={authStyles.sub}>This invitation link is incomplete. Ask your admin to resend it.</p>
  if (invite.isLoading) return <Loading label="Checking invitation…" />
  if (invite.isError) {
    return (
      <div>
        <h1 style={authStyles.h1}>Invitation unavailable</h1>
        <p style={authStyles.sub}>{getErrorMessage(invite.error)}</p>
        <Link href="/login" className="btn btn-primary">Go to sign in</Link>
      </div>
    )
  }
  const data = invite.data

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const password = String(form.get('password') || '')
    if (!data.hasAccount) {
      if (password !== String(form.get('confirm') || '')) return setError('Passwords do not match')
      if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) return setError('Use at least 8 characters with a letter and a number')
    }
    setError(null)
    setLoading(true)
    try {
      await authActions.acceptInvite({
        token,
        password,
        firstName: String(form.get('firstName') || '').trim() || undefined,
        lastName: String(form.get('lastName') || '').trim() || undefined,
      })
      toast.flash('success', data?.orgName ? `Welcome to ${data.orgName}` : 'Invitation accepted')
      window.location.href = '/dashboard'
    } catch (err) {
      setError(getErrorMessage(err))
      setLoading(false)
    }
  }

  return (
    <div className="fade-in">
      <h1 style={authStyles.h1}>Join {data.orgName}</h1>
      <p style={authStyles.sub}>
        You&apos;ve been invited as <strong>{String(data.role).toLowerCase()}</strong> using <strong>{data.email}</strong>.
        {data.hasAccount ? ' Enter your existing password to accept.' : ' Create your account to get started.'}
      </p>
      <form onSubmit={onSubmit}>
        <ErrorText>{error}</ErrorText>
        {!data.hasAccount && (
          <div className="form-row">
            <Field label="First name"><input name="firstName" className="input" required maxLength={80} autoFocus /></Field>
            <Field label="Last name"><input name="lastName" className="input" maxLength={80} /></Field>
          </div>
        )}
        <Field label={data.hasAccount ? 'Your password' : 'Create password'} hint={data.hasAccount ? undefined : 'At least 8 characters with a letter and a number.'}>
          <input name="password" type="password" autoComplete={data.hasAccount ? 'current-password' : 'new-password'} className="input" required />
        </Field>
        {!data.hasAccount && (
          <Field label="Confirm password"><input name="confirm" type="password" autoComplete="new-password" className="input" required /></Field>
        )}
        <Button type="submit" variant="primary" loading={loading} style={authStyles.submit}>Accept invitation</Button>
      </form>
    </div>
  )
}

export default function AcceptInvitePage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <AcceptInvite />
      </Suspense>
    </AuthShell>
  )
}
