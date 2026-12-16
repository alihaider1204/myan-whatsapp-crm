'use client'

import { memo, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Building2, Download, FileSpreadsheet, FileText, Languages, Receipt, ShieldCheck,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, ErrorText, Field, Loading, QueryErrorCard, Select, StatCard, formatMoney,
} from '@/components/ui'

interface VatReturnResponse {
  period: {
    year: number
    quarter: number
    label: string
    fromDate: string
    toDate: string
    months: string[]
  }
  org: {
    name: string
    trn: string | null
    tradeLicenseNumber: string | null
    address: string | null
  }
  currency: string
  boxes: {
    box1StandardRatedAmount: number
    box1StandardRatedVat: number
    box1CreditNoteAdjustment: number
    box1CreditNoteVatAdjustment: number
    box4ZeroRatedExports: number
    box4ZeroRatedCreditAdjustment: number
    box8TotalOutputAmount: number
    box8NetOutputVat: number
    box9StandardRatedExpenses: number
    box9RecoverableInputVat: number
    box14NetVatPayable: number
  }
  counts: {
    standardRatedInvoices: number
    zeroRatedExports: number
    issuedCreditNotes: number
    approvedExpenses: number
  }
  emirateBreakdown: Array<{
    emirate: string
    amount: number
    vatAmount: number
    adjustment: number
    count: number
  }>
  registers: {
    standardInvoices: Array<{
      id: string
      isoDate: string
      invoiceNumber: string
      customerCompany: string | null
      customerName: string | null
      customerTrn: string | null
      emirate: string
      currency: string
      totalExclVat: number
      vatAmount: number
      total: number
    }>
    zeroRatedInvoices: Array<{
      id: string
      isoDate: string
      invoiceNumber: string
      customerCompany: string | null
      customerName: string | null
      customerAddress: string | null
      currency: string
      totalExclVat: number
      total: number
    }>
    issuedCreditNotes: Array<{
      id: string
      isoDate: string
      creditNoteNumber: string
      invoiceNumber: string | null
      customerCompany: string | null
      customerName: string | null
      reason: string
      currency: string
      subtotal: number
      vatAmount: number
      total: number
    }>
  }
}

const ERP_PROFILES = [
  { id: 'TALLY', label: 'TallyPrime / Tally ERP 9 (UAE)', hint: 'Sales, Receipt, Payment & Journal voucher columns' },
  { id: 'QUICKBOOKS', label: 'QuickBooks Online (UAE)', hint: 'InvoiceNo, Customer, TaxCode (VAT 5% / 0%) & Payroll journal' },
  { id: 'ZOHO_BOOKS', label: 'Zoho Books (UAE)', hint: 'Place of Supply, Customer TRN, Tax Name & multi-currency columns' },
] as const

const DATASETS = [
  { id: 'all', label: 'Complete Accounting Pack (4 Excel Sheets)' },
  { id: 'invoices', label: 'Tax Invoices & Proformas' },
  { id: 'payments', label: 'Customer Payments & Receipts' },
  { id: 'expenses', label: 'Approved Employee Expense Claims' },
  { id: 'payroll', label: 'Monthly Payroll Journal' },
] as const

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

export const VatErpExportPanel = memo(function VatErpExportPanel({ currency }: { currency: string }) {
  const isManager = useHasRole('MANAGER')
  const now = useMemo(() => new Date(), [])
  const currentYear = now.getUTCFullYear()
  const currentQuarter = Math.floor(now.getUTCMonth() / 3) + 1

  const [year, setYear] = useState(String(currentYear))
  const [quarter, setQuarter] = useState(String(currentQuarter))
  const [registerTab, setRegisterTab] = useState<'standard' | 'exports' | 'credits'>('standard')
  const [downloading, setDownloading] = useState<string | null>(null)

  // Accounting ERP Export controls
  const [erp, setErp] = useState<'TALLY' | 'QUICKBOOKS' | 'ZOHO_BOOKS'>('TALLY')
  const [dataset, setDataset] = useState<'all' | 'invoices' | 'payments' | 'expenses' | 'payroll'>('all')
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx')
  const [exportFrom, setExportFrom] = useState(() => `${currentYear}-01-01`)
  const [exportTo, setExportTo] = useState(() => now.toISOString().slice(0, 10))
  const [payrollMonth, setPayrollMonth] = useState(() => now.toISOString().slice(0, 7))
  const [exportError, setExportError] = useState<string | null>(null)

  const years = useMemo(
    () => [currentYear + 1, currentYear, currentYear - 1, currentYear - 2, currentYear - 3],
    [currentYear],
  )

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['uae-vat-return', year, quarter],
    enabled: isManager,
    queryFn: () =>
      api
        .get<VatReturnResponse>('/commercial-invoices/vat-return', { params: { year, quarter } })
        .then(r => r.data),
  })

  if (!isManager) {
    return (
      <EmptyState
        icon={<ShieldCheck size={20} />}
        title="Manager or Finance access required"
        description="UAE FTA VAT Return reports and Accounting ERP exports are available to Managers, Admins, and the CEO."
      />
    )
  }

  const cur = data?.currency || currency

  const handleVatDownload = async (mode: 'pdf-en' | 'pdf-ar' | 'xlsx') => {
    setDownloading(mode)
    try {
      if (mode === 'xlsx') {
        const res = await api.get<Blob>('/commercial-invoices/vat-return/excel', {
          params: { year, quarter },
          responseType: 'blob',
        })
        triggerBlobDownload(res.data, `UAE-FTA-VAT-${year}-Q${quarter}.xlsx`)
        toast.success(`Downloaded Q${quarter} ${year} FTA VAT Excel workbook`)
      } else {
        const isAr = mode === 'pdf-ar'
        const res = await api.get<Blob>('/commercial-invoices/vat-return/pdf', {
          params: { year, quarter, ...(isAr ? { lang: 'en_ar' } : {}) },
          responseType: 'blob',
        })
        triggerBlobDownload(res.data, `UAE-FTA-VAT-${year}-Q${quarter}${isAr ? '-EN-AR' : ''}.pdf`)
        toast.success(`Downloaded Q${quarter} ${year} FTA VAT PDF`)
      }
    } catch (e) {
      toast.error(e, 'Could not generate VAT return file')
    } finally {
      setDownloading(null)
    }
  }

  const handleErpExport = async () => {
    setExportError(null)
    if (exportTo < exportFrom) {
      setExportError('End date cannot be earlier than start date.')
      return
    }
    const effectiveFormat = dataset === 'all' ? 'xlsx' : format
    setDownloading('erp')
    try {
      const res = await api.get<Blob>('/commercial-invoices/erp-export', {
        params: {
          erp,
          dataset,
          format: effectiveFormat,
          from: exportFrom,
          to: exportTo,
          month: payrollMonth,
        },
        responseType: 'blob',
      })
      const slug = erp.toLowerCase().replace(/_/g, '-')
      triggerBlobDownload(res.data, `${slug}-${dataset}-${exportFrom}-to-${exportTo}.${effectiveFormat}`)
      toast.success(`Exported ${ERP_PROFILES.find(p => p.id === erp)?.label} file`)
    } catch (e) {
      const msg = getErrorMessage(e)
      setExportError(msg)
      toast.error(msg)
    } finally {
      setDownloading(null)
    }
  }

  const selectedErpProfile = ERP_PROFILES.find(p => p.id === erp)

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
      {/* ── SECTION 1: UAE FTA QUARTERLY VAT RETURN (FORM 201) ── */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Receipt size={16} color="var(--brand)" /> UAE FTA Quarterly VAT Return (Form 201)
            </div>
            <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
              Auto-calculates Standard-Rated UAE supplies (5%), Zero-Rated exports (0%), Credit Notes, and Net Output VAT.
              {data?.org?.trn ? ` · TRN: ${data.org.trn}` : ''}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div style={{ width: 108 }}>
              <label className="label" style={{ display: 'block', marginBottom: 4 }}>Year</label>
              <Select className="input input-sm" value={year} onChange={e => setYear(e.target.value)} aria-label="VAT Year">
                {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
              </Select>
            </div>
            <div style={{ width: 145 }}>
              <label className="label" style={{ display: 'block', marginBottom: 4 }}>Quarter</label>
              <Select className="input input-sm" value={quarter} onChange={e => setQuarter(e.target.value)} aria-label="VAT Quarter">
                <option value="1">Q1 (Jan – Mar)</option>
                <option value="2">Q2 (Apr – Jun)</option>
                <option value="3">Q3 (Jul – Sep)</option>
                <option value="4">Q4 (Oct – Dec)</option>
              </Select>
            </div>
            <Button size="sm" variant="primary" loading={downloading === 'xlsx'} onClick={() => handleVatDownload('xlsx')}>
              <FileSpreadsheet size={13} /> FTA Excel (.xlsx)
            </Button>
            <Button size="sm" variant="secondary" loading={downloading === 'pdf-en'} onClick={() => handleVatDownload('pdf-en')}>
              <Download size={13} /> VAT PDF
            </Button>
            <Button size="sm" variant="secondary" loading={downloading === 'pdf-ar'} onClick={() => handleVatDownload('pdf-ar')}>
              <Languages size={13} /> EN/AR
            </Button>
          </div>
        </div>

        {isLoading ? (
          <Loading />
        ) : isError ? (
          <QueryErrorCard title="Could not compute VAT return" message={getErrorMessage(error)} onRetry={() => refetch()} />
        ) : data ? (
          <>
            <div className="grid-stats" style={{ marginBottom: 14 }}>
              <StatCard
                label="Standard-Rated UAE (5%)"
                value={formatMoney(data.boxes.box1StandardRatedAmount, cur)}
                sub={`Output VAT: ${formatMoney(data.boxes.box1StandardRatedVat, cur)} (${data.counts.standardRatedInvoices} inv)`}
              />
              <StatCard
                label="Zero-Rated Exports (0%)"
                value={formatMoney(data.boxes.box4ZeroRatedExports, cur)}
                sub={`${data.counts.zeroRatedExports} GCC / export invoice(s)`}
              />
              <StatCard
                label="Credit Note VAT Adj."
                value={formatMoney(data.boxes.box1CreditNoteVatAdjustment, cur)}
                sub={`${data.counts.issuedCreditNotes} credit note(s) issued`}
              />
              <StatCard
                label="Net Output VAT"
                value={formatMoney(data.boxes.box8NetOutputVat, cur)}
                sub={`Net Payable after Exp. VAT: ${formatMoney(data.boxes.box14NetVatPayable, cur)}`}
              />
            </div>

            {/* Official UAE FTA VAT 201 Box Table */}
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>FTA Box</th>
                    <th>Return Line Item</th>
                    <th style={{ textAlign: 'right' }}>Taxable Amount</th>
                    <th style={{ textAlign: 'right' }}>VAT Amount</th>
                    <th style={{ textAlign: 'right' }}>Adjustments</th>
                  </tr>
                </thead>
                <tbody>
                  {data.emirateBreakdown
                    .filter((eb, idx) => eb.amount > 0 || eb.adjustment !== 0 || idx === 0)
                    .map((eb, idx) => (
                      <tr key={eb.emirate}>
                        <td className="tabular" style={{ fontWeight: 600 }}>Box 1{String.fromCharCode(97 + idx)}</td>
                        <td>Standard-Rated Supplies — {eb.emirate} (5%)</td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(eb.amount, cur)}</td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(eb.vatAmount, cur)}</td>
                        <td className="tabular text-secondary" style={{ textAlign: 'right' }}>
                          {eb.adjustment !== 0 ? formatMoney(eb.adjustment, cur) : '—'}
                        </td>
                      </tr>
                    ))}
                  <tr>
                    <td className="tabular" style={{ fontWeight: 600 }}>Box 4</td>
                    <td>Zero-Rated Supplies / Exports (UAE → Oman, Pakistan, GCC &amp; Overseas)</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.boxes.box4ZeroRatedExports, cur)}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(0, cur)}</td>
                    <td className="tabular text-secondary" style={{ textAlign: 'right' }}>
                      {data.boxes.box4ZeroRatedCreditAdjustment !== 0 ? formatMoney(data.boxes.box4ZeroRatedCreditAdjustment, cur) : '—'}
                    </td>
                  </tr>
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <td className="tabular" style={{ fontWeight: 700 }}>Box 8</td>
                    <td style={{ fontWeight: 700 }}>Total Sales &amp; Net Output VAT Due</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(data.boxes.box8TotalOutputAmount, cur)}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--brand)' }}>{formatMoney(data.boxes.box8NetOutputVat, cur)}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>
                      {data.boxes.box1CreditNoteVatAdjustment !== 0 ? formatMoney(data.boxes.box1CreditNoteVatAdjustment, cur) : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="tabular" style={{ fontWeight: 600 }}>Box 9</td>
                    <td>Standard-Rated Approved Expenses (Recoverable Input VAT · Salik excluded)</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(data.boxes.box9StandardRatedExpenses, cur)}</td>
                    <td className="tabular" style={{ textAlign: 'right', color: '#16A34A' }}>{formatMoney(data.boxes.box9RecoverableInputVat, cur)}</td>
                    <td style={{ textAlign: 'right' }}>—</td>
                  </tr>
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <td className="tabular" style={{ fontWeight: 700 }}>Box 14</td>
                    <td style={{ fontWeight: 700 }}>Net VAT Payable / (Refundable) for {data.period.label}</td>
                    <td style={{ textAlign: 'right' }}>—</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: data.boxes.box14NetVatPayable >= 0 ? 'var(--text)' : '#16A34A' }}>
                      {formatMoney(data.boxes.box14NetVatPayable, cur)}
                    </td>
                    <td style={{ textAlign: 'right' }}>—</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Quarterly Supporting Schedule */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <button type="button" className={`pill${registerTab === 'standard' ? ' active' : ''}`} onClick={() => setRegisterTab('standard')}>
                Standard-Rated 5% ({data.registers.standardInvoices.length})
              </button>
              <button type="button" className={`pill${registerTab === 'exports' ? ' active' : ''}`} onClick={() => setRegisterTab('exports')}>
                Zero-Rated Exports ({data.registers.zeroRatedInvoices.length})
              </button>
              <button type="button" className={`pill${registerTab === 'credits' ? ' active' : ''}`} onClick={() => setRegisterTab('credits')}>
                Tax Credit Notes ({data.registers.issuedCreditNotes.length})
              </button>
            </div>

            <div className="table-wrap">
              {registerTab === 'standard' && (
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Invoice #</th>
                      <th>Customer / TRN</th>
                      <th>Emirate</th>
                      <th style={{ textAlign: 'right' }}>Excl. VAT</th>
                      <th style={{ textAlign: 'right' }}>VAT (5%)</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!data.registers.standardInvoices.length ? (
                      <tr><td colSpan={7} className="text-secondary" style={{ textAlign: 'center', padding: 16 }}>No standard-rated tax invoices in {data.period.label}.</td></tr>
                    ) : data.registers.standardInvoices.map(inv => (
                      <tr key={inv.id}>
                        <td className="tabular">{inv.isoDate}</td>
                        <td className="tabular" style={{ fontWeight: 600 }}>{inv.invoiceNumber}</td>
                        <td>
                          <div>{inv.customerCompany || inv.customerName || 'Customer'}</div>
                          {inv.customerTrn && <div className="text-xs text-tertiary">TRN: {inv.customerTrn}</div>}
                        </td>
                        <td><Badge color="#2563EB">{inv.emirate}</Badge></td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(inv.totalExclVat, inv.currency)}</td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(inv.vatAmount, inv.currency)}</td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(inv.total, inv.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {registerTab === 'exports' && (
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Invoice #</th>
                      <th>Customer</th>
                      <th>Destination</th>
                      <th style={{ textAlign: 'right' }}>Export Value (0% VAT)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!data.registers.zeroRatedInvoices.length ? (
                      <tr><td colSpan={5} className="text-secondary" style={{ textAlign: 'center', padding: 16 }}>No zero-rated export invoices in {data.period.label}.</td></tr>
                    ) : data.registers.zeroRatedInvoices.map(inv => (
                      <tr key={inv.id}>
                        <td className="tabular">{inv.isoDate}</td>
                        <td className="tabular" style={{ fontWeight: 600 }}>{inv.invoiceNumber}</td>
                        <td>{inv.customerCompany || inv.customerName || 'Customer'}</td>
                        <td className="text-secondary">{inv.customerAddress || 'Outside UAE'}</td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(inv.totalExclVat, inv.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {registerTab === 'credits' && (
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Credit Note #</th>
                      <th>Invoice #</th>
                      <th>Customer</th>
                      <th style={{ textAlign: 'right' }}>Subtotal</th>
                      <th style={{ textAlign: 'right' }}>VAT Reversed</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!data.registers.issuedCreditNotes.length ? (
                      <tr><td colSpan={7} className="text-secondary" style={{ textAlign: 'center', padding: 16 }}>No issued tax credit notes in {data.period.label}.</td></tr>
                    ) : data.registers.issuedCreditNotes.map(cn => (
                      <tr key={cn.id}>
                        <td className="tabular">{cn.isoDate}</td>
                        <td className="tabular" style={{ fontWeight: 600 }}>{cn.creditNoteNumber}</td>
                        <td className="tabular">{cn.invoiceNumber || '—'}</td>
                        <td>{cn.customerCompany || cn.customerName || 'Customer'}</td>
                        <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(cn.subtotal, cn.currency)}</td>
                        <td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>-{formatMoney(cn.vatAmount, cn.currency)}</td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>-{formatMoney(cn.total, cn.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        ) : null}
      </div>

      {/* ── SECTION 2: 1-CLICK ACCOUNTING ERP EXPORT (TALLY / QUICKBOOKS / ZOHO BOOKS) ── */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
            <Building2 size={16} color="var(--brand)" /> 1-Click Accounting ERP Export
          </div>
          <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
            Export Invoices, Payments, Expense Claims, and Monthly Payroll mapped directly to Tally, QuickBooks, or Zoho Books import templates.
          </div>
        </div>

        <ErrorText>{exportError}</ErrorText>

        <div className="form-row">
          <Field label="Target Accounting ERP" hint={selectedErpProfile?.hint}>
            <Select
              className="input"
              value={erp}
              onChange={e => setErp(e.target.value as 'TALLY' | 'QUICKBOOKS' | 'ZOHO_BOOKS')}
              aria-label="Target accounting software"
            >
              {ERP_PROFILES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
          </Field>

          <Field label="Accounting Dataset">
            <Select
              className="input"
              value={dataset}
              onChange={e => {
                const next = e.target.value as typeof dataset
                setDataset(next)
                if (next === 'all') setFormat('xlsx')
              }}
              aria-label="Dataset to export"
            >
              {DATASETS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </Select>
          </Field>
        </div>

        <div className="form-row">
          <Field label="From Date">
            <input className="input" type="date" value={exportFrom} onChange={e => setExportFrom(e.target.value)} aria-label="Export start date" />
          </Field>
          <Field label="To Date">
            <input className="input" type="date" value={exportTo} onChange={e => setExportTo(e.target.value)} aria-label="Export end date" />
          </Field>
          <Field label="Payroll Month">
            <input className="input" type="month" value={payrollMonth} onChange={e => setPayrollMonth(e.target.value)} aria-label="Payroll month" />
          </Field>
          <Field label="File Format" hint={dataset === 'all' ? '4-sheet pack uses Excel (.xlsx)' : undefined}>
            <Select
              className="input"
              value={dataset === 'all' ? 'xlsx' : format}
              disabled={dataset === 'all'}
              onChange={e => setFormat(e.target.value as 'xlsx' | 'csv')}
              aria-label="Export file format"
            >
              <option value="xlsx">Excel Workbook (.xlsx)</option>
              <option value="csv">CSV Spreadsheet (.csv)</option>
            </Select>
          </Field>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
          <div className="text-xs text-secondary">
            Includes UTF-8 Arabic support and spreadsheet formula-injection protection.
          </div>
          <Button variant="primary" loading={downloading === 'erp'} onClick={handleErpExport}>
            <FileText size={14} /> Download {selectedErpProfile?.id === 'TALLY' ? 'Tally' : selectedErpProfile?.id === 'QUICKBOOKS' ? 'QuickBooks' : 'Zoho Books'} Export
          </Button>
        </div>
      </div>
    </div>
  )
})
