'use client'

import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import api from '@/lib/api'
import { authActions } from '@/store/auth.store'
import { toast } from '@/store/toast.store'

export function useLogin() {
  const router = useRouter()
  return useMutation({
    meta: { silent: true },
    mutationFn: ({ email, password }: { email: string; password: string }) => authActions.login(email, password),
    onSuccess: data => {
      const first = data?.user?.firstName?.trim()
      toast.success(first ? `Welcome back, ${first}` : 'Signed in successfully')
      router.push('/dashboard')
    },
  })
}

export function useRegister() {
  return useMutation({ meta: { silent: true }, mutationFn: authActions.register })
}

export function useLogout() {
  return useMutation({
    mutationFn: authActions.logout,
    onSettled: () => {
      toast.flash('info', 'Signed out safely')
      window.location.href = '/login'
    },
  })
}

export function useVerifyEmail() {
  return useMutation({
    meta: { silent: true },
    mutationFn: (token: string) => api.post('/auth/verify-email', { token }).then(r => r.data),
  })
}

export function useResendVerification() {
  return useMutation({ mutationFn: () => api.post('/auth/resend-verification').then(r => r.data) })
}

export function useForgotPassword() {
  return useMutation({
    meta: { silent: true },
    mutationFn: (email: string) => api.post('/auth/forgot-password', { email }).then(r => r.data),
  })
}

export function useResetPassword() {
  return useMutation({
    meta: { silent: true },
    mutationFn: ({ token, password }: { token: string; password: string }) =>
      api.post('/auth/reset-password', { token, password }).then(r => r.data),
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (data: { currentPassword: string; newPassword: string }) => api.post('/auth/change-password', data).then(r => r.data),
  })
}
