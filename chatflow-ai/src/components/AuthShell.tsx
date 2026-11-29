'use client'

import { ReactNode } from 'react'
import Link from 'next/link'
import { Inbox, Bot, Megaphone, ShieldCheck, Sparkles } from 'lucide-react'
import { displayFont, authBodyFont } from '@/lib/fonts'

const FEATURES = [
  { icon: Inbox, text: 'One shared inbox for WhatsApp, Instagram and Messenger' },
  { icon: Bot, text: 'No-code chatbots and automations that hand over to your team' },
  { icon: Megaphone, text: 'Broadcast campaigns with approved WhatsApp templates' },
  { icon: ShieldCheck, text: 'Role-based access, audit logs and opt-out handling built in' },
]

const STEPS = [
  { label: 'Connect your channels', color: '#1ED08A' },
  { label: 'Set up your workspace', color: '#5ED7D7' },
  { label: 'Reply and grow', color: '#B9A2FF' },
]

function ConversationPreview() {
  return (
    <div className="auth-card" style={{ maxWidth: 440, padding: 16 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <span style={{ width: 38, height: 38, borderRadius: '50%', background: '#D2F3E3', color: '#0A6B49', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>SA</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 700, color: '#fff' }}>
            <span>Sara Ahmed</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#8FA59B' }}>now</span>
          </span>
          <span style={{ display: 'block', fontSize: 13.5, color: '#B6C8BF', marginTop: 2 }}>Is the blue one still in stock?</span>
        </span>
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 14, background: '#1ED08A', color: '#04130D', fontSize: 12.5, fontWeight: 700, padding: '8px 14px', borderRadius: 999 }}>
        <Sparkles size={14} strokeWidth={2.4} />
        Suggested reply ready
      </div>
    </div>
  )
}

function SetupSteps() {
  return (
    <div className="auth-card" style={{ maxWidth: 460, padding: '20px 22px' }}>
      <div className="auth-display" style={{ fontSize: 17, fontWeight: 700, color: '#fff', letterSpacing: '-0.01em' }}>Live in an afternoon</div>
      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14.5, color: '#B6C8BF' }}>
        {STEPS.map((s, i) => (
          <div key={s.label} style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <span style={{ width: 26, height: 26, borderRadius: '50%', background: s.color, color: '#04130D', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{i + 1}</span>
            {s.label}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function AuthShell({ children, variant = 'login' }: { children: ReactNode; variant?: 'login' | 'register' }) {
  return (
    <div className={`auth-root ${displayFont.variable} ${authBodyFont.variable}`}>
      <section className="auth-brand">
        <Link href="/" className="auth-logo auth-display">
          <span className="auth-logo-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#04130D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 5h16v11H9l-5 4z" />
            </svg>
          </span>
          ChatFlow AI
        </Link>

        <div className="auth-hide-sm" style={{ maxWidth: 560 }}>
          <h1 className="auth-display auth-headline">
            Every customer conversation <span style={{ color: '#1ED08A' }}>in one place</span>
          </h1>
          <p style={{ fontSize: 18, lineHeight: 1.6, color: '#9FB4AA', margin: '22px 0 0', maxWidth: 460 }}>
            Reply faster, automate the repetitive work and keep your whole team in sync.
          </p>
          <ul style={{ listStyle: 'none', margin: '40px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                <span className="auth-feature-icon"><Icon size={20} color="#1ED08A" /></span>
                <span style={{ fontSize: 16, lineHeight: 1.5, color: '#DCE8E2' }}>{text}</span>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: 44 }}>{variant === 'register' ? <SetupSteps /> : <ConversationPreview />}</div>
        </div>

        <div className="auth-hide-sm" style={{ fontSize: 13.5, color: '#7F958B' }}>Built on the official WhatsApp Business Platform.</div>
      </section>

      <section className="auth-panel">
        <div className="auth-panel-inner" style={{ maxWidth: variant === 'register' ? 440 : 420 }}>
          {children}
          <div className="auth-legal">
            <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link>
          </div>
        </div>
      </section>
    </div>
  )
}

export const authStyles = {
  h1: { fontFamily: 'var(--font-display), var(--font-auth), sans-serif', fontWeight: 800, fontSize: 40, lineHeight: 1, letterSpacing: '-0.04em', color: '#0B1713', margin: 0 } as const,
  sub: { fontSize: 16.5, color: '#55665F', margin: '12px 0 32px', lineHeight: 1.5 } as const,
  submit: { width: '100%', height: 54, fontSize: 16 } as const,
}
