'use client'

import { Suspense, useState, FormEvent } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import AuthShell, { authStyles } from '@/components/AuthShell'
import { Button, ErrorText, Field } from '@/components/ui'
import { useResetPassword } from '@/hooks/useAuth'
import { getErrorMessage } from '@/lib/api'
import { toast } from '@/store/toast.store'

function ResetPasswordForm() {
  const router = useRouter()
  const token = useSearchParams().get('token') || ''
  const reset = useResetPassword()
  const [error, setError] = useState<string | null>(null)

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const password = String(form.get('password') || '')
    if (password !== String(form.get('confirm') || '')) return setError('Passwords do not match')
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) return setError('Use at least 8 characters with a letter and a number')
    setError(null)
    reset.mutate(
      { token, password },
      {
        onSuccess: d => {
          toast.success(d?.message || 'Password updated')
          router.replace('/login')
        },
        onError: err => setError(getErrorMessage(err)),
      },
    )
  }

  if (!token) {
    return (
      <div>
        <h1 style={authStyles.h1}>Invalid link</h1>
        <p style={authStyles.sub}>This password reset link is missing its token. Request a new one.</p>
        <Link href="/forgot" className="btn btn-primary">Request new link</Link>
      </div>
    )
  }

  return (
    <div className="fade-in">
      <h1 style={authStyles.h1}>Choose a new password</h1>
      <p style={authStyles.sub}>Your new password must be different from the old one.</p>
      <form onSubmit={onSubmit}>
        <ErrorText>{error}</ErrorText>
        <Field label="New password" hint="At least 8 characters with a letter and a number.">
          <input name="password" type="password" autoComplete="new-password" className="input" required autoFocus />
        </Field>
        <Field label="Confirm password">
          <input name="confirm" type="password" autoComplete="new-password" className="input" required />
        </Field>
        <Button type="submit" variant="primary" loading={reset.isPending} style={authStyles.submit}>Update password</Button>
      </form>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <AuthShell>
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  )
}
