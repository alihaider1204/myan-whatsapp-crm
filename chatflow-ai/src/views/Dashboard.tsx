'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import {
  MessageSquare, UserPlus, Clock, FileWarning, Sparkles, Plus, TrendingUp, FileText,
  ShieldCheck, Building2, Briefcase, Wrench, ArrowRight,
} from 'lucide-react'
import api from '@/lib/api'
import { useDashboardAnalytics, AnalyticsRange } from '@/hooks/useAnalytics'
import { useConversations } from '@/hooks/useConversations'
import { useWhatsappAccounts, useMetaPages, useMembers } from '@/hooks/useOrg'
import { useTemplates } from '@/hooks/useTemplates'
import { useAuthStore, hasRole } from '@/store/auth.store'
import { Avatar, Badge, Button, Card, Loading, Tabs, formatMoney, timeAgo } from '@/components/ui'
import {
  ActionPillsKpiCard,
  AvatarStackKpiCard,
  CompactSetupStrip,
  HeroSalesKpiCard,
  OperationsPulseRow,
  SegmentedBarKpiCard,
} from '@/components/dashboard/DashboardWidgets'
import type { DashboardAnalytics, ExecutiveSummary } from '@/types/api'

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
]

const PRESENCE: Record<string, string> = { ONLINE: '#16A34A', BUSY: '#D97706', AWAY: '#98A2B3', OFFLINE: '#D0D5DD' }
const ACTIVITY_DOTS = ['#10B981', '#3B82F6', '#8B5CF6', '#F59E0B', '#06B6D4', '#64748B']

const darkTooltipStyle = {
  background: '#0F172A',
  color: '#FFFFFF',
  border: '1px solid #1E293B',
  borderRadius: 10,
  fontSize: 12,
  boxShadow: '0 12px 24px -6px rgba(15, 23, 42, 0.35)',
}

const lightTooltipStyle = {
  background: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: 10,
  fontSize: 12,
  boxShadow: 'var(--shadow-md)',
}

function DashboardSetupStrip() {
  const user = useAuthStore(s => s.user)
  const { data: wa = [] } = useWhatsappAccounts()
  const { data: pages = [] } = useMetaPages()
  const { data: tpl } = useTemplates({ limit: 1 })
  const { data: members = [] } = useMembers()
  const hasChannel = wa.some(a => a.status === 'CONNECTED') || pages.some(p => p.status === 'CONNECTED')
  const steps = [
    { done: hasChannel, label: 'Connect WhatsApp', href: '/integrations', admin: true },
    { done: (tpl?.total ?? 0) > 0, label: 'Create message template', href: '/templates?new=1' },
    { done: members.length > 1, label: 'Invite your team', href: '/teams', admin: true },
    { done: !!user?.emailVerified, label: 'Verify email', href: '/settings?section=profile' },
  ].filter(s => !s.admin || hasRole(user, 'ADMIN'))
  const nextStep = steps.find(s => !s.done)?.href || '/onboarding'
  return <CompactSetupStrip steps={steps} continueHref={nextStep} />
}

export default function Dashboard() {
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const isOwner = hasRole(user, 'OWNER')
  const [range, setRange] = useState<AnalyticsRange>('30d')
  const [execScope, setExecScope] = useState<'current' | 'all'>('current')

  const { data, isLoading, isFetching } = useDashboardAnalytics(range)
  const { data: exec } = useQuery({
    queryKey: ['executive-summary', execScope],
    queryFn: () => api.get<ExecutiveSummary>('/analytics/executive-summary', { params: { scope: execScope } }).then(r => r.data),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
  const { data: members = [] } = useMembers()
  const recent = useConversations({})
  const recentConvos = (recent.data?.pages?.[0]?.data ?? []).slice(0, 5)

  const k: Partial<DashboardAnalytics['kpis'] & { documentsExpiring30?: number; incomingLeadsOnHold?: number; activeAmcContracts?: number }> = data?.kpis ?? {}
  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const todayLabel = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })

  const dailyMessages = useMemo(
    () =>
      (data?.dailyMessages || []).slice(-7).map(d => ({
        ...d,
        label: range === 'today' ? 'Today' : new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short' }),
      })),
    [data?.dailyMessages, range],
  )
  const dailyEmpty = dailyMessages.every(d => !d.sent && !d.received)
  const monthlyData = useMemo(() => exec?.monthlyAcceptedSales || [], [exec?.monthlyAcceptedSales])
  const monthlyHasData = monthlyData.some(m => m.amount > 0)
  const sparkPoints = useMemo(() => monthlyData.map(m => m.amount), [monthlyData])

  const responseLabel =
    k.avgFirstResponseMinutes == null
      ? '—'
      : k.avgFirstResponseMinutes < 60
        ? `${Math.round(k.avgFirstResponseMinutes)}m`
        : `${(k.avgFirstResponseMinutes / 60).toFixed(1)}h`

  const assignedChats = Math.max(0, (k.openConversations ?? 0) - (k.unassignedOpen ?? 0))
  const actionTotal = (exec?.pendingApprovals ?? 0) + (exec?.overdueTasks ?? 0) + (k.documentsExpiring30 ?? 0)
  const activeAvatars = useMemo(
    () =>
      members
        .filter(m => m.status === 'ACTIVE')
        .map(m => ({ id: m.userId, name: `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() || m.user?.email || 'Agent' })),
    [members],
  )

  const breakdown = exec?.statusBreakdown
  const pipelineSegments = [
    { label: 'Draft', pct: breakdown?.draftPct ?? 0, color: '#64748B' },
    { label: 'Sent', pct: breakdown?.sentPct ?? 0, color: '#10B981' },
    { label: 'Won', pct: breakdown?.acceptedPct ?? 0, color: '#6366F1' },
  ]

  const quickActions = [
    { label: 'New Quotation', icon: FileText, color: '#059669', href: '/quotations' },
    { label: `WhatsApp Inbox${(k.openConversations ?? 0) > 0 ? ` (${k.openConversations})` : ''}`, icon: MessageSquare, color: '#16A34A', href: '/inbox' },
    { label: 'Deals & Leads', icon: Briefcase, color: '#6366F1', href: '/crm' },
    { label: 'Orders & AR', icon: TrendingUp, color: '#2563EB', href: '/quotations?tab=orders' },
    { label: 'UAE HR Suite', icon: ShieldCheck, color: '#7C3AED', href: hasRole(user, 'MANAGER') ? '/hr?tab=parity&sub=letters' : '/hr' },
    { label: 'Service & AMC', icon: Wrench, color: '#0891B2', href: '/service' },
  ]

  return (
    <div className="page">
      {/* Executive Greeting & Inline Scope/Range Controls */}
      <div className="page-header" style={{ marginBottom: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{greeting}, {user?.firstName || 'there'}</h1>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 500,
                padding: '3px 9px',
                borderRadius: 999,
                background: 'var(--card)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {todayLabel}
            </span>
          </div>
          <div className="page-subtitle">
            {execScope === 'all'
              ? 'All Companies Group Executive Rollup (converted to AED)'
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
            <Plus size={15} /> Quick New
          </Button>
        </div>
      </div>

      {/* Compact 1-Line Workspace Setup Strip */}
      <DashboardSetupStrip />

      {/* 4-Column Rich Executive KPI Cards (Exact Reference Match) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: 14,
          marginBottom: 16,
          opacity: isFetching ? 0.82 : 1,
          transition: 'opacity 0.14s ease',
        }}
      >
        <HeroSalesKpiCard
          label={`Accepted Sales (${exec?.currency || 'AED'})`}
          value={formatMoney(exec?.acceptedSales ?? 0, exec?.currency || 'AED')}
          badgeText={`${exec?.conversionRate ?? 0}% conversion`}
          footer={`${exec?.acceptedCount ?? 0} won quotes · Avg deal ${formatMoney(exec?.avgDealValue ?? 0, exec?.currency || 'AED')}`}
          sparkPoints={sparkPoints}
          onClick={() => router.push('/quotations')}
        />

        <SegmentedBarKpiCard
          label={`Quotation Pipeline (${exec?.currency || 'AED'})`}
          value={formatMoney(exec?.totalQuotationValue ?? 0, exec?.currency || 'AED')}
          badgeText={exec?.canViewProfit && exec.profitOnAccepted ? `Profit ${formatMoney(exec.profitOnAccepted, exec.currency)}` : `${exec?.totalQuotationCount ?? 0} total`}
          segments={pipelineSegments}
          footer={`${exec?.openQuotations ?? 0} open quotes · ${exec?.pendingApprovals ?? 0} pending approval`}
          onClick={() => router.push('/quotations')}
        />

        <AvatarStackKpiCard
          label="Open WhatsApp Chats"
          value={`${(k.openConversations ?? 0).toLocaleString()} Active`}
          badgeText={`Avg reply ${responseLabel}`}
          avatars={activeAvatars}
          footer={`${assignedChats} assigned · ${k.unassignedOpen ?? 0} unassigned`}
          onClick={() => router.push('/inbox')}
        />

        <ActionPillsKpiCard
          label="Action Required"
          value={`${actionTotal} ${actionTotal === 1 ? 'Item' : 'Items'}`}
          pills={[
            { label: `${exec?.pendingApprovals ?? 0} approvals`, bg: 'rgba(16, 185, 129, 0.12)', color: '#047857' },
            { label: `${k.documentsExpiring30 ?? 0} expiring docs`, bg: 'rgba(217, 119, 6, 0.12)', color: '#B45309' },
            { label: `${exec?.overdueTasks ?? 0} overdue`, bg: 'rgba(220, 38, 38, 0.12)', color: '#B91C1C' },
          ]}
          footer={actionTotal > 0 ? 'Needs immediate review' : 'All queues clear'}
          onClick={() => router.push(exec?.pendingApprovals ? '/quotations?tab=approvals' : '/crm?tab=tasks')}
        />
      </div>

      {/* Compact Single-Row Quick Actions Strip */}
      <div className="quick-strip" aria-label="Quick actions">
        {quickActions.map(item => {
          const Icon = item.icon
          return (
            <button key={item.label} type="button" className="quick-pill" onClick={() => router.push(item.href)}>
              <span className="quick-pill-icon" style={{ background: `${item.color}14`, color: item.color }}>
                <Icon size={14} />
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}
      </div>

      {isLoading ? (
        <Loading label="Loading analytics…" />
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {/* Asymmetric 2-Column Executive Charts Row (1.65fr Area Chart / 1fr Bar Chart) */}
          <div className="dash-charts-grid">
            <Card
              title={
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>Monthly Accepted Sales ({exec?.currency || 'AED'})</div>
                  <div className="text-xs text-secondary" style={{ fontWeight: 400, marginTop: 2 }}>
                    Last 6 months · Total {formatMoney(exec?.acceptedSales ?? 0, exec?.currency || 'AED')}
                  </div>
                </div>
              }
              actions={
                <Link href="/quotations" className="link text-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  View quotations <ArrowRight size={12} />
                </Link>
              }
              style={{ minWidth: 0 }}
            >
              {!monthlyHasData ? (
                <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  Mark sent quotations as Accepted to plot monthly closed revenue here.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart data={monthlyData} margin={{ top: 10, right: 12, left: -4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="execSalesGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.26} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={52} />
                    <Tooltip
                      contentStyle={darkTooltipStyle}
                      itemStyle={{ color: '#6EE7B7', fontWeight: 600 }}
                      labelStyle={{ color: '#94A3B8', marginBottom: 4 }}
                      formatter={(val: unknown) => [formatMoney(Number(val || 0), exec?.currency || 'AED'), 'Accepted sales']}
                    />
                    <Area
                      type="monotone"
                      dataKey="amount"
                      stroke="#059669"
                      strokeWidth={2.4}
                      fill="url(#execSalesGrad)"
                      dot={{ r: 3.5, fill: '#FFFFFF', stroke: '#059669', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#059669', stroke: '#FFFFFF', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card
              title={
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>WhatsApp Message Volume</div>
                  <div className="text-xs text-secondary" style={{ fontWeight: 400, marginTop: 2 }}>
                    Incoming vs Outgoing · Last 7 days
                  </div>
                </div>
              }
              actions={
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'var(--primary-soft)',
                    color: 'var(--primary-text)',
                  }}
                >
                  {k.resolvedConversations ?? 0} resolved
                </span>
              }
              style={{ minWidth: 0 }}
            >
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: '#10B981' }} /> Received</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: '#64748B' }} /> Sent</span>
              </div>
              {dailyEmpty ? (
                <div style={{ height: 196, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  No messages recorded in this period yet
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={196}>
                  <BarChart data={dailyMessages} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-tertiary)' }} axisLine={false} tickLine={false} width={34} />
                    <Tooltip contentStyle={lightTooltipStyle} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="received" name="Received" fill="#10B981" radius={[5, 5, 0, 0]} maxBarSize={16} />
                    <Bar dataKey="sent" name="Sent" fill="#64748B" radius={[5, 5, 0, 0]} maxBarSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>

          {/* Group Companies Rollup (shown when All Companies scope is active) */}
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

          {/* 3-Column Bottom Operations Row (Exact Reference Structure) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {/* Col 1: Recent Conversations */}
            <Card
              title="Recent Conversations"
              actions={
                <Link href="/inbox" className="link text-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Open inbox <ArrowRight size={12} />
                </Link>
              }
              padded={false}
            >
              {!recentConvos.length && <div className="text-sm text-secondary" style={{ padding: 20 }}>No open conversations right now.</div>}
              {recentConvos.map(c => {
                const name = c.contact?.name || c.contact?.phone || 'Customer'
                return (
                  <Link key={c.id} href={`/inbox?c=${c.id}`} className="list-row" style={{ color: 'var(--text-primary)', padding: '11px 16px' }}>
                    <Avatar name={name} seed={c.contact?.id || c.id} size={32} status={c.unreadCount ? '#10B981' : undefined} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 12.75, fontWeight: c.unreadCount ? 700 : 600 }}>{name}</div>
                      <div className="truncate" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 1 }}>{c.lastMessageText || 'No messages'}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span className="text-xs text-tertiary tabular">{c.lastMessageAt ? `${timeAgo(c.lastMessageAt)} ago` : ''}</span>
                      {c.unreadCount > 0 && <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--primary)' }} />}
                    </div>
                  </Link>
                )
              })}
            </Card>

            {/* Col 2: Team Activity Feed */}
            <Card
              title="Team Activity"
              actions={
                <Link href="/teams" className="link text-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Manage team <ArrowRight size={12} />
                </Link>
              }
              padded={false}
            >
              {(exec?.recentActivity || []).length > 0 ? (
                (exec?.recentActivity || []).slice(0, 5).map((ev, idx) => (
                  <div key={ev.id} className="list-row" style={{ padding: '11px 16px', alignItems: 'flex-start' }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: ACTIVITY_DOTS[idx % ACTIVITY_DOTS.length], marginTop: 6, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.75, color: 'var(--text-primary)', lineHeight: 1.35 }}>
                        <strong>{ev.actor}</strong> {ev.action.toLowerCase().replace(/[._]/g, ' ')}
                      </div>
                      <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{ev.entity}</div>
                    </div>
                    <span className="text-xs text-tertiary tabular" style={{ flexShrink: 0 }}>{timeAgo(ev.createdAt)} ago</span>
                  </div>
                ))
              ) : (data?.topAgents || []).length > 0 ? (
                (data?.topAgents || []).map(m => {
                  const name = `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() || m.user?.email
                  return (
                    <div key={m.id} className="list-row" style={{ padding: '11px 16px' }}>
                      <Avatar name={name} seed={m.user?.id || m.id} size={30} status={PRESENCE[m.presence] || PRESENCE.OFFLINE} />
                      <div className="truncate" style={{ flex: 1, minWidth: 0, fontSize: 12.75, fontWeight: 600 }}>{name}</div>
                      <span className="text-xs text-secondary tabular">{m.messagesSent} sent · {m.resolved} resolved</span>
                    </div>
                  )
                })
              ) : (
                <div className="text-sm text-secondary" style={{ padding: 20 }}>Team events and approvals will appear here live.</div>
              )}
            </Card>

            {/* Col 3: Operations Pulse */}
            <Card
              title="Operations Pulse"
              actions={
                <Link href="/reports" className="link text-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Full reports <ArrowRight size={12} />
                </Link>
              }
              padded={false}
            >
              <OperationsPulseRow
                icon={Sparkles}
                color="#7C3AED"
                label="Incoming leads on hold"
                sub="AI triage waiting review"
                value={`${k.incomingLeadsOnHold ?? 0} leads`}
                href="/crm?tab=incoming"
              />
              <OperationsPulseRow
                icon={FileWarning}
                color="#D97706"
                label="Documents expiring (30d)"
                sub="Visas, EIDs & licenses"
                value={`${k.documentsExpiring30 ?? 0} docs`}
                href="/hr?tab=documents"
              />
              <OperationsPulseRow
                icon={Clock}
                color="#059669"
                label="Avg. first response"
                sub={`${k.unassignedOpen ?? 0} chats unassigned`}
                value={responseLabel}
                href="/reports"
              />
              <OperationsPulseRow
                icon={UserPlus}
                color="#2563EB"
                label="New contacts"
                sub={`${(k.contactsTotal ?? 0).toLocaleString()} total CRM accounts`}
                value={`${(k.newContacts ?? 0).toLocaleString()} contacts`}
                href="/contacts"
              />
              <OperationsPulseRow
                icon={Wrench}
                color="#0891B2"
                label="Active AMC contracts"
                sub="Service & maintenance coverage"
                value={`${k.activeAmcContracts ?? 0} active`}
                href="/service"
              />
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
