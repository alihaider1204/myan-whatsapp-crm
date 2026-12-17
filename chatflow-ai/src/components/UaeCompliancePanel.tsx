'use client'

import { memo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2, CheckCircle2, Download, ExternalLink, Eye, Landmark, Receipt, ShieldCheck, XCircle,
} from 'lucide-react'
import api from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, Field, Loading, Modal, QueryErrorCard, Select, StatCard, formatDate, formatMoney,
} from '@/components/ui'

interface CorporateTaxSummary {
  grossRevenueAed: number
  creditNotesAed: number
  netRevenueAed: number
  cogsAed: number
  grossProfitAed: number
  payrollAed: number
  approvedExpensesAed: number
  totalOperatingCostsAed: number
  netTaxableIncomeAed: number
  thresholdAed: number
  zeroRateBandAed: number
  taxableAboveThresholdAed: number
  corporateTaxRatePercent: number
  estimatedCorporateTaxAed: number
  effectiveTaxRatePercent: number
  smallBusinessReliefEligible: boolean
}

interface CorporateTaxResponse {
  taxYear: number
  scope: 'current' | 'all'
  elapsedMonths: number
  currency: string
  lawReference: string
  summary: CorporateTaxSummary
  companies: Array<CorporateTaxSummary & { orgId: string; name: string; trn?: string | null; invoiceCount: number }>
}

interface PaymentProofRecord {
  id: string
  payerName: string
  payerEmail: string | null
  paymentMethod: string
  amount: number
  currency: string
  transferReference: string | null
  bankName: string | null
  transferDate: string | null
  slipDataUrl: string
  notes: string | null
  status: 'PENDING' | 'VERIFIED' | 'REJECTED'
  rejectionReason: string | null
  createdAt: string
  quotation?: { id: string; quoteNumber: string; total: number; currency: string } | null
  invoice?: { id: string; invoiceNumber: string; total: number; balanceDue: number; currency: string; status: string } | null
  contact?: { id: string; name: string | null; company: string | null } | null
}

async function openBlobPdf(path: string, fileName: string) {
  const res = await api.get<Blob>(path, { responseType: 'blob' })
  const url = URL.createObjectURL(res.data)
  const w = window.open(url, '_blank', 'noopener,noreferrer')
  if (!w) {
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const UaeCorporateTaxPanel = memo(function UaeCorporateTaxPanel() {
  const isOwner = useHasRole('OWNER')
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [scope, setScope] = useState<'current' | 'all'>('current')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['uae-corporate-tax', year, scope],
    queryFn: () =>
      api.get<CorporateTaxResponse>('/commercial-invoices/corporate-tax', { params: { year, scope } }).then(r => r.data),
    staleTime: 2 * 60_000,
  })

  if (isLoading) return <Loading label="Calculating UAE 9% Corporate Tax P&L…" />
  if (isError || !data) return <QueryErrorCard title="Could not calculate UAE Corporate Tax" onRetry={() => refetch()} />

  const s = data.summary

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>UAE 9% Corporate Tax P&amp;L Estimate</div>
          <div className="text-xs text-secondary">{data.lawReference}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: 120 }}>
            <Select value={year} onChange={e => setYear(e.target.value)}>
              {[2024, 2025, 2026, 2027].map(y => (
                <option key={y} value={String(y)}>FY {y}</option>
              ))}
            </Select>
          </div>
          {isOwner && (
            <div style={{ width: 200 }}>
              <Select value={scope} onChange={e => setScope(e.target.value === 'all' ? 'all' : 'current')}>
                <option value="current">Current Company</option>
                <option value="all">All Group Companies (AED)</option>
              </Select>
            </div>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => openBlobPdf(`/commercial-invoices/corporate-tax/pdf?year=${year}&scope=${scope}`, `UAE-Corporate-Tax-${year}.pdf`)}
          >
            <Download size={13} /> Download P&amp;L PDF
          </Button>
        </div>
      </div>

      <div className="grid-stats">
        <StatCard label="Net Revenue (AED)" value={formatMoney(s.netRevenueAed, 'AED')} sub={`After ${formatMoney(s.creditNotesAed, 'AED')} credit notes`} icon={<Receipt size={15} />} />
        <StatCard label="Net Taxable Profit (AED)" value={formatMoney(s.netTaxableIncomeAed, 'AED')} sub={`Gross Profit: ${formatMoney(s.grossProfitAed, 'AED')}`} icon={<Building2 size={15} />} />
        <StatCard label="0% Threshold Used" value={formatMoney(s.zeroRateBandAed, 'AED')} sub="Tax-free band up to AED 375,000" icon={<ShieldCheck size={15} />} />
        <StatCard
          label="Est. Corporate Tax (9%)"
          value={formatMoney(s.estimatedCorporateTaxAed, 'AED')}
          sub={`Effective rate: ${s.effectiveTaxRatePercent.toFixed(2)}%`}
          icon={<Landmark size={15} />}
        />
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>UAE Federal Decree-Law No. 47 P&amp;L Schedule ({data.elapsedMonths} mo YTD)</div>
          <Badge color={s.smallBusinessReliefEligible ? '#059669' : '#2563EB'}>
            {s.smallBusinessReliefEligible ? 'Small Business Relief Eligible (≤ AED 3M)' : 'Standard 9% Regime (> AED 3M)'}
          </Badge>
        </div>
        <div className="table-wrap">
          <table className="table table-compact">
            <tbody>
              <tr><td>Gross Invoiced Sales (Excl. VAT)</td><td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(s.grossRevenueAed, 'AED')}</td></tr>
              <tr><td className="text-secondary">Less: UAE FTA Credit Notes</td><td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>− {formatMoney(s.creditNotesAed, 'AED')}</td></tr>
              <tr style={{ background: 'var(--muted)' }}><td style={{ fontWeight: 700 }}>Net Revenue (AED)</td><td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(s.netRevenueAed, 'AED')}</td></tr>
              <tr><td className="text-secondary">Less: Cost of Goods Sold (COGS)</td><td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>− {formatMoney(s.cogsAed, 'AED')}</td></tr>
              <tr><td style={{ fontWeight: 600 }}>Gross Profit</td><td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(s.grossProfitAed, 'AED')}</td></tr>
              <tr><td className="text-secondary">Less: Staff Payroll ({data.elapsedMonths} mo YTD)</td><td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>− {formatMoney(s.payrollAed, 'AED')}</td></tr>
              <tr><td className="text-secondary">Less: Approved Operating Expenses</td><td className="tabular" style={{ textAlign: 'right', color: '#DC2626' }}>− {formatMoney(s.approvedExpensesAed, 'AED')}</td></tr>
              <tr style={{ background: 'var(--muted)' }}><td style={{ fontWeight: 700 }}>Net Taxable Income</td><td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(s.netTaxableIncomeAed, 'AED')}</td></tr>
              <tr><td>0% Tax-Free Band (First AED 375,000)</td><td className="tabular" style={{ textAlign: 'right', color: '#059669' }}>{formatMoney(s.zeroRateBandAed, 'AED')}</td></tr>
              <tr><td>Taxable Profit Above AED 375,000</td><td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(s.taxableAboveThresholdAed, 'AED')}</td></tr>
              <tr style={{ background: 'rgba(5,150,105,0.08)' }}>
                <td style={{ fontWeight: 700, color: '#065F46' }}>Estimated UAE Corporate Tax Liability (9%)</td>
                <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, fontSize: 15, color: '#065F46' }}>{formatMoney(s.estimatedCorporateTaxAed, 'AED')}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {data.companies.length > 1 && (
        <div className="card" style={{ padding: 18 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Group Company Breakdown (AED)</div>
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Company</th>
                  <th style={{ textAlign: 'right' }}>Net Revenue</th>
                  <th style={{ textAlign: 'right' }}>COGS + OpEx</th>
                  <th style={{ textAlign: 'right' }}>Net Profit</th>
                  <th style={{ textAlign: 'right' }}>9% Tax Estimate</th>
                </tr>
              </thead>
              <tbody>
                {data.companies.map(c => (
                  <tr key={c.orgId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.name}</div>
                      {c.trn && <div className="text-xs text-secondary">TRN: {c.trn}</div>}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(c.netRevenueAed, 'AED')}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(c.cogsAed + c.totalOperatingCostsAed, 'AED')}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(c.netTaxableIncomeAed, 'AED')}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: '#059669' }}>{formatMoney(c.estimatedCorporateTaxAed, 'AED')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
})

export const BankSlipsAndTrnPanel = memo(function BankSlipsAndTrnPanel() {
  const qc = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [previewSlip, setPreviewSlip] = useState<PaymentProofRecord | null>(null)
  const [verifyProof, setVerifyProof] = useState<PaymentProofRecord | null>(null)
  const [verifyInvoiceId, setVerifyInvoiceId] = useState('')
  const [rejectProof, setRejectProof] = useState<PaymentProofRecord | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  // UAE 15-Digit TRN Validator state
  const [trnInput, setTrnInput] = useState('')
  const [trnResult, setTrnResult] = useState<{ valid: boolean; normalized: string; error?: string; ftaVerificationUrl: string } | null>(null)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['portal-payment-proofs', statusFilter],
    queryFn: () =>
      api
        .get<{ data: PaymentProofRecord[]; summary: { total: number; pendingCount: number; verifiedTotal: number } }>(
          '/commercial-invoices/payment-proofs',
          { params: { status: statusFilter !== 'ALL' ? statusFilter : undefined } },
        )
        .then(r => r.data),
  })

  const { data: openInvoices } = useQuery({
    queryKey: ['open-invoices-for-slip'],
    queryFn: () =>
      api.get<{ data: Array<{ id: string; invoiceNumber: string; customerCompany?: string | null; balanceDue: number; currency: string; status: string }> }>('/commercial-invoices')
        .then(r => (r.data.data || []).filter(i => i.status !== 'VOID' && i.status !== 'PAID')),
    staleTime: 60_000,
    meta: { silent: true },
  })

  const verifyMut = useMutation({
    mutationFn: () =>
      api.post(`/commercial-invoices/payment-proofs/${verifyProof!.id}/verify`, { invoiceId: verifyInvoiceId || undefined }).then(r => r.data),
    onSuccess: res => {
      toast.success(res.reconciledToInvoice ? 'Bank slip verified & reconciled to invoice' : 'Bank slip verified')
      setVerifyProof(null)
      qc.invalidateQueries({ queryKey: ['portal-payment-proofs'] })
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
    },
  })

  const rejectMut = useMutation({
    mutationFn: () =>
      api.post(`/commercial-invoices/payment-proofs/${rejectProof!.id}/reject`, { reason: rejectReason.trim() || undefined }).then(r => r.data),
    onSuccess: () => {
      toast.info('Payment slip marked as rejected')
      setRejectProof(null)
      setRejectReason('')
      qc.invalidateQueries({ queryKey: ['portal-payment-proofs'] })
    },
  })

  const checkTrn = async () => {
    const r = await api.get('/commercial-invoices/validate-trn', { params: { trn: trnInput } }).then(x => x.data)
    setTrnResult(r)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Live UAE 15-Digit TRN Validator Card */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>UAE FTA 15-Digit TRN Validator &amp; e-Invoicing Check</div>
        <div className="text-xs text-secondary" style={{ marginBottom: 12 }}>
          Verify UAE Tax Registration Numbers (15 digits starting with <code>100</code>) before issuing B2B Peppol PINT-AE e-Invoices.
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input"
            style={{ maxWidth: 300 }}
            value={trnInput}
            onChange={e => setTrnInput(e.target.value)}
            placeholder="e.g. 100456789012345"
          />
          <Button variant="primary" size="sm" onClick={checkTrn}>
            <ShieldCheck size={13} /> Validate UAE TRN
          </Button>
          <a
            href="https://tax.gov.ae/en/trn.verification.aspx"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
          >
            <ExternalLink size={12} /> Official FTA Portal
          </a>
        </div>
        {trnResult && (
          <div
            style={{
              marginTop: 10, padding: '8px 12px', borderRadius: 8, fontSize: 12.5,
              background: trnResult.valid ? 'rgba(5,150,105,0.08)' : 'rgba(220,38,38,0.08)',
              color: trnResult.valid ? '#065F46' : '#B91C1C',
              fontWeight: 600,
            }}
          >
            {trnResult.valid ? `Valid UAE 15-digit TRN: ${trnResult.normalized}` : trnResult.error}
          </div>
        )}
      </div>

      {/* Customer Portal Bank-Slip Queue */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Customer Bank Transfer Slips &amp; Cheque Proofs</div>
            <div className="text-xs text-secondary">
              Receipts uploaded by customers on their quotation portal link — review and reconcile with 1 click.
            </div>
          </div>
          <div style={{ width: 170 }}>
            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="ALL">All submissions</option>
              <option value="PENDING">Pending review</option>
              <option value="VERIFIED">Verified</option>
              <option value="REJECTED">Rejected</option>
            </Select>
          </div>
        </div>

        {isLoading ? (
          <Loading label="Loading customer bank slips…" />
        ) : isError ? (
          <QueryErrorCard title="Could not load payment slips" onRetry={() => refetch()} />
        ) : !(data?.data || []).length ? (
          <EmptyState
            icon={<Landmark size={20} />}
            title="No customer bank slips uploaded yet"
            description="When a customer opens their shared Quotation Portal link (/q/...) and uploads a UAE IBAN bank transfer slip or cheque photo, it appears right here for 1-click Accounts reconciliation."
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Payer / Company</th>
                  <th>Quote / Invoice</th>
                  <th>Bank &amp; Ref</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(data?.data || []).map(p => (
                  <tr key={p.id}>
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{formatDate(p.createdAt)}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.payerName}</div>
                      {p.contact?.company && <div className="text-xs text-secondary">{p.contact.company}</div>}
                    </td>
                    <td>
                      {p.quotation && <div className="text-xs">{p.quotation.quoteNumber}</div>}
                      {p.invoice && <div className="text-xs" style={{ fontWeight: 600 }}>{p.invoice.invoiceNumber}</div>}
                    </td>
                    <td>
                      <div className="text-xs">{p.bankName || p.paymentMethod.replace(/_/g, ' ')}</div>
                      {p.transferReference && <div className="text-xs text-secondary">Ref: {p.transferReference}</div>}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(p.amount, p.currency)}</td>
                    <td>
                      <Badge color={p.status === 'VERIFIED' ? '#059669' : p.status === 'REJECTED' ? '#DC2626' : '#D97706'}>
                        {p.status}
                      </Badge>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <Button size="sm" onClick={() => setPreviewSlip(p)}>
                          <Eye size={12} /> View Slip
                        </Button>
                        {p.status === 'PENDING' && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => {
                                setVerifyProof(p)
                                setVerifyInvoiceId(p.invoice?.id || '')
                              }}
                            >
                              <CheckCircle2 size={12} /> Verify
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => setRejectProof(p)}>
                              <XCircle size={12} /> Reject
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slip Preview Modal */}
      <Modal
        open={Boolean(previewSlip)}
        onClose={() => setPreviewSlip(null)}
        title={`Payment Slip — ${previewSlip?.payerName || ''}`}
        footer={<Button onClick={() => setPreviewSlip(null)}>Close</Button>}
      >
        {previewSlip && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="text-sm">
              <strong>{formatMoney(previewSlip.amount, previewSlip.currency)}</strong> · {previewSlip.paymentMethod.replace(/_/g, ' ')}
              {previewSlip.transferReference ? ` · Ref: ${previewSlip.transferReference}` : ''}
            </div>
            {previewSlip.slipDataUrl.startsWith('data:application/pdf') ? (
              <iframe title="Payment Slip PDF" src={previewSlip.slipDataUrl} style={{ width: '100%', height: 420, border: '1px solid var(--border)', borderRadius: 8 }} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewSlip.slipDataUrl} alt="Bank transfer slip" style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border)' }} />
            )}
          </div>
        )}
      </Modal>

      {/* Verify & Reconcile Modal */}
      <Modal
        open={Boolean(verifyProof)}
        onClose={() => setVerifyProof(null)}
        title="Verify &amp; Reconcile Bank Slip"
        footer={
          <>
            <Button onClick={() => setVerifyProof(null)}>Cancel</Button>
            <Button variant="primary" loading={verifyMut.isPending} onClick={() => verifyMut.mutate()}>
              <CheckCircle2 size={13} /> Confirm &amp; Reconcile
            </Button>
          </>
        }
      >
        {verifyProof && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="text-sm text-secondary">
              Confirm receipt of <strong>{formatMoney(verifyProof.amount, verifyProof.currency)}</strong> from <strong>{verifyProof.payerName}</strong>.
            </p>
            <Field label="Apply Payment to Invoice (Optional)">
              <Select value={verifyInvoiceId} onChange={e => setVerifyInvoiceId(e.target.value)}>
                <option value="">Verify as advance (do not post to invoice yet)</option>
                {(openInvoices || []).map(inv => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} — {inv.customerCompany || 'Customer'} (Due: {formatMoney(inv.balanceDue, inv.currency)})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </Modal>

      {/* Reject Slip Modal */}
      <Modal
        open={Boolean(rejectProof)}
        onClose={() => setRejectProof(null)}
        title="Reject Payment Slip"
        footer={
          <>
            <Button onClick={() => setRejectProof(null)}>Cancel</Button>
            <Button variant="danger" loading={rejectMut.isPending} onClick={() => rejectMut.mutate()}>Reject Slip</Button>
          </>
        }
      >
        <Field label="Reason for rejection">
          <input className="input" value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="e.g. Transfer not yet received in bank statement" />
        </Field>
      </Modal>
    </div>
  )
})
