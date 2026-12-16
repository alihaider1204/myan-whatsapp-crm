import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios'
import Cookies from 'js-cookie'

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1'

const secure = typeof window !== 'undefined' && window.location.protocol === 'https:'
export const COOKIE_OPTS = { sameSite: 'strict' as const, secure }
const ACCESS_COOKIE = 'access_token'
const REFRESH_COOKIE = 'refresh_token'

export function getAccessToken() {
  return Cookies.get(ACCESS_COOKIE)
}

export function getRefreshToken() {
  return Cookies.get(REFRESH_COOKIE)
}

export function storeTokens(accessToken: string, refreshToken?: string) {
  Cookies.set(ACCESS_COOKIE, accessToken, { ...COOKIE_OPTS, expires: 1 / 96 }) // 15 minutes
  if (refreshToken) Cookies.set(REFRESH_COOKIE, refreshToken, { ...COOKIE_OPTS, expires: 7 })
}

export function clearTokens() {
  Cookies.remove(ACCESS_COOKIE)
  Cookies.remove(REFRESH_COOKIE)
}

const shownErrors = new WeakSet<object>()

/** True once an error's message has been turned into text for the UI (inline or toast). */
export function wasErrorShown(err: unknown) {
  return typeof err === 'object' && err !== null && shownErrors.has(err)
}

/** Human readable message from any API / network error. Marks the error as shown. */
export function getErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (typeof err === 'object' && err !== null) shownErrors.add(err)
  const e = err as AxiosError<{ message?: string | string[] }>
  const status = e?.response?.status
  const msg = e?.response?.data?.message
  if (Array.isArray(msg)) {
    const clean = Array.from(new Set(msg.map(m => String(m || '').trim()).filter(Boolean)))
    if (clean.length) return clean.join(' · ')
  }
  if (typeof msg === 'string' && msg.trim()) return msg.trim()
  if (e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT') return 'The request timed out. Please wait a moment and try again.'
  if (e?.code === 'ERR_NETWORK') return 'Unable to reach the server. Check your internet connection and try again.'
  if (status === 403) return 'You do not have permission to perform this action.'
  if (status === 404) return 'The requested record could not be found.'
  if (status === 413) return 'The uploaded file is too large. Please choose a smaller file.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status && status >= 502 && status <= 504) return 'The server is temporarily unavailable. Please try again shortly.'
  return (err as Error)?.message && !(err as Error).message.startsWith('Request failed') ? (err as Error).message : fallback
}

export const api = axios.create({
  baseURL: API_URL,
  timeout: 45_000,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (typeof window !== 'undefined') {
    const token = getAccessToken()
    if (token && config.headers && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

let refreshPromise: Promise<string> | null = null
let loggingOut = false

export function setLoggingOut(value: boolean) {
  loggingOut = value
}

/** Refreshes the access token once, even if many requests fail at the same time. */
export function refreshAccessToken(): Promise<string> {
  if (loggingOut) return Promise.reject(new Error('Logging out'))
  if (!refreshPromise) {
    const refreshToken = getRefreshToken()
    refreshPromise = (refreshToken
      ? axios.post(`${API_URL}/auth/refresh`, { refreshToken }, { timeout: 15_000 }).then(({ data }) => {
          storeTokens(data.accessToken, data.refreshToken)
          return data.accessToken as string
        })
      : Promise.reject(new Error('No refresh token'))
    ).finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

function redirectToLogin() {
  if (typeof window === 'undefined' || loggingOut) return
  clearTokens()
  try {
    localStorage.removeItem('chatflow-auth')
  } catch {}
  const path = window.location.pathname
  if (!['/login', '/register', '/forgot', '/reset-password', '/accept-invite', '/verify-email'].includes(path)) {
    try {
      sessionStorage.setItem(
        'chatflow-flash-toast',
        JSON.stringify({ kind: 'info', message: 'Your session expired — please sign in again', ts: Date.now() }),
      )
    } catch {}
    window.location.href = `/login?next=${encodeURIComponent(path + window.location.search)}`
  }
}

api.interceptors.response.use(
  res => res,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean }
    const isAuthCall = original?.url?.includes('/auth/login') || original?.url?.includes('/auth/refresh')
    if (error.response?.status === 401 && original && !original._retry && !isAuthCall) {
      original._retry = true
      try {
        const token = await refreshAccessToken()
        original.headers.Authorization = `Bearer ${token}`
        return api(original)
      } catch (refreshError) {
        redirectToLogin()
        return Promise.reject(refreshError)
      }
    }
    return Promise.reject(error)
  },
)

export default api
