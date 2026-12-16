'use client'

import { memo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileCheck2, Landmark, ShieldCheck, Wallet } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, Loading, QueryErrorCard, formatMoney } from '@/components/ui'

interface MyPayslipResponse {
  month: string
  org: {
    id: string
    name: string
    currency: string
    tradeLicenseNumber?: string | null
  }
  employee: {
    id: string
    name: string
    email: string
    employeeCode: string | null
    designation: string | null
    department: string | null
    joiningDate: string | null
    bankIban: string | null
    laborCardNumber: string | null
  }
  line: {
    currency: string
    baseSalary: number
    housingAllowance: number
    transportAllowance: number
    otherAllowance: number
    grossSalary: number
    expenseReimbursement: number
    loanDeduction: number
    workingDays: number
    presentDays: number
    lateDays: number
    paidLeaveDays: number
    unpaidLeaveDays: number
    unpaidDeduction: number
    lateDeduction: number
    totalDeductions: number
    netPayable: number
    locked: boolean
  }
  gratuity: {
    yearsOfService: number
    dailyBasic: number
    gratuityAmount: number
    capped: boolean
    eligible: boolean
  }
}

interface Props {
  month: string
  setMonth: (m: string) => void
}

export const HrMyPayslipPanel = memo(function HrMyPayslipPanel({ month, setMonth }: Props) {
  const [downloading, setDownloading] = useState(false)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['hr-my-payslip', month],
    queryFn: () =>
      api.get<MyPayslipResponse>('/hr/my-payslip', { params: { month } }).then(r => r.data),
    staleTime: 60_000,
  })

  const handleDownloadPdf = async () => {
    setDownloading(true)
    try {
      const res = await api.get<Blob>('/hr/my-payslip/pdf', {
        params: { month },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      const tag = (data?.employee?.employeeCode || data?.employee?.name || 'Employee').replace(/[^a-zA-Z0-9_-]/g, '_')
      a.download = `Payslip-${tag}-${month}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      toast.success(`Downloaded Payslip (${month})`)
    } catch (e) {
      toast.error(e, 'Could not download payslip PDF')
    } finally {
      setDownloading(false)
    }
  }

  const line = data?.line
  const emp = data?.employee
  const grat = data?.gratuity
  const cur = line?.currency || 'AED'

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="text-sm" style={{ fontWeight: 600 }}>My Monthly Payslip</span>
          {line && (
            <Badge color={line.locked ? '#16A34A' : '#D97706'}>
              {line.locked ? 'Finalized' : 'Draft'}
            </Badge>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="input input-sm"
            style={{ width: 160 }}
            type="month"
            value={month}
            onChange={e => setMonth(e.target.value)}
            aria-label="Payslip month"
          />
          <Button size="sm" variant="primary" loading={downloading} disabled={!line} onClick={handleDownloadPdf}>
            <Download size={14} /> Download Payslip PDF
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load payslip" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !data || !line || !emp ? (
        <div className="card">
          <EmptyState
            icon={<Wallet size={20} />}
            title="No payslip data available"
            description="Your HR salary profile has not been configured for this month yet."
          />
        </div>
      ) : (
        <>
          {/* Summary KPI Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
            <div className="card" style={{ padding: 14 }}>
              <div className="text-xs text-secondary">Gross Monthly Package</div>
              <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                {formatMoney(line.grossSalary, cur)}
              </div>
              <div className="text-xs text-tertiary">Basic + Allowances</div>
            </div>
            <div className="card" style={{ padding: 14 }}>
              <div className="text-xs text-secondary">Expense Reimbursements</div>
              <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: line.expenseReimbursement > 0 ? '#16A34A' : undefined }}>
                +{formatMoney(line.expenseReimbursement, cur)}
              </div>
              <div className="text-xs text-tertiary">Approved claims ({month})</div>
            </div>
            <div className="card" style={{ padding: 14 }}>
              <div className="text-xs text-secondary">Total Deductions</div>
              <div className="tabular" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: line.totalDeductions > 0 ? '#DC2626' : undefined }}>
                -{formatMoney(line.totalDeductions, cur)}
              </div>
              <div className="text-xs text-tertiary">Leave, late &amp; loan recovery</div>
            </div>
            <div className="card" style={{ padding: 14, borderColor: 'var(--primary)' }}>
              <div className="text-xs" style={{ color: 'var(--primary)', fontWeight: 600 }}>Net Payable Salary</div>
              <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: 'var(--primary)' }}>
                {formatMoney(line.netPayable, cur)}
              </div>
              <div className="text-xs text-tertiary">{data.org.name}</div>
            </div>
          </div>

          {/* Earnings vs Deductions Two-Column Breakdown */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
            <div className="card" style={{ padding: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6, color: '#16A34A' }}>
                <FileCheck2 size={15} /> Earnings Breakdown
              </div>
              <div style={{ display: 'grid', gap: 8 }} className="text-sm">
                <Row label="Basic Salary (Gratuity Base)" value={formatMoney(line.baseSalary, cur)} />
                <Row label="Housing Allowance" value={formatMoney(line.housingAllowance, cur)} />
                <Row label="Transport Allowance" value={formatMoney(line.transportAllowance, cur)} />
                <Row label="Other Allowances" value={formatMoney(line.otherAllowance, cur)} />
                <Row label="Approved Expense Reimbursements" value={formatMoney(line.expenseReimbursement, cur)} accent="#16A34A" />
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4, display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>Total Earnings</span>
                  <span className="tabular">{formatMoney(line.grossSalary + line.expenseReimbursement, cur)}</span>
                </div>
              </div>
            </div>

            <div className="card" style={{ padding: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6, color: '#DC2626' }}>
                <Landmark size={15} /> Deductions &amp; Recoveries
              </div>
              <div style={{ display: 'grid', gap: 8 }} className="text-sm">
                <Row label={`Unpaid Leave (${line.unpaidLeaveDays} day${line.unpaidLeaveDays === 1 ? '' : 's'})`} value={formatMoney(line.unpaidDeduction, cur)} />
                <Row label={`Late Arrival Penalty (${line.lateDays} late)`} value={formatMoney(line.lateDeduction, cur)} />
                <Row label="Salary Advance / Loan Installment" value={formatMoney(line.loanDeduction, cur)} accent={line.loanDeduction > 0 ? '#DC2626' : undefined} />
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4, display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>Total Deductions</span>
                  <span className="tabular" style={{ color: line.totalDeductions > 0 ? '#DC2626' : undefined }}>
                    {formatMoney(line.totalDeductions, cur)}
                  </span>
                </div>
              </div>

              <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'var(--bg-subtle)', display: 'flex', gap: 14, flexWrap: 'wrap' }} className="text-xs tabular">
                <span>Working Days: <strong>{line.workingDays}</strong></span>
                <span>Present: <strong>{line.presentDays}</strong></span>
                <span>Paid Leave: <strong>{line.paidLeaveDays}d</strong></span>
                <span>IBAN: <strong>{emp.bankIban || 'Not set'}</strong></span>
              </div>
            </div>
          </div>

          {/* UAE Statutory Gratuity Card */}
          {grat && (
            <div className="card" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ShieldCheck size={18} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>UAE End-of-Service Gratuity Accrual</div>
                  <div className="text-xs text-secondary">
                    Calculated strictly on Basic Salary ({formatMoney(line.baseSalary, cur)}) per UAE Federal Decree-Law No. 33 · Service: {grat.yearsOfService} yrs
                    {emp.joiningDate ? ` (Joined ${emp.joiningDate})` : ''}
                  </div>
                </div>
              </div>
              <div className="tabular" style={{ fontSize: 18, fontWeight: 700, color: 'var(--primary)' }}>
                {grat.eligible ? formatMoney(grat.gratuityAmount, cur) : 'Accruing (< 1 yr)'}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
})

function Row({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
      <span className="text-secondary">{label}</span>
      <span className="tabular" style={{ fontWeight: 600, color: accent }}>{value}</span>
    </div>
  )
}
