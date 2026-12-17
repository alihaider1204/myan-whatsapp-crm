'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import {
  MessageSquare, Inbox, UserPlus, CheckCircle2, Clock, Megaphone, Circle, CheckCircle, ArrowUpRight,
  FileWarning, Sparkles, Plus, TrendingUp, FileText, ShieldCheck, Building2, Briefcase, Wrench,
} from 'lucide-react'
import api from '@/lib/api'
import { useDashboardAnalytics, AnalyticsRange } from '@/hooks/useAnalytics'
import { useConversations } from '@/hooks/useConversations'
import { useWhatsappAccounts, useMetaPages, useMembers } from '@/hooks/useOrg'
import { useTemplates } from '@/hooks/useTemplates'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { Avatar, Badge, Button, Card, Loading, StatCard, Tabs, formatMoney, timeAgo } from '@/components/ui'
import type { DashboardAnalytics, ExecutiveSummary } from '@/types/api'

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
]

const PRESENCE: Record<string, string> = { ONLINE: '#16A34A', BUSY: '#D97706', AWAY: '#98A2B3', OFFLINE: '#D0D5DD' }
const CHANNEL_COLOR: Record<string, string> = { instagram: 'var(--instagram)', messenger: 'var(--messenger)', whatsapp: 'var(--whatsapp)' }

const tooltipStyle = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12, boxShadow: 'var(--shadow-md)' }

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
      title="Workspace Setup Checklist"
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
  const isOwner = hasRole(user, 'OWNER')
  const [range, setRange] = useState<AnalyticsRange>('7d')
  const [execScope, setExecScope] = useState<'current' | 'all'>('current')
  const { data, isLoading, isFetching } = useDashboardAnalytics(range)
  const { data: exec } = useQuery({
    queryKey: ['executive-summary', execScope],
    queryFn: () => api.get<ExecutiveSummary>('/analytics/executive-summary', { params: { scope: execScope } }).then(r => r.data),
    staleTime: 2 * 60_000,
  })
  const recent = useConversations({})
  const recentConvos = (recent.data?.pages?.[0]?.data ?? []).slice(0, 6)
  const k: Partial<DashboardAnalytics['kpis'] & { documentsExpiring30?: number; incomingLeadsOnHold?: number }> = data?.kpis ?? {}
  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const todayLabel = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })

  const dailyEmpty = (data?.dailyMessages || []).every(d => !d.sent && !d.received)
  const channelTotal = (data?.channels || []).reduce((s, x) => s + x.count, 0) || 1
  const monthlyHasData = (exec?.monthlyAcceptedSales || []).some(m => m.amount > 0)
  const responseLabel =
    k.avgFirstResponseMinutes == null
      ? '—'
      : k.avgFirstResponseMinutes < 60
        ? `${Math.round(k.avgFirstResponseMinutes)}m`
        : `${(k.avgFirstResponseMinutes / 60).toFixed(1)}h`

  const actionTotal = (exec?.pendingApprovals ?? 0) + (exec?.overdueTasks ?? 0) + (k.documentsExpiring30 ?? 0)

  const pulseRows = [
    { label: 'Incoming leads on hold', value: k.incomingLeadsOnHold ?? 0, sub: 'AI triage waiting review', icon: Sparkles, color: '#7C3AED', href: '/crm?tab=incoming' },
    { label: 'Documents expiring (30d)', value: k.documentsExpiring30 ?? 0, sub: 'Visas, EIDs & licenses', icon: FileWarning, color: '#D97706', href: '/hr?tab=documents' },
    { label: 'Avg. first response', value: responseLabel, sub: `${k.resolvedConversations ?? 0} chats resolved`, icon: Clock, color: '#059669', href: '/reports' },
    { label: 'Messages received', value: (k.messagesReceived ?? 0).toLocaleString(), sub: `${(k.messagesSent ?? 0).toLocaleString()} sent`, icon: MessageSquare, color: '#2563EB', href: '/inbox' },
    { label: 'New contacts', value: (k.newContacts ?? 0).toLocaleString(), sub: `${(k.contactsTotal ?? 0).toLocaleString()} total CRM accounts`, icon: UserPlus, color: '#0891B2', href: '/contacts' },
    { label: 'Campaign messages', value: (data?.campaigns?.sentCount ?? 0).toLocaleString(), sub: `${k.campaignsRunning ?? 0} running now`, icon: Megaphone, color: '#4F46E5', href: '/campaigns' },
  ]

  return (
    <div className="page">
      {/* Executive Header */}
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{greeting}, {user?.firstName || 'there'}</h1>
            <Badge color="#059669">{todayLabel}</Badge>
          </div>
          <div className="page-subtitle">
            {execScope === 'all'
              ? 'All Companies Group Executive Rollup (normalized to AED)'
              : `${user?.orgName || 'Workspace'} · Sales pipeline, commercial billing & WhatsApp operations`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {isOwner && (
            <Tabs
              value={execScope}
              onChange={setExecScope}
              items={[
                { id: 'current', label: 'Current company' },
                { id: 'all', label: 'All companies (AED)' },
              ]}
              ariaLabel="Company scope"
            />
          )}
          <Tabs value={range} onChange={setRange} items={RANGES} ariaLabel="Date range" />
          <Button variant="primary" onClick={() => router.push('/quotations')}>
            <Plus size={15} /> Make a Quotation
          </Button>
        </div>
      </div>

      <GettingStarted />

      {/* Top 4 Executive KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))',
          gap: 14,
          marginBottom: 18,
          opacity: isFetching ? 0.75 : 1,
          transition: 'opacity 0.15s',
        }}
      >
        <div
          className="card card-interactive"
          onClick={() => router.push('/quotations')}
          style={{
            padding: '18px 20px',
            cursor: 'pointer',
            background: 'linear-gradient(135deg, #0F172A 0%, #064E3B 55%, #059669 100%)',
            color: '#FFFFFF',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 10px 24px -10px rgba(6, 78, 59, 0.5)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, opacity: 0.9, fontWeight: 500 }}>
            <span>Accepted Sales ({exec?.currency || 'AED'})</span>
            <span style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(255,255,255,0.14)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <TrendingUp size={15} />
            </span>
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: '-0.02em' }}>
            {formatMoney(exec?.acceptedSales ?? 0, exec?.currency || 'AED')}
          </div>
          <div style={{ fontSize: 12, opacity: 0.88, marginTop: 6 }}>
            {exec?.acceptedCount ?? 0} accepted · {exec?.conversionRate ?? 0}% quote conversion
          </div>
        </div>

        <StatCard
          label={`Quotation Pipeline (${exec?.currency || 'AED'})`}
          icon={<FileText size={15} />}
          value={formatMoney(exec?.totalQuotationValue ?? 0, exec?.currency || 'AED')}
          sub={
            exec?.canViewProfit && exec.profitOnAccepted != null
              ? `Est. profit on accepted: ${formatMoney(exec.profitOnAccepted, exec.currency)}`
              : `${exec?.openQuotations ?? 0} open of ${exec?.totalQuotationCount ?? 0} total quotes`
          }
          onClick={() => router.push('/quotations')}
        />

        <StatCard
          label="Open WhatsApp Chats"
          icon={<Inbox size={15} />}
          value={(k.openConversations ?? 0).toLocaleString()}
          sub={`${k.unassignedOpen ?? 0} unassigned · Avg reply ${responseLabel}`}
          onClick={() => router.push('/inbox')}
        />

        <StatCard
          label="Action Required"
          icon={<ShieldCheck size={15} />}
          value={actionTotal.toLocaleString()}
          sub={`${exec?.pendingApprovals ?? 0} approvals · ${exec?.overdueTasks ?? 0} overdue tasks · ${k.documentsExpiring30 ?? 0} docs`}
          onClick={() => router.push(exec?.pendingApprovals ? '/quotations?tab=approvals' : '/crm?tab=tasks')}
        />
      </div>

      {/* 1-Click Quick Workspace Launchpad */}
      <div className="quick-strip" aria-label="Quick actions">
        {[
          { label: 'New Quotation', sub: 'Branded EN/AR PDF', icon: FileText, color: '#059669', href: '/quotations' },
          { label: 'WhatsApp Inbox', sub: `${k.openConversations ?? 0} active chats`, icon: MessageSquare, color: '#16A34A', href: '/inbox' },
          { label: 'Deals & Pipeline', sub: `${exec?.totalLeads ?? 0} tracked leads`, icon: Briefcase, color: '#2563EB', href: '/crm' },
          { label: 'Orders & Invoices', sub: 'SO, Gate Pass & VAT', icon: TrendingUp, color: '#7C3AED', href: '/quotations?tab=orders' },
          { label: 'UAE HR Suite', sub: 'Letters, PRO & Roster', icon: ShieldCheck, color: '#D97706', href: hasRole(user, 'MANAGER') ? '/hr?tab=parity&sub=letters' : '/hr' },
          { label: 'Service & AMC', sub: 'Tickets & machines', icon: Wrench, color: '#0891B2', href: '/service' },
        ].map(item => {
          const Icon = item.icon
          return (
            <button key={item.label} type="button" className="quick-pill" onClick={() => router.push(item.href)}>
              <span className="quick-pill-icon" style={{ background: `${item.color}16`, color: item.color }}>
                <Icon size={16} />
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="truncate" style={{ display: 'block', lineHeight: 1.25 }}>{item.label}</span>
                <span className="quick-pill-sub truncate">{item.sub}</span>
              </span>
            </button>
          )
        })}
      </div>

      {isLoading ? (
        <Loading />
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {/* 2-Column Balanced Analytics Charts */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <Card
              title={`Monthly Accepted Sales (${exec?.currency || 'AED'})`}
              actions={<Link href="/quotations" className="link text-xs">View quotations</Link>}
              style={{ minWidth: 0 }}
            >
              {!monthlyHasData ? (
                <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  Mark sent quotations as Accepted to track monthly closed revenue here.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={exec?.monthlyAcceptedSales || []} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={48} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: unknown) => [formatMoney(Number(val || 0), exec?.currency || 'AED'), 'Accepted sales']}
                    />
                    <Bar dataKey="amount" fill="#059669" radius={[7, 7, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card
              title="WhatsApp Message Volume"
              actions={
                <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--primary)' }} /> Received</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }} /> Sent</span>
                </div>
              }
              style={{ minWidth: 0 }}
            >
              {dailyEmpty ? (
                <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>No messages in this period yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={(data?.dailyMessages || []).map(d => ({ ...d, label: range === 'today' ? 'Today' : new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }))} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="recv" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#059669" stopOpacity={0.22} /><stop offset="95%" stopColor="#059669" stopOpacity={0} /></linearGradient>
                      <linearGradient id="sent" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#4F46E5" stopOpacity={0.16} /><stop offset="95%" stopColor="#4F46E5" stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} minTickGap={20} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={40} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'var(--border-strong)' }} />
                    <Area type="monotone" dataKey="received" name="Received" stroke="#059669" fill="url(#recv)" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
                    <Area type="monotone" dataKey="sent" name="Sent" stroke="#4F46E5" fill="url(#sent)" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>

          {/* Group Companies Rollup (when All Companies scope is active) */}
          {exec?.scope === 'all' && exec.companies.length > 0 && (
            <Card
              title="Group Companies Rollup (AED)"
              actions={<Badge color="#059669"><Building2 size={11} /> {exec.companies.length} companies</Badge>}
              padded={false}
              style={{ minWidth: 0 }}
            >
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th style={{ textAlign: 'right' }}>Accepted</th>
                      <th style={{ textAlign: 'right' }}>Quoted</th>
                      {exec.canViewProfit && <th style={{ textAlign: 'right' }}>Est. Profit</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {exec.companies.map(c => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.name}</div>
                          <div className="text-xs text-secondary">{c.currency} · {c.quotationCount} {c.quotationCount === 1 ? 'quote' : 'quotes'}</div>
                        </td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(c.acceptedSales, 'AED')}</td>
                        <td className="tabular text-secondary" style={{ textAlign: 'right' }}>{formatMoney(c.quotationValue, 'AED')}</td>
                        {exec.canViewProfit && (
                          <td className="tabular" style={{ textAlign: 'right', color: 'var(--primary-text)', fontWeight: 600 }}>
                            {formatMoney(c.profitOnAccepted ?? 0, 'AED')}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* 3-Column Balanced Live Operations Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <Card title="Recent Conversations" actions={<Link href="/inbox" className="link text-xs">Open inbox</Link>} padded={false}>
              {!recentConvos.length && <div className="text-sm text-secondary" style={{ padding: 20 }}>No open conversations right now.</div>}
              {recentConvos.map(c => {
                const name = c.contact?.name || c.contact?.phone || 'Customer'
                return (
                  <Link key={c.id} href={`/inbox?c=${c.id}`} className="list-row" style={{ color: 'var(--text-primary)' }}>
                    <Avatar name={name} seed={c.contact?.id || c.id} size={34} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="truncate" style={{ fontSize: 13, fontWeight: c.unreadCount ? 600 : 500 }}>{name}</span>
                        {c.unreadCount > 0 && <span className="unread-pill">{c.unreadCount}</span>}
                      </div>
                      <div className="truncate" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 1 }}>{c.lastMessageText || 'No messages'}</div>
                    </div>
                    <span className="text-xs text-tertiary tabular" style={{ flexShrink: 0 }}>{c.lastMessageAt ? timeAgo(c.lastMessageAt) : ''}</span>
                  </Link>
                )
              })}
            </Card>

            <Card title="Team Activity" actions={<Link href="/teams" className="link text-xs">Manage team</Link>} padded={false}>
              {!(data?.topAgents || []).length && <div className="text-sm text-secondary" style={{ padding: 20 }}>No agent activity recorded in this period.</div>}
              {(data?.topAgents || []).map(m => {
                const name = `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() || m.user?.email
                return (
                  <div key={m.id} className="list-row">
                    <Avatar name={name} seed={m.user?.id || m.id} size={34} status={PRESENCE[m.presence] || PRESENCE.OFFLINE} />
                    <div className="truncate" style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500 }}>{name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'right', lineHeight: 1.4 }} className="tabular">
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{m.messagesSent}</span> sent<br />
                      <span style={{ color: 'var(--primary-text)', fontWeight: 600 }}>{m.resolved}</span> resolved
                    </div>
                  </div>
                )
              })}
              {(data?.channels || []).length > 0 && (
                <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border)', display: 'grid', gap: 8 }}>
                  <div className="eyebrow">Channel Breakdown</div>
                  {(data?.channels || []).map(ch => (
                    <div key={ch.channel} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                      <span className="channel-dot" style={{ background: CHANNEL_COLOR[ch.channel.toLowerCase()] || 'var(--primary)' }} />
                      <span style={{ textTransform: 'capitalize', flex: 1 }}>{ch.channel.toLowerCase()}</span>
                      <span className="tabular text-secondary">{Math.round((ch.count / channelTotal) * 100)}% ({ch.count})</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Operations Pulse" actions={<Link href="/reports" className="link text-xs">Full reports</Link>} padded={false}>
              {pulseRows.map(row => {
                const Icon = row.icon
                return (
                  <Link key={row.label} href={row.href} className="list-row" style={{ color: 'var(--text-primary)' }}>
                    <span style={{ width: 32, height: 32, borderRadius: 9, background: `${row.color}16`, color: row.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon size={15} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{row.label}</div>
                      <div className="text-xs text-secondary truncate">{row.sub}</div>
                    </div>
                    <span className="tabular" style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{row.value}</span>
                  </Link>
                )
              })}
              <div style={{ padding: '10px 18px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><CheckCircle2 size={13} color="var(--primary)" /> Resolved chats</span>
                <strong className="tabular" style={{ color: 'var(--text-primary)' }}>{(k.resolvedConversations ?? 0).toLocaleString()}</strong>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
