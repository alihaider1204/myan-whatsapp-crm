'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  MapPin, Clock, CalendarDays, Users, Wallet, Check, X, Plus, LogIn, LogOut, Edit, Download, Calculator,
  FileText, BellRing, Trash2, Upload, ShieldAlert, Receipt, Lock, FileDown, Briefcase,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatMoney, Select } from '@/components/ui'

const HrMyPayslipPanel = dynamic(
  () => import('@/components/HrMyPayslipPanel').then(m => ({ default: m.HrMyPayslipPanel })),
  { loading: () => <Loading label="Loading payslip…" /> },
)
const HrExpensesPanel = dynamic(
  () => import('@/components/HrExpensesPanel').then(m => ({ default: m.HrExpensesPanel })),
  { loading: () => <Loading label="Loading expenses & advances…" /> },
)
const HrExtensionsPanel = dynamic(
  () => import('@/components/HrExtensionsPanel').then(m => ({ default: m.HrExtensionsPanel })),
  { loading: () => <Loading label="Loading EOSB, assets & overtime…" /> },
)
const HrParityPanel = dynamic(
  () => import('@/components/HrParityPanel').then(m => ({ default: m.HrParityPanel })),
  { loading: () => <Loading label="Loading UAE HR Suite…" /> },
)

interface EmployeeProfile {
  orgId: string
  orgName?: string
  userId: string
  role?: string
  user?: { id: string; firstName: string; lastName: string; email: string }
  employeeCode: string | null
  department: string | null
  designation: string | null
  shiftStart: string
  shiftEnd: string
  graceMinutes: number
  currency: string
  joiningDate?: string | null
  baseSalary?: number
  housingAllowance?: number
  transportAllowance?: number
  otherAllowance?: number
  grossSalary?: number
  bankIban?: string | null
  laborCardNumber?: string | null
  gratuity?: { yearsOfService: number; dailyBasic: number; gratuityAmount: number; capped: boolean; eligible: boolean }
  annualLeaveQuota: number
  sickLeaveQuota: number
  casualLeaveQuota: number
  officeLat: number | null
  officeLng: number | null
  geofenceMeters: number
}

interface AttendanceRecord {
  id: string
  orgId: string
  userId: string
  date: string
  checkInAt: string | null
  checkInLat: number | null
  checkInLng: number | null
  checkInAddress: string | null
  checkInNote: string | null
  checkInDistanceM: number | null
  isFieldVisit: boolean
  checkOutAt: string | null
  workMinutes: number
  lateMinutes: number
  status: string
  user?: { firstName: string; lastName: string; email: string }
  org?: { id: string; name: string }
}

interface LeaveRequest {
  id: string
  orgId: string
  userId: string
  type: 'ANNUAL' | 'SICK' | 'CASUAL' | 'UNPAID'
  startDate: string
  endDate: string
  days: number
  reason: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  reviewNote: string | null
  user?: { firstName: string; lastName: string; email: string }
  org?: { id: string; name: string }
}

interface PayrollLine {
  orgId: string
  orgName: string
  userId: string
  user: { firstName: string; lastName: string; email: string }
  employeeCode: string | null
  designation: string | null
  currency: string
  baseSalary: number
  housingAllowance?: number
  transportAllowance?: number
  otherAllowance?: number
  grossSalary?: number
  expenseReimbursement?: number
  loanDeduction?: number
  workingDays: number
  presentDays: number
  lateDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  unpaidDeduction: number
  lateDeduction: number
  totalDeductions: number
  netPayable: number
  locked?: boolean
}

const ATT_COLOR: Record<string, string> = {
  PRESENT: '#16A34A',
  LATE: '#D97706',
  HALF_DAY: '#EA580C',
  ABSENT: '#DC2626',
  ON_LEAVE: '#2563EB',
}

const LEAVE_COLOR: Record<string, string> = {
  PENDING: '#D97706',
  APPROVED: '#16A34A',
  REJECTED: '#DC2626',
  CANCELLED: '#64748B',
}

function fmtTime(iso?: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function fmtHours(mins: number) {
  if (!mins) return '—'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${h}h ${m}m`
}

function getBrowserCoords(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null)
  return new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000 },
    )
  })
}

export default function Hr() {
  const params = useSearchParams()
  const initialTab = params.get('tab')
  const initialSub = params.get('sub')
  const isOwner = useHasRole('OWNER')
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')
  type HrTab = 'my' | 'leaves' | 'expenses' | 'payslip' | 'documents' | 'extensions' | 'parity' | 'team' | 'payroll'
  const derivedTab: HrTab =
    initialTab === 'documents' ||
    initialTab === 'leaves' ||
    initialTab === 'payroll' ||
    initialTab === 'team' ||
    initialTab === 'expenses' ||
    initialTab === 'payslip' ||
    initialTab === 'extensions' ||
    initialTab === 'parity'
      ? initialTab
      : 'my'
  const [tabOverride, setTabOverride] = useState<{ forUrl: string | null; value: HrTab } | null>(null)
  const tab: HrTab = tabOverride && tabOverride.forUrl === initialTab ? tabOverride.value : derivedTab
  const setTab = (next: HrTab) => setTabOverride({ forUrl: initialTab, value: next })
  const [scopeAll, setScopeAll] = useState(false)
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))

  const { data: docCountData } = useQuery({
    queryKey: ['hr-docs-badge', isOwner && scopeAll],
    queryFn: () => api.get<{ summary: { expiring60: number; expired: number } }>('/hr/documents', { params: { filter: 'expiring_60', ...(isOwner && scopeAll ? { scope: 'all' } : {}) } }).then(r => r.data),
    staleTime: 60_000,
    meta: { silent: true },
  })
  const docsAlertCount = docCountData?.summary?.expiring60 ?? 0

  return (
    <div className="page">
      <PageHeader
        title="HR & Payroll"
        subtitle="Attendance, leave requests, expenses, payslips, and UAE payroll."
        actions={
          isOwner && tab !== 'my' && tab !== 'payslip' ? (
            <label className="check" style={{ alignItems: 'center' }}>
              <input type="checkbox" checked={scopeAll} onChange={e => setScopeAll(e.target.checked)} />
              All companies
            </label>
          ) : undefined
        }
      />

      <div className="tabs-line" role="tablist" style={{ marginBottom: 18 }}>
        <button type="button" role="tab" aria-selected={tab === 'my'} className="tab-line" onClick={() => setTab('my')}>
          <MapPin size={14} /> My Attendance
        </button>
        <button type="button" role="tab" aria-selected={tab === 'leaves'} className="tab-line" onClick={() => setTab('leaves')}>
          <CalendarDays size={14} /> Leaves
        </button>
        <button type="button" role="tab" aria-selected={tab === 'expenses'} className="tab-line" onClick={() => setTab('expenses')}>
          <Receipt size={14} /> Expenses &amp; Advances
        </button>
        <button type="button" role="tab" aria-selected={tab === 'payslip'} className="tab-line" onClick={() => setTab('payslip')}>
          <FileDown size={14} /> My Payslip
        </button>
        <button type="button" role="tab" aria-selected={tab === 'documents'} className="tab-line" onClick={() => setTab('documents')}>
          <FileText size={14} /> Documents
          {docsAlertCount > 0 && (
            <span style={{ marginLeft: 4, padding: '1px 6px', borderRadius: 99, fontSize: 11, fontWeight: 700, background: (docCountData?.summary?.expired ?? 0) > 0 ? '#DC2626' : '#D97706', color: '#fff' }}>
              {docsAlertCount}
            </span>
          )}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'extensions'} className="tab-line" onClick={() => setTab('extensions')}>
          <Briefcase size={14} /> Assets, OT &amp; EOSB
        </button>
        {isManager && (
          <button type="button" role="tab" aria-selected={tab === 'parity'} className="tab-line" onClick={() => setTab('parity')}>
            <ShieldAlert size={14} /> UAE HR Suite
          </button>
        )}
        {isManager && (
          <button type="button" role="tab" aria-selected={tab === 'team'} className="tab-line" onClick={() => setTab('team')}>
            <Users size={14} /> Team Register
          </button>
        )}
        {isAdmin && (
          <button type="button" role="tab" aria-selected={tab === 'payroll'} className="tab-line" onClick={() => setTab('payroll')}>
            <Wallet size={14} /> Employees &amp; Payroll
          </button>
        )}
      </div>

      {tab === 'my' && <MyAttendanceTab month={month} />}
      {tab === 'leaves' && <LeavesTab isManager={isManager} scopeAll={isOwner && scopeAll} />}
      {tab === 'expenses' && <HrExpensesPanel isManager={isManager} isAdmin={isAdmin} scopeAll={isOwner && scopeAll} />}
      {tab === 'payslip' && <HrMyPayslipPanel month={month} setMonth={setMonth} />}
      {tab === 'documents' && <DocumentsTab isManager={isManager} scopeAll={isOwner && scopeAll} />}
      {tab === 'extensions' && <HrExtensionsPanel />}
      {tab === 'parity' && isManager && (
        <HrParityPanel
          initialSub={
            initialSub === 'letters' || initialSub === 'benefits' || initialSub === 'pro-vault' || initialSub === 'roster'
              ? initialSub
              : undefined
          }
        />
      )}
      {tab === 'team' && isManager && <TeamAttendanceTab month={month} setMonth={setMonth} scopeAll={isOwner && scopeAll} />}
      {tab === 'payroll' && isAdmin && <PayrollTab month={month} setMonth={setMonth} isAdmin={isAdmin} scopeAll={isOwner && scopeAll} />}
    </div>
  )
}

function MyAttendanceTab({ month }: { month: string }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const [isFieldVisit, setIsFieldVisit] = useState(false)
  const [locating, setLocating] = useState(false)

  const { data: me, isLoading } = useQuery({
    queryKey: ['hr-me'],
    queryFn: () =>
      api.get<{
        profile: EmployeeProfile
        today: string
        todayAttendance: AttendanceRecord | null
        balances: {
          annual: { quota: number; used: number; remaining: number }
          sick: { quota: number; used: number; remaining: number }
          casual: { quota: number; used: number; remaining: number }
        }
        todayShift?: {
          id: string
          locationNote?: string | null
          shiftTemplate: { name: string; shiftType: string; startTime: string; endTime: string; graceMinutes: number; color: string }
        } | null
      }>('/hr/me').then(r => r.data),
  })

  const { data: history = [] } = useQuery({
    queryKey: ['hr-my-attendance', month, me?.profile.userId],
    enabled: Boolean(me?.profile.userId),
    queryFn: () =>
      api
        .get<AttendanceRecord[]>('/hr/attendance', {
          params: { month, userId: me?.profile.userId },
        })
        .then(r => r.data),
  })

  const checkIn = useMutation({
    mutationFn: async () => {
      setLocating(true)
      const coords = await getBrowserCoords().finally(() => setLocating(false))
      const hasGeofence = me?.profile?.officeLat != null && me?.profile?.officeLng != null
      if (hasGeofence && !isFieldVisit && !coords) {
        throw new Error('Location permission is required for GPS check-in. Allow location access in your browser or mark this as a Field Sales Visit.')
      }
      return api.post<AttendanceRecord>('/hr/attendance/check-in', {
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        note: note.trim() || undefined,
        isFieldVisit,
      }).then(r => r.data)
    },
    onSuccess: r => {
      toast.success(r.lateMinutes > 0 ? `Checked in (${r.lateMinutes}m late)` : 'Checked in successfully')
      setNote('')
      qc.invalidateQueries({ queryKey: ['hr-me'] })
      qc.invalidateQueries({ queryKey: ['hr-my-attendance'] })
    },
    onError: e => toast.error(e),
  })

  const checkOut = useMutation({
    mutationFn: async () => {
      setLocating(true)
      const coords = await getBrowserCoords().finally(() => setLocating(false))
      return api.post<AttendanceRecord>('/hr/attendance/check-out', {
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        note: note.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: r => {
      toast.success(`Checked out (${fmtHours(r.workMinutes)} worked)`)
      setNote('')
      qc.invalidateQueries({ queryKey: ['hr-me'] })
      qc.invalidateQueries({ queryKey: ['hr-my-attendance'] })
    },
    onError: e => toast.error(e),
  })

  if (isLoading || !me) return <Loading />

  const att = me.todayAttendance
  const checkedIn = !!att?.checkInAt
  const checkedOut = !!att?.checkOutAt

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={17} /> Today ({me.today})
              {att && <Badge color={ATT_COLOR[att.status] || '#64748B'}>{att.status.replace('_', ' ')}</Badge>}
            </div>
            <div className="text-xs text-secondary" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {me.todayShift?.shiftTemplate ? (
                <>
                  <Badge color={me.todayShift.shiftTemplate.color || '#059669'}>
                    Rostered: {me.todayShift.shiftTemplate.name} ({me.todayShift.shiftTemplate.startTime}–{me.todayShift.shiftTemplate.endTime})
                  </Badge>
                  {me.todayShift.locationNote && <span>· {me.todayShift.locationNote}</span>}
                </>
              ) : (
                <span>Shift: {me.profile.shiftStart} – {me.profile.shiftEnd} (grace {me.profile.graceMinutes}m)</span>
              )}
              {me.profile.designation ? ` · ${me.profile.designation}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!checkedIn ? (
              <Button variant="primary" loading={checkIn.isPending || locating} onClick={() => checkIn.mutate()}>
                <LogIn size={15} /> GPS Check In
              </Button>
            ) : !checkedOut ? (
              <Button variant="danger" loading={checkOut.isPending || locating} onClick={() => checkOut.mutate()}>
                <LogOut size={15} /> GPS Check Out
              </Button>
            ) : (
              <Badge color="#16A34A">Day Completed ({fmtHours(att.workMinutes)})</Badge>
            )}
          </div>
        </div>

        {(!checkedIn || !checkedOut) && (
          <div style={{ display: 'grid', gap: 10 }}>
            <input
              className="input"
              placeholder={checkedIn ? 'Check-out remark (optional)…' : 'Check-in remark / client site name (optional)…'}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
            {!checkedIn && (
              <label className="check">
                <input type="checkbox" checked={isFieldVisit} onChange={e => setIsFieldVisit(e.target.checked)} />
                Mark as Field Sales / Client Site Visit
              </label>
            )}
          </div>
        )}

        {att && (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)' }} className="text-xs tabular">
            <span>Check In: <strong>{fmtTime(att.checkInAt)}</strong></span>
            <span>Check Out: <strong>{fmtTime(att.checkOutAt)}</strong></span>
            <span>Worked: <strong>{fmtHours(att.workMinutes)}</strong></span>
            {att.lateMinutes > 0 && <span style={{ color: '#D97706' }}>Late: <strong>{att.lateMinutes}m</strong></span>}
            {att.checkInLat != null && (
              <span>GPS: <strong>{att.checkInLat}, {att.checkInLng}</strong>{att.isFieldVisit ? ' (Field Visit)' : ''}</span>
            )}
          </div>
        )}
      </div>

      <div className="grid-stats">
        <div className="card stat">
          <div className="stat-label">Annual Leave</div>
          <div className="stat-value">{me.balances.annual.remaining}</div>
          <div className="stat-sub">of {me.balances.annual.quota} days remaining</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Sick Leave</div>
          <div className="stat-value">{me.balances.sick.remaining}</div>
          <div className="stat-sub">of {me.balances.sick.quota} days remaining</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Casual Leave</div>
          <div className="stat-value">{me.balances.casual.remaining}</div>
          <div className="stat-sub">of {me.balances.casual.quota} days remaining</div>
        </div>
      </div>

      <div className="card">
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13.5 }}>
          My Attendance History ({month})
        </div>
        {!history.length ? (
          <EmptyState icon={<Clock size={18} />} title="No attendance records this month" description="Use GPS Check In above to record your attendance." />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>Worked</th>
                  <th>Location / Note</th>
                </tr>
              </thead>
              <tbody>
                {history.map(r => (
                  <tr key={r.id}>
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{r.date}</td>
                    <td><Badge color={ATT_COLOR[r.status] || '#64748B'}>{r.status.replace('_', ' ')}</Badge></td>
                    <td className="tabular">{fmtTime(r.checkInAt)}</td>
                    <td className="tabular">{fmtTime(r.checkOutAt)}</td>
                    <td className="tabular">{fmtHours(r.workMinutes)}</td>
                    <td className="text-xs text-secondary">
                      {r.isFieldVisit && <Badge color="#2563EB">Field</Badge>}{' '}
                      {r.checkInNote || (r.checkInLat != null ? `${r.checkInLat}, ${r.checkInLng}` : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function LeavesTab({ isManager, scopeAll }: { isManager: boolean; scopeAll: boolean }) {
  const qc = useQueryClient()
  const meId = useAuthStore(s => s.user?.id)
  const [applyOpen, setApplyOpen] = useState(false)
  const [reviewTarget, setReviewTarget] = useState<{ req: LeaveRequest; action: 'APPROVE' | 'REJECT' } | null>(null)
  const [reviewNote, setReviewNote] = useState('')

  const { data: leaves = [], isLoading } = useQuery({
    queryKey: ['hr-leaves', scopeAll],
    queryFn: () => api.get<LeaveRequest[]>('/hr/leaves', { params: scopeAll ? { scope: 'all' } : undefined }).then(r => r.data),
  })

  const review = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: 'APPROVE' | 'REJECT'; note: string }) =>
      api.post(`/hr/leaves/${id}/review`, { action, note }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.action === 'APPROVE' ? 'Leave approved' : 'Leave rejected')
      setReviewTarget(null)
      setReviewNote('')
      qc.invalidateQueries({ queryKey: ['hr-leaves'] })
      qc.invalidateQueries({ queryKey: ['hr-me'] })
    },
    onError: e => toast.error(e),
  })

  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/hr/leaves/${id}/cancel`).then(r => r.data),
    onSuccess: () => {
      toast.success('Leave request cancelled')
      qc.invalidateQueries({ queryKey: ['hr-leaves'] })
    },
    onError: e => toast.error(e),
  })

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div className="text-sm text-secondary">{leaves.length} leave request(s)</div>
        <Button variant="primary" onClick={() => setApplyOpen(true)}><Plus size={14} /> Apply for Leave</Button>
      </div>

      {isLoading ? (
        <Loading />
      ) : !leaves.length ? (
        <div className="card">
          <EmptyState icon={<CalendarDays size={20} />} title="No leave requests" description="Submit a leave request for Branch Manager or CEO approval." />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  {scopeAll && <th>Company</th>}
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Days</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leaves.map(l => (
                  <tr key={l.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{l.user ? `${l.user.firstName} ${l.user.lastName}` : '—'}</div>
                      {l.reason && <div className="text-xs text-secondary truncate" style={{ maxWidth: 200 }}>{l.reason}</div>}
                    </td>
                    {scopeAll && <td className="text-xs text-secondary">{l.org?.name || '—'}</td>}
                    <td><Badge color="#64748B">{l.type}</Badge></td>
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{l.startDate} → {l.endDate}</td>
                    <td className="tabular">{l.days}</td>
                    <td><Badge color={LEAVE_COLOR[l.status] || '#64748B'}>{l.status}</Badge></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        {isManager && l.status === 'PENDING' && (
                          <>
                            <Button size="sm" variant="primary" onClick={() => { setReviewTarget({ req: l, action: 'APPROVE' }); setReviewNote('') }}>
                              <Check size={13} /> Approve
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => { setReviewTarget({ req: l, action: 'REJECT' }); setReviewNote('') }}>
                              <X size={13} /> Reject
                            </Button>
                          </>
                        )}
                        {l.userId === meId && l.status === 'PENDING' && (
                          <Button size="sm" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate(l.id)}>
                            Cancel
                          </Button>
                        )}
                        {!(isManager && l.status === 'PENDING') && !(l.userId === meId && l.status === 'PENDING') && (
                          <span className="text-xs text-tertiary">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {applyOpen && <ApplyLeaveModal onClose={() => setApplyOpen(false)} />}

      <Modal
        open={!!reviewTarget}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `${reviewTarget.action === 'APPROVE' ? 'Approve' : 'Reject'} Leave Request` : 'Review Leave'}
        footer={
          <>
            <Button onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button
              variant={reviewTarget?.action === 'APPROVE' ? 'primary' : 'danger'}
              loading={review.isPending}
              onClick={() => reviewTarget && review.mutate({ id: reviewTarget.req.id, action: reviewTarget.action, note: reviewNote })}
            >
              Confirm {reviewTarget?.action === 'APPROVE' ? 'Approval' : 'Rejection'}
            </Button>
          </>
        }
      >
        <Field label="Manager / CEO Note (optional)">
          <textarea className="input" rows={2} value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="Optional note to employee…" />
        </Field>
      </Modal>
    </>
  )
}

function ApplyLeaveModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const today = new Date().toISOString().slice(0, 10)
  const [type, setType] = useState<'ANNUAL' | 'SICK' | 'CASUAL' | 'UNPAID'>('ANNUAL')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = useMutation({
    mutationFn: () => {
      if (!startDate || !endDate) throw new Error('Please select both start and end dates.')
      const s = new Date(`${startDate}T00:00:00Z`).getTime()
      const e = new Date(`${endDate}T00:00:00Z`).getTime()
      if (Number.isNaN(s) || Number.isNaN(e)) throw new Error('Please enter valid dates.')
      if (e < s) throw new Error('End date cannot be earlier than start date.')
      const days = Math.round((e - s) / 86_400_000) + 1
      if (days > 60) throw new Error('Leave requests cannot exceed 60 days at once.')
      setError(null)
      return api.post('/hr/leaves', { type, startDate, endDate, reason: reason.trim() || undefined }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Leave request submitted')
      qc.invalidateQueries({ queryKey: ['hr-leaves'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Apply for Leave"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={submit.isPending} onClick={() => submit.mutate()}>Submit Request</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label="Leave Type">
        <Select className="input" value={type} onChange={e => setType(e.target.value as 'ANNUAL' | 'SICK' | 'CASUAL' | 'UNPAID')}>
          <option value="ANNUAL">Annual Leave</option>
          <option value="SICK">Sick Leave</option>
          <option value="CASUAL">Casual Leave</option>
          <option value="UNPAID">Unpaid Leave</option>
        </Select>
      </Field>
      <div className="form-row">
        <Field label="Start Date"><input className="input" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></Field>
        <Field label="End Date"><input className="input" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></Field>
      </div>
      <Field label="Reason">
        <textarea className="input" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Brief reason for leave…" />
      </Field>
    </Modal>
  )
}

function TeamAttendanceTab({ month, setMonth, scopeAll }: { month: string; setMonth: (m: string) => void; scopeAll: boolean }) {
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['hr-team-attendance', month, scopeAll],
    queryFn: () =>
      api.get<AttendanceRecord[]>('/hr/attendance', { params: { month, ...(scopeAll ? { scope: 'all' } : {}) } }).then(r => r.data),
  })

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div className="text-sm text-secondary">{rows.length} attendance record(s)</div>
        <input className="input input-sm" style={{ width: 160 }} type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Select month" />
      </div>
      {isLoading ? (
        <Loading />
      ) : !rows.length ? (
        <div className="card">
          <EmptyState icon={<Users size={20} />} title="No team attendance records" description="Attendance logs will appear here once staff check in." />
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  {scopeAll && <th>Company</th>}
                  <th>Date</th>
                  <th>Status</th>
                  <th>In / Out</th>
                  <th>Worked</th>
                  <th>GPS / Visit</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 500 }}>{r.user ? `${r.user.firstName} ${r.user.lastName}` : '—'}</td>
                    {scopeAll && <td className="text-xs text-secondary">{r.org?.name || '—'}</td>}
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{r.date}</td>
                    <td><Badge color={ATT_COLOR[r.status] || '#64748B'}>{r.status.replace('_', ' ')}</Badge></td>
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{fmtTime(r.checkInAt)} / {fmtTime(r.checkOutAt)}</td>
                    <td className="tabular">{fmtHours(r.workMinutes)}</td>
                    <td className="text-xs text-secondary">
                      {r.isFieldVisit && <Badge color="#2563EB">Field</Badge>}{' '}
                      {r.checkInDistanceM != null ? `${r.checkInDistanceM}m` : r.checkInLat != null ? `${r.checkInLat}, ${r.checkInLng}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

function PayrollTab({ month, setMonth, isAdmin, scopeAll }: { month: string; setMonth: (m: string) => void; isAdmin: boolean; scopeAll: boolean }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<EmployeeProfile | null>(null)
  const [exportingWps, setExportingWps] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [calcSalary, setCalcSalary] = useState('8000')
  const [calcYears, setCalcYears] = useState('3')

  const { data: payroll, isLoading } = useQuery({
    queryKey: ['hr-payroll', month, scopeAll],
    queryFn: () =>
      api.get<{ month: string; lines: PayrollLine[] }>('/hr/payroll', { params: { month, ...(scopeAll ? { scope: 'all' } : {}) } }).then(r => r.data),
  })

  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees', scopeAll],
    queryFn: () => api.get<EmployeeProfile[]>('/hr/employees', { params: scopeAll ? { scope: 'all' } : undefined }).then(r => r.data),
    enabled: isAdmin,
  })

  const lockMonth = useMutation({
    mutationFn: () =>
      api.post<{ month: string; lockedCount: number; newlyLocked?: number }>('/hr/payroll/lock', {}, { params: { month, ...(scopeAll ? { scope: 'all' } : {}) } }).then(r => r.data),
    onSuccess: res => {
      toast.success(`Locked ${res.month} payroll (${res.newlyLocked ?? res.lockedCount} staff finalized)`)
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
      qc.invalidateQueries({ queryKey: ['hr-expenses'] })
      qc.invalidateQueries({ queryKey: ['hr-advances'] })
      qc.invalidateQueries({ queryKey: ['hr-my-payslip'] })
    },
    onError: e => toast.error(e),
  })

  const lines = payroll?.lines || []
  const wpsCurrency = lines[0]?.currency || 'AED'
  const allLocked = lines.length > 0 && lines.every(l => l.locked)

  const handleDownloadPayslip = async (line: PayrollLine) => {
    setDownloadingId(`${line.orgId}:${line.userId}`)
    try {
      const res = await api.get<Blob>(`/hr/payroll/payslip/${line.userId}/pdf`, {
        params: { month },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      const tag = (line.employeeCode || line.user.firstName || 'Employee').replace(/[^a-zA-Z0-9_-]/g, '_')
      a.download = `Payslip-${tag}-${month}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      toast.success(`Downloaded payslip for ${line.user.firstName}`)
    } catch (e) {
      toast.error(e, 'Could not download payslip PDF')
    } finally {
      setDownloadingId(null)
    }
  }

  const handleExportWps = async () => {
    setExportingWps(true)
    try {
      const res = await api.get<Blob>('/hr/payroll/wps', {
        params: { month, ...(scopeAll ? { scope: 'all' } : {}) },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `WPS-${month}.SIF`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      toast.success(`Exported WPS-${month}.SIF`)
    } catch (e) {
      toast.error(e, 'Could not export WPS file')
    } finally {
      setExportingWps(false)
    }
  }

  // Live UAE Labour Law Gratuity Calculator (Federal Decree-Law No. 33 of 2021)
  const calcBasic = Math.max(0, Number(calcSalary) || 0)
  const calcYrs = Math.max(0, Number(calcYears) || 0)
  const calcDaily = calcBasic / 30
  const calcRaw = calcYrs < 1 ? 0 : calcDaily * (21 * Math.min(calcYrs, 5) + 30 * Math.max(0, calcYrs - 5))
  const calcAmount = Math.min(calcRaw, calcBasic * 24)

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="text-sm text-secondary" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>{isAdmin ? `Monthly Payroll Summary (${lines.length} staff)` : 'My Monthly Salary Slip'}</span>
          {allLocked && <Badge color="#16A34A">Locked</Badge>}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="input input-sm" style={{ width: 160 }} type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Payroll month" />
          {isAdmin && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={allLocked || !lines.length}
                loading={lockMonth.isPending}
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Finalize & Lock ${month} Payroll?`,
                    message: 'Locking freezes payslips for this month, marks approved expense claims as REIMBURSED, and deducts active salary advance installments.',
                    confirmLabel: 'Lock Payroll',
                  })
                  if (ok) lockMonth.mutate()
                }}
              >
                <Lock size={13} /> {allLocked ? 'Month Locked' : 'Lock Month'}
              </Button>
              <Button size="sm" variant="secondary" loading={exportingWps} onClick={handleExportWps}>
                <Download size={13} /> Export WPS (.SIF)
              </Button>
            </>
          )}
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  {scopeAll && <th>Company</th>}
                  <th>Basic / Gross</th>
                  <th>Present / Late</th>
                  <th>Reimb.</th>
                  <th>Deductions</th>
                  <th>Net Payable</th>
                  <th style={{ textAlign: 'right' }}>Payslip</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(l => {
                  const gross = l.grossSalary ?? l.baseSalary
                  const allowances = Math.max(0, gross - l.baseSalary)
                  const rowKey = `${l.orgId}:${l.userId}`
                  return (
                    <tr key={rowKey}>
                      <td>
                        <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{l.user.firstName} {l.user.lastName}</span>
                          {l.locked && <Badge color="#16A34A">Locked</Badge>}
                        </div>
                        <div className="text-xs text-secondary">{l.designation || l.user.email}</div>
                      </td>
                      {scopeAll && <td className="text-xs text-secondary">{l.orgName}</td>}
                      <td className="tabular">
                        <div style={{ fontWeight: 600 }}>{formatMoney(gross, l.currency)}</div>
                        <div className="text-xs text-tertiary">
                          Basic {formatMoney(l.baseSalary, l.currency)}
                          {allowances > 0 ? ` + ${formatMoney(allowances, l.currency)} allw.` : ''}
                        </div>
                      </td>
                      <td className="tabular">
                        <div>{l.presentDays}d / {l.lateDays} late</div>
                        {l.unpaidLeaveDays > 0 && <div className="text-xs text-danger">{l.unpaidLeaveDays}d unpaid</div>}
                      </td>
                      <td className="tabular" style={{ color: (l.expenseReimbursement || 0) > 0 ? '#16A34A' : undefined }}>
                        {(l.expenseReimbursement || 0) > 0 ? `+${formatMoney(l.expenseReimbursement || 0, l.currency)}` : '—'}
                      </td>
                      <td className="tabular text-danger">
                        {l.totalDeductions > 0 ? (
                          <div>
                            <div>-{formatMoney(l.totalDeductions, l.currency)}</div>
                            {(l.loanDeduction || 0) > 0 && <div className="text-xs">incl. {formatMoney(l.loanDeduction || 0, l.currency)} loan</div>}
                          </div>
                        ) : '—'}
                      </td>
                      <td className="tabular" style={{ fontWeight: 700 }}>{formatMoney(l.netPayable, l.currency)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={downloadingId === rowKey}
                          onClick={() => handleDownloadPayslip(l)}
                        >
                          <FileDown size={13} /> PDF
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdmin && employees.length > 0 && (
        <div className="card">
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13.5 }}>
            Employee Profiles, UAE Salary Structure (Basic + Allowances) &amp; WPS Bank Info
          </div>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Designation</th>
                  <th>Shift</th>
                  <th>Basic / Gross</th>
                  <th>UAE Gratuity</th>
                  <th style={{ textAlign: 'right' }}>Edit</th>
                </tr>
              </thead>
              <tbody>
                {employees.map(emp => {
                  const gross = emp.grossSalary ?? (emp.baseSalary ?? 0)
                  const allw = Math.max(0, gross - (emp.baseSalary ?? 0))
                  return (
                    <tr key={`${emp.orgId}:${emp.userId}`}>
                      <td style={{ fontWeight: 500 }}>
                        <div>{emp.user ? `${emp.user.firstName} ${emp.user.lastName}` : emp.userId}</div>
                        <div className="text-xs text-tertiary">
                          {emp.joiningDate ? `Joined ${emp.joiningDate}` : 'No join date'}
                          {emp.bankIban ? ' · IBAN on file' : ''}
                        </div>
                      </td>
                      <td className="text-secondary">{emp.designation || emp.department || '—'}</td>
                      <td className="tabular">{emp.shiftStart} – {emp.shiftEnd}</td>
                      <td className="tabular">
                        {emp.role === 'OWNER' ? (
                          <span className="text-tertiary">Owner (N/A)</span>
                        ) : (
                          <div>
                            <strong>{formatMoney(gross, emp.currency)}</strong>
                            <div className="text-xs text-tertiary">
                              Basic {formatMoney(emp.baseSalary ?? 0, emp.currency)}
                              {allw > 0 ? ` + ${formatMoney(allw, emp.currency)}` : ''}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="tabular">
                        {emp.role === 'OWNER' ? (
                          <span className="text-tertiary">—</span>
                        ) : emp.gratuity?.eligible ? (
                          <div>
                            <strong>{formatMoney(emp.gratuity.gratuityAmount, emp.currency)}</strong>
                            <div className="text-xs text-tertiary">{emp.gratuity.yearsOfService} yrs (on Basic)</div>
                          </div>
                        ) : (
                          <span className="text-xs text-tertiary">{emp.joiningDate ? '< 1 yr' : 'Set join date'}</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="icon-btn" title="Edit HR profile" aria-label="Edit HR profile" onClick={() => setEditing(emp)}>
                          <Edit size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdmin && (
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Calculator size={15} />
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>UAE End-of-Service Gratuity Calculator</span>
            <span className="text-xs text-tertiary">(21 days/yr for 1–5 yrs · 30 days/yr after 5 yrs · max 24 mos · Basic Salary only)</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
            <Field label={`Monthly Basic Salary (${wpsCurrency})`}>
              <input className="input input-sm tabular" type="number" min={0} value={calcSalary} onChange={e => setCalcSalary(e.target.value)} />
            </Field>
            <Field label="Years of Service">
              <input className="input input-sm tabular" type="number" min={0} max={50} step="0.5" value={calcYears} onChange={e => setCalcYears(e.target.value)} />
            </Field>
            <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
              <div className="text-xs text-secondary">Estimated Gratuity</div>
              <div className="tabular" style={{ fontSize: 17, fontWeight: 700, color: 'var(--primary)' }}>
                {formatMoney(calcAmount, wpsCurrency)}
              </div>
            </div>
          </div>
        </div>
      )}

      {editing && <EditEmployeeModal emp={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function EditEmployeeModal({ emp, onClose }: { emp: EmployeeProfile; onClose: () => void }) {
  const qc = useQueryClient()
  const [employeeCode, setEmployeeCode] = useState(emp.employeeCode || '')
  const [department, setDepartment] = useState(emp.department || '')
  const [designation, setDesignation] = useState(emp.designation || '')
  const [shiftStart, setShiftStart] = useState(emp.shiftStart || '09:00')
  const [shiftEnd, setShiftEnd] = useState(emp.shiftEnd || '18:00')
  const [baseSalary, setBaseSalary] = useState(String(emp.baseSalary ?? 0))
  const [housingAllowance, setHousingAllowance] = useState(String(emp.housingAllowance ?? 0))
  const [transportAllowance, setTransportAllowance] = useState(String(emp.transportAllowance ?? 0))
  const [otherAllowance, setOtherAllowance] = useState(String(emp.otherAllowance ?? 0))
  const [bankIban, setBankIban] = useState(emp.bankIban || '')
  const [laborCardNumber, setLaborCardNumber] = useState(emp.laborCardNumber || '')
  const [joiningDate, setJoiningDate] = useState(emp.joiningDate || '')
  const [error, setError] = useState<string | null>(null)

  const isOwnerEmp = emp.role === 'OWNER'
  const grossPreview =
    Math.max(0, Number(baseSalary) || 0) +
    Math.max(0, Number(housingAllowance) || 0) +
    Math.max(0, Number(transportAllowance) || 0) +
    Math.max(0, Number(otherAllowance) || 0)

  const save = useMutation({
    mutationFn: () => {
      if (!isOwnerEmp) {
        const nums = [Number(baseSalary || 0), Number(housingAllowance || 0), Number(transportAllowance || 0), Number(otherAllowance || 0)]
        if (nums.some(n => !Number.isFinite(n) || n < 0 || n > 10_000_000)) {
          throw new Error('Salary and allowances must be valid amounts between 0 and 10,000,000.')
        }
        const cleanedIban = bankIban.replace(/\s+/g, '').toUpperCase()
        if (cleanedIban && !/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(cleanedIban)) {
          throw new Error('Bank IBAN format looks invalid (example: AE070331234567890123456).')
        }
      }
      setError(null)
      return api.patch(`/hr/employees/${emp.userId}`, {
        employeeCode: employeeCode.trim() || undefined,
        department: department.trim() || undefined,
        designation: designation.trim() || undefined,
        shiftStart,
        shiftEnd,
        joiningDate: joiningDate || undefined,
        ...(!isOwnerEmp
          ? {
              baseSalary: Number(baseSalary || 0),
              housingAllowance: Number(housingAllowance || 0),
              transportAllowance: Number(transportAllowance || 0),
              otherAllowance: Number(otherAllowance || 0),
              bankIban: bankIban.replace(/\s+/g, '').toUpperCase(),
              laborCardNumber: laborCardNumber.trim(),
            }
          : {}),
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Employee HR profile updated')
      qc.invalidateQueries({ queryKey: ['hr-employees'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
      qc.invalidateQueries({ queryKey: ['hr-my-payslip'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit HR Profile — ${emp.user ? `${emp.user.firstName} ${emp.user.lastName}` : emp.userId}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Employee Code"><input className="input" value={employeeCode} onChange={e => setEmployeeCode(e.target.value)} placeholder="EMP-001" /></Field>
        <Field label="Joining Date (UAE Gratuity)"><input className="input" type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} /></Field>
      </div>
      <div className="form-row">
        <Field label="Department"><input className="input" value={department} onChange={e => setDepartment(e.target.value)} placeholder="Sales" /></Field>
        <Field label="Designation"><input className="input" value={designation} onChange={e => setDesignation(e.target.value)} placeholder="Senior Sales Executive" /></Field>
      </div>
      <div className="form-row">
        <Field label="Shift Start"><input className="input" type="time" value={shiftStart} onChange={e => setShiftStart(e.target.value)} /></Field>
        <Field label="Shift End"><input className="input" type="time" value={shiftEnd} onChange={e => setShiftEnd(e.target.value)} /></Field>
      </div>
      {!isOwnerEmp && (
        <>
          <div style={{ margin: '10px 0 6px', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
            <span>UAE Salary Structure ({emp.currency})</span>
            <span className="tabular" style={{ color: 'var(--primary)' }}>Gross: {formatMoney(grossPreview, emp.currency)}</span>
          </div>
          <div className="form-row">
            <Field label="Basic Salary (Gratuity Base)">
              <input className="input tabular" type="number" min={0} value={baseSalary} onChange={e => setBaseSalary(e.target.value)} />
            </Field>
            <Field label="Housing Allowance">
              <input className="input tabular" type="number" min={0} value={housingAllowance} onChange={e => setHousingAllowance(e.target.value)} />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Transport Allowance">
              <input className="input tabular" type="number" min={0} value={transportAllowance} onChange={e => setTransportAllowance(e.target.value)} />
            </Field>
            <Field label="Other Allowance">
              <input className="input tabular" type="number" min={0} value={otherAllowance} onChange={e => setOtherAllowance(e.target.value)} />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Bank IBAN (UAE WPS)">
              <input className="input tabular" value={bankIban} onChange={e => setBankIban(e.target.value)} placeholder="AE070331234567890123456" />
            </Field>
            <Field label="Labor Card / MOL ID">
              <input className="input tabular" value={laborCardNumber} onChange={e => setLaborCardNumber(e.target.value)} placeholder="14-digit MOL ID" />
            </Field>
          </div>
        </>
      )}
    </Modal>
  )
}

// ── HR Employee Document Expiry Tracker Tab ──────────────────────────────

interface EmployeeDocRecord {
  id: string
  orgId: string
  orgName: string
  userId: string
  employeeName: string
  employeeEmail: string
  docType: string
  title: string
  docNumber: string | null
  issueDate: string | null
  expiryDate: string
  reminderDays: number
  fileName: string | null
  hasFile: boolean
  notes: string | null
  daysLeft: number
  status: 'EXPIRED' | 'EXPIRING_30' | 'EXPIRING_60' | 'VALID'
}

const DOC_TYPES = [
  { id: 'EMIRATES_ID', label: 'Emirates ID' },
  { id: 'RESIDENCE_VISA', label: 'Residence Visa' },
  { id: 'PASSPORT', label: 'Passport' },
  { id: 'HEALTH_INSURANCE', label: 'Health Insurance' },
  { id: 'LABOUR_CARD', label: 'Labour Card' },
  { id: 'DRIVING_LICENSE', label: 'Driving License' },
  { id: 'CONTRACT', label: 'Employment Contract' },
  { id: 'OTHER', label: 'Other Document' },
]

function docTypeLabel(t: string) {
  return DOC_TYPES.find(d => d.id === t)?.label || t.replace(/_/g, ' ')
}

function DocumentsTab({ isManager, scopeAll }: { isManager: boolean; scopeAll: boolean }) {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<'all' | 'expiring_60' | 'expiring_30' | 'expired' | 'valid'>('all')
  const [docType, setDocType] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<EmployeeDocRecord | 'new' | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['hr-documents', filter, docType, search, scopeAll],
    queryFn: () =>
      api
        .get<{
          data: EmployeeDocRecord[]
          summary: { total: number; expired: number; expiring30: number; expiring60: number; valid: number }
        }>('/hr/documents', {
          params: {
            filter,
            ...(docType ? { docType } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(scopeAll ? { scope: 'all' } : {}),
          },
        })
        .then(r => r.data),
  })

  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-list-for-docs'],
    queryFn: () => api.get<EmployeeProfile[]>('/hr/employees').then(r => r.data),
    enabled: isManager,
  })

  const sendReminders = useMutation({
    mutationFn: () => api.post<{ message?: string }>('/hr/documents/send-reminders', {}, { params: scopeAll ? { scope: 'all' } : undefined }).then(r => r.data),
    onSuccess: res => toast.success(res?.message || 'Expiry reminders sent'),
    onError: e => toast.error(e),
  })

  const removeDoc = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/documents/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Document deleted')
      qc.invalidateQueries({ queryKey: ['hr-documents'] })
      qc.invalidateQueries({ queryKey: ['hr-docs-badge'] })
    },
    onError: e => toast.error(e),
  })

  const downloadScan = async (doc: EmployeeDocRecord) => {
    try {
      const res = await api.get(`/hr/documents/${doc.id}/download`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = doc.fileName || `${doc.docType.toLowerCase()}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      toast.error(e, 'Could not download scan')
    }
  }

  const rows = data?.data || []
  const sum = data?.summary || { total: 0, expired: 0, expiring30: 0, expiring60: 0, valid: 0 }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Total Tracked</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">{sum.total}</div>
        </div>
        <div className="card" style={{ padding: 14, borderColor: sum.expired > 0 ? 'rgba(220,38,38,0.35)' : undefined }}>
          <div className="text-xs" style={{ color: '#DC2626', fontWeight: 600 }}>Expired</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: sum.expired > 0 ? '#DC2626' : undefined }} className="tabular">{sum.expired}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs" style={{ color: '#D97706', fontWeight: 600 }}>Expiring ≤ 30 Days</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: sum.expiring30 > 0 ? '#D97706' : undefined }} className="tabular">{sum.expiring30}</div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="text-xs text-secondary">Valid (&gt; 60 Days)</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, color: '#16A34A' }} className="tabular">{sum.valid}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', maxWidth: '100%' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '1 1 260px', minWidth: 0, maxWidth: '100%' }}>
          <div className="tabs">
            {(
              [
                ['all', `All (${sum.total})`],
                ['expiring_60', `Expiring 60d (${sum.expiring60})`],
                ['expired', `Expired (${sum.expired})`],
                ['valid', 'Valid'],
              ] as const
            ).map(([k, lbl]) => (
              <button key={k} type="button" className={`tab${filter === k ? ' active' : ''}`} onClick={() => setFilter(k)}>
                {lbl}
              </button>
            ))}
          </div>
          <Select className="input input-sm" style={{ width: 160 }} value={docType} onChange={e => setDocType(e.target.value)} aria-label="Filter document type">
            <option value="">All document types</option>
            {DOC_TYPES.map(t => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </Select>
          <input
            className="input input-sm"
            style={{ width: 190 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search employee or doc…"
          />
        </div>
        {isManager && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" onClick={() => sendReminders.mutate()} loading={sendReminders.isPending}>
              <BellRing size={14} /> Send Reminders
            </Button>
            <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
              <Plus size={14} /> Add Document
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : !rows.length ? (
        <EmptyState
          icon={<ShieldAlert size={20} />}
          title="No employee documents found"
          description="Track Emirates ID, Residence Visa, Passport, and Health Insurance expiry dates with automatic renewal alerts."
          action={isManager ? <Button variant="primary" onClick={() => setEditing('new')}><Plus size={14} /> Add Document</Button> : undefined}
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th className="hide-mobile">Document</th>
                  <th className="hide-mobile">Doc Number</th>
                  <th>Expires</th>
                  <th className="hide-mobile">Scan / File</th>
                  {isManager && <th style={{ width: 64 }}><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(d => {
                  const color = d.status === 'EXPIRED' ? '#DC2626' : d.status === 'EXPIRING_30' ? '#EA580C' : d.status === 'EXPIRING_60' ? '#D97706' : '#16A34A'
                  const label =
                    d.daysLeft < 0
                      ? `Expired (${Math.abs(d.daysLeft)}d ago)`
                      : d.daysLeft === 0
                        ? 'Expires today'
                        : `${d.daysLeft} days left`
                  return (
                    <tr key={d.id}>
                      <td style={{ maxWidth: 165 }}>
                        <div className="truncate" style={{ fontWeight: 500 }}>{d.employeeName}</div>
                        <div className="text-xs text-secondary truncate hide-mobile">{scopeAll ? d.orgName : d.employeeEmail}</div>
                        <div className="text-xs text-secondary truncate show-mobile">{d.title}</div>
                      </td>
                      <td className="hide-mobile">
                        <div style={{ fontWeight: 500 }}>{d.title}</div>
                        <div className="text-xs text-secondary">{docTypeLabel(d.docType)}</div>
                      </td>
                      <td className="hide-mobile text-secondary tabular">{d.docNumber || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="tabular" style={{ fontSize: 12, fontWeight: 600, color }}>{d.expiryDate}</div>
                        <Badge color={color}>{label}</Badge>
                      </td>
                      <td className="hide-mobile">
                        {d.hasFile ? (
                          <Button size="sm" onClick={() => downloadScan(d)}>
                            <Download size={13} /> {d.fileName ? d.fileName.slice(0, 22) : 'Download'}
                          </Button>
                        ) : (
                          <span className="text-xs text-tertiary">No scan</span>
                        )}
                      </td>
                      {isManager && (
                        <td>
                          <div className="table-actions">
                            <button type="button" className="icon-btn" title="Edit document" onClick={() => setEditing(d)}>
                              <Edit size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete document"
                              onClick={async () => {
                                const ok = await confirmDialog({ title: `Delete ${d.title}?`, message: `Remove this document record for ${d.employeeName}?`, confirmLabel: 'Delete', danger: true })
                                if (ok) removeDoc.mutate(d.id)
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <EmployeeDocumentModal
          doc={editing}
          employees={employees}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function EmployeeDocumentModal({
  doc,
  employees,
  onClose,
}: {
  doc: EmployeeDocRecord | 'new'
  employees: EmployeeProfile[]
  onClose: () => void
}) {
  const qc = useQueryClient()
  const isNew = doc === 'new'
  const [userId, setUserId] = useState(isNew ? employees[0]?.userId || '' : doc.userId)
  const [docType, setDocType] = useState(isNew ? 'EMIRATES_ID' : doc.docType)
  const [title, setTitle] = useState(isNew ? 'Emirates ID' : doc.title)
  const [docNumber, setDocNumber] = useState(isNew ? '' : doc.docNumber || '')
  const [issueDate, setIssueDate] = useState(isNew ? '' : doc.issueDate || '')
  const [expiryDate, setExpiryDate] = useState(isNew ? '' : doc.expiryDate)
  const [reminderDays, setReminderDays] = useState(String(isNew ? 60 : doc.reminderDays || 60))
  const [notes, setNotes] = useState(isNew ? '' : doc.notes || '')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      if (isNew) fd.append('userId', userId)
      fd.append('docType', docType)
      fd.append('title', title.trim() || docTypeLabel(docType))
      if (docNumber.trim()) fd.append('docNumber', docNumber.trim())
      if (issueDate) fd.append('issueDate', issueDate)
      fd.append('expiryDate', expiryDate)
      fd.append('reminderDays', reminderDays || '60')
      if (notes.trim()) fd.append('notes', notes.trim())
      if (file) fd.append('file', file)
      return isNew
        ? api.post('/hr/documents', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
        : api.patch(`/hr/documents/${doc.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success(isNew ? 'Employee document added' : 'Employee document updated')
      qc.invalidateQueries({ queryKey: ['hr-documents'] })
      qc.invalidateQueries({ queryKey: ['hr-docs-badge'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add Employee Document' : `Edit Document — ${doc.employeeName}`}
      description="Track Emirates ID, Residence Visa, Passport, Health Insurance, or Contract expiry dates."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!expiryDate || (isNew && !userId)} onClick={() => save.mutate()}>
            {isNew ? 'Save Document' : 'Update Document'}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {isNew && (
        <Field label="Employee *">
          <Select className="input" value={userId} onChange={e => setUserId(e.target.value)}>
            <option value="">Select employee…</option>
            {employees.map(emp => (
              <option key={emp.userId} value={emp.userId}>
                {emp.user ? `${emp.user.firstName} ${emp.user.lastName}`.trim() || emp.user.email : emp.userId}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="form-row">
        <Field label="Document Type *">
          <Select
            className="input"
            value={docType}
            onChange={e => {
              const next = e.target.value
              setDocType(next)
              if (isNew) setTitle(docTypeLabel(next))
            }}
          >
            {DOC_TYPES.map(t => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Document Title *">
          <input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Emirates ID" />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Document Number">
          <input className="input" value={docNumber} onChange={e => setDocNumber(e.target.value)} placeholder="784-1990-1234567-1" />
        </Field>
        <Field label="Alert Before Expiry (Days)">
          <input className="input tabular" type="number" min={1} max={180} value={reminderDays} onChange={e => setReminderDays(e.target.value)} />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Issue Date">
          <input className="input" type="date" value={issueDate} onChange={e => setIssueDate(e.target.value)} />
        </Field>
        <Field label="Expiry Date *">
          <input className="input" type="date" value={expiryDate} onChange={e => setExpiryDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Upload Scan (PDF, PNG, JPG — max 5 MB)">
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 12px', border: '1px dashed var(--border-strong)', borderRadius: 8, cursor: 'pointer', fontSize: 13 }}>
          <Upload size={14} />
          <span>{file ? file.name : !isNew && doc.fileName ? `Replace (${doc.fileName})` : 'Choose PDF or image scan…'}</span>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style={{ display: 'none' }} onChange={e => setFile(e.target.files?.[0] || null)} />
        </label>
      </Field>
      <Field label="Notes">
        <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Renewal office, PRO contact, policy details…" />
      </Field>
    </Modal>
  )
}
