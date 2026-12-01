'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Settings2, Trash2, Copy, Phone, MessageCircle, Camera, RefreshCw, Puzzle } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import ExecutionHistory from '@/components/ExecutionHistory'
import { useWhatsappAccounts, useDisconnectWhatsapp, useMetaPages } from '@/hooks/useOrg'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import WhatsAppConnect from '@/components/WhatsAppConnect'
import LeadSheetsSection from '@/components/LeadSheetsSection'
import MailboxSection from '@/components/MailboxSection'
import { Button, Badge, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatPhone } from '@/components/ui'
import type { Integration } from '@/types/api'

type CatalogItem = {
  type: string
  name: string
  category: string
  desc: string
  color: string
  logo: string
  fields: Array<{ key: string; label: string; placeholder?: string; secret?: boolean; hint?: string }>
  inbound?: string
}

const CATALOG: CatalogItem[] = [
  {
    type: 'shopify', name: 'Shopify', category: 'E-commerce', color: '#96BF48', logo: 'S',
    desc: 'Trigger automations (and optional template messages) when orders are created, paid or fulfilled, or checkouts are abandoned.',
    fields: [
      { key: 'shopDomain', label: 'Shop domain', placeholder: 'your-store.myshopify.com' },
      { key: 'webhookSecret', label: 'Webhook signing secret', secret: true, hint: 'Shopify admin → Settings → Notifications → Webhooks. Used to verify requests.' },
    ],
    inbound: 'In Shopify, create webhooks (JSON) for orders/create, orders/paid, orders/fulfilled and checkouts/create pointing to this URL.',
  },
  {
    type: 'hubspot', name: 'HubSpot', category: 'CRM', color: '#FF7A59', logo: 'H',
    desc: 'Import HubSpot contacts with phone numbers and trigger “deal stage changed” automations from HubSpot workflows.',
    fields: [{ key: 'portalId', label: 'Portal ID', placeholder: '12345678' }],
    inbound: 'In a HubSpot workflow, add a “Send a webhook” action (POST) to this URL.',
  },
  {
    type: 'slack', name: 'Slack', category: 'Team', color: '#4A154B', logo: '#',
    desc: 'Post alerts to a Slack channel for new conversations, assignments, new leads and finished campaigns.',
    fields: [{ key: 'webhookUrl', label: 'Incoming webhook URL', placeholder: 'https://hooks.slack.com/services/…', hint: 'Create one under Slack → Apps → Incoming Webhooks.' }],
  },
  {
    type: 'zapier', name: 'Zapier', category: 'Automation', color: '#FF4A00', logo: 'Z',
    desc: 'Send workspace events to a Zapier “Catch Hook” trigger, and post order events back to ChatFlow.',
    fields: [{ key: 'hookUrl', label: 'Zapier catch hook URL', placeholder: 'https://hooks.zapier.com/hooks/catch/…' }],
    inbound: 'To send order events from Zapier, use a Webhooks by Zapier POST to this URL with JSON {"type":"order.shipped","phone":"+1…"}.',
  },
  {
    type: 'webhook', name: 'Custom webhook', category: 'Developer', color: '#6366F1', logo: '⚡',
    desc: 'POST every workspace event to your own endpoint, signed with your secret.',
    fields: [
      { key: 'url', label: 'Endpoint URL', placeholder: 'https://example.com/webhooks/chatflow' },
      { key: 'secret', label: 'Signing secret', secret: true, hint: 'Sent as X-ChatFlow-Signature (HMAC-SHA256 of timestamp + "." + body).' },
    ],
    inbound: 'You can also POST order events to this URL: {"type":"order.confirmed","phone":"+1…","templateName":"order_update","variables":["Jane"]}.',
  },
]

export default function Integrations() {
  const router = useRouter()
  const params = useSearchParams()
  const qc = useQueryClient()
  const isAdmin = useAuthStore(s => hasRole(s.user, 'ADMIN'))
  const { data: waAccounts = [], isLoading: waLoading } = useWhatsappAccounts()
  const { data: pages = [], isLoading: pagesLoading } = useMetaPages()
  const disconnectWa = useDisconnectWhatsapp()
  const [waOpen, setWaOpen] = useState(false)
  const [configuring, setConfiguring] = useState<CatalogItem | null>(null)

  const { data: integrations = [] } = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<Integration[]>('/integrations').then(r => r.data) })
  const byType = new Map(integrations.map(i => [i.type, i]))

  const startMeta = useMutation({
    mutationFn: () => api.get('/meta/oauth/start').then(r => r.data as { url: string }),
    onSuccess: d => {
      if (d?.url) window.location.href = d.url
    },
  })
  const disconnectPage = useMutation({
    mutationFn: (id: string) => api.delete(`/meta/pages/${id}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['meta-pages'] }),
  })
  const toggle = useMutation({
    mutationFn: ({ type, active }: { type: string; active: boolean }) => api.patch(`/integrations/${type}/toggle`, { active }).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['integrations'] }),
  })
  const remove = useMutation({
    mutationFn: (type: string) => api.delete(`/integrations/${type}`).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['integrations'] }),
  })

  // Result of the Meta OAuth redirect
  useEffect(() => {
    const connected = params.get('meta_connected')
    const error = params.get('meta_error')
    if (!connected && !error) return
    if (connected) {
      toast.success(`Connected ${params.get('pages') || 0} Facebook Page(s)`)
      const skipped = params.get('skipped')
      if (skipped) toast.error(`Already connected to another workspace: ${skipped}`)
      qc.invalidateQueries({ queryKey: ['meta-pages'] })
    }
    if (error) toast.error(`Meta connection failed: ${error}`)
    router.replace('/integrations')
  }, [params, router, qc])

  const activeWa = waAccounts.filter(a => a.status !== 'DISCONNECTED')

  return (
    <div className="page">
      <PageHeader title="Integrations" subtitle="Connect your messaging channels and the tools your team already uses" />

      <h2 className="section-title">Channels</h2>
      <div className="grid-cards" style={{ marginBottom: 32 }}>
        <section className="card">
          <div className="card-header">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
              <span className="logo-tile" style={{ background: '#25D366' }}><Phone size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="card-title">WhatsApp Business</div>
                <div className="text-xs text-secondary">QR Linked &amp; Cloud API numbers</div>
              </div>
            </div>
            {isAdmin && <Button size="sm" variant="primary" onClick={() => setWaOpen(true)}><Plus size={13} /> Connect</Button>}
          </div>
          {waLoading ? <Loading /> : !activeWa.length ? (
            <p className="text-sm text-secondary" style={{ padding: 18, lineHeight: 1.55 }}>No number connected yet. Connect your WhatsApp Business number via QR scan or Cloud API to receive and send messages.</p>
          ) : activeWa.map(a => (
            <div key={a.id} className="list-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="truncate" style={{ fontWeight: 500, fontSize: 13.5 }}>{a.displayName || formatPhone(a.phoneNumber)}</div>
                <div className="text-xs text-secondary tabular">
                  {formatPhone(a.phoneNumber)}
                  {a.qualityRating === 'QR_LINKED' ? ' · QR Linked' : a.qualityRating ? ` · Quality ${a.qualityRating.toLowerCase()}` : ''}
                </div>
              </div>
              <Badge color={a.status === 'CONNECTED' ? '#16A34A' : '#DC2626'} dot>{a.status.charAt(0) + a.status.slice(1).toLowerCase()}</Badge>
              {isAdmin && (
                <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} title="Disconnect" aria-label="Disconnect number" onClick={async () => (await confirmDialog({ title: 'Disconnect this number?', message: 'You will stop receiving and sending messages on it.', confirmLabel: 'Disconnect', danger: true })) && disconnectWa.mutate(a.id)}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </section>

        <section className="card">
          <div className="card-header">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
              <span className="logo-tile" style={{ background: '#0084FF', gap: 2 }}><Camera size={13} /><MessageCircle size={13} /></span>
              <div style={{ minWidth: 0 }}>
                <div className="card-title">Instagram & Messenger</div>
                <div className="text-xs text-secondary">Facebook Pages and linked Instagram accounts</div>
              </div>
            </div>
            {isAdmin && <Button size="sm" variant={pages.length ? 'secondary' : 'primary'} loading={startMeta.isPending} onClick={() => startMeta.mutate()}>{pages.length ? <RefreshCw size={13} /> : <Plus size={13} />} {pages.length ? 'Reconnect' : 'Connect'}</Button>}
          </div>
          {pagesLoading ? <Loading /> : !pages.length ? (
            <p className="text-sm text-secondary" style={{ padding: 18, lineHeight: 1.55 }}>Sign in with Facebook and choose the Pages to connect. Instagram must be a Business or Creator account linked to the Page.</p>
          ) : pages.map(p => (
            <div key={p.id} className="list-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="truncate" style={{ fontWeight: 500, fontSize: 13.5 }}>{p.pageName || p.pageId}</div>
                <div className="text-xs text-secondary">Messenger{p.instagramUsername ? ` · Instagram @${p.instagramUsername}` : ''}</div>
              </div>
              <Badge color={p.status === 'CONNECTED' ? '#16A34A' : p.status === 'ERROR' ? '#DC2626' : '#94A3B8'} dot>{p.status === 'ERROR' ? 'Webhook error' : p.status.charAt(0) + p.status.slice(1).toLowerCase()}</Badge>
              {isAdmin && p.status !== 'DISCONNECTED' && (
                <button type="button" className="icon-btn" style={{ color: 'var(--danger)' }} title="Disconnect" aria-label="Disconnect page" onClick={async () => (await confirmDialog({ title: `Disconnect ${p.pageName || 'this Page'}?`, confirmLabel: 'Disconnect', danger: true })) && disconnectPage.mutate(p.id)}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </section>
      </div>

      <h2 className="section-title"><Puzzle size={15} /> Apps</h2>
      <div className="grid-cards">
        {CATALOG.map(item => {
          const row = byType.get(item.type)
          return (
            <section key={item.type} className="card" style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <span className="logo-tile" style={{ background: item.color }}>{item.logo}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="text-xs text-secondary">{item.category}</div>
                  </div>
                  {row && <Badge color={row.isActive ? '#16A34A' : '#94A3B8'} dot>{row.isActive ? 'Active' : 'Paused'}</Badge>}
                </div>
                <p className="text-sm text-secondary" style={{ lineHeight: 1.55 }}>{item.desc}</p>
              </div>
              {isAdmin && (
                <div className="card-footer">
                  {row ? (
                    <>
                      <Button size="sm" onClick={() => setConfiguring(item)}><Settings2 size={13} /> Configure</Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate({ type: item.type, active: !row.isActive })}>{row.isActive ? 'Pause' : 'Enable'}</Button>
                      <button type="button" className="icon-btn" style={{ color: 'var(--danger)', marginLeft: 'auto' }} title="Remove" aria-label={`Remove ${item.name}`} onClick={async () => (await confirmDialog({ title: `Remove ${item.name}?`, confirmLabel: 'Remove', danger: true })) && remove.mutate(item.type)}>
                        <Trash2 size={14} />
                      </button>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => setConfiguring(item)}><Plus size={13} /> Connect</Button>
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>

      <WhatsAppConnect open={waOpen} onClose={() => setWaOpen(false)} />
      <MailboxSection />
      <LeadSheetsSection />
      {isAdmin && <div style={{ marginTop: 28 }}><h2 className="section-title">Webhook delivery history</h2><ExecutionHistory kind="deliveries" /></div>}
      {/* Keyed per integration so its form starts fresh, and refetches after saving don't clear the result */}
      {configuring && <IntegrationConfig key={configuring.type} item={configuring} existing={byType.get(configuring.type)} onClose={() => setConfiguring(null)} />}
    </div>
  )
}

function IntegrationConfig({ item, existing, onClose }: { item: CatalogItem; existing?: Integration; onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<Record<string, string>>(() =>
    existing?.config ? (Object.fromEntries(Object.entries(existing.config).filter(([, v]) => typeof v === 'string')) as Record<string, string>) : {},
  )
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<{ ingestUrl?: string } | null>(null)

  const save = useMutation({
    mutationFn: () => api.post<Integration>('/integrations', { type: item.type, name: item.name, config: form }).then(r => r.data),
    onSuccess: d => {
      qc.invalidateQueries({ queryKey: ['integrations'] })
      setSaved(d)
      toast.success(`${item.name} saved`)
    },
    onError: e => setError(getErrorMessage(e)),
    meta: { silent: true },
  })
  const rotate = useMutation({
    mutationFn: () => api.post<{ ingestUrl?: string }>(`/integrations/${item.type}/rotate-token`).then(r => r.data),
    onSuccess: d => {
      qc.invalidateQueries({ queryKey: ['integrations'] })
      setSaved(d)
      toast.success('New URL generated. Update it in the other system.')
    },
  })
  const ingestUrl = saved?.ingestUrl || existing?.ingestUrl

  return (
    <Modal
      open
      onClose={onClose}
      title={`${existing ? 'Configure' : 'Connect'} ${item.name}`}
      description={item.desc}
      width={600}
      footer={<><Button onClick={onClose}>{saved ? 'Done' : 'Cancel'}</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}
    >
      <ErrorText>{error}</ErrorText>
      {item.fields.map(f => (
        <Field key={f.key} label={f.label} hint={f.hint}>
          <input className="input" type={f.secret ? 'password' : 'text'} autoComplete="off" value={form[f.key] || ''} placeholder={f.placeholder} onChange={e => setForm({ ...form, [f.key]: e.target.value })} />
        </Field>
      ))}
      {item.inbound && (
        <div className="callout" style={{ marginTop: 8 }}>
          <div className="label">Inbound URL</div>
          {ingestUrl ? (
            <>
              <div className="copy-field" style={{ marginBottom: 6 }}>
                <input className="input" readOnly value={ingestUrl} onFocus={e => e.target.select()} />
                <Button aria-label="Copy inbound URL" onClick={() => navigator.clipboard.writeText(ingestUrl).then(() => toast.success('Copied'))}><Copy size={14} /></Button>
              </div>
              <div className="hint">{item.inbound} Keep this URL secret — it contains an access token.</div>
              <Button size="sm" variant="ghost" style={{ marginTop: 6 }} loading={rotate.isPending} onClick={() => rotate.mutate()}><RefreshCw size={12} /> Generate new URL</Button>
            </>
          ) : (
            <div className="hint">Save to generate your private inbound URL.</div>
          )}
        </div>
      )}
    </Modal>
  )
}
