'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Mail, ChevronDown, MessageCircle, FileText, Megaphone, Bot, Users, Puzzle } from 'lucide-react'
import { SUPPORT_EMAIL } from '@/components/LegalPage'
import { PageHeader, SearchInput } from '@/components/ui'

const GUIDES = [
  { icon: MessageCircle, title: 'Connect WhatsApp', text: 'Add your WhatsApp Business number and point Meta’s webhook at ChatFlow.', href: '/integrations' },
  { icon: FileText, title: 'Create templates', text: 'Templates must be approved by Meta before you can message customers first.', href: '/templates' },
  { icon: Megaphone, title: 'Send a campaign', text: 'Pick an approved template, choose contacts by tag and send now or later.', href: '/campaigns' },
  { icon: Bot, title: 'Build a chatbot', text: 'Answer common questions automatically and hand over to an agent.', href: '/chatbot' },
  { icon: Users, title: 'Invite your team', text: 'Give teammates roles and set how new chats are assigned.', href: '/teams' },
  { icon: Puzzle, title: 'Integrations', text: 'Connect Instagram, Messenger, Shopify and outbound webhooks.', href: '/integrations' },
]

const FAQ: Array<{ q: string; a: string }> = [
  { q: 'Why can’t I send a normal message to a customer?', a: 'WhatsApp only allows free-form messages within 24 hours of the customer’s last message. Outside that window you must send an approved template. The Inbox shows when the window has closed and lets you pick a template instead.' },
  { q: 'How long does template approval take?', a: 'Meta usually reviews templates within minutes, but it can take up to 24 hours. Use “Sync” on the Templates page to refresh statuses. If a template is rejected, the reason from Meta is shown and you can edit and resubmit it.' },
  { q: 'Why are messages not arriving in the Inbox?', a: 'Check that the webhook URL and verify token shown under Integrations → WhatsApp are set in your Meta app, and that the app is subscribed to the “messages” field. For Instagram and Messenger, reconnect the Page so it is subscribed again.' },
  { q: 'How do I import contacts?', a: 'On the Contacts page choose Import and upload a CSV with a phone column (international format, e.g. +14155550123). Optional columns: name, email, tags. The import report shows how many rows were created, updated or skipped (rows without a valid phone number are skipped).' },
  { q: 'What happens when a contact unsubscribes?', a: 'Unsubscribed contacts are excluded from campaigns and sequences automatically. You can still reply to them in the Inbox if they message you.' },
  { q: 'What can each role do?', a: 'Agents handle conversations, contacts and CRM. Managers can also run campaigns, templates, chatbots and automations. Admins manage the team, channels, integrations and settings. Only the owner manages billing.' },
  { q: 'How are conversations assigned?', a: 'Set up auto-assignment rules on the Team page: round-robin, least busy, or a specific person. A rule can be limited to agents who are online. Agents can change their status from the menu in the top bar.' },
  { q: 'How do I change my plan or download invoices?', a: 'Owners can upgrade, downgrade, update the card and download invoices from the Billing page.' },
  { q: 'How do I use the API?', a: 'Admins can create API keys under Settings → API keys. Send the key in the “X-API-Key” header. Keys can be revoked at any time.' },
]

export default function Help() {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<number | null>(0)
  const q = query.trim().toLowerCase()
  const faq = useMemo(() => (q ? FAQ.filter(f => (f.q + ' ' + f.a).toLowerCase().includes(q)) : FAQ), [q])

  return (
    <div className="page page-narrow">
      <PageHeader title="Help & support" subtitle="Guides, answers to common questions and a way to reach us" />

      <h2 className="section-title">Guides</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12, marginBottom: 28 }}>
        {GUIDES.map(g => (
          <Link key={g.title} href={g.href} className="card card-interactive" style={{ padding: 16, color: 'inherit', display: 'flex', gap: 12 }}>
            <span style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', flexShrink: 0 }}><g.icon size={16} /></span>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{g.title}</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 3, lineHeight: 1.5 }}>{g.text}</div>
            </div>
          </Link>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <h2 className="section-title" style={{ margin: 0 }}>Frequently asked questions</h2>
        <SearchInput className="search-sm" style={{ width: '100%', maxWidth: 280 }} placeholder="Search help" aria-label="Search help" value={query} onChange={setQuery} />
      </div>

      <div className="card" style={{ overflow: 'hidden', marginBottom: 20 }}>
        {!faq.length && <div className="text-sm text-secondary" style={{ padding: 20 }}>No answers match “{query}”. Contact us below and we’ll help.</div>}
        {faq.map((f, i) => {
          const expanded = q ? true : open === i
          return (
            <div key={f.q} style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(open === i ? null : i)}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '13px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}
              >
                {f.q}
                <ChevronDown size={16} color="var(--text-tertiary)" style={{ flexShrink: 0, transform: expanded ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }} />
              </button>
              {expanded && <div style={{ padding: '0 16px 16px', fontSize: 14, lineHeight: 1.6, color: 'var(--text-secondary)', maxWidth: 680 }}>{f.a}</div>}
            </div>
          )
        })}
      </div>

      <div className="card" style={{ padding: 18, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <span style={{ width: 36, height: 36, borderRadius: 8, background: 'var(--muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}><Mail size={17} /></span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Still need help?</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>Email us and include your workspace name. We usually reply within one business day.</div>
        </div>
        <a className="btn btn-primary" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ChatFlow support request')}`}>Email support</a>
      </div>
    </div>
  )
}
