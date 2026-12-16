'use client'

import { memo, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Check, ExternalLink, Plus, Receipt, Trash2, Upload, X } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useAuthStore } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, confirmDialog, formatMoney } from '@/components/ui'

interface ExpenseClaim {
  id: string
  orgId: string
  userId: string
  claimNumber: string
  category: string
  title: string
  amount: number
  currency: string
  expenseDate: string
  receiptUrl: string | null
  notes: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REIMBURSED'
  payrollMonth: string | null
  reviewNote: string | null
  user?: { id: string; firstName: string; lastName: string; email: string }
  org?: { id: string; name: string }
}

interface SalaryAdvance {
  id: string
  orgId: string
  userId: string
  advanceNumber: string
  amount: number
  monthlyInstallment: number
  totalRepaid: number
  remainingBalance: number
  currency: string
  startMonth: string
  reason: string | null
  status: 'PENDING' | 'ACTIVE' | 'SETTLED' | 'REJECTED'
  reviewNote: string | null
  user?: { id: string; firstName: string; lastName: string; email: string }
  org?: { id: string; name: string }
}

const EXPENSE_CATEGORIES = [
  { id: 'FUEL', label: 'Fuel / Petrol' },
  { id: 'SALIK_TOLLS', label: 'Salik & Parking' },
  { id: 'TRAVEL', label: 'Business Travel' },
  { id: 'SPARE_PARTS', label: 'Spare Parts / Site' },
  { id: 'CLIENT_MEAL', label: 'Client Hospitality' },
  { id: 'OFFICE', label: 'Office Supplies' },
  { id: 'OTHER', label: 'Other Expense' },
] as const

const STATUS_COLOR: Record<string, string> = {
  PENDING: '#D97706',
  APPROVED: '#2563EB',
  ACTIVE: '#2563EB',
  REIMBURSED: '#16A34A',
  SETTLED: '#16A34A',
  REJECTED: '#DC2626',
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  ACTIVE: 'Active',
  REIMBURSED: 'Reimbursed',
  SETTLED: 'Settled',
  REJECTED: 'Rejected',
}

function catLabel(id: string) {
  return EXPENSE_CATEGORIES.find(c => c.id === id)?.label || id.replace(/_/g, ' ')
}

interface Props {
  isManager: boolean
  isAdmin: boolean
  scopeAll: boolean
}

export const HrExpensesPanel = memo(function HrExpensesPanel({ isManager, isAdmin, scopeAll }: Props) {
  const [sub, setSub] = useState<'expenses' | 'advances'>('expenses')

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="tabs">
          <button type="button" className={`tab${sub === 'expenses' ? ' active' : ''}`} onClick={() => setSub('expenses')}>
            <Receipt size={13} style={{ marginRight: 5 }} /> Expense Claims &amp; Petty Cash
          </button>
          <button type="button" className={`tab${sub === 'advances' ? ' active' : ''}`} onClick={() => setSub('advances')}>
            <Banknote size={13} style={{ marginRight: 5 }} /> Salary Advances / Loans
          </button>
        </div>
      </div>

      {sub === 'expenses' ? (
        <ExpensesSection isManager={isManager} isAdmin={isAdmin} scopeAll={scopeAll} />
      ) : (
        <AdvancesSection isAdmin={isAdmin} scopeAll={scopeAll} />
      )}
    </div>
  )
})

function ExpensesSection({ isManager, isAdmin, scopeAll }: { isManager: boolean; isAdmin: boolean; scopeAll: boolean }) {
  const qc = useQueryClient()
  const meId = useAuthStore(s => s.user?.id)
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [reviewTarget, setReviewTarget] = useState<{ claim: ExpenseClaim; decision: 'APPROVED' | 'REJECTED' } | null>(null)
  const [reviewMonth, setReviewMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [reviewNote, setReviewNote] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hr-expenses', statusFilter, scopeAll],
    queryFn: () =>
      api
        .get<{ data: ExpenseClaim[] }>('/hr/expenses', {
          params: {
            ...(statusFilter ? { status: statusFilter } : {}),
            ...(scopeAll ? { scope: 'all' } : {}),
          },
        })
        .then(r => r.data.data || []),
  })

  const claims = useMemo(() => data || [], [data])

  const stats = useMemo(() => {
    let pendingAmt = 0
    let approvedAmt = 0
    let reimbursedAmt = 0
    let pendingCount = 0
    for (const c of claims) {
      if (c.status === 'PENDING') { pendingAmt += c.amount; pendingCount += 1 }
      else if (c.status === 'APPROVED') approvedAmt += c.amount
      else if (c.status === 'REIMBURSED') reimbursedAmt += c.amount
    }
    return { pendingAmt, pendingCount, approvedAmt, reimbursedAmt, cur: claims[0]?.currency || 'AED' }
  }, [claims])

  const reviewMut = useMutation({
    mutationFn: ({ id, decision, payrollMonth, note }: { id: string; decision: 'APPROVED' | 'REJECTED'; payrollMonth: string; note: string }) =>
      api.post(`/hr/expenses/${id}/review`, { decision, payrollMonth, note: note.trim() || undefined }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.decision === 'APPROVED' ? 'Expense approved for payroll' : 'Expense rejected')
      setReviewTarget(null)
      setReviewNote('')
      qc.invalidateQueries({ queryKey: ['hr-expenses'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
      qc.invalidateQueries({ queryKey: ['hr-my-payslip'] })
    },
    onError: e => toast.error(e),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/expenses/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Expense claim deleted')
      qc.invalidateQueries({ queryKey: ['hr-expenses'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
    },
    onError: e => toast.error(e),
  })

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#D97706', fontWeight: 600 }}>Pending Approval</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{formatMoney(stats.pendingAmt, stats.cur)}</div>
          <div className="text-xs text-tertiary">{stats.pendingCount} claim(s)</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#2563EB', fontWeight: 600 }}>Queued for Payroll</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{formatMoney(stats.approvedAmt, stats.cur)}</div>
          <div className="text-xs text-tertiary">Auto-added to Net Pay</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#16A34A', fontWeight: 600 }}>Reimbursed</div>
          <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{formatMoney(stats.reimbursedAmt, stats.cur)}</div>
          <div className="text-xs text-tertiary">Settled via Payroll</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Select className="input input-sm" style={{ width: 165 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter expense status">
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved (Payroll)</option>
            <option value="REIMBURSED">Reimbursed</option>
            <option value="REJECTED">Rejected</option>
          </Select>
          <span className="text-xs text-secondary">{claims.length} claim(s)</span>
        </div>
        <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> Submit Expense Claim
        </Button>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load expense claims" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !claims.length ? (
        <div className="card">
          <EmptyState
            icon={<Receipt size={20} />}
            title="No expense claims"
            description="Submit fuel, Salik, spare parts, or client visit expenses for manager approval and automatic payroll reimbursement."
            action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> Submit Expense</Button>}
          />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Claim</th>
                  <th>Employee</th>
                  {scopeAll && <th className="hide-mobile">Company</th>}
                  <th>Category</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {claims.map(c => {
                  const canDelete = isAdmin || (c.userId === meId && c.status === 'PENDING')
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.title}</div>
                        <div className="text-xs text-tertiary tabular">
                          {c.claimNumber}
                          {c.payrollMonth ? ` · Payroll ${c.payrollMonth}` : ''}
                          {c.receiptUrl && (
                            <>
                              {' · '}
                              <a href={c.receiptUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                Receipt <ExternalLink size={10} />
                              </a>
                            </>
                          )}
                        </div>
                      </td>
                      <td>{c.user ? `${c.user.firstName} ${c.user.lastName}` : '—'}</td>
                      {scopeAll && <td className="hide-mobile text-xs text-secondary">{c.org?.name || '—'}</td>}
                      <td><Badge color="#64748B">{catLabel(c.category)}</Badge></td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{c.expenseDate}</td>
                      <td className="tabular" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMoney(c.amount, c.currency)}</td>
                      <td><Badge color={STATUS_COLOR[c.status] || '#64748B'}>{STATUS_LABEL[c.status] || c.status}</Badge></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {isManager && c.status === 'PENDING' && (
                            <>
                              <Button size="sm" variant="primary" onClick={() => { setReviewTarget({ claim: c, decision: 'APPROVED' }); setReviewMonth(c.expenseDate.slice(0, 7)); setReviewNote('') }}>
                                <Check size={12} /> Approve
                              </Button>
                              <Button size="sm" variant="danger" onClick={() => { setReviewTarget({ claim: c, decision: 'REJECTED' }); setReviewNote('') }}>
                                <X size={12} /> Reject
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete expense claim"
                              aria-label="Delete expense claim"
                              onClick={async () => {
                                const ok = await confirmDialog({ title: `Delete ${c.claimNumber}?`, message: `Remove "${c.title}" (${formatMoney(c.amount, c.currency)})?`, confirmLabel: 'Delete', danger: true })
                                if (ok) deleteMut.mutate(c.id)
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && <SubmitExpenseModal onClose={() => setCreateOpen(false)} />}

      <Modal
        open={!!reviewTarget}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `${reviewTarget.decision === 'APPROVED' ? 'Approve' : 'Reject'} ${reviewTarget.claim.claimNumber}` : 'Review Expense'}
        footer={
          <>
            <Button onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button
              variant={reviewTarget?.decision === 'APPROVED' ? 'primary' : 'danger'}
              loading={reviewMut.isPending}
              onClick={() => reviewTarget && reviewMut.mutate({ id: reviewTarget.claim.id, decision: reviewTarget.decision, payrollMonth: reviewMonth, note: reviewNote })}
            >
              Confirm {reviewTarget?.decision === 'APPROVED' ? 'Approval' : 'Rejection'}
            </Button>
          </>
        }
      >
        {reviewTarget?.decision === 'APPROVED' && (
          <Field label="Reimburse in Payroll Month">
            <input className="input" type="month" value={reviewMonth} onChange={e => setReviewMonth(e.target.value)} />
          </Field>
        )}
        <Field label="Reviewer Note (optional)">
          <textarea className="input" rows={2} value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="Optional comment…" />
        </Field>
      </Modal>
    </>
  )
}

function SubmitExpenseModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('FUEL')
  const [amount, setAmount] = useState('')
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [receiptUrl, setReceiptUrl] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleFile = (file?: File | null) => {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Receipt photo must be PNG, JPEG, or WEBP')
      return
    }
    if (file.size > 260_000) {
      setError('Receipt image must be under 250 KB (or paste an image URL)')
      return
    }
    setError(null)
    const reader = new FileReader()
    reader.onload = () => setReceiptUrl(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const submit = useMutation({
    mutationFn: () => {
      if (title.trim().length < 2) throw new Error('Please enter a brief description for this expense.')
      const amt = Number(amount)
      if (!Number.isFinite(amt) || amt <= 0 || amt > 1_000_000) throw new Error('Please enter a valid amount greater than 0.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) throw new Error('Please choose a valid expense date.')
      setError(null)
      return api.post('/hr/expenses', {
        title: title.trim(),
        category,
        amount: amt,
        expenseDate,
        receiptUrl: receiptUrl.trim() || undefined,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Expense claim submitted')
      qc.invalidateQueries({ queryKey: ['hr-expenses'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Submit Expense Claim"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={submit.isPending} onClick={() => submit.mutate()}>Submit Claim</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Description / Purpose *">
        <input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g., Sharjah client site visit fuel & Salik" />
      </Field>
      <div className="form-row">
        <Field label="Category">
          <Select className="input" value={category} onChange={e => setCategory(e.target.value)}>
            {EXPENSE_CATEGORIES.map(c => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Amount *">
          <input className="input tabular" type="number" min={1} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="150.00" />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Expense Date *">
          <input className="input" type="date" value={expenseDate} onChange={e => setExpenseDate(e.target.value)} />
        </Field>
        <Field label="Receipt Image (optional)">
          <label className="btn btn-sm" style={{ width: '100%', justifyContent: 'center', cursor: 'pointer' }}>
            <Upload size={13} /> {receiptUrl ? 'Receipt Attached' : 'Upload Photo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={e => handleFile(e.target.files?.[0])} />
          </label>
        </Field>
      </div>
      <Field label="Notes (optional)">
        <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Invoice / bill reference or remarks…" />
      </Field>
    </Modal>
  )
}

function AdvancesSection({ isAdmin, scopeAll }: { isAdmin: boolean; scopeAll: boolean }) {
  const qc = useQueryClient()
  const meId = useAuthStore(s => s.user?.id)
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [reviewTarget, setReviewTarget] = useState<{ adv: SalaryAdvance; decision: 'APPROVED' | 'REJECTED' } | null>(null)
  const [reviewNote, setReviewNote] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hr-advances', statusFilter, scopeAll],
    queryFn: () =>
      api
        .get<{ data: SalaryAdvance[] }>('/hr/advances', {
          params: {
            ...(statusFilter ? { status: statusFilter } : {}),
            ...(scopeAll ? { scope: 'all' } : {}),
          },
        })
        .then(r => r.data.data || []),
  })

  const advances = useMemo(() => data || [], [data])

  const reviewMut = useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: 'APPROVED' | 'REJECTED'; note: string }) =>
      api.post(`/hr/advances/${id}/review`, { decision, note: note.trim() || undefined }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.decision === 'APPROVED' ? 'Salary advance approved & scheduled in payroll' : 'Salary advance rejected')
      setReviewTarget(null)
      setReviewNote('')
      qc.invalidateQueries({ queryKey: ['hr-advances'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
      qc.invalidateQueries({ queryKey: ['hr-my-payslip'] })
    },
    onError: e => toast.error(e),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/advances/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Salary advance deleted')
      qc.invalidateQueries({ queryKey: ['hr-advances'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
    },
    onError: e => toast.error(e),
  })

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Select className="input input-sm" style={{ width: 165 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter advance status">
            <option value="">All Statuses</option>
            <option value="PENDING">Pending Approval</option>
            <option value="ACTIVE">Active Recovery</option>
            <option value="SETTLED">Settled / Paid Off</option>
            <option value="REJECTED">Rejected</option>
          </Select>
          <span className="text-xs text-secondary">{advances.length} record(s)</span>
        </div>
        <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> Request Salary Advance
        </Button>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load salary advances" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !advances.length ? (
        <div className="card">
          <EmptyState
            icon={<Banknote size={20} />}
            title="No salary advances or loans"
            description="Approved employee advances automatically deduct monthly installments during payroll and settle when remaining balance hits zero."
            action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> Request Advance</Button>}
          />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Advance</th>
                  <th>Employee</th>
                  {scopeAll && <th className="hide-mobile">Company</th>}
                  <th>Total / Installment</th>
                  <th>Repayment Progress</th>
                  <th>Start</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {advances.map(a => {
                  const pct = a.amount > 0 ? Math.min(100, Math.round((a.totalRepaid / a.amount) * 100)) : 0
                  const canDelete = (isAdmin && a.totalRepaid === 0) || (a.userId === meId && a.status === 'PENDING')
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="tabular" style={{ fontWeight: 600 }}>{a.advanceNumber}</div>
                        {a.reason && <div className="text-xs text-secondary truncate" style={{ maxWidth: 180 }}>{a.reason}</div>}
                      </td>
                      <td>{a.user ? `${a.user.firstName} ${a.user.lastName}` : '—'}</td>
                      {scopeAll && <td className="hide-mobile text-xs text-secondary">{a.org?.name || '—'}</td>}
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 700 }}>{formatMoney(a.amount, a.currency)}</div>
                        <div className="text-xs text-secondary">{formatMoney(a.monthlyInstallment, a.currency)}/mo</div>
                      </td>
                      <td style={{ minWidth: 140 }}>
                        <div className="text-xs tabular" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                          <span>Paid {formatMoney(a.totalRepaid, a.currency)}</span>
                          <strong>Rem {formatMoney(a.remainingBalance, a.currency)}</strong>
                        </div>
                        <div style={{ height: 6, borderRadius: 99, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? '#16A34A' : 'var(--primary)', transition: 'width .2s' }} />
                        </div>
                      </td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{a.startMonth}</td>
                      <td><Badge color={STATUS_COLOR[a.status] || '#64748B'}>{STATUS_LABEL[a.status] || a.status}</Badge></td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {isAdmin && a.status === 'PENDING' && (
                            <>
                              <Button size="sm" variant="primary" onClick={() => { setReviewTarget({ adv: a, decision: 'APPROVED' }); setReviewNote('') }}>
                                <Check size={12} /> Approve
                              </Button>
                              <Button size="sm" variant="danger" onClick={() => { setReviewTarget({ adv: a, decision: 'REJECTED' }); setReviewNote('') }}>
                                <X size={12} /> Reject
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete salary advance"
                              aria-label="Delete salary advance"
                              onClick={async () => {
                                const ok = await confirmDialog({ title: `Delete ${a.advanceNumber}?`, message: `Remove advance request for ${formatMoney(a.amount, a.currency)}?`, confirmLabel: 'Delete', danger: true })
                                if (ok) deleteMut.mutate(a.id)
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && <RequestAdvanceModal onClose={() => setCreateOpen(false)} />}

      <Modal
        open={!!reviewTarget}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `${reviewTarget.decision === 'APPROVED' ? 'Approve' : 'Reject'} ${reviewTarget.adv.advanceNumber}` : 'Review Advance'}
        footer={
          <>
            <Button onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button
              variant={reviewTarget?.decision === 'APPROVED' ? 'primary' : 'danger'}
              loading={reviewMut.isPending}
              onClick={() => reviewTarget && reviewMut.mutate({ id: reviewTarget.adv.id, decision: reviewTarget.decision, note: reviewNote })}
            >
              Confirm {reviewTarget?.decision === 'APPROVED' ? 'Approval' : 'Rejection'}
            </Button>
          </>
        }
      >
        <Field label="Admin / CEO Note (optional)">
          <textarea className="input" rows={2} value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="Optional comment…" />
        </Field>
      </Modal>
    </>
  )
}

function RequestAdvanceModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [amount, setAmount] = useState('')
  const [monthlyInstallment, setMonthlyInstallment] = useState('')
  const [startMonth, setStartMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const amtNum = Number(amount) || 0
  const instNum = Number(monthlyInstallment) || 0
  const estMonths = amtNum > 0 && instNum > 0 ? Math.ceil(amtNum / instNum) : 0

  const submit = useMutation({
    mutationFn: () => {
      const amt = Number(amount)
      const inst = Number(monthlyInstallment)
      if (!Number.isFinite(amt) || amt <= 0 || amt > 1_000_000) throw new Error('Advance amount must be greater than 0.')
      if (!Number.isFinite(inst) || inst <= 0 || inst > amt) throw new Error('Monthly deduction must be between 1 and the total advance amount.')
      if (!/^\d{4}-\d{2}$/.test(startMonth)) throw new Error('Please choose a valid deduction start month.')
      setError(null)
      return api.post('/hr/advances', {
        amount: amt,
        monthlyInstallment: inst,
        startMonth,
        reason: reason.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Salary advance requested')
      qc.invalidateQueries({ queryKey: ['hr-advances'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Request Salary Advance / Loan"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={submit.isPending} onClick={() => submit.mutate()}>Submit Request</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Total Advance Amount *">
          <input className="input tabular" type="number" min={1} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="3000" />
        </Field>
        <Field label="Monthly Payroll Deduction *">
          <input className="input tabular" type="number" min={1} step="0.01" value={monthlyInstallment} onChange={e => setMonthlyInstallment(e.target.value)} placeholder="500" />
        </Field>
      </div>
      {estMonths > 0 && (
        <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>
          Estimated repayment schedule: <strong>{estMonths} month{estMonths === 1 ? '' : 's'}</strong> starting {startMonth}.
        </div>
      )}
      <Field label="Start Deduction Month *">
        <input className="input" type="month" value={startMonth} onChange={e => setStartMonth(e.target.value)} />
      </Field>
      <Field label="Reason (optional)">
        <textarea className="input" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for salary advance…" />
      </Field>
    </Modal>
  )
}
