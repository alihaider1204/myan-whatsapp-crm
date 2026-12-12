'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, ArrowRight, ArrowLeft, Building2, Smartphone, Rocket, FileText, UserPlus, Bot } from 'lucide-react'
import { useOrg, useUpdateOrg, useWhatsappAccounts } from '@/hooks/useOrg'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import WhatsAppConnect from '@/components/WhatsAppConnect'
import { Button, ErrorText, Field, Loading, Logo, formatPhone, Select } from '@/components/ui'
import { getErrorMessage } from '@/lib/api'

const STEPS = [
  { title: 'Workspace', desc: 'Name, time zone and currency', icon: Building2 },
  { title: 'Connect WhatsApp', desc: 'Add your WhatsApp Business number', icon: Smartphone },
  { title: 'Next steps', desc: 'Templates, team and chatbot', icon: Rocket },
]
const CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'PKR', 'BRL', 'MXN', 'IDR', 'NGN', 'ZAR', 'CAD', 'AUD']

function timezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Europe/London', 'America/New_York', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata']
  }
}

export default function Onboarding() {
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const isAdmin = hasRole(user, 'ADMIN')
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (user && !isAdmin) router.replace('/dashboard')
  }, [user, isAdmin, router])

  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)', display: 'flex', flexDirection: 'column' }}>
      <header style={{ height: 56, padding: '0 24px', borderBottom: '1px solid var(--border)', background: 'var(--card)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Logo size={28} />
          <span style={{ fontWeight: 600, fontSize: 15 }}>ChatFlow AI</span>
        </div>
        <Link href="/dashboard" className="btn btn-ghost btn-sm">Skip setup</Link>
      </header>

      <main style={{ flex: 1, width: '100%', maxWidth: 960, margin: '0 auto', padding: '40px 16px', display: 'flex', gap: 40, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <ol style={{ listStyle: 'none', padding: 0, margin: 0, width: 230, flexShrink: 0, display: 'grid', gap: 4, alignContent: 'start' }} aria-label="Setup steps">
          {STEPS.map((s, i) => {
            const done = step > i
            const current = step === i
            return (
              <li key={s.title} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 'var(--radius)', background: current ? 'var(--card)' : 'transparent', border: `1px solid ${current ? 'var(--border)' : 'transparent'}`, boxShadow: current ? 'var(--shadow-xs)' : 'none' }} aria-current={current ? 'step' : undefined}>
                <div style={{ width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: done ? 'var(--primary)' : current ? 'var(--primary-soft)' : 'var(--muted)', color: current ? 'var(--primary-text)' : 'var(--text-secondary)', fontSize: 12, fontWeight: 600, transition: 'background-color .15s ease' }}>
                  {done ? <Check size={14} color="#fff" /> : i + 1}
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: current ? 600 : 500, color: current || done ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{s.title}</div>
                  <div className="text-xs text-secondary">{s.desc}</div>
                </div>
              </li>
            )
          })}
        </ol>

        <section key={step} className="card fade-in" style={{ flex: 1, minWidth: 280, padding: 28 }}>
          {step === 0 && <WorkspaceStep onNext={() => setStep(1)} />}
          {step === 1 && <WhatsAppStep onBack={() => setStep(0)} onNext={() => setStep(2)} />}
          {step === 2 && <DoneStep onBack={() => setStep(1)} />}
        </section>
      </main>
    </div>
  )
}

function WorkspaceStep({ onNext }: { onNext: () => void }) {
  const { data: org, isLoading } = useOrg()
  const update = useUpdateOrg()
  const tzs = useMemo(() => timezones(), [])
  const browserTz = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' }
  }, [])
  const [edits, setEdits] = useState<{ name?: string; website?: string; timezone?: string; currency?: string }>({})
  const [error, setError] = useState<string | null>(null)

  if (isLoading || !org) return <Loading />
  const form = {
    name: edits.name ?? org.name ?? '',
    website: edits.website ?? org.website ?? '',
    timezone: edits.timezone ?? (org.timezone && org.timezone !== 'UTC' ? org.timezone : browserTz),
    currency: edits.currency ?? org.currency ?? 'USD',
  }
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdits(s => ({ ...s, [k]: e.target.value }))

  const submit = () => {
    setError(null)
    if (!form.name.trim()) return setError('Enter a workspace name')
    const website = form.website.trim()
    update.mutate(
      { name: form.name.trim(), website: website ? (/^https?:\/\//.test(website) ? website : `https://${website}`) : null, timezone: form.timezone, currency: form.currency },
      { onSuccess: () => { useAuthStore.getState().updateUser({ orgName: form.name.trim() }); onNext() }, onError: e => setError(getErrorMessage(e)) },
    )
  }

  return (
    <>
      <div className="eyebrow" style={{ marginBottom: 6 }}>Step 1 of 3</div>
      <h1 style={{ fontSize: 20, marginBottom: 6 }}>Set up your workspace</h1>
      <p className="text-sm text-secondary" style={{ marginBottom: 22, lineHeight: 1.55 }}>Business hours, reports and deal values use these settings. You can change them later in Settings.</p>
      <ErrorText>{error}</ErrorText>
      <Field label="Workspace name"><input className="input" value={form.name} maxLength={120} onChange={set('name')} placeholder="Acme Inc." /></Field>
      <Field label="Website (optional)"><input className="input" value={form.website} maxLength={300} onChange={set('website')} placeholder="acme.com" /></Field>
      <div className="form-row">
        <Field label="Time zone">
          <Select className="input" value={form.timezone} onChange={set('timezone')}>
            {(tzs.includes(form.timezone) ? tzs : [form.timezone, ...tzs]).map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
          </Select>
        </Field>
        <Field label="Currency">
          <Select className="input" value={form.currency} onChange={set('currency')}>
            {(CURRENCIES.includes(form.currency) ? CURRENCIES : [form.currency, ...CURRENCIES]).map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
        <Button variant="primary" loading={update.isPending} onClick={submit}>Continue <ArrowRight size={15} /></Button>
      </div>
    </>
  )
}

function WhatsAppStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { data: accounts = [], isLoading, refetch } = useWhatsappAccounts()
  const [open, setOpen] = useState(false)
  const connected = accounts.filter(a => a.status === 'CONNECTED')

  return (
    <>
      <div className="eyebrow" style={{ marginBottom: 6 }}>Step 2 of 3</div>
      <h1 style={{ fontSize: 20, marginBottom: 6 }}>Connect your WhatsApp number</h1>
      <p className="text-sm text-secondary" style={{ marginBottom: 18, lineHeight: 1.55 }}>
        You need a WhatsApp Business Platform (Cloud API) number in Meta Business Suite. Copy its phone number ID, WhatsApp Business Account ID and a permanent access token. We check the credentials with Meta before saving them.
      </p>
      {isLoading ? (
        <Loading />
      ) : connected.length ? (
        <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
          {connected.map(a => (
            <div key={a.id} className="callout callout-success" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Check size={16} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>{a.displayName || 'WhatsApp number'}</div>
                <div className="text-xs text-secondary tabular">{formatPhone(a.phoneNumber)}</div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <Button variant={connected.length ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
        <Smartphone size={15} /> {connected.length ? 'Connect another number' : 'Connect WhatsApp number'}
      </Button>
      <p className="text-sm text-secondary" style={{ marginTop: 14 }}>
        Using Instagram or Messenger instead? Connect them later from <Link href="/integrations" className="link">Integrations</Link>.
      </p>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border)', gap: 8, flexWrap: 'wrap' }}>
        <Button onClick={onBack}><ArrowLeft size={15} /> Back</Button>
        <Button variant={connected.length ? 'primary' : 'secondary'} onClick={onNext}>{connected.length ? 'Continue' : 'Do this later'} <ArrowRight size={15} /></Button>
      </div>
      <WhatsAppConnect open={open} onClose={() => setOpen(false)} onConnected={() => { refetch(); toast.success('You can now receive WhatsApp messages in the Inbox') }} />
    </>
  )
}

function DoneStep({ onBack }: { onBack: () => void }) {
  const router = useRouter()
  const next = [
    { icon: FileText, title: 'Create a message template', text: 'Needed to message customers first or after 24 hours.', href: '/templates?new=1' },
    { icon: UserPlus, title: 'Invite your team', text: 'Share the inbox and set up auto-assignment.', href: '/teams' },
    { icon: Bot, title: 'Build a chatbot', text: 'Answer common questions automatically.', href: '/chatbot' },
  ]
  return (
    <>
      <div className="eyebrow" style={{ marginBottom: 6 }}>Step 3 of 3</div>
      <h1 style={{ fontSize: 20, marginBottom: 6 }}>You’re ready to go</h1>
      <p className="text-sm text-secondary" style={{ marginBottom: 20 }}>Here’s what most teams do next.</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {next.map(n => (
          <Link key={n.title} href={n.href} className="card card-interactive" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 14 }}>
            <span className="stat-icon" style={{ width: 34, height: 34 }}><n.icon size={17} /></span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>{n.title}</div>
              <div className="text-sm text-secondary">{n.text}</div>
            </div>
            <ArrowRight size={15} color="var(--icon-color)" />
          </Link>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border)', gap: 8, flexWrap: 'wrap' }}>
        <Button onClick={onBack}><ArrowLeft size={15} /> Back</Button>
        <Button variant="primary" onClick={() => router.push('/dashboard')}>Go to dashboard <ArrowRight size={15} /></Button>
      </div>
    </>
  )
}
