'use client'

import { memo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Award, CheckCircle2, Coins, Settings2, Trophy } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, formatMoney } from '@/components/ui'

interface CommissionLine {
  userId: string
  role: string
  user: { id: string; firstName: string; lastName: string; email: string }
  currency: string
  basis: 'EXCL_VAT' | 'GRAND_TOTAL'
  hasCustomRule: boolean
  acceptedCount: number
  acceptedSales: number
  targetAmount: number
  targetAchieved: boolean
  achievementPercent: number
  baseRatePercent: number
  targetBonusRatePercent: number
  targetBonusFlat: number
  baseCommission: number
  bonusCommission: number
  totalCommission: number
  payout: {
    id: string
    status: 'PENDING' | 'APPROVED' | 'PAID'
    totalCommission: number
    paidAt: string | null
    reference: string | null
    notes: string | null
  } | null
}

interface CommissionSummaryResponse {
  month: string
  currency: string
  defaultRule: {
    baseRatePercent: number
    targetBonusRatePercent: number
    targetBonusFlat: number
    basis: 'EXCL_VAT' | 'GRAND_TOTAL'
  }
  summary: {
    repCount: number
    totalSales: number
    totalEarned: number
    totalPaid: number
    totalPending: number
  }
  lines: CommissionLine[]
}

const PAYOUT_COLOR: Record<string, string> = {
  PENDING: '#D97706',
  APPROVED: '#2563EB',
  PAID: '#16A34A',
}

const PAYOUT_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  PAID: 'Paid',
}

export const SalesCommissionsPanel = memo(function SalesCommissionsPanel() {
  const isAdmin = useHasRole('ADMIN')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [ruleTarget, setRuleTarget] = useState<{ userId: string | null; label: string; baseRatePercent: number; targetBonusRatePercent: number; targetBonusFlat: number; basis: 'EXCL_VAT' | 'GRAND_TOTAL' } | null>(null)
  const [payoutTarget, setPayoutTarget] = useState<CommissionLine | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['crm-commissions', month],
    queryFn: () => api.get<CommissionSummaryResponse>('/crm/commissions', { params: { month } }).then(r => r.data),
    staleTime: 45_000,
  })

  const cur = data?.currency || 'AED'
  const sum = data?.summary || { repCount: 0, totalSales: 0, totalEarned: 0, totalPaid: 0, totalPending: 0 }
  const lines = data?.lines || []

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="text-sm text-secondary">
          Earned commissions and target bonuses from accepted quotations.
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input input-sm"
            style={{ width: 160 }}
            type="month"
            value={month}
            onChange={e => setMonth(e.target.value)}
            aria-label="Commission month"
          />
          {isAdmin && data?.defaultRule && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setRuleTarget({
                  userId: null,
                  label: 'Company Default Commission Rule',
                  ...data.defaultRule,
                })
              }
            >
              <Settings2 size={13} /> Default Rule ({data.defaultRule.baseRatePercent}% + {data.defaultRule.targetBonusRatePercent}%)
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Accepted Sales ({month})</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{formatMoney(sum.totalSales, cur)}</div>
          <div className="text-xs text-tertiary">{sum.repCount} active rep(s)</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: 'var(--primary)', fontWeight: 600 }}>Total Commission Earned</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: 'var(--primary)' }}>{formatMoney(sum.totalEarned, cur)}</div>
          <div className="text-xs text-tertiary">Base + Target Bonus</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#16A34A', fontWeight: 600 }}>Paid Out</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: '#16A34A' }}>{formatMoney(sum.totalPaid, cur)}</div>
          <div className="text-xs text-tertiary">Settled payouts</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#D97706', fontWeight: 600 }}>Pending Payout</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: sum.totalPending > 0 ? '#D97706' : undefined }}>{formatMoney(sum.totalPending, cur)}</div>
          <div className="text-xs text-tertiary">Awaiting approval / payment</div>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load commissions" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !lines.length ? (
        <div className="card">
          <EmptyState
            icon={<Coins size={20} />}
            title="No sales commission records for this month"
            description="Once salesmen have Accepted Quotations, earned commissions and target bonuses calculate automatically here."
          />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Salesman</th>
                  <th style={{ textAlign: 'right' }}>Accepted Sales</th>
                  <th>Target Achievement</th>
                  <th>Rate</th>
                  <th style={{ textAlign: 'right' }}>Earned Commission</th>
                  <th>Payout Status</th>
                  {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {lines.map(l => (
                  <tr key={l.userId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{l.user.firstName} {l.user.lastName}</div>
                      <div className="text-xs text-secondary">{l.acceptedCount} accepted quote{l.acceptedCount === 1 ? '' : 's'}</div>
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>
                      {formatMoney(l.acceptedSales, l.currency)}
                    </td>
                    <td style={{ minWidth: 150 }}>
                      {l.targetAmount > 0 ? (
                        <>
                          <div className="text-xs tabular" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <span>Target {formatMoney(l.targetAmount, l.currency)}</span>
                            <strong style={{ color: l.targetAchieved ? '#16A34A' : undefined }}>{l.achievementPercent}%</strong>
                          </div>
                          <div style={{ height: 6, borderRadius: 99, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(100, l.achievementPercent)}%`, height: '100%', background: l.targetAchieved ? '#16A34A' : 'var(--primary)' }} />
                          </div>
                        </>
                      ) : (
                        <span className="text-xs text-tertiary">No target set</span>
                      )}
                    </td>
                    <td className="text-xs tabular">
                      <div>
                        <strong>{l.baseRatePercent}%</strong>
                        {l.targetBonusRatePercent > 0 ? ` + ${l.targetBonusRatePercent}% bonus` : ''}
                      </div>
                      {l.targetAchieved && (
                        <Badge color="#16A34A"><Trophy size={10} style={{ marginRight: 3 }} />Bonus Unlocked</Badge>
                      )}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--primary)' }}>
                        {formatMoney(l.totalCommission, l.currency)}
                      </div>
                      {l.bonusCommission > 0 && (
                        <div className="text-xs" style={{ color: '#16A34A' }}>
                          incl. +{formatMoney(l.bonusCommission, l.currency)} bonus
                        </div>
                      )}
                    </td>
                    <td>
                      {l.payout ? (
                        <div>
                          <Badge color={PAYOUT_COLOR[l.payout.status] || '#64748B'}>{PAYOUT_LABEL[l.payout.status] || l.payout.status}</Badge>
                          {l.payout.reference && <div className="text-xs text-tertiary">{l.payout.reference}</div>}
                        </div>
                      ) : (
                        <Badge color="#64748B">Not recorded</Badge>
                      )}
                    </td>
                    {isAdmin && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setRuleTarget({
                                userId: l.userId,
                                label: `Custom Rate — ${l.user.firstName} ${l.user.lastName}`,
                                baseRatePercent: l.baseRatePercent,
                                targetBonusRatePercent: l.targetBonusRatePercent,
                                targetBonusFlat: l.targetBonusFlat,
                                basis: l.basis,
                              })
                            }
                          >
                            <Award size={12} /> Rate
                          </Button>
                          <Button size="sm" variant="primary" onClick={() => setPayoutTarget(l)}>
                            <CheckCircle2 size={12} /> Payout
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {ruleTarget && <CommissionRuleModal target={ruleTarget} currency={cur} onClose={() => setRuleTarget(null)} />}
      {payoutTarget && <CommissionPayoutModal line={payoutTarget} month={month} onClose={() => setPayoutTarget(null)} />}
    </div>
  )
})

function CommissionRuleModal({
  target,
  currency,
  onClose,
}: {
  target: { userId: string | null; label: string; baseRatePercent: number; targetBonusRatePercent: number; targetBonusFlat: number; basis: 'EXCL_VAT' | 'GRAND_TOTAL' }
  currency: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [baseRatePercent, setBaseRatePercent] = useState(String(target.baseRatePercent))
  const [targetBonusRatePercent, setTargetBonusRatePercent] = useState(String(target.targetBonusRatePercent))
  const [targetBonusFlat, setTargetBonusFlat] = useState(String(target.targetBonusFlat))
  const [basis, setBasis] = useState<'EXCL_VAT' | 'GRAND_TOTAL'>(target.basis)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const base = Number(baseRatePercent)
      const bonus = Number(targetBonusRatePercent)
      const flat = Number(targetBonusFlat)
      if (!Number.isFinite(base) || base < 0 || base > 50) throw new Error('Base commission rate must be between 0% and 50%.')
      if (!Number.isFinite(bonus) || bonus < 0 || bonus > 50) throw new Error('Target bonus rate must be between 0% and 50%.')
      if (!Number.isFinite(flat) || flat < 0 || flat > 1_000_000) throw new Error('Flat bonus must be between 0 and 1,000,000.')
      setError(null)
      return api.post('/crm/commissions/rules', {
        userId: target.userId,
        baseRatePercent: base,
        targetBonusRatePercent: bonus,
        targetBonusFlat: flat,
        basis,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Commission rule saved')
      qc.invalidateQueries({ queryKey: ['crm-commissions'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={target.label}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save Rule</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Base Commission (%)">
          <input className="input tabular" type="number" min={0} max={50} step="0.25" value={baseRatePercent} onChange={e => setBaseRatePercent(e.target.value)} />
        </Field>
        <Field label="Target Hit Bonus (%)">
          <input className="input tabular" type="number" min={0} max={50} step="0.25" value={targetBonusRatePercent} onChange={e => setTargetBonusRatePercent(e.target.value)} />
        </Field>
      </div>
      <div className="form-row">
        <Field label={`Target Hit Flat Bonus (${currency})`}>
          <input className="input tabular" type="number" min={0} step="50" value={targetBonusFlat} onChange={e => setTargetBonusFlat(e.target.value)} />
        </Field>
        <Field label="Calculation Basis">
          <Select className="input" value={basis} onChange={e => setBasis(e.target.value as 'EXCL_VAT' | 'GRAND_TOTAL')}>
            <option value="EXCL_VAT">Net Sales (Excl. VAT)</option>
            <option value="GRAND_TOTAL">Grand Total (Incl. VAT)</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}

function CommissionPayoutModal({ line, month, onClose }: { line: CommissionLine; month: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState<'PENDING' | 'APPROVED' | 'PAID'>(line.payout?.status || 'APPROVED')
  const [reference, setReference] = useState(line.payout?.reference || '')
  const [notes, setNotes] = useState(line.payout?.notes || '')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () =>
      api.post('/crm/commissions/payouts', {
        userId: line.userId,
        month,
        status,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }).then(r => r.data),
    onSuccess: () => {
      toast.success(`Commission payout marked ${status}`)
      qc.invalidateQueries({ queryKey: ['crm-commissions'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Commission Payout — ${line.user.firstName} ${line.user.lastName} (${month})`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save Payout</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="text-xs text-secondary">
          <div>Accepted Sales: <strong>{formatMoney(line.acceptedSales, line.currency)}</strong></div>
          <div>Base: {formatMoney(line.baseCommission, line.currency)} · Bonus: {formatMoney(line.bonusCommission, line.currency)}</div>
        </div>
        <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: 'var(--primary)' }}>
          {formatMoney(line.totalCommission, line.currency)}
        </div>
      </div>
      <Field label="Payout Status">
        <Select className="input" value={status} onChange={e => setStatus(e.target.value as 'PENDING' | 'APPROVED' | 'PAID')}>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved for Payroll / Transfer</option>
          <option value="PAID">Paid / Settled</option>
        </Select>
      </Field>
      <Field label="Transfer / Payroll Reference">
        <input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="e.g., WPS-2026-12 or Bank Ref" />
      </Field>
      <Field label="Notes (optional)">
        <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional note…" />
      </Field>
    </Modal>
  )
}
