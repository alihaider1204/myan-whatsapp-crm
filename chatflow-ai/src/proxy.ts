import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

const APP_PREFIXES = [
  '/dashboard', '/inbox', '/contacts', '/campaigns', '/templates', '/chatbot', '/automation',
  '/broadcast', '/crm', '/teams', '/analytics', '/reports', '/integrations', '/billing',
  '/settings', '/help', '/onboarding', '/ceo', '/quotations', '/hr',
]

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  // The access token is short-lived; a refresh token means the session can be renewed client-side
  const hasSession = !!request.cookies.get('refresh_token')?.value || !!request.cookies.get('access_token')?.value

  const isAppRoute = APP_PREFIXES.some(p => pathname === p || pathname.startsWith(`${p}/`))
  if (isAppRoute && !hasSession) {
    const url = new URL('/login', request.url)
    url.searchParams.set('next', pathname + search)
    return NextResponse.redirect(url)
  }

  if ((pathname === '/login' || pathname === '/register') && hasSession) {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
}
