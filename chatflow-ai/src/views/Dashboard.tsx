'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { MessageSquare, Inbox, UserPlus, CheckCircle2, Clock, Megaphone, Circle, CheckCircle, ArrowUpRight, FileWarning, Sparkles, Plus, TrendingUp, FileText, ShieldCheck, ListTodo, Building2, Briefcase, Wrench } from 'lucide-react'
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
  const monthlyHasData = (exec?.monthlyAcceptedSales || []).some(m => m.amount > 0)

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">{greeting}, {user?.firstName || 'there'}</h1>
          <div className="page-subtitle">
            {execScope === 'all' ? 'All Companies Group Rollup (converted to AED)' : `${user?.orgName || 'Workspace'} · Commercial & WhatsApp overview`}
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
          <Button variant="primary" size="sm" onClick={() => router.push('/quotations')}>
            <Plus size={14} /> Make a Quotation
          </Button>
        </div>
      </div>

      <GettingStarted />

      {/* 1-Click Quick Workspace Launchpad */}
      <div className="quick-strip" aria-label="Quick actions">
        {[
          { label: 'New Quotation', sub: 'Branded EN/AR PDF', icon: FileText, color: '#059669', href: '/quotations' },
          { label: 'WhatsApp Inbox', sub: `${k.openConversations ?? 0} open chats`, icon: MessageSquare, color: '#16A34A', href: '/inbox' },
          { label: 'Deals & Leads', sub: 'Pipeline & tasks', icon: Briefcase, color: '#2563EB', href: '/crm' },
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

      {exec && (
        <div style={{ marginBottom: 20, display: 'grid', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <div
              className="card card-interactive"
              onClick={() => router.push('/quotations')}
              style={{
                padding: '18px 20px',
                cursor: 'pointer',
                background: 'linear-gradient(135deg, #059669 0%, #047857 60%, #065F46 100%)',
                color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.12)',
                boxShadow: '0 8px 22px -8px rgba(5, 150, 105, 0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, opacity: 0.9, fontWeight: 500 }}>
                <span>Accepted sales ({exec.currency})</span>
                <TrendingUp size={15} />
              </div>
              <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>
                {formatMoney(exec.acceptedSales, exec.currency)}
              </div>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }}>
                {exec.acceptedCount} {exec.acceptedCount === 1 ? 'quotation' : 'quotations'} accepted · {exec.conversionRate}% conversion
              </div>
            </div>

            <div className="card card-interactive" onClick={() => router.push('/quotations')} style={{ padding: 18, cursor: 'pointer' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>
                <span>Quotation pipeline ({exec.currency})</span>
                <FileText size={15} />
              </div>
              <div className="tabular" style={{ fontSize: 24, fontWeight: 700, marginTop: 6, color: 'var(--text-primary)' }}>
                {formatMoney(exec.totalQuotationValue, exec.currency)}
              </div>
              <div className="text-xs" style={{ marginTop: 4, color: exec.canViewProfit ? 'var(--primary-text)' : 'var(--text-secondary)', fontWeight: exec.canViewProfit ? 600 : 400 }}>
                {exec.canViewProfit && exec.profitOnAccepted != null
                  ? `Profit on accepted: ${formatMoney(exec.profitOnAccepted, exec.currency)}`
                  : `${exec.openQuotations} open of ${exec.totalQuotationCount} total quotations`}
              </div>
            </div>

            <StatCard
              label="Pending discount approvals"
              icon={<ShieldCheck size={14} />}
              value={exec.pendingApprovals}
              sub={`${exec.openQuotations} open quotations`}
              onClick={() => router.push('/quotations')}
            />

            <StatCard
              label="Follow-up tasks"
              icon={<ListTodo size={14} />}
              value={exec.openTasks}
              sub={exec.overdueTasks > 0 ? `${exec.overdueTasks} overdue` : `${exec.totalLeads} total leads`}
              onClick={() => router.push('/crm?tab=tasks')}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            <Card title={`Accepted sales — last 6 months (${exec.currency})`} style={{ minWidth: 0 }}>
              {!monthlyHasData ? (
                <div style={{ height: 170, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  Mark sent quotations as Accepted to track monthly closed revenue here.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={170}>
                  <BarChart data={exec.monthlyAcceptedSales} margin={{ top: 6, right: 6, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={48} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: unknown) => [formatMoney(Number(val || 0), exec.currency), 'Accepted sales']}
                    />
                    <Bar dataKey="amount" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>

            {exec.scope === 'all' && exec.companies.length > 0 && (
              <Card
                title="Companies rollup (AED)"
                actions={<Badge color="#059669"><Building2 size={11} /> {exec.companies.length} companies</Badge>}
                padded={false}
                style={{ minWidth: 0 }}
              >
                <div className="table-wrap">
                  <table className="table table-compact" style={{ fontSize: 12.5 }}>
                    <thead>
                      <tr>
                        <th>Company</th>
                        <th style={{ textAlign: 'right' }}>Accepted</th>
                        <th style={{ textAlign: 'right' }}>Quoted</th>
                        {exec.canViewProfit && <th style={{ textAlign: 'right' }}>Profit</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {exec.companies.map(c => (
                        <tr key={c.id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{c.name}</div>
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
          </div>
        </div>
      )}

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
