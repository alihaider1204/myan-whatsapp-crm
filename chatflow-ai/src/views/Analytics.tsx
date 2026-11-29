'use client'

import { useMemo, useState } from 'react'
import { BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { useDashboardAnalytics, useCampaignStats, useConversationStats, AnalyticsRange } from '@/hooks/useAnalytics'
import { Avatar, Card, Loading, PageHeader, StatCard, Tabs } from '@/components/ui'
import type { DashboardAnalytics } from '@/types/api'

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
]
const tooltipStyle = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, boxShadow: 'var(--shadow-md)' }
const axis = { fontSize: 11, fill: 'var(--text-tertiary)' }
const legendStyle = { fontSize: 12, color: 'var(--text-secondary)' }

export default function Analytics() {
  const [range, setRange] = useState<AnalyticsRange>('30d')
  const { data, isLoading } = useDashboardAnalytics(range)
  const { data: campaignStats = [] } = useCampaignStats(range)
  const { data: convStats = [] } = useConversationStats(range)
  const k: Partial<DashboardAnalytics['kpis']> = data?.kpis ?? {}

  const daily = useMemo(
    () => (data?.dailyMessages || []).map(d => ({ ...d, label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) })),
    [data],
  )
  const campaignChart = campaignStats.map(r => ({
    status: r.status.charAt(0) + r.status.slice(1).toLowerCase(),
    Sent: r._sum?.sentCount ?? 0,
    Delivered: r._sum?.deliveredCount ?? 0,
    Read: r._sum?.readCount ?? 0,
    Replied: r._sum?.repliedCount ?? 0,
    Failed: r._sum?.failedCount ?? 0,
  }))
  const statusChart = convStats.map(r => ({ status: r.status.charAt(0) + r.status.slice(1).toLowerCase(), count: r._count?.status ?? 0 }))
  const camp: Partial<DashboardAnalytics['campaigns']> = data?.campaigns ?? {}
  const rate = (a?: number | null, b?: number | null) => (b ? `${Math.round(((a || 0) / b) * 100)}%` : '—')

  return (
    <div className="page">
      <PageHeader
        title="Analytics"
        subtitle={data?.timezone ? `Reporting in ${data.timezone}` : 'Conversation, campaign and team performance'}
        actions={<Tabs value={range} onChange={setRange} items={RANGES} ariaLabel="Date range" />}
      />
      {isLoading ? (
        <Loading />
      ) : (
        <>
          <div className="grid-stats" style={{ marginBottom: 20 }}>
            {[
              ['Conversations started', k.newConversations],
              ['Conversations resolved', k.resolvedConversations],
              ['Messages received', k.messagesReceived],
              ['Messages sent', k.messagesSent],
              ['Avg. first response', k.avgFirstResponseMinutes == null ? '—' : `${k.avgFirstResponseMinutes} min`],
              ['Campaign read rate', rate(camp.readCount, camp.deliveredCount)],
            ].map(([label, value]) => (
              <StatCard key={label as string} label={label as string} value={typeof value === 'number' ? value.toLocaleString() : value ?? 0} />
            ))}
          </div>

          <Card title="Messages per day" style={{ marginBottom: 16 }}>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={daily} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="an-recv" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#059669" stopOpacity={0.18} /><stop offset="95%" stopColor="#059669" stopOpacity={0} /></linearGradient>
                  <linearGradient id="an-sent" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#4F46E5" stopOpacity={0.14} /><stop offset="95%" stopColor="#4F46E5" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} minTickGap={16} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} width={40} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'var(--border-strong)' }} />
                <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
                <Area type="monotone" dataKey="received" name="Received" stroke="#059669" fill="url(#an-recv)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                <Area type="monotone" dataKey="sent" name="Sent" stroke="#4F46E5" fill="url(#an-sent)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <Card title="Campaign performance" actions={<span className="text-xs text-secondary">{RANGES.find(r => r.id === range)?.label}</span>}>
              {!campaignChart.length ? <div className="text-sm text-secondary">No campaigns yet.</div> : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={campaignChart} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="status" tick={axis} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} width={40} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--muted)' }} />
                    <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
                    <Bar dataKey="Sent" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Delivered" fill="#059669" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Read" fill="#2563EB" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Replied" fill="#7C3AED" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Failed" fill="#DC2626" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
            <Card title="Conversations by status">
              {!statusChart.length ? <div className="text-sm text-secondary">No conversations yet.</div> : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={statusChart} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="status" tick={axis} axisLine={false} tickLine={false} width={80} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="count" name="Conversations" fill="#059669" radius={[0, 3, 3, 0]} barSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
            <Card title="Agent performance" actions={<span className="text-xs text-secondary">{RANGES.find(r => r.id === range)?.label}</span>} padded={false}>
              {!(data?.topAgents || []).length && <div className="text-sm text-secondary" style={{ padding: 18 }}>No agent activity in this period.</div>}
              {(data?.topAgents || []).map(m => {
                const name = `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() || m.user?.email
                return (
                  <div key={m.id} className="list-row">
                    <Avatar name={name} seed={m.user?.id || m.id} size={30} />
                    <span className="truncate" style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{name}</span>
                    <span className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{m.messagesSent} messages · {m.resolved} resolved</span>
                  </div>
                )
              })}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
