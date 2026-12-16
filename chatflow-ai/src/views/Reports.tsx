'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { TrendingUp, Trophy, Download, Award, AlertTriangle, Clock } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useOrg } from '@/hooks/useOrg'
import { toast } from '@/store/toast.store'
import { Badge, Button, ErrorText, Loading, PageHeader, Field, StatCard, formatMoney } from '@/components/ui'

type Report = { data: Array<{ date: string; sent: number; received: number; resolved: number }> }
type SalesInsights = {
  from: string
  to: string
  currency: string
  avgFirstResponseMinutes: number | null
  totalWonDeals: number
  totalWonValue: number
  totalLostDeals: number
  biggestDealsWon: Array<{ id: string; title: string; customer: string; owner: string; value: number; daysToWin: number; closedAt: string }>
  lostReasons: Array<{ reason: string; label: string; count: number; sharePercent: number; lostValue: number }>
  agentResponseTimes: Record<string, { avgMinutes: number; replies: number }>
}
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
    staleTime: 2 * 60_000,
  })
  const { data: funnel } = useQuery({
    queryKey: ['lifecycle-funnel'],
    queryFn: () => api.get<FunnelData>('/analytics/lifecycle-funnel').then(r => r.data),
    staleTime: 2 * 60_000,
  })
  const { data: insights } = useQuery({
    queryKey: ['sales-insights', range],
    queryFn: () => api.get<SalesInsights>('/analytics/sales-insights', { params: range }).then(r => r.data),
    staleTime: 2 * 60_000,
  })

  const exportCsvFile = (fileName: string, lines: string[]) => {
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success(`Exported ${fileName}`)
  }

  const download = () => {
    if (!data) return
    exportCsvFile(`activity-${range.from}-${range.to}.csv`, [
      'date_utc,messages_sent,messages_received,resolutions',
      ...data.data.map(row => [row.date, row.sent, row.received, row.resolved].join(',')),
    ])
  }

  const downloadBiggestWon = () => {
    if (!insights?.biggestDealsWon.length) return
    exportCsvFile(`biggest-deals-won-${range.from}-${range.to}.csv`, [
      'customer,owner,value,currency,days_to_win',
      ...insights.biggestDealsWon.map(d => [`"${d.customer.replace(/"/g, '""')}"`, `"${d.owner.replace(/"/g, '""')}"`, d.value, insights.currency, d.daysToWin].join(',')),
    ])
  }

  const downloadLostReasons = () => {
    if (!insights?.lostReasons.length) return
    exportCsvFile(`why-deals-lost-${range.from}-${range.to}.csv`, [
      'reason,deals,share_percent,lost_value,currency',
      ...insights.lostReasons.map(r => [`"${r.label.replace(/"/g, '""')}"`, r.count, r.sharePercent, r.lostValue, insights.currency].join(',')),
    ])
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
            <StatCard label="Avg First Response" icon={<Clock size={14} />} value={insights?.avgFirstResponseMinutes != null ? `${Math.round(insights.avgFirstResponseMinutes)} min` : '—'} />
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
                      <th className="hide-mobile">Role</th>
                      <th style={{ textAlign: 'right' }}>Avg First Resp.</th>
                      <th style={{ textAlign: 'right' }}>Resolved Chats</th>
                      <th style={{ textAlign: 'right' }}>Quotations</th>
                      <th style={{ textAlign: 'right' }}>Won Deals</th>
                    </tr>
                  </thead>
                  <tbody>
                    {funnel.leaderboard.map((row, idx) => {
                      const resp = insights?.agentResponseTimes?.[row.userId]
                      return (
                        <tr key={row.userId}>
                          <td className="tabular" style={{ fontWeight: 700, width: 40 }}>{idx + 1}</td>
                          <td style={{ fontWeight: 500 }}>{row.name}</td>
                          <td className="hide-mobile"><Badge color="#64748B">{row.role}</Badge></td>
                          <td className="tabular text-secondary" style={{ textAlign: 'right' }}>{resp ? `${Math.round(resp.avgMinutes)} min` : '—'}</td>
                          <td className="tabular" style={{ textAlign: 'right' }}>{row.resolvedConversations}</td>
                          <td className="tabular" style={{ textAlign: 'right' }}>
                            {row.quotationsCount} {row.quotationsValue > 0 && <span className="text-xs text-secondary">({formatMoney(row.quotationsValue, currency)})</span>}
                          </td>
                          <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>
                            {row.wonDealsCount} {row.wonDealsValue > 0 && <span className="text-xs text-secondary">({formatMoney(row.wonDealsValue, currency)})</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Biggest Deals Won + Why Deals Were Lost */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <div className="card" style={{ overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
                  <Award size={15} color="#16A34A" /> Biggest Deals Won
                </span>
                <Button size="sm" onClick={downloadBiggestWon} disabled={!insights?.biggestDealsWon?.length}>
                  <Download size={12} /> CSV
                </Button>
              </div>
              {insights?.biggestDealsWon?.length ? (
                <div className="table-wrap">
                  <table className="table table-compact">
                    <thead>
                      <tr>
                        <th>Customer / Deal</th>
                        <th className="hide-mobile">Owner</th>
                        <th style={{ textAlign: 'right' }}>Value</th>
                        <th style={{ textAlign: 'right' }}>Days to Win</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insights.biggestDealsWon.slice(0, 8).map(d => (
                        <tr key={d.id}>
                          <td style={{ fontWeight: 500 }}>{d.customer}</td>
                          <td className="hide-mobile text-secondary">{d.owner}</td>
                          <td className="tabular" style={{ textAlign: 'right', fontWeight: 600, color: '#16A34A' }}>{formatMoney(d.value, insights.currency)}</td>
                          <td className="tabular text-secondary" style={{ textAlign: 'right' }}>{d.daysToWin}d</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-secondary" style={{ padding: 20 }}>No won deals in this date range yet.</div>
              )}
            </div>

            <div className="card" style={{ overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
                  <AlertTriangle size={15} color="#DC2626" /> Why Deals Were Lost
                </span>
                <Button size="sm" onClick={downloadLostReasons} disabled={!insights?.lostReasons?.length}>
                  <Download size={12} /> CSV
                </Button>
              </div>
              {insights?.lostReasons?.length ? (
                <div className="table-wrap">
                  <table className="table table-compact">
                    <thead>
                      <tr>
                        <th>Loss Reason</th>
                        <th style={{ textAlign: 'right' }}>Deals</th>
                        <th style={{ minWidth: 110 }}>Share</th>
                        <th className="hide-mobile" style={{ textAlign: 'right' }}>Lost Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insights.lostReasons.map(r => (
                        <tr key={r.reason}>
                          <td style={{ fontWeight: 500 }}>{r.label}</td>
                          <td className="tabular" style={{ textAlign: 'right' }}>{r.count}</td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div className="progress" style={{ flex: 1 }}>
                                <span style={{ width: `${Math.max(6, r.sharePercent)}%`, background: '#DC2626' }} />
                              </div>
                              <span className="text-xs tabular" style={{ minWidth: 30 }}>{r.sharePercent}%</span>
                            </div>
                          </td>
                          <td className="hide-mobile tabular text-secondary" style={{ textAlign: 'right' }}>{formatMoney(r.lostValue, insights.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-secondary" style={{ padding: 20 }}>No lost deals recorded in this range. When a deal is marked Lost in CRM, select a Loss Reason to track it here.</div>
              )}
            </div>
          </div>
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
