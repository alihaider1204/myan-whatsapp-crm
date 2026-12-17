'use client'

import { memo, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Briefcase, Calendar, Check, Clock, Download, Languages, Package, Plus, RotateCcw, ShieldCheck, Trash2, UserCheck, X,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, StatCard, confirmDialog, formatMoney,
} from '@/components/ui'

interface EmployeeOption {
  userId: string
  employeeCode: string | null
  designation: string | null
  baseSalary?: number
  currency?: string
  user?: { id: string; firstName: string; lastName: string; email: string }
}

interface EosbResponse {
  lastWorkingDate: string
  currency: string
  employee: {
    id: string
    name: string
    email: string
    employeeCode: string | null
    designation: string | null
    department: string | null
    joiningDate: string | null
    laborCardNumber: string | null
    bankIban: string | null
  }
  settlement: {
    baseSalary: number
    grossSalary: number
    workedDaysInLastMonth: number
    unusedAnnualLeaveDays: number
    proratedSalary: number
    leaveEncashment: number
    gratuity: { yearsOfService: number; dailyBasic: number; gratuityAmount: number; capped: boolean; eligible: boolean }
    otherAdditions: number
    outstandingAdvances: number
    otherDeductions: number
    totalEarnings: number
    totalDeductions: number
    netFinalSettlement: number
    unreturnedAssetsCount: number
    clearanceBlocked: boolean
  }
  unreturnedAssets: Array<{ id: string; assetTag: string; category: string; name: string; serialNumber: string | null }>
}

interface AssetRecord {
  id: string
  assetTag: string
  category: string
  name: string
  serialNumber: string | null
  purchaseValue: number
  currency: string
  status: 'AVAILABLE' | 'ASSIGNED' | 'MAINTENANCE' | 'RETIRED'
  assignedToUserId: string | null
  assignedAt: string | null
  returnedAt: string | null
  conditionNotes: string | null
  assignedTo?: { id: string; firstName: string; lastName: string; email: string } | null
}

interface HolidayRecord {
  id: string
  name: string
  date: string
  country: string
  isPaid: boolean
}

interface OvertimeRecord {
  id: string
  userId: string
  date: string
  month: string
  hours: number
  rateType: 'NORMAL_125' | 'NIGHT_OR_HOLIDAY_150'
  multiplier: number
  hourlyBaseRate: number
  amount: number
  currency: string
  reason: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  user?: { id: string; firstName: string; lastName: string; email: string }
}

const ASSET_CAT_LABELS: Record<string, string> = {
  VEHICLE: 'Company Vehicle',
  LAPTOP: 'Laptop / Workstation',
  PHONE_SIM: 'Phone / SIM Card',
  FUEL_CARD: 'Fuel / Salik Card',
  TOOL_KIT: 'REMACH Technician Tool Kit',
  ACCESS_CARD: 'Access Card / Keys',
  OTHER: 'Other Asset',
}

const ASSET_STATUS_COLOR: Record<string, string> = {
  AVAILABLE: '#16A34A',
  ASSIGNED: '#2563EB',
  MAINTENANCE: '#D97706',
  RETIRED: '#64748B',
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function empDisplayName(e: { firstName?: string | null; lastName?: string | null; email?: string | null } | null | undefined) {
  if (!e) return 'Employee'
  return `${e.firstName || ''} ${e.lastName || ''}`.trim() || e.email || 'Employee'
}

export const HrExtensionsPanel = memo(function HrExtensionsPanel() {
  const sp = useSearchParams()
  const isAdmin = useHasRole('ADMIN')
  const reqSub = sp?.get('sub')
  type ExtSub = 'eosb' | 'assets' | 'overtime'
  const derivedSub: ExtSub =
    reqSub === 'assets' || reqSub === 'overtime'
      ? reqSub
      : reqSub === 'eosb' && isAdmin
        ? 'eosb'
        : isAdmin
          ? 'eosb'
          : 'assets'
  const [subOverride, setSubOverride] = useState<{ forUrl: string | null; value: ExtSub } | null>(null)
  const sub: ExtSub = subOverride && subOverride.forUrl === reqSub ? subOverride.value : derivedSub
  const setSub = (next: ExtSub) => setSubOverride({ forUrl: reqSub, value: next })

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div className="tabs">
        {isAdmin && (
          <button type="button" className={`tab${sub === 'eosb' ? ' active' : ''}`} onClick={() => setSub('eosb')}>
            <Briefcase size={13} style={{ marginRight: 5 }} /> End-of-Service Settlement (EOSB)
          </button>
        )}
        <button type="button" className={`tab${sub === 'assets' ? ' active' : ''}`} onClick={() => setSub('assets')}>
          <Package size={13} style={{ marginRight: 5 }} /> Company Asset Register
        </button>
        <button type="button" className={`tab${sub === 'overtime' ? ' active' : ''}`} onClick={() => setSub('overtime')}>
          <Clock size={13} style={{ marginRight: 5 }} /> Public Holidays &amp; Overtime
        </button>
      </div>

      {sub === 'eosb' && isAdmin && <EosbSettlementSection />}
      {sub === 'assets' && <AssetRegisterSection />}
      {sub === 'overtime' && <HolidaysOvertimeSection />}
    </div>
  )
})

function EosbSettlementSection() {
  const qc = useQueryClient()
  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-for-eosb'],
    queryFn: () => api.get<EmployeeOption[]>('/hr/employees').then(r => (Array.isArray(r.data) ? r.data : [])),
  })

  const [selectedUserId, setSelectedUserId] = useState('')
  const userId = selectedUserId || employees[0]?.userId || ''
  const [lastWorkingDate, setLastWorkingDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [workedDays, setWorkedDays] = useState('')
  const [unusedLeaveDays, setUnusedLeaveDays] = useState('')
  const [otherAdditions, setOtherAdditions] = useState('0')
  const [otherDeductions, setOtherDeductions] = useState('0')
  const [downloading, setDownloading] = useState<string | null>(null)

  const params = useMemo(
    () => ({
      lastWorkingDate,
      ...(workedDays !== '' ? { workedDays } : {}),
      ...(unusedLeaveDays !== '' ? { unusedLeaveDays } : {}),
      ...(Number(otherAdditions) > 0 ? { otherAdditions } : {}),
      ...(Number(otherDeductions) > 0 ? { otherDeductions } : {}),
    }),
    [lastWorkingDate, workedDays, unusedLeaveDays, otherAdditions, otherDeductions],
  )

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hr-eosb', userId, params],
    enabled: Boolean(userId),
    queryFn: () => api.get<EosbResponse>(`/hr/eosb/${userId}`, { params }).then(r => r.data),
  })

  const quickReturn = useMutation({
    mutationFn: (assetId: string) => api.post(`/hr/assets/${assetId}/return`, { conditionNotes: 'Returned during offboarding clearance' }).then(r => r.data),
    onSuccess: () => {
      toast.success('Asset marked returned and cleared')
      qc.invalidateQueries({ queryKey: ['hr-eosb'] })
      qc.invalidateQueries({ queryKey: ['hr-assets'] })
    },
    onError: e => toast.error(e),
  })

  const handleDownloadPdf = async (lang: 'EN' | 'EN_AR') => {
    if (!userId) return
    setDownloading(lang)
    try {
      const res = await api.get<Blob>(`/hr/eosb/${userId}/pdf`, {
        params: { ...params, ...(lang === 'EN_AR' ? { lang: 'en_ar' } : {}) },
        responseType: 'blob',
      })
      triggerBlobDownload(res.data, `EOSB-Final-Settlement-${lastWorkingDate}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`)
      toast.success('Downloaded End-of-Service Final Settlement PDF')
    } catch (e) {
      toast.error(e, 'Could not generate Final Settlement PDF')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>UAE End-of-Service Final Settlement Calculator</div>
            <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
              Combines last-month pro-rated salary, unused annual leave encashment, UAE statutory gratuity (Basic), and active loan deductions.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="sm" variant="primary" disabled={!userId} loading={downloading === 'EN'} onClick={() => handleDownloadPdf('EN')}>
              <Download size={13} /> Final Settlement PDF
            </Button>
            <Button size="sm" variant="secondary" disabled={!userId} loading={downloading === 'EN_AR'} onClick={() => handleDownloadPdf('EN_AR')}>
              <Languages size={13} /> EN/AR
            </Button>
          </div>
        </div>

        <div className="form-row">
          <Field label="Employee">
            <Select className="input" value={userId} onChange={e => { setSelectedUserId(e.target.value); setWorkedDays(''); setUnusedLeaveDays('') }} aria-label="Select employee for EOSB">
              {!employees.length && <option value="">No employees found</option>}
              {employees.map(e => (
                <option key={e.userId} value={e.userId}>
                  {empDisplayName(e.user)}{e.employeeCode ? ` (${e.employeeCode})` : ''}{e.designation ? ` — ${e.designation}` : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Last Working Date">
            <input className="input" type="date" value={lastWorkingDate} onChange={e => setLastWorkingDate(e.target.value)} />
          </Field>
          <Field label="Worked Days (Last Month)" hint="Leave blank to auto-use day of month">
            <input className="input tabular" type="number" min="0" max="31" placeholder={String(data?.settlement.workedDaysInLastMonth ?? 30)} value={workedDays} onChange={e => setWorkedDays(e.target.value)} />
          </Field>
        </div>

        <div className="form-row">
          <Field label="Unused Annual Leave Days" hint="Leave blank to auto-use remaining quota">
            <input className="input tabular" type="number" min="0" max="180" placeholder={String(data?.settlement.unusedAnnualLeaveDays ?? 0)} value={unusedLeaveDays} onChange={e => setUnusedLeaveDays(e.target.value)} />
          </Field>
          <Field label="Other Additions (Ticket / Bonus)">
            <input className="input tabular" type="number" min="0" step="50" value={otherAdditions} onChange={e => setOtherAdditions(e.target.value)} />
          </Field>
          <Field label="Other Deductions">
            <input className="input tabular" type="number" min="0" step="50" value={otherDeductions} onChange={e => setOtherDeductions(e.target.value)} />
          </Field>
        </div>
      </div>

      {!userId ? (
        <EmptyState icon={<Briefcase size={20} />} title="Select an employee" description="Choose an employee above to compute their UAE Final Settlement." />
      ) : isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not calculate settlement" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : data ? (
        <>
          {/* Unreturned Company Assets Offboarding Blocker Banner */}
          {data.unreturnedAssets.length > 0 ? (
            <div className="card" style={{ padding: 14, borderColor: '#FCA5A5', background: 'rgba(220, 38, 38, 0.05)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5, color: '#DC2626', marginBottom: 8 }}>
                <AlertTriangle size={16} /> Offboarding Hold: {data.unreturnedAssets.length} Unreturned Company Asset(s)
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {data.unreturnedAssets.map(a => (
                  <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
                    <span>
                      <strong className="tabular">[{a.assetTag}]</strong> {a.name} ({ASSET_CAT_LABELS[a.category] || a.category})
                      {a.serialNumber ? ` · S/N: ${a.serialNumber}` : ''}
                    </span>
                    <Button size="sm" variant="secondary" loading={quickReturn.isPending} onClick={() => quickReturn.mutate(a.id)}>
                      <RotateCcw size={12} /> Mark Returned
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="card" style={{ padding: 12, borderColor: '#86EFAC', background: 'rgba(22, 163, 74, 0.05)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#15803D', fontWeight: 600 }}>
              <ShieldCheck size={16} /> Asset Clearance Complete — employee holds 0 unreturned company assets.
            </div>
          )}

          <div className="grid-stats">
            <StatCard label="Pro-Rated Salary" value={formatMoney(data.settlement.proratedSalary, data.currency)} sub={`${data.settlement.workedDaysInLastMonth} day(s) of Gross`} />
            <StatCard label="Leave Encashment" value={formatMoney(data.settlement.leaveEncashment, data.currency)} sub={`${data.settlement.unusedAnnualLeaveDays} unused annual day(s)`} />
            <StatCard label="UAE Statutory Gratuity" value={formatMoney(data.settlement.gratuity.gratuityAmount, data.currency)} sub={`${data.settlement.gratuity.yearsOfService} yr(s) on Basic`} />
            <StatCard label="Net Final Payable" value={formatMoney(data.settlement.netFinalSettlement, data.currency)} sub={`Less ${formatMoney(data.settlement.totalDeductions, data.currency)} deductions`} />
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Final Settlement Component</th>
                    <th>Basis</th>
                    <th style={{ textAlign: 'right' }}>Amount ({data.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Last-Month Pro-Rated Salary</td>
                    <td className="text-secondary">{data.settlement.workedDaysInLastMonth} / 30 × Gross ({formatMoney(data.settlement.grossSalary, data.currency)})</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.settlement.proratedSalary, data.currency)}</td>
                  </tr>
                  <tr>
                    <td>Unused Annual Leave Encashment</td>
                    <td className="text-secondary">{data.settlement.unusedAnnualLeaveDays} day(s)</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.settlement.leaveEncashment, data.currency)}</td>
                  </tr>
                  <tr>
                    <td>UAE Statutory Gratuity (EOSB on Basic)</td>
                    <td className="text-secondary">
                      {data.settlement.gratuity.eligible
                        ? `${data.settlement.gratuity.yearsOfService} yrs on Basic ${formatMoney(data.settlement.baseSalary, data.currency)}`
                        : 'Service < 1 year (not eligible)'}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.settlement.gratuity.gratuityAmount, data.currency)}</td>
                  </tr>
                  {data.settlement.otherAdditions > 0 && (
                    <tr>
                      <td>Other Additions / Ticket</td>
                      <td className="text-secondary">Approved addition</td>
                      <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.settlement.otherAdditions, data.currency)}</td>
                    </tr>
                  )}
                  <tr>
                    <td style={{ color: '#DC2626' }}>Less: Outstanding Salary Advances / Loans</td>
                    <td className="text-secondary">Active balances</td>
                    <td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>-{formatMoney(data.settlement.outstandingAdvances, data.currency)}</td>
                  </tr>
                  {data.settlement.otherDeductions > 0 && (
                    <tr>
                      <td style={{ color: '#DC2626' }}>Less: Other Deductions</td>
                      <td className="text-secondary">HR deduction</td>
                      <td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>-{formatMoney(data.settlement.otherDeductions, data.currency)}</td>
                    </tr>
                  )}
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <td style={{ fontWeight: 700 }}>NET FINAL SETTLEMENT PAYABLE</td>
                    <td className="text-secondary">Joined {data.employee.joiningDate || 'N/A'} · LWD {data.lastWorkingDate}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--brand)' }}>{formatMoney(data.settlement.netFinalSettlement, data.currency)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

function AssetRegisterSection() {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [catFilter, setCatFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [assignTarget, setAssignTarget] = useState<AssetRecord | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hr-assets', catFilter, statusFilter],
    queryFn: () =>
      api
        .get<{ data: AssetRecord[]; summary: { totalCount: number; assignedCount: number; availableCount: number; totalValue: number } }>('/hr/assets', {
          params: {
            ...(catFilter ? { category: catFilter } : {}),
            ...(statusFilter ? { status: statusFilter } : {}),
          },
        })
        .then(r => r.data),
  })

  const returnMut = useMutation({
    mutationFn: (id: string) => api.post(`/hr/assets/${id}/return`, {}).then(r => r.data),
    onSuccess: () => {
      toast.success('Asset marked returned to company store')
      qc.invalidateQueries({ queryKey: ['hr-assets'] })
      qc.invalidateQueries({ queryKey: ['hr-eosb'] })
    },
    onError: e => toast.error(e),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/assets/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Asset removed')
      qc.invalidateQueries({ queryKey: ['hr-assets'] })
    },
    onError: e => toast.error(e),
  })

  const rows = data?.data || []
  const sum = data?.summary || { totalCount: 0, assignedCount: 0, availableCount: 0, totalValue: 0 }

  return (
    <>
      <div className="grid-stats">
        <StatCard label="Total Assets" value={String(sum.totalCount)} sub="Vehicles, laptops, SIMs & tool kits" />
        <StatCard label="Assigned to Staff" value={String(sum.assignedCount)} sub="Tracked for offboarding clearance" />
        <StatCard label="Available in Store" value={String(sum.availableCount)} sub="Ready to issue" />
        <StatCard label="Register Value" value={formatMoney(sum.totalValue, 'AED')} sub="Total asset value" />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ width: 200 }}>
            <Select className="input input-sm" value={catFilter} onChange={e => setCatFilter(e.target.value)} aria-label="Filter asset category">
              <option value="">All categories</option>
              {Object.entries(ASSET_CAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </div>
          <div style={{ width: 160 }}>
            <Select className="input input-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter asset status">
              <option value="">All statuses</option>
              <option value="AVAILABLE">Available</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="MAINTENANCE">Maintenance</option>
            </Select>
          </div>
        </div>
        {isManager && (
          <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={13} /> Add Company Asset
          </Button>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load asset register" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Package size={20} />}
          title="No company assets registered"
          description="Track vehicles, laptops, SIM cards, fuel cards, and REMACH technician tool kits assigned to staff."
          action={isManager ? <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> Add Company Asset</Button> : undefined}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Asset Tag</th>
                  <th>Asset &amp; Category</th>
                  <th>Assigned To</th>
                  <th style={{ textAlign: 'right' }}>Value</th>
                  <th>Status</th>
                  {isManager && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(a => (
                  <tr key={a.id}>
                    <td className="tabular" style={{ fontWeight: 700 }}>{a.assetTag}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{a.name}</div>
                      <div className="text-xs text-secondary">{ASSET_CAT_LABELS[a.category] || a.category}{a.serialNumber ? ` · S/N: ${a.serialNumber}` : ''}</div>
                    </td>
                    <td>
                      {a.assignedTo ? (
                        <div>
                          <div style={{ fontWeight: 500, fontSize: 12.5 }}>{empDisplayName(a.assignedTo)}</div>
                          {a.assignedAt && <div className="text-xs text-tertiary">Since {new Date(a.assignedAt).toISOString().slice(0, 10)}</div>}
                        </div>
                      ) : (
                        <span className="text-secondary text-xs">Unassigned</span>
                      )}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(a.purchaseValue, a.currency)}</td>
                    <td><Badge color={ASSET_STATUS_COLOR[a.status] || '#64748B'}>{a.status}</Badge></td>
                    {isManager && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {a.status !== 'ASSIGNED' ? (
                            <Button size="sm" variant="secondary" onClick={() => setAssignTarget(a)}>
                              <UserCheck size={12} /> Assign
                            </Button>
                          ) : (
                            <Button size="sm" variant="secondary" loading={returnMut.isPending} onClick={() => returnMut.mutate(a.id)}>
                              <RotateCcw size={12} /> Return
                            </Button>
                          )}
                          {isAdmin && a.status !== 'ASSIGNED' && (
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label="Delete asset"
                              onClick={async () => (await confirmDialog({ title: `Delete ${a.assetTag}?`, confirmLabel: 'Delete', danger: true })) && deleteMut.mutate(a.id)}
                            >
                              <Trash2 size={13} color="var(--danger)" />
                            </button>
                          )}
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

      {createOpen && <CreateAssetModal onClose={() => setCreateOpen(false)} />}
      {assignTarget && <AssignAssetModal asset={assignTarget} onClose={() => setAssignTarget(null)} />}
    </>
  )
}

function CreateAssetModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-for-asset'],
    queryFn: () => api.get<EmployeeOption[]>('/hr/employees').then(r => (Array.isArray(r.data) ? r.data : [])),
  })
  const [name, setName] = useState('')
  const [category, setCategory] = useState('TOOL_KIT')
  const [assetTag, setAssetTag] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [purchaseValue, setPurchaseValue] = useState('0')
  const [assignedToUserId, setAssignedToUserId] = useState('')
  const [conditionNotes, setConditionNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (name.trim().length < 2) throw new Error('Asset name must be at least 2 characters.')
      setError(null)
      return api.post('/hr/assets', {
        name: name.trim(),
        category,
        assetTag: assetTag.trim() || undefined,
        serialNumber: serialNumber.trim() || undefined,
        purchaseValue: Number(purchaseValue) || 0,
        assignedToUserId: assignedToUserId || undefined,
        conditionNotes: conditionNotes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Company asset registered')
      qc.invalidateQueries({ queryKey: ['hr-assets'] })
      qc.invalidateQueries({ queryKey: ['hr-eosb'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Register Company Asset"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save Asset</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Asset Category">
          <Select className="input" value={category} onChange={e => setCategory(e.target.value)}>
            {Object.entries(ASSET_CAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Asset Tag (optional)"><input className="input" value={assetTag} onChange={e => setAssetTag(e.target.value)} placeholder="AST-VEH-01" /></Field>
      </div>
      <Field label="Asset Name / Description *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="REMACH Technician Tool Kit #3 / Toyota HiAce DXB 44120" /></Field>
      <div className="form-row">
        <Field label="Serial / Plate / SIM #"><input className="input" value={serialNumber} onChange={e => setSerialNumber(e.target.value)} placeholder="SN-99210 / DXB-A-44120" /></Field>
        <Field label="Value (AED)"><input className="input tabular" type="number" min="0" value={purchaseValue} onChange={e => setPurchaseValue(e.target.value)} /></Field>
      </div>
      <Field label="Assign Immediately To (optional)">
        <Select className="input" value={assignedToUserId} onChange={e => setAssignedToUserId(e.target.value)}>
          <option value="">Keep in Company Store (Available)</option>
          {employees.map(e => <option key={e.userId} value={e.userId}>{empDisplayName(e.user)}{e.designation ? ` — ${e.designation}` : ''}</option>)}
        </Select>
      </Field>
      <Field label="Condition / Notes"><input className="input" value={conditionNotes} onChange={e => setConditionNotes(e.target.value)} placeholder="Brand new, issued with carrying case" /></Field>
    </Modal>
  )
}

function AssignAssetModal({ asset, onClose }: { asset: AssetRecord; onClose: () => void }) {
  const qc = useQueryClient()
  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-for-asset'],
    queryFn: () => api.get<EmployeeOption[]>('/hr/employees').then(r => (Array.isArray(r.data) ? r.data : [])),
  })
  const [userId, setUserId] = useState('')
  const effectiveUserId = userId || employees[0]?.userId || ''

  const assign = useMutation({
    mutationFn: () => api.post(`/hr/assets/${asset.id}/assign`, { userId: effectiveUserId }).then(r => r.data),
    onSuccess: () => {
      toast.success(`Assigned ${asset.assetTag}`)
      qc.invalidateQueries({ queryKey: ['hr-assets'] })
      qc.invalidateQueries({ queryKey: ['hr-eosb'] })
      onClose()
    },
    onError: e => toast.error(e),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Assign ${asset.assetTag} — ${asset.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={assign.isPending} disabled={!effectiveUserId} onClick={() => assign.mutate()}>Assign Asset</Button>
        </>
      }
    >
      <Field label="Employee">
        <Select className="input" value={effectiveUserId} onChange={e => setUserId(e.target.value)}>
          {employees.map(e => <option key={e.userId} value={e.userId}>{empDisplayName(e.user)}</option>)}
        </Select>
      </Field>
    </Modal>
  )
}

function HolidaysOvertimeSection() {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')
  const [year, setYear] = useState(() => String(new Date().getUTCFullYear()))
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [holidayModal, setHolidayModal] = useState(false)
  const [otModal, setOtModal] = useState(false)

  const { data: holData, isLoading: holLoading } = useQuery({
    queryKey: ['hr-holidays', year],
    queryFn: () => api.get<{ data: HolidayRecord[] }>('/hr/holidays', { params: { year } }).then(r => r.data.data || []),
  })

  const { data: otData, isLoading: otLoading, isError: otError, error: otErr, refetch: refetchOt } = useQuery({
    queryKey: ['hr-overtime', month],
    queryFn: () =>
      api
        .get<{ data: OvertimeRecord[]; summary: { approvedHours: number; approvedPay: number; pendingCount: number } }>('/hr/overtime', { params: { month } })
        .then(r => r.data),
  })

  const seedMut = useMutation({
    mutationFn: (country: string) => api.post('/hr/holidays/preset', { country, year: Number(year) }).then(r => r.data),
    onSuccess: (res: { seeded: number; country: string }) => {
      toast.success(`Loaded ${res.seeded} ${res.country} public holidays for ${year}`)
      qc.invalidateQueries({ queryKey: ['hr-holidays'] })
    },
    onError: e => toast.error(e),
  })

  const delHol = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/holidays/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Holiday removed')
      qc.invalidateQueries({ queryKey: ['hr-holidays'] })
    },
    onError: e => toast.error(e),
  })

  const reviewOt = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'APPROVE' | 'REJECT' }) =>
      api.post(`/hr/overtime/${id}/review`, { action }).then(r => r.data),
    onSuccess: (_, vars) => {
      toast.success(vars.action === 'APPROVE' ? 'Overtime approved and added to monthly payroll' : 'Overtime rejected')
      qc.invalidateQueries({ queryKey: ['hr-overtime'] })
      qc.invalidateQueries({ queryKey: ['hr-payroll'] })
    },
    onError: e => toast.error(e),
  })

  const holidays = holData || []
  const overtimes = otData?.data || []
  const otSum = otData?.summary || { approvedHours: 0, approvedPay: 0, pendingCount: 0 }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
      {/* ── Overtime Entries (1.25x / 1.5x -> Payroll) ── */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Overtime Log (1.25× Normal · 1.5× Night / Public Holiday)</div>
            <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
              Approved overtime automatically adds into Monthly Payroll &amp; WPS. Dates matching Public Holidays auto-apply 1.5×.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="input input-sm" type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Overtime month" />
            <Button size="sm" variant="primary" onClick={() => setOtModal(true)}>
              <Plus size={13} /> Log Overtime
            </Button>
          </div>
        </div>

        <div className="grid-stats" style={{ marginBottom: 12 }}>
          <StatCard label="Approved OT Hours" value={`${otSum.approvedHours}h`} sub={`Payroll month ${month}`} />
          <StatCard label="Approved OT Pay" value={formatMoney(otSum.approvedPay, 'AED')} sub="Synced into Payroll" />
          <StatCard label="Pending Review" value={String(otSum.pendingCount)} sub="Awaiting manager approval" />
        </div>

        {otLoading ? (
          <Loading />
        ) : otError ? (
          <QueryErrorCard title="Could not load overtime" message={getErrorMessage(otErr)} onRetry={() => refetchOt()} />
        ) : !overtimes.length ? (
          <EmptyState icon={<Clock size={18} />} title="No overtime logged this month" description="Log extra hours for field technicians or showroom staff at 1.25× or 1.5× UAE Labor Law multipliers." />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Employee</th>
                  <th style={{ textAlign: 'right' }}>Hours</th>
                  <th>Multiplier</th>
                  <th style={{ textAlign: 'right' }}>OT Pay</th>
                  <th>Status</th>
                  {isManager && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {overtimes.map(o => (
                  <tr key={o.id}>
                    <td className="tabular">{o.date}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{empDisplayName(o.user)}</div>
                      {o.reason && <div className="text-xs text-secondary">{o.reason}</div>}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{o.hours}h</td>
                    <td>
                      <Badge color={o.multiplier >= 1.5 ? '#7C3AED' : '#2563EB'}>
                        {o.multiplier}× {o.multiplier >= 1.5 ? '(Night / Holiday)' : '(Normal)'}
                      </Badge>
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(o.amount, o.currency)}</td>
                    <td><Badge color={o.status === 'APPROVED' ? '#16A34A' : o.status === 'REJECTED' ? '#DC2626' : '#D97706'}>{o.status}</Badge></td>
                    {isManager && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {o.status === 'PENDING' && (
                          <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                            <Button size="sm" variant="primary" onClick={() => reviewOt.mutate({ id: o.id, action: 'APPROVE' })}><Check size={12} /> Approve</Button>
                            <Button size="sm" variant="danger" onClick={() => reviewOt.mutate({ id: o.id, action: 'REJECT' })}><X size={12} /></Button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Public Holiday Calendar (UAE / Oman / Pakistan) ── */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Calendar size={15} color="var(--brand)" /> Public Holiday Calendar ({year})
            </div>
            <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
              Overtime worked on any configured public holiday automatically uses the 1.5× statutory multiplier.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ width: 96 }}>
              <Select className="input input-sm" value={year} onChange={e => setYear(e.target.value)} aria-label="Holiday year">
                {[2025, 2026, 2027, 2028].map(y => <option key={y} value={String(y)}>{y}</option>)}
              </Select>
            </div>
            {isAdmin && (
              <>
                <Button size="sm" variant="secondary" loading={seedMut.isPending} onClick={() => seedMut.mutate('UAE')}>Load UAE</Button>
                <Button size="sm" variant="secondary" loading={seedMut.isPending} onClick={() => seedMut.mutate('OMAN')}>Load Oman</Button>
                <Button size="sm" variant="secondary" loading={seedMut.isPending} onClick={() => seedMut.mutate('PAKISTAN')}>Load Pakistan</Button>
                <Button size="sm" variant="primary" onClick={() => setHolidayModal(true)}><Plus size={12} /> Add</Button>
              </>
            )}
          </div>
        </div>

        {holLoading ? (
          <Loading />
        ) : !holidays.length ? (
          <div className="text-sm text-secondary" style={{ padding: 14, textAlign: 'center' }}>
            No holidays loaded for {year}. Click <strong>Load UAE</strong>, <strong>Load Oman</strong>, or <strong>Load Pakistan</strong> above to populate in 1 click.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Holiday Name</th>
                  <th>Country</th>
                  {isAdmin && <th style={{ textAlign: 'right' }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {holidays.map(h => (
                  <tr key={h.id}>
                    <td className="tabular" style={{ fontWeight: 600 }}>{h.date}</td>
                    <td>{h.name}</td>
                    <td><Badge color="#2563EB">{h.country}</Badge></td>
                    {isAdmin && (
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="icon-btn" aria-label="Delete holiday" onClick={() => delHol.mutate(h.id)}>
                          <Trash2 size={13} color="var(--danger)" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {holidayModal && <AddHolidayModal defaultYear={year} onClose={() => setHolidayModal(false)} />}
      {otModal && <LogOvertimeModal onClose={() => setOtModal(false)} />}
    </div>
  )
}

function AddHolidayModal({ defaultYear, onClose }: { defaultYear: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [date, setDate] = useState(`${defaultYear}-12-02`)
  const [country, setCountry] = useState('UAE')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (name.trim().length < 2) throw new Error('Holiday name is required.')
      setError(null)
      return api.post('/hr/holidays', { name: name.trim(), date, country }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Public holiday added')
      qc.invalidateQueries({ queryKey: ['hr-holidays'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal open onClose={onClose} title="Add Public Holiday" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Add Holiday</Button></>}>
      <ErrorText>{error}</ErrorText>
      <Field label="Holiday Name *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="UAE National Day" /></Field>
      <div className="form-row">
        <Field label="Date *"><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Country">
          <Select className="input" value={country} onChange={e => setCountry(e.target.value)}>
            <option value="UAE">UAE</option>
            <option value="OMAN">Oman</option>
            <option value="PAKISTAN">Pakistan</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
      </div>
    </Modal>
  )
}

function LogOvertimeModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const { data: employees = [] } = useQuery({
    queryKey: ['hr-employees-for-ot'],
    enabled: isManager,
    queryFn: () => api.get<EmployeeOption[]>('/hr/employees').then(r => (Array.isArray(r.data) ? r.data : [])),
  })
  const [userId, setUserId] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [hours, setHours] = useState('2')
  const [rateType, setRateType] = useState<'NORMAL_125' | 'NIGHT_OR_HOLIDAY_150'>('NORMAL_125')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const h = Number(hours)
      if (!Number.isFinite(h) || h <= 0 || h > 24) throw new Error('Hours must be between 0.25 and 24.')
      setError(null)
      return api.post('/hr/overtime', {
        ...(isManager && userId ? { userId } : {}),
        date,
        hours: h,
        rateType,
        reason: reason.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Overtime entry submitted')
      qc.invalidateQueries({ queryKey: ['hr-overtime'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal open onClose={onClose} title="Log Overtime Hours" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Submit Overtime</Button></>}>
      <ErrorText>{error}</ErrorText>
      {isManager && employees.length > 0 && (
        <Field label="Employee (leave blank for yourself)">
          <Select className="input" value={userId} onChange={e => setUserId(e.target.value)}>
            <option value="">Myself</option>
            {employees.map(e => <option key={e.userId} value={e.userId}>{empDisplayName(e.user)}</option>)}
          </Select>
        </Field>
      )}
      <div className="form-row">
        <Field label="Date *"><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Overtime Hours *"><input className="input tabular" type="number" min="0.25" max="24" step="0.25" value={hours} onChange={e => setHours(e.target.value)} /></Field>
      </div>
      <Field label="UAE Statutory Multiplier" hint="Automatically upgraded to 1.5× if the selected date is a configured Public Holiday.">
        <Select className="input" value={rateType} onChange={e => setRateType(e.target.value as 'NORMAL_125' | 'NIGHT_OR_HOLIDAY_150')}>
          <option value="NORMAL_125">1.25× Normal Overtime (Daytime)</option>
          <option value="NIGHT_OR_HOLIDAY_150">1.50× Night (10 PM–4 AM), Rest Day or Public Holiday</option>
        </Select>
      </Field>
      <Field label="Reason / Site Job"><input className="input" value={reason} onChange={e => setReason(e.target.value)} placeholder="Urgent CNC installation commissioning at Sharjah factory" /></Field>
    </Modal>
  )
}
