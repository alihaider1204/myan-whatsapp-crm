'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { TrendingUp, Trophy, Download } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useOrg } from '@/hooks/useOrg'
import { Badge, Button, ErrorText, Loading, PageHeader, Field, StatCard, formatMoney } from '@/components/ui'

type Report = { data: Array<{ date: string; sent: number; received: number; resolved: number }> }
type FunnelData = {
  totalContacts: number
  conversionRate: number
  dropOffRate: number
  stages: Array<{ stage: string; label: string; count: number; percent: number }>
  leaderboard: Array<{
    userId: string
    name: string
    role: string
    resolvedConversations: number
    quotationsCount: number
    quotationsValue: number
    wonDealsCount: number
    wonDealsValue: number
    score: number
  }>
}

const STAGE_COLOR: Record<string, string> = {
  NEW_LEAD: '#2563EB',
  HOT_LEAD: '#EA580C',
  PAYMENT: '#16A34A',
  CUSTOMER: '#7C3AED',
}

const iso = (date: Date) => date.toISOString().slice(0, 10)

export default function Reports() {
  const { data: org } = useOrg()
  const currency = org?.currency || 'AED'
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 86400_000)))
  const [to, setTo] = useState(() => iso(new Date()))
  const [range, setRange] = useState({ from, to })

  const { data, error, isFetching } = useQuery({
    queryKey: ['reports', range],
    queryFn: () => api.get<Report>('/analytics/report', { params: range }).then(r => r.data),
  })
  const { data: funnel } = useQuery({
    queryKey: ['lifecycle-funnel'],
    queryFn: () => api.get<FunnelData>('/analytics/lifecycle-funnel').then(r => r.data),
  })

  const download = () => {
    if (!data) return
    const csv = ['date_utc,messages_sent,messages_received,resolutions', ...data.data.map(row => [row.date, row.sent, row.received, row.resolved].join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `activity-${range.from}-${range.to}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="page">
      <PageHeader
        title="Reports & Lifecycle Funnel"
        subtitle="Track contact lifecycle conversion, agent leaderboard performance, and daily messaging activity."
        actions={
          <Button onClick={download} disabled={!data || isFetching}>
            <Download size={14} /> Export CSV
          </Button>
        }
      />

      {funnel && (
        <div style={{ display: 'grid', gap: 18, marginBottom: 28 }}>
          <div className="grid-stats">
            <StatCard label="Tracked Contacts" value={funnel.totalContacts.toLocaleString()} />
            <StatCard label="Overall Conversion Rate" value={`${funnel.conversionRate}%`} />
            <StatCard label="Open / Drop-off Rate" value={`${funnel.dropOffRate}%`} />
            <StatCard label="Customers (Won)" value={(funnel.stages.find(s => s.stage === 'CUSTOMER')?.count ?? 0).toLocaleString()} />
          </div>

          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <TrendingUp size={16} />
              <span style={{ fontWeight: 600, fontSize: 14 }}>Lifecycle Journey Funnel</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              {funnel.stages.map(st => {
                const color = STAGE_COLOR[st.stage] || '#64748B'
                return (
                  <div key={st.stage} style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className="text-xs" style={{ fontWeight: 600, color }}>{st.label}</span>
                      <span className="text-xs text-secondary tabular">{st.percent}%</span>
                    </div>
                    <div className="tabular" style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>{st.count.toLocaleString()}</div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--border)', marginTop: 8, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, Math.max(st.count > 0 ? 6 : 0, st.percent))}%`, height: '100%', background: color, borderRadius: 999 }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {funnel.leaderboard.length > 0 && (
            <div className="card" style={{ overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
                <Trophy size={15} /> Agent Leaderboard
              </div>
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Team Member</th>
                      <th>Role</th>
                      <th style={{ textAlign: 'right' }}>Resolved Chats</th>
                      <th style={{ textAlign: 'right' }}>Quotations</th>
                      <th style={{ textAlign: 'right' }}>Won Deals</th>
                    </tr>
                  </thead>
                  <tbody>
                    {funnel.leaderboard.map((row, idx) => (
                      <tr key={row.userId}>
                        <td className="tabular" style={{ fontWeight: 700, width: 40 }}>{idx + 1}</td>
                        <td style={{ fontWeight: 500 }}>{row.name}</td>
                        <td><Badge color="#64748B">{row.role}</Badge></td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{row.resolvedConversations}</td>
                        <td className="tabular" style={{ textAlign: 'right' }}>
                          {row.quotationsCount} {row.quotationsValue > 0 && <span className="text-xs text-secondary">({formatMoney(row.quotationsValue, currency)})</span>}
                        </td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>
                          {row.wonDealsCount} {row.wonDealsValue > 0 && <span className="text-xs text-secondary">({formatMoney(row.wonDealsValue, currency)})</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <form onSubmit={e => { e.preventDefault(); setRange({ from, to }) }} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 12, marginBottom: 16 }}>
        <Field label="Start date (UTC)"><input className="input" type="date" value={from} max={to} required onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="End date (UTC)"><input className="input" type="date" value={to} min={from} required onChange={e => setTo(e.target.value)} /></Field>
        <Button type="submit" variant="primary" loading={isFetching}>Run report</Button>
      </form>
      <ErrorText>{error ? getErrorMessage(error) : null}</ErrorText>
      {isFetching ? (
        <Loading />
      ) : (
        data && (
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table table-compact" style={{ width: '100%' }}>
                <thead>
                  <tr><th>Date (UTC)</th><th>Sent</th><th>Received</th><th>Resolutions</th></tr>
                </thead>
                <tbody>
                  {data.data.map(row => (
                    <tr key={row.date}><td>{row.date}</td><td className="tabular">{row.sent}</td><td className="tabular">{row.received}</td><td className="tabular">{row.resolved}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </div>
  )
}
