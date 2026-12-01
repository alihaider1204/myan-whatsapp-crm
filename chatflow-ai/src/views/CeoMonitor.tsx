'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Building2, Clock, AlertTriangle, CheckSquare, FileText, Trophy, Mail } from 'lucide-react'
import api from '@/lib/api'
import { authActions, useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, Loading, PageHeader, Tabs, formatMoney } from '@/components/ui'

type Range = 'today' | '7d' | '30d' | '90d'

interface SalesmanMetric {
  userId: string
  name: string
  openChats: number
  missedSlas: number
  quotations: number
  closedSalesCount: number
  closedSalesValue: number
}

interface CompanyMetrics {
  orgId: string
  companyName: string
  slug: string
  currency: string
  timezone: string
  range: string
  metrics: {
    openConversations: number
    newConversations: number
    avgFirstResponseMinutes: number | null
    missedLeads: number
    openFollowUps: number
    overdueFollowUps: number
    quotationsCount: number
    quotationsValue: number
    pendingApprovals: number
    closedSalesCount: number
    closedSalesValue: number
  }
  salesmen: SalesmanMetric[]
}

interface CeoOverview {
  range: string
  companyCount: number
  consolidated: {
    openConversations: number
    newConversations: number
    avgFirstResponseMinutes: number | null
    missedLeads: number
    openFollowUps: number
    overdueFollowUps: number
    quotationsCount: number
    pendingApprovals: number
    closedSalesCount: number
    closedSalesByCurrency: Record<string, number>
    quotationsByCurrency: Record<string, number>
  }
  companies: CompanyMetrics[]
}

const RANGES: Array<{ id: Range; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
]

export default function CeoMonitor() {
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const isOwner = useHasRole('OWNER')
  const isManager = useHasRole('MANAGER')
  const [range, setRange] = useState<Range>('7d')

  const openCompanyRoute = async (orgId: string | undefined, targetPath: string) => {
    try {
      if (orgId && isOwner && user?.orgId && orgId !== user.orgId) {
        await authActions.switchOrg(orgId)
        window.location.assign(targetPath)
        return
      }
      router.push(targetPath)
    } catch (err) {
      toast.error(err)
    }
  }

  useEffect(() => {
    if (!isManager) router.replace('/dashboard')
  }, [isManager, router])

  const ceoQuery = useQuery({
    queryKey: ['ceo-overview', range],
    queryFn: () => api.get<CeoOverview>('/analytics/ceo-overview', { params: { range } }).then(r => r.data),
    enabled: isOwner,
  })

  const teamQuery = useQuery({
    queryKey: ['team-summary', range],
    queryFn: () => api.get<CompanyMetrics>('/analytics/team-summary', { params: { range } }).then(r => r.data),
    enabled: isManager && !isOwner,
  })

  const sendReport = useMutation({
    mutationFn: () => api.post<{ companiesReported: number; managerReportsSent: number; ceoReportsSent: number }>('/analytics/ceo-overview/send-daily-report').then(r => r.data),
    onSuccess: d => toast.success(`Daily reports dispatched (${d.companiesReported} companies, ${d.managerReportsSent} managers, ${d.ceoReportsSent} CEO)`),
    onError: e => toast.error(e),
  })

  if (!isManager) return null

  const loading = isOwner ? ceoQuery.isLoading : teamQuery.isLoading
  const companies: CompanyMetrics[] = isOwner ? (ceoQuery.data?.companies ?? []) : (teamQuery.data ? [teamQuery.data] : [])
  const consolidated = ceoQuery.data?.consolidated

  return (
    <div className="page">
      <PageHeader
        title={isOwner ? 'CEO Multi-Company Monitor' : 'Branch Team Monitor'}
        subtitle={
          isOwner
            ? `Consolidated monitoring across ${ceoQuery.data?.companyCount ?? 0} companies — response times, missed leads, follow-ups, quotations & closed sales.`
            : 'Monitor your branch response times, missed SLA transfers, follow-ups, quotations, and salesman performance.'
        }
        actions={
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <Tabs value={range} onChange={setRange} items={RANGES} ariaLabel="Date range" />
            {isOwner && (
              <Button variant="primary" size="sm" loading={sendReport.isPending} onClick={() => sendReport.mutate()}>
                <Mail size={14} /> Send Daily Report
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <Loading />
      ) : (
        <>
          {isOwner && consolidated && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 18 }}>
              <StatCard icon={<Clock size={16} />} label="Avg First Reply" value={consolidated.avgFirstResponseMinutes != null ? `${consolidated.avgFirstResponseMinutes}m` : '—'} />
              <StatCard
                icon={<AlertTriangle size={16} />}
                label="Missed Leads (15m SLA)"
                value={String(consolidated.missedLeads)}
                tone={consolidated.missedLeads > 0 ? '#DC2626' : undefined}
                onClick={() => openCompanyRoute(companies.find(c => c.metrics.missedLeads > 0)?.orgId, '/inbox')}
              />
              <StatCard icon={<CheckSquare size={16} />} label="Open Follow-ups" value={`${consolidated.openFollowUps} (${consolidated.overdueFollowUps} overdue)`} />
              <StatCard
                icon={<FileText size={16} />}
                label="Quotations / Approvals"
                value={`${consolidated.quotationsCount} (${consolidated.pendingApprovals} pending)`}
                onClick={() => openCompanyRoute(companies.find(c => c.metrics.pendingApprovals > 0)?.orgId, '/quotations')}
              />
              <StatCard
                icon={<Trophy size={16} />}
                label="Closed Sales"
                value={
                  Object.entries(consolidated.closedSalesByCurrency)
                    .filter(([, v]) => v > 0)
                    .map(([cur, v]) => formatMoney(v, cur))
                    .join(' · ') || `${consolidated.closedSalesCount} deals`
                }
              />
            </div>
          )}

          <div className="card" style={{ marginBottom: 18 }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={15} /> {isOwner ? 'Company-Wise Performance' : companies[0]?.companyName || 'Company Performance'}
            </div>
            <div className="table-wrap">
              <table className="table" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Chats</th>
                    <th>Reply</th>
                    <th>Missed</th>
                    <th>Follow-ups</th>
                    <th>Quotations</th>
                    <th>Approvals</th>
                    <th>Closed Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map(c => (
                    <tr key={c.orgId}>
                      <td style={{ fontWeight: 600 }}>{c.companyName}</td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{c.metrics.newConversations} / {c.metrics.openConversations}</td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{c.metrics.avgFirstResponseMinutes != null ? `${c.metrics.avgFirstResponseMinutes}m` : '—'}</td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" onClick={() => openCompanyRoute(c.orgId, '/inbox')} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} title="Open missed leads in Inbox">
                          <Badge color={c.metrics.missedLeads > 0 ? '#DC2626' : '#16A34A'}>{c.metrics.missedLeads}</Badge>
                        </button>
                      </td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{c.metrics.openFollowUps} <span className="text-xs text-secondary">({c.metrics.overdueFollowUps} due)</span></td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{c.metrics.quotationsCount} <span className="text-xs text-secondary">({formatMoney(c.metrics.quotationsValue, c.currency)})</span></td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" onClick={() => openCompanyRoute(c.orgId, '/quotations')} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} title="Open pending approvals">
                          <Badge color={c.metrics.pendingApprovals > 0 ? '#D97706' : '#64748B'}>{c.metrics.pendingApprovals}</Badge>
                        </button>
                      </td>
                      <td className="tabular" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {c.metrics.closedSalesCount} ({formatMoney(c.metrics.closedSalesValue, c.currency)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 14 }}>
            {companies.map(c => (
              <div key={c.orgId} className="card">
                <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13.5 }}>
                  Salesmen — {c.companyName}
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Salesman</th>
                        <th>Open Chats</th>
                        <th>Missed 15m SLAs</th>
                        <th>Quotations</th>
                        <th>Closed Sales</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.salesmen.length === 0 ? (
                        <tr><td colSpan={5} className="text-secondary text-sm">No active salesmen in this company yet.</td></tr>
                      ) : c.salesmen.map(s => (
                        <tr key={s.userId}>
                          <td style={{ fontWeight: 500 }}>{s.name}</td>
                          <td className="tabular">{s.openChats}</td>
                          <td className="tabular">
                            <button type="button" onClick={() => openCompanyRoute(c.orgId, '/inbox')} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} title="View leads in Inbox">
                              <Badge color={s.missedSlas > 0 ? '#DC2626' : '#16A34A'}>{s.missedSlas}</Badge>
                            </button>
                          </td>
                          <td className="tabular">{s.quotations}</td>
                          <td className="tabular">{s.closedSalesCount} ({formatMoney(s.closedSalesValue, c.currency)})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function StatCard({ icon, label, value, tone, onClick }: { icon: React.ReactNode; label: string; value: string; tone?: string; onClick?: () => void }) {
  return (
    <div
      className="card"
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } : undefined}
      style={{ padding: '14px 16px', cursor: onClick ? 'pointer' : undefined }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12, marginBottom: 6 }}>
        {icon} <span>{label}</span>
      </div>
      <div className="tabular" style={{ fontSize: 18, fontWeight: 700, color: tone }}>{value}</div>
    </div>
  )
}
