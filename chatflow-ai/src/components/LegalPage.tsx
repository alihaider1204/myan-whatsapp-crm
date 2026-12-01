import Link from 'next/link'
import { ReactNode } from 'react'
import { Logo } from './ui'

export const COMPANY = process.env.NEXT_PUBLIC_COMPANY_NAME || 'MYAN Group CRM'
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'info@myangroup.com'

export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)' }}>
      <header style={{ borderBottom: '1px solid var(--border)', background: 'var(--card)', position: 'sticky', top: 0, zIndex: 10 }}>
        <div style={{ maxWidth: 760, margin: '0 auto', padding: '0 20px', height: 56, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, color: 'var(--text-primary)' }}>
            <Logo size={28} /> {COMPANY}
          </Link>
          <Link href="/login" className="btn btn-secondary btn-sm">Sign in</Link>
        </div>
      </header>
      <article className="legal" style={{ maxWidth: 760, margin: '0 auto', padding: '48px 20px 96px', color: 'var(--text-primary)', lineHeight: 1.7, fontSize: 15 }}>
        <h1 style={{ fontSize: 30, fontWeight: 600, marginBottom: 6, letterSpacing: '-0.02em' }}>{title}</h1>
        <p style={{ color: 'var(--text-secondary)', marginTop: 0, marginBottom: 32, fontSize: 13 }}>Last updated: {updated}</p>
        {children}
        <style>{`
          .legal h2 { font-size: 17px; font-weight: 600; margin: 32px 0 8px; letter-spacing: -0.01em; }
          .legal p { margin: 0 0 14px; color: var(--text-primary); }
          .legal ul { padding-left: 20px; margin: 0 0 14px; }
          .legal li { margin-bottom: 6px; }
          .legal a { color: var(--primary-text); font-weight: 500; }
          .legal a:hover { text-decoration: underline; }
        `}</style>
      </article>
    </div>
  )
}
