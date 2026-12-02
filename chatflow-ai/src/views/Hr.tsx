'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  MapPin, Clock, CalendarDays, Users, Wallet, Check, X, Plus, LogIn, LogOut, Edit,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, formatMoney } from '@/components/ui'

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
  baseSalary?: number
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
  workingDays: number
  presentDays: number
  lateDays: number
  paidLeaveDays: number
  unpaidLeaveDays: number
  unpaidDeduction: number
  lateDeduction: number
  totalDeductions: number
  netPayable: number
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
  const isOwner = useHasRole('OWNER')
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')
  const [tab, setTab] = useState<'my' | 'leaves' | 'team' | 'payroll'>('my')
  const [scopeAll, setScopeAll] = useState(false)
  const currentMonth = new Date().toISOString().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)

  return (
    <div className="page">
      <PageHeader
        title="HR & Attendance"
        subtitle="GPS check-in/out, field visits, leave requests, and monthly payroll summary."
        actions={
          isOwner && tab !== 'my' ? (
            <label className="check" style={{ alignItems: 'center' }}>
              <input type="checkbox" checked={scopeAll} onChange={e => setScopeAll(e.target.checked)} />
              All 5 Companies
            </label>
          ) : undefined
        }
      />

      <div className="tabs-line" role="tablist" style={{ marginBottom: 18, overflowX: 'auto' }}>
        <button type="button" role="tab" aria-selected={tab === 'my'} className="tab-line" onClick={() => setTab('my')}>
          <MapPin size={14} /> My Attendance
        </button>
        <button type="button" role="tab" aria-selected={tab === 'leaves'} className="tab-line" onClick={() => setTab('leaves')}>
          <CalendarDays size={14} /> Leaves
        </button>
        {isManager && (
          <button type="button" role="tab" aria-selected={tab === 'team'} className="tab-line" onClick={() => setTab('team')}>
            <Users size={14} /> Team Register
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === 'payroll'} className="tab-line" onClick={() => setTab('payroll')}>
          <Wallet size={14} /> {isAdmin ? 'Employees & Payroll' : 'My Salary Slip'}
        </button>
      </div>

      {tab === 'my' && <MyAttendanceTab month={month} />}
      {tab === 'leaves' && <LeavesTab isManager={isManager} scopeAll={isOwner && scopeAll} />}
      {tab === 'team' && isManager && <TeamAttendanceTab month={month} setMonth={setMonth} scopeAll={isOwner && scopeAll} />}
      {tab === 'payroll' && <PayrollTab month={month} setMonth={setMonth} isAdmin={isAdmin} scopeAll={isOwner && scopeAll} />}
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
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={17} /> Today ({me.today})
              {att && <Badge color={ATT_COLOR[att.status] || '#64748B'}>{att.status.replace('_', ' ')}</Badge>}
            </div>
            <div className="text-xs text-secondary" style={{ marginTop: 4 }}>
              Shift: {me.profile.shiftStart} – {me.profile.shiftEnd} (grace {me.profile.graceMinutes}m)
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
    mutationFn: () => api.post('/hr/leaves', { type, startDate, endDate, reason: reason.trim() || undefined }).then(r => r.data),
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
        <select className="input" value={type} onChange={e => setType(e.target.value as 'ANNUAL' | 'SICK' | 'CASUAL' | 'UNPAID')}>
          <option value="ANNUAL">Annual Leave</option>
          <option value="SICK">Sick Leave</option>
          <option value="CASUAL">Casual Leave</option>
          <option value="UNPAID">Unpaid Leave</option>
        </select>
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
  const [editing, setEditing] = useState<EmployeeProfile | null>(null)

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

  const lines = payroll?.lines || []

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="text-sm text-secondary">{isAdmin ? `Monthly Payroll Summary (${lines.length} staff)` : 'My Monthly Salary Slip'}</div>
        <input className="input input-sm" style={{ width: 160 }} type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Payroll month" />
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
                  <th>Base Salary</th>
                  <th>Present / Late</th>
                  <th>Unpaid Days</th>
                  <th>Deductions</th>
                  <th>Net Payable</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(l => (
                  <tr key={`${l.orgId}:${l.userId}`}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{l.user.firstName} {l.user.lastName}</div>
                      <div className="text-xs text-secondary">{l.designation || l.user.email}</div>
                    </td>
                    {scopeAll && <td className="text-xs text-secondary">{l.orgName}</td>}
                    <td className="tabular">{formatMoney(l.baseSalary, l.currency)}</td>
                    <td className="tabular">{l.presentDays}d / {l.lateDays} late</td>
                    <td className="tabular">{l.unpaidLeaveDays}d</td>
                    <td className="tabular text-danger">{l.totalDeductions > 0 ? `-${formatMoney(l.totalDeductions, l.currency)}` : '—'}</td>
                    <td className="tabular" style={{ fontWeight: 700 }}>{formatMoney(l.netPayable, l.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdmin && employees.length > 0 && (
        <div className="card">
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 600, fontSize: 13.5 }}>
            Employee Profiles, Shifts &amp; Base Salaries
          </div>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Designation</th>
                  <th>Shift</th>
                  <th>Base Salary</th>
                  <th style={{ textAlign: 'right' }}>Edit</th>
                </tr>
              </thead>
              <tbody>
                {employees.map(emp => (
                  <tr key={`${emp.orgId}:${emp.userId}`}>
                    <td style={{ fontWeight: 500 }}>{emp.user ? `${emp.user.firstName} ${emp.user.lastName}` : emp.userId}</td>
                    <td className="text-secondary">{emp.designation || emp.department || '—'}</td>
                    <td className="tabular">{emp.shiftStart} – {emp.shiftEnd}</td>
                    <td className="tabular">{emp.role === 'OWNER' ? <span className="text-tertiary">Owner (N/A)</span> : formatMoney(emp.baseSalary ?? 0, emp.currency)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="icon-btn" title="Edit HR profile" aria-label="Edit HR profile" onClick={() => setEditing(emp)}>
                        <Edit size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
  const [error, setError] = useState<string | null>(null)

  const isOwnerEmp = emp.role === 'OWNER'
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/hr/employees/${emp.userId}`, {
        employeeCode: employeeCode.trim() || undefined,
        department: department.trim() || undefined,
        designation: designation.trim() || undefined,
        shiftStart,
        shiftEnd,
        ...(!isOwnerEmp ? { baseSalary: Number(baseSalary || 0) } : {}),
      }).then(r => r.data),
    onSuccess: () => {
      toast.success('Employee HR profile updated')
      qc.invalidateQueries({ queryKey: ['hr-employees'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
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
        {!isOwnerEmp && (
          <Field label={`Monthly Base Salary (${emp.currency})`}><input className="input tabular" type="number" min={0} value={baseSalary} onChange={e => setBaseSalary(e.target.value)} /></Field>
        )}
      </div>
      <div className="form-row">
        <Field label="Department"><input className="input" value={department} onChange={e => setDepartment(e.target.value)} placeholder="Sales" /></Field>
        <Field label="Designation"><input className="input" value={designation} onChange={e => setDesignation(e.target.value)} placeholder="Senior Sales Executive" /></Field>
      </div>
      <div className="form-row">
        <Field label="Shift Start"><input className="input" type="time" value={shiftStart} onChange={e => setShiftStart(e.target.value)} /></Field>
        <Field label="Shift End"><input className="input" type="time" value={shiftEnd} onChange={e => setShiftEnd(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
