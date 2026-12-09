'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { MessageSquare, Inbox, UserPlus, CheckCircle2, Clock, Megaphone, Circle, CheckCircle, ArrowUpRight, FileWarning, Sparkles } from 'lucide-react'
import { useDashboardAnalytics, AnalyticsRange } from '@/hooks/useAnalytics'
import { useConversations } from '@/hooks/useConversations'
import { useWhatsappAccounts, useMetaPages, useMembers } from '@/hooks/useOrg'
import { useTemplates } from '@/hooks/useTemplates'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { Avatar, Card, Loading, StatCard, Tabs, timeAgo } from '@/components/ui'
import type { DashboardAnalytics } from '@/types/api'

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
]

const PRESENCE: Record<string, string> = { ONLINE: '#16A34A', BUSY: '#D97706', AWAY: '#98A2B3', OFFLINE: '#D0D5DD' }
const CHANNEL_COLOR: Record<string, string> = { instagram: 'var(--instagram)', messenger: 'var(--messenger)', whatsapp: 'var(--whatsapp)' }

const tooltipStyle = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, boxShadow: 'var(--shadow-md)' }

function GettingStarted() {
  const user = useAuthStore(s => s.user)
  const { data: wa = [] } = useWhatsappAccounts()
  const { data: pages = [] } = useMetaPages()
  const { data: tpl } = useTemplates({ limit: 1 })
  const { data: members = [] } = useMembers()
  const hasChannel = wa.some(a => a.status === 'CONNECTED') || pages.some(p => p.status === 'CONNECTED')
  const steps = [
    { done: hasChannel, label: 'Connect WhatsApp, Instagram or Messenger', href: '/integrations', admin: true },
    { done: (tpl?.total ?? 0) > 0, label: 'Create your first message template', href: '/templates?new=1' },
    { done: members.length > 1, label: 'Invite your team', href: '/teams', admin: true },
    { done: !!user?.emailVerified, label: 'Verify your email address', href: '/settings?section=profile' },
  ].filter(s => !s.admin || hasRole(user, 'ADMIN'))
  const remaining = steps.filter(s => !s.done)
  if (!remaining.length) return null
  const doneCount = steps.length - remaining.length
  return (
    <Card
      title="Get set up"
      actions={
        <>
          <span className="text-xs text-secondary">{doneCount} of {steps.length} complete</span>
          {hasRole(user, 'ADMIN') && !hasChannel && <Link href="/onboarding" className="btn btn-secondary btn-sm">Open setup guide</Link>}
        </>
      }
      style={{ marginBottom: 20 }}
      bodyStyle={{ padding: 12 }}
    >
      <div className="progress" style={{ margin: '4px 6px 12px' }}><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
        {steps.map(s => (
          <Link key={s.label} href={s.href} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 8, color: s.done ? 'var(--text-tertiary)' : 'var(--text-primary)', fontSize: 13, fontWeight: 500 }} className="nav-item">
            {s.done ? <CheckCircle size={16} color="var(--primary)" /> : <Circle size={16} color="var(--border-strong)" />}
            <span style={{ textDecoration: s.done ? 'line-through' : 'none', flex: 1 }}>{s.label}</span>
            {!s.done && <ArrowUpRight size={14} color="var(--text-tertiary)" />}
          </Link>
        ))}
      </div>
    </Card>
  )
}

export default function Dashboard() {
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const [range, setRange] = useState<AnalyticsRange>('7d')
  const { data, isLoading, isFetching } = useDashboardAnalytics(range)
  const recent = useConversations({})
  const recentConvos = (recent.data?.pages?.[0]?.data ?? []).slice(0, 6)
  const k: Partial<DashboardAnalytics['kpis'] & { documentsExpiring30?: number; incomingLeadsOnHold?: number }> = data?.kpis ?? {}
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  const kpis = [
    { label: 'Open conversations', value: k.openConversations, sub: `${k.unassignedOpen ?? 0} unassigned`, icon: Inbox, href: '/inbox' },
    { label: 'Incoming leads on hold', value: k.incomingLeadsOnHold ?? 0, sub: 'AI triage waiting review', icon: Sparkles, href: '/crm?tab=incoming' },
    { label: 'Documents to renew', value: k.documentsExpiring30 ?? 0, sub: 'Expired or within 30 days', icon: FileWarning, href: '/hr?tab=documents' },
    { label: 'Avg. first response', value: k.avgFirstResponseMinutes == null ? '—' : k.avgFirstResponseMinutes < 60 ? `${Math.round(k.avgFirstResponseMinutes)} min` : `${(k.avgFirstResponseMinutes / 60).toFixed(1)} h`, icon: Clock, href: '/reports' },
    { label: 'Resolved', value: k.resolvedConversations, icon: CheckCircle2, href: '/inbox' },
    { label: 'Messages received', value: k.messagesReceived, sub: `${(k.messagesSent ?? 0).toLocaleString()} sent`, icon: MessageSquare, href: '/inbox' },
    { label: 'New contacts', value: k.newContacts, sub: `${(k.contactsTotal ?? 0).toLocaleString()} total`, icon: UserPlus, href: '/contacts' },
    { label: 'Campaign messages', value: data?.campaigns?.sentCount ?? 0, sub: `${k.campaignsRunning ?? 0} sending now`, icon: Megaphone, href: '/campaigns' },
  ]

  const dailyEmpty = (data?.dailyMessages || []).every(d => !d.sent && !d.received)
  const channelTotal = (data?.channels || []).reduce((s, x) => s + x.count, 0) || 1

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">{greeting}, {user?.firstName || 'there'}</h1>
          <div className="page-subtitle">Here&apos;s how your workspace is doing.</div>
        </div>
        <Tabs value={range} onChange={setRange} items={RANGES} ariaLabel="Date range" />
      </div>

      <GettingStarted />

      {isLoading ? (
        <Loading />
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 20, opacity: isFetching ? 0.7 : 1, transition: 'opacity .15s' }}>
            {kpis.map(kpi => (
              <StatCard
                key={kpi.label}
                label={kpi.label}
                icon={<kpi.icon size={14} />}
                value={typeof kpi.value === 'number' ? kpi.value.toLocaleString() : kpi.value ?? 0}
                sub={kpi.sub}
                onClick={() => router.push(kpi.href)}
              />
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <Card
              title="Message volume"
              actions={
                <div style={{ display: 'flex', gap: 14, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--primary)' }} /> Received</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} /> Sent</span>
                </div>
              }
              style={{ gridColumn: 'span 2', minWidth: 0 }}
            >
              {dailyEmpty ? (
                <div style={{ height: 240, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>No messages in this period yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart data={(data?.dailyMessages || []).map(d => ({ ...d, label: range === 'today' ? 'Today' : new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }))} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="recv" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#059669" stopOpacity={0.18} /><stop offset="95%" stopColor="#059669" stopOpacity={0} /></linearGradient>
                      <linearGradient id="sent" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#4F46E5" stopOpacity={0.14} /><stop offset="95%" stopColor="#4F46E5" stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} minTickGap={20} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={40} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'var(--border-strong)' }} />
                    <Area type="monotone" dataKey="received" name="Received" stroke="#059669" fill="url(#recv)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    <Area type="monotone" dataKey="sent" name="Sent" stroke="#4F46E5" fill="url(#sent)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card title="Top agents" padded={false}>
              {!(data?.topAgents || []).length && <div className="text-sm text-secondary" style={{ padding: 18 }}>No activity yet.</div>}
              {(data?.topAgents || []).map(m => {
                const name = `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() || m.user?.email
                return (
                  <div key={m.id} className="list-row">
                    <Avatar name={name} seed={m.user?.id || m.id} size={32} status={PRESENCE[m.presence] || PRESENCE.OFFLINE} />
                    <div className="truncate" style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500 }}>{name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'right', lineHeight: 1.4 }} className="tabular">
                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{m.messagesSent}</span> sent<br />
                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{m.resolved}</span> resolved
                    </div>
                  </div>
                )
              })}
            </Card>

            <Card title="Recent conversations" actions={<Link href="/inbox" className="link text-xs">Open inbox</Link>} padded={false}>
              {!recentConvos.length && <div className="text-sm text-secondary" style={{ padding: 18 }}>No open conversations.</div>}
              {recentConvos.map(c => {
                const name = c.contact?.name || c.contact?.phone || 'Customer'
                return (
                  <Link key={c.id} href={`/inbox?c=${c.id}`} className="list-row" style={{ color: 'var(--text-primary)' }}>
                    <Avatar name={name} seed={c.contact?.id || c.id} size={32} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 13, fontWeight: c.unreadCount ? 600 : 500 }}>{name}</div>
                      <div className="truncate" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.lastMessageText || 'No messages'}</div>
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--text-tertiary)', flexShrink: 0 }}>{timeAgo(c.lastMessageAt)}</span>
                  </Link>
                )
              })}
            </Card>

            <Card title="Conversations by channel" actions={<Link href="/analytics" className="link text-xs">View analytics</Link>}>
              {!(data?.channels || []).length && <div className="text-sm text-secondary">No new conversations in this period.</div>}
              <div style={{ display: 'grid', gap: 14 }}>
                {(data?.channels || []).map(c => (
                  <div key={c.channel}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                      <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>{c.channel}</span>
                      <span className="tabular" style={{ color: 'var(--text-secondary)' }}>{c.count} · {Math.round((c.count / channelTotal) * 100)}%</span>
                    </div>
                    <div className="progress"><span style={{ width: `${(c.count / channelTotal) * 100}%`, background: CHANNEL_COLOR[c.channel] || 'var(--primary)' }} /></div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
