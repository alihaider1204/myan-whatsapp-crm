'use client'

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/ui'

export default function NotFound() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--background)', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 400 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}><Logo size={40} /></div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Error 404</div>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' }}>Page not found</h1>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.6 }}>The page you&apos;re looking for doesn&apos;t exist or may have moved.</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 24 }}>
          <Link href="/dashboard" className="btn btn-primary"><ArrowLeft size={15} /> Back to dashboard</Link>
          <Link href="/help" className="btn btn-secondary">Get help</Link>
        </div>
      </div>
    </div>
  )
}
