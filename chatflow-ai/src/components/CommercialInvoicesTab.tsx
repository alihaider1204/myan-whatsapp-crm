'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, Download, FileText, Plus, Trash2, Truck, Ban, Languages, Code2, ShieldCheck, Link2, Copy, MessageSquare, CheckCircle2, AlertTriangle } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, SearchInput, Select, StatCard, confirmDialog, formatMoney } from '@/components/ui'

export interface InvoicePaymentRecord {
  id: string
  amount: number
  method: string
  reference?: string | null
  chequeNumber?: string | null
  chequeDate?: string | null
  paidAt: string
  notes?: string | null
}

export interface CommercialInvoiceRecord {
  id: string
  invoiceNumber: string
  type: 'PROFORMA' | 'TAX_INVOICE'
  status: 'UNPAID' | 'PARTIAL' | 'PAID' | 'VOID'
  currency: string
  exchangeRateToAed?: number
  paymentLinkUrl?: string | null
  subtotal: number
  discountAmount: number
  totalExclVat: number
  vatAmount: number
  total: number
  amountPaid: number
  balanceDue: number
  issueDate: string
  dueDate?: string | null
  poNumber?: string | null
  customerName?: string | null
  customerCompany?: string | null
  customerTrn?: string | null
  quotation?: { id: string; quoteNumber: string } | null
  payments: InvoicePaymentRecord[]
}

const INV_STATUS_COLOR: Record<string, string> = {
  UNPAID: '#D97706',
  PARTIAL: '#2563EB',
  PAID: '#16A34A',
  VOID: '#64748B',
}

async function openInvoicePdf(id: string, invoiceNumber: string, doc: 'invoice' | 'delivery-note', lang?: 'EN' | 'EN_AR') {
  const params: Record<string, string> = { doc }
  if (lang === 'EN_AR') params.lang = 'en_ar'
  const res = await api.get<Blob>(`/commercial-invoices/${id}/pdf`, { params, responseType: 'blob' })
  const url = URL.createObjectURL(res.data)
  const w = window.open(url, '_blank', 'noopener,noreferrer')
  if (!w) {
    const a = document.createElement('a')
    a.href = url
    a.download = `${doc === 'delivery-note' ? 'DeliveryNote' : 'Invoice'}-${invoiceNumber}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export default function CommercialInvoicesTab({ currency }: { currency: string }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [search, setSearch] = useState('')
  const [payTarget, setPayTarget] = useState<CommercialInvoiceRecord | null>(null)
  const [einvoiceTarget, setEinvoiceTarget] = useState<CommercialInvoiceRecord | null>(null)
  const [payLinkTarget, setPayLinkTarget] = useState<CommercialInvoiceRecord | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [nowMs] = useState(() => Date.now())

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['commercial-invoices', statusFilter, typeFilter, search],
    queryFn: () =>
      api
        .get<{
          data: CommercialInvoiceRecord[]
          summary: { totalInvoiced: number; totalCollected: number; totalOutstanding: number; overdueCount: number; totalCount: number }
        }>('/commercial-invoices', {
          params: {
            ...(statusFilter ? { status: statusFilter } : {}),
            ...(typeFilter ? { type: typeFilter } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
        })
        .then(r => r.data),
  })

  const voidMut = useMutation({
    mutationFn: (id: string) => api.patch(`/commercial-invoices/${id}/void`).then(r => r.data),
    onSuccess: () => {
      toast.success('Invoice voided')
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['party-balances'] })
    },
    onError: e => toast.error(e),
  })

  const rows = data?.data ?? []
  const sum = data?.summary

  const handleDownload = async (inv: CommercialInvoiceRecord, doc: 'invoice' | 'delivery-note', lang?: 'EN' | 'EN_AR') => {
    setDownloading(`${inv.id}-${doc}-${lang || 'EN'}`)
    try {
      await openInvoicePdf(inv.id, inv.invoiceNumber, doc, lang)
    } catch (e) {
      toast.error(e, 'Could not download PDF')
    } finally {
      setDownloading(null)
    }
  }

  const handleDownloadXml = async (inv: CommercialInvoiceRecord) => {
    setDownloading(`${inv.id}-xml`)
    try {
      const res = await api.get<Blob>(`/commercial-invoices/${inv.id}/einvoice/xml`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `PINT-AE-${inv.invoiceNumber}.xml`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast.success(`Exported PINT-AE-${inv.invoiceNumber}.xml`)
    } catch (e) {
      toast.error(e, 'Could not export Peppol PINT-AE XML')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div>
      {sum && (
        <div className="grid-stats" style={{ marginBottom: 16 }}>
          <StatCard label="Total Invoiced" value={formatMoney(sum.totalInvoiced, currency)} sub={`${sum.totalCount} active invoices`} />
          <StatCard label="Total Collected" value={formatMoney(sum.totalCollected, currency)} sub="Recorded payments" />
          <StatCard label="Outstanding AR Balance" value={formatMoney(sum.totalOutstanding, currency)} sub={sum.overdueCount > 0 ? `${sum.overdueCount} overdue` : 'All current'} />
          <StatCard label="Overdue Invoices" value={sum.overdueCount} sub="Past due date" />
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search invoice #, customer, PO…" style={{ flex: '1 1 220px', maxWidth: 320 }} />
        <Select className="input" style={{ width: 150 }} value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Filter invoice type">
          <option value="">All types</option>
          <option value="TAX_INVOICE">Tax Invoice</option>
          <option value="PROFORMA">Proforma</option>
        </Select>
        <Select className="input" style={{ width: 145 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter invoice status">
          <option value="">All statuses</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PARTIAL">Partial</option>
          <option value="PAID">Paid</option>
          <option value="VOID">Void</option>
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load invoices" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title="No invoices yet"
          description="Convert any quotation to a Proforma or UAE Tax Invoice in 1 click from the Quotations tab to track payments, balances, and Delivery Notes."
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Customer / PO</th>
                  <th>Type</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th style={{ textAlign: 'right' }}>Paid</th>
                  <th style={{ textAlign: 'right' }}>Balance Due</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(inv => {
                  const isOverdue = inv.status !== 'PAID' && inv.status !== 'VOID' && inv.dueDate && new Date(inv.dueDate).getTime() < nowMs
                  const handleDownloadXml = async (inv: CommercialInvoiceRecord) => {
    setDownloading(`${inv.id}-xml`)
    try {
      const res = await api.get<Blob>(`/commercial-invoices/${inv.id}/einvoice/xml`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `PINT-AE-${inv.invoiceNumber}.xml`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast.success(`Exported PINT-AE-${inv.invoiceNumber}.xml`)
    } catch (e) {
      toast.error(e, 'Could not export Peppol PINT-AE XML')
    } finally {
      setDownloading(null)
    }
  }

  return (
                    <tr key={inv.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{inv.invoiceNumber}</div>
                        <div className="text-xs text-secondary">
                          {new Date(inv.issueDate).toLocaleDateString()}
                          {inv.quotation ? ` · ${inv.quotation.quoteNumber}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{inv.customerCompany || inv.customerName || '—'}</div>
                        <div className="text-xs text-secondary">
                          {inv.poNumber ? `PO: ${inv.poNumber}` : inv.customerTrn ? `TRN: ${inv.customerTrn}` : inv.dueDate ? `Due ${new Date(inv.dueDate).toLocaleDateString()}` : '—'}
                        </div>
                      </td>
                      <td>
                        <Badge color={inv.type === 'TAX_INVOICE' ? '#059669' : '#2563EB'}>
                          {inv.type === 'TAX_INVOICE' ? 'Tax Invoice' : 'Proforma'}
                        </Badge>
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 600 }}>{formatMoney(inv.total, inv.currency)}</td>
                      <td className="tabular" style={{ textAlign: 'right', color: '#16A34A', fontWeight: 500 }}>{formatMoney(inv.amountPaid, inv.currency)}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: inv.balanceDue > 0 ? '#DC2626' : '#16A34A' }}>
                        {formatMoney(inv.balanceDue, inv.currency)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <Badge color={INV_STATUS_COLOR[inv.status] || '#64748B'}>{inv.status}</Badge>
                          {isOverdue && <Badge color="#DC2626">Overdue</Badge>}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {isManager && inv.status !== 'VOID' && inv.status !== 'PAID' && (
                            <Button size="sm" variant="primary" onClick={() => setPayTarget(inv)}>
                              <CreditCard size={12} /> Pay
                            </Button>
                          )}
                          {isManager && inv.status === 'PAID' && (
                            <Button size="sm" onClick={() => setPayTarget(inv)}>
                              Payments ({inv.payments.length})
                            </Button>
                          )}
                          <Button size="sm" loading={downloading === `${inv.id}-invoice-EN`} onClick={() => handleDownload(inv, 'invoice')} title="Download Tax/Proforma Invoice PDF">
                            <Download size={12} /> PDF
                          </Button>
                          <Button size="sm" variant="secondary" loading={downloading === `${inv.id}-invoice-EN_AR`} onClick={() => handleDownload(inv, 'invoice', 'EN_AR')} title="Download Bilingual English + Arabic Tax Invoice PDF">
                            <Languages size={12} /> EN/AR
                          </Button>
                          <Button size="sm" loading={downloading === `${inv.id}-delivery-note-EN`} onClick={() => handleDownload(inv, 'delivery-note')} title="Download Warehouse Delivery Note PDF">
                            <Truck size={12} /> DN
                          </Button>
                          {inv.type === 'TAX_INVOICE' && (
                            <>
                              <Button size="sm" variant="secondary" onClick={() => setEinvoiceTarget(inv)} title="UAE Peppol PINT-AE e-Invoice Readiness & QR Audit">
                                <ShieldCheck size={12} /> e-Inv
                              </Button>
                              <Button size="sm" variant="secondary" loading={downloading === `${inv.id}-xml`} onClick={() => handleDownloadXml(inv)} title="Download UAE MoF Peppol PINT-AE (UBL 2.1) XML">
                                <Code2 size={12} /> XML
                              </Button>
                            </>
                          )}
                          {isManager && inv.status !== 'VOID' && inv.status !== 'PAID' && (
                            <Button size="sm" variant="secondary" onClick={() => setPayLinkTarget(inv)} title="Generate or Share Online Pay Now Link (Stripe / Telr / Network / WhatsApp)">
                              <Link2 size={12} /> Pay Link
                            </Button>
                          )}
                          {isAdmin && inv.status !== 'VOID' && inv.amountPaid === 0 && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Void invoice"
                              aria-label="Void invoice"
                              onClick={async () => (await confirmDialog({ title: `Void ${inv.invoiceNumber}?`, message: 'This invoice will be marked VOID and excluded from customer AR balance.', confirmLabel: 'Void', danger: true })) && voidMut.mutate(inv.id)}
                            >
                              <Ban size={13} color="var(--danger)" />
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

      {payTarget && <PaymentLedgerModal invoice={payTarget} onClose={() => setPayTarget(null)} />}
      {einvoiceTarget && <EinvoiceAuditModal invoice={einvoiceTarget} onClose={() => setEinvoiceTarget(null)} onDownloadXml={() => handleDownloadXml(einvoiceTarget)} />}
      {payLinkTarget && <PaymentLinkModal invoice={payLinkTarget} onClose={() => setPayLinkTarget(null)} />}
    </div>
  )
}

function EinvoiceAuditModal({
  invoice,
  onClose,
  onDownloadXml,
}: {
  invoice: CommercialInvoiceRecord
  onClose: () => void
  onDownloadXml: () => void
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['einvoice-readiness', invoice.id],
    queryFn: () =>
      api
        .get<{
          invoiceNumber: string
          standard: string
          currency: string
          exchangeRateToAed: number
          aedVatEquivalent: number
          aedTotalEquivalent: number
          ready: boolean
          score: number
          checks: Array<{ key: string; label: string; ok: boolean; severity: 'error' | 'warning'; detail: string }>
        }>(`/commercial-invoices/${invoice.id}/einvoice/readiness`)
        .then(r => r.data),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`UAE e-Invoice Audit — ${invoice.invoiceNumber}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={onDownloadXml}>
            <Code2 size={13} /> Download Peppol PINT-AE XML
          </Button>
        </>
      }
    >
      {isLoading || !data ? (
        <Loading label="Auditing UAE MoF Peppol PINT-AE compliance…" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 8, background: data.ready ? 'rgba(5,150,105,0.08)' : 'rgba(217,119,6,0.1)' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: data.ready ? '#065F46' : '#B45309' }}>
                {data.ready ? 'Ready for UAE Peppol PINT-AE e-Invoicing' : 'Action Recommended Before e-Invoice Submission'}
              </div>
              <div className="text-xs text-secondary">{data.standard} · FTA/ZATCA TLV QR Embedded in PDF</div>
            </div>
            <Badge color={data.ready ? '#059669' : '#D97706'}>{data.score}%</Badge>
          </div>

          {data.currency !== 'AED' && (
            <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12.5 }}>
              <strong>UAE FTA Art. 59 Dual-Currency Equivalent:</strong> 1 {data.currency} = {data.exchangeRateToAed} AED · AED VAT:{' '}
              <strong>{formatMoney(data.aedVatEquivalent, 'AED')}</strong> · AED Total: <strong>{formatMoney(data.aedTotalEquivalent, 'AED')}</strong>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.checks.map(c => (
              <div key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8 }}>
                {c.ok ? (
                  <CheckCircle2 size={15} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <AlertTriangle size={15} color={c.severity === 'error' ? '#DC2626' : '#D97706'} style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{c.label}</div>
                  <div className="text-xs text-secondary">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}

function PaymentLinkModal({ invoice, onClose }: { invoice: CommercialInvoiceRecord; onClose: () => void }) {
  const qc = useQueryClient()
  const [provider, setProvider] = useState<'CUSTOM' | 'STRIPE' | 'PORTAL'>(invoice.paymentLinkUrl ? 'CUSTOM' : 'CUSTOM')
  const [customUrl, setCustomUrl] = useState(invoice.paymentLinkUrl || '')
  const [result, setResult] = useState<{ paymentLinkUrl: string; whatsappUrl: string; provider: string } | null>(null)

  const genMut = useMutation({
    mutationFn: () =>
      api
        .post<{ paymentLinkUrl: string; whatsappUrl: string; provider: string }>(`/commercial-invoices/${invoice.id}/payment-link`, {
          provider,
          customUrl: customUrl.trim() || undefined,
        })
        .then(r => r.data),
    onSuccess: d => {
      setResult(d)
      toast.success('Payment link ready to share')
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
    },
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Online Pay Now Link — ${invoice.invoiceNumber}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" loading={genMut.isPending} onClick={() => genMut.mutate()}>
            <Link2 size={13} /> Save &amp; Generate Link
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="text-sm text-secondary">
          Balance Due: <strong>{formatMoney(invoice.balanceDue, invoice.currency)}</strong> · Share via WhatsApp or attach a Stripe / Telr / Network International / Wio checkout link.
        </div>
        <Field label="Payment Gateway / Method">
          <Select value={provider} onChange={e => setProvider(e.target.value as 'CUSTOM' | 'STRIPE' | 'PORTAL')}>
            <option value="CUSTOM">Telr / Network International / Wio / Custom URL</option>
            <option value="STRIPE">Stripe Checkout (if Stripe API key configured)</option>
            <option value="PORTAL">Quotation Portal Bank-Slip Upload Link</option>
          </Select>
        </Field>
        {provider === 'CUSTOM' && (
          <Field label="Gateway Payment URL">
            <input className="input" value={customUrl} onChange={e => setCustomUrl(e.target.value)} placeholder="https://secure.telr.com/gateway/..." />
          </Field>
        )}
        {result && (
          <div style={{ padding: 12, borderRadius: 8, background: 'rgba(5,150,105,0.08)', border: '1px solid rgba(5,150,105,0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="text-xs" style={{ fontWeight: 700, color: '#065F46' }}>Payment Link Active ({result.provider})</div>
            <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{result.paymentLinkUrl}</code>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button size="sm" onClick={() => navigator.clipboard.writeText(result.paymentLinkUrl).then(() => toast.success('Payment link copied'))}>
                <Copy size={12} /> Copy Link
              </Button>
              <a href={result.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-primary">
                <MessageSquare size={12} /> Send on WhatsApp
              </a>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

function PaymentLedgerModal({ invoice, onClose }: { invoice: CommercialInvoiceRecord; onClose: () => void }) {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const [amount, setAmount] = useState(String(invoice.balanceDue || ''))
  const [method, setMethod] = useState('BANK_TRANSFER')
  const [reference, setReference] = useState('')
  const [chequeNumber, setChequeNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const addPayment = useMutation({
    mutationFn: () => {
      const amt = Number(amount)
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Payment amount must be greater than 0.')
      if (amt > invoice.balanceDue + 0.01) throw new Error(`Amount cannot exceed the remaining balance (${formatMoney(invoice.balanceDue, invoice.currency)}).`)
      setError(null)
      return api
        .post(`/commercial-invoices/${invoice.id}/payments`, {
          amount: amt,
          method,
          reference: reference.trim() || undefined,
          chequeNumber: method === 'CHEQUE' ? chequeNumber.trim() || undefined : undefined,
          notes: notes.trim() || undefined,
        })
        .then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Payment recorded')
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['party-balances'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const delPayment = useMutation({
    mutationFn: (paymentId: string) => api.delete(`/commercial-invoices/${invoice.id}/payments/${paymentId}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Payment removed')
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['party-balances'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Payments — ${invoice.invoiceNumber}`}
      description={`Total: ${formatMoney(invoice.total, invoice.currency)} · Paid: ${formatMoney(invoice.amountPaid, invoice.currency)} · Balance: ${formatMoney(invoice.balanceDue, invoice.currency)}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {invoice.balanceDue > 0 && (
            <Button variant="primary" loading={addPayment.isPending} onClick={() => addPayment.mutate()}>
              <Plus size={14} /> Record Payment
            </Button>
          )}
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {invoice.balanceDue > 0 && (
        <>
          <div className="form-row">
            <Field label={`Amount (${invoice.currency}) *`}>
              <input className="input tabular" type="number" min="0.01" max={invoice.balanceDue} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} />
            </Field>
            <Field label="Payment Method">
              <Select className="input" value={method} onChange={e => setMethod(e.target.value)}>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque (PDC / Current)</option>
                <option value="CARD">Card / POS</option>
                <option value="ONLINE">Online Link</option>
              </Select>
            </Field>
          </div>
          <div className="form-row">
            <Field label="Transaction / Receipt Ref">
              <input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="e.g. ENBD-TRF-9981" />
            </Field>
            {method === 'CHEQUE' ? (
              <Field label="Cheque Number">
                <input className="input" value={chequeNumber} onChange={e => setChequeNumber(e.target.value)} placeholder="e.g. CHQ-44021" />
              </Field>
            ) : (
              <Field label="Notes">
                <input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. 50% Advance payment" />
              </Field>
            )}
          </div>
        </>
      )}

      {invoice.payments.length > 0 && (
        <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <div className="text-xs text-secondary" style={{ fontWeight: 600, marginBottom: 8 }}>PAYMENT HISTORY ({invoice.payments.length})</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {invoice.payments.map(p => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: 8, background: 'var(--muted)', fontSize: 13 }}>
                <div>
                  <strong className="tabular">{formatMoney(p.amount, invoice.currency)}</strong> · {p.method.replace('_', ' ')}
                  <div className="text-xs text-secondary">
                    {new Date(p.paidAt).toLocaleDateString()}
                    {p.reference ? ` · Ref: ${p.reference}` : ''}
                    {p.chequeNumber ? ` · Chq: ${p.chequeNumber}` : ''}
                  </div>
                </div>
                {isAdmin && (
                  <button type="button" className="icon-btn" aria-label="Delete payment" onClick={() => delPayment.mutate(p.id)}>
                    <Trash2 size={13} color="var(--danger)" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
