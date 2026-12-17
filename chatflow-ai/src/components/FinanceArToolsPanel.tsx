'use client'

import { memo, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban, BellRing, Building2, Check, Code2, Download, FileSpreadsheet, FileText, Landmark, Languages, Mail, MessageSquare, Plus, Receipt, ShieldAlert, ShieldCheck, Trash2, X,
} from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useContacts } from '@/hooks/useContacts'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import {
  Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, QueryErrorCard, Select, StatCard, confirmDialog, formatMoney,
} from '@/components/ui'

interface SoaResponse {
  fromDate: string
  toDate: string
  currency: string
  customer: {
    id: string
    name: string
    company: string | null
    phone: string | null
    email: string | null
    trn: string | null
    creditLimit: number
  }
  openingBalance: number
  totalDebits: number
  totalCredits: number
  closingBalance: number
  aging: {
    days0to30: number
    days31to60: number
    days61to90: number
    days90plus: number
    totalOutstanding: number
  }
  rows: Array<{
    isoDate: string
    reference: string
    type: 'INVOICE' | 'PAYMENT' | 'CREDIT_NOTE'
    description: string
    debit: number
    credit: number
    runningBalance: number
  }>
  holdingPdcs: Array<{ id: string; chequeNumber: string; bankName: string; maturityDate: string; amount: number; status: string }>
}

interface PdcRecord {
  id: string
  chequeNumber: string
  bankName: string
  drawerName: string | null
  amount: number
  currency: string
  maturityDate: string
  depositDate: string | null
  status: 'HOLDING' | 'DEPOSITED' | 'CLEARED' | 'BOUNCED' | 'CANCELLED'
  urgency: 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' | 'SETTLED'
  bounceReason: string | null
  notes: string | null
  contact?: { id: string; name: string | null; company: string | null } | null
  invoice?: { id: string; invoiceNumber: string; balanceDue: number } | null
}

interface CreditNoteRecord {
  id: string
  creditNoteNumber: string
  currency: string
  subtotal: number
  vatRate: number
  vatAmount: number
  total: number
  reason: string
  notes: string | null
  issueDate: string
  status: 'ISSUED' | 'VOID'
  invoice: { id: string; invoiceNumber: string; total: number; balanceDue: number }
  contact?: { id: string; name: string | null; company: string | null } | null
}

interface InvoiceOption {
  id: string
  invoiceNumber: string
  contactId: string | null
  customerCompany: string | null
  customerName: string | null
  currency: string
  balanceDue: number
  status: string
}

const PDC_STATUS_COLOR: Record<string, string> = {
  HOLDING: '#2563EB',
  DEPOSITED: '#7C3AED',
  CLEARED: '#16A34A',
  BOUNCED: '#DC2626',
  CANCELLED: '#64748B',
}

const PDC_STATUS_LABEL: Record<string, string> = {
  HOLDING: 'Holding',
  DEPOSITED: 'Deposited',
  CLEARED: 'Cleared',
  BOUNCED: 'Bounced',
  CANCELLED: 'Cancelled',
}

const CN_REASONS = [
  { id: 'RETURN', label: 'Goods returned' },
  { id: 'DISCOUNT', label: 'Post-invoice discount' },
  { id: 'DAMAGED_GOODS', label: 'Damaged / defective' },
  { id: 'BILLING_ERROR', label: 'Billing adjustment' },
  { id: 'OTHER', label: 'Other' },
] as const

function reasonLabel(r: string) {
  return CN_REASONS.find(x => x.id === r)?.label || r.replace(/_/g, ' ')
}

const VatErpExportPanel = dynamic(
  () => import('@/components/VatErpExportPanel').then(m => ({ default: m.VatErpExportPanel })),
  { ssr: false, loading: () => <Loading /> },
)

const UaeCorporateTaxPanel = dynamic(
  () => import('@/components/UaeCompliancePanel').then(m => ({ default: m.UaeCorporateTaxPanel })),
  { ssr: false, loading: () => <Loading /> },
)

const BankSlipsAndTrnPanel = dynamic(
  () => import('@/components/UaeCompliancePanel').then(m => ({ default: m.BankSlipsAndTrnPanel })),
  { ssr: false, loading: () => <Loading /> },
)

export const FinanceArToolsPanel = memo(function FinanceArToolsPanel({ currency }: { currency: string }) {
  const sp = useSearchParams()
  const initialSub = sp?.get('sub')
  type FinSub = 'soa' | 'pdc' | 'credit-notes' | 'vat' | 'corporate-tax' | 'bank-slips'
  const derivedSub: FinSub =
    initialSub === 'pdc' || initialSub === 'credit-notes' || initialSub === 'vat' || initialSub === 'corporate-tax' || initialSub === 'bank-slips'
      ? initialSub
      : 'soa'
  const [subOverride, setSubOverride] = useState<{ forUrl: string | null; value: FinSub } | null>(null)
  const sub: FinSub = subOverride && subOverride.forUrl === initialSub ? subOverride.value : derivedSub
  const setSub = (next: FinSub) => setSubOverride({ forUrl: initialSub, value: next })

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <div className="tabs">
        <button type="button" className={`tab${sub === 'soa' ? ' active' : ''}`} onClick={() => setSub('soa')}>
          <FileSpreadsheet size={13} style={{ marginRight: 5 }} /> Statement of Account &amp; Aging
        </button>
        <button type="button" className={`tab${sub === 'pdc' ? ' active' : ''}`} onClick={() => setSub('pdc')}>
          <Landmark size={13} style={{ marginRight: 5 }} /> Post-Dated Cheques (PDC)
        </button>
        <button type="button" className={`tab${sub === 'credit-notes' ? ' active' : ''}`} onClick={() => setSub('credit-notes')}>
          <FileText size={13} style={{ marginRight: 5 }} /> Tax Credit Notes
        </button>
        <button type="button" className={`tab${sub === 'vat' ? ' active' : ''}`} onClick={() => setSub('vat')}>
          <Receipt size={13} style={{ marginRight: 5 }} /> UAE VAT &amp; ERP Export
        </button>
        <button type="button" className={`tab${sub === 'corporate-tax' ? ' active' : ''}`} onClick={() => setSub('corporate-tax')}>
          <Building2 size={13} style={{ marginRight: 5 }} /> 9% Corporate Tax
        </button>
        <button type="button" className={`tab${sub === 'bank-slips' ? ' active' : ''}`} onClick={() => setSub('bank-slips')}>
          <ShieldCheck size={13} style={{ marginRight: 5 }} /> Bank Slips &amp; TRN
        </button>
      </div>

      {sub === 'soa' && <StatementSection currency={currency} />}
      {sub === 'pdc' && <PdcVaultSection currency={currency} />}
      {sub === 'credit-notes' && <CreditNotesSection currency={currency} />}
      {sub === 'vat' && <VatErpExportPanel currency={currency} />}
      {sub === 'corporate-tax' && <UaeCorporateTaxPanel />}
      {sub === 'bank-slips' && <BankSlipsAndTrnPanel />}
    </div>
  )
})

function StatementSection({ currency }: { currency: string }) {
  const isAdmin = useHasRole('ADMIN')
  const { data: contactsRes } = useContacts({ limit: 200 })
  const contacts = useMemo(() => contactsRes?.data ?? [], [contactsRes?.data])

  const [selectedContactId, setSelectedContactId] = useState('')
  const contactId = selectedContactId || contacts[0]?.id || ''
  const [fromDate, setFromDate] = useState(() => `${new Date().getUTCFullYear()}-01-01`)
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [downloading, setDownloading] = useState<string | null>(null)
  const [limitModal, setLimitModal] = useState(false)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['customer-soa', contactId, fromDate, toDate],
    enabled: Boolean(contactId),
    queryFn: () =>
      api
        .get<SoaResponse>(`/commercial-invoices/soa/${contactId}`, { params: { from: fromDate, to: toDate } })
        .then(r => r.data),
  })

  const sendMut = useMutation({
    mutationFn: (channel: 'email' | 'whatsapp') =>
      api
        .post<{ whatsappUrl?: string; message?: string }>(`/commercial-invoices/soa/${contactId}/send`, {
          channel,
          from: fromDate,
          to: toDate,
        })
        .then(r => r.data),
    onSuccess: (res, channel) => {
      if (channel === 'whatsapp' && res.whatsappUrl) {
        window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer')
        toast.success('Opened WhatsApp with customer statement summary')
      } else {
        toast.success(res.message || 'Statement sent')
      }
    },
    onError: e => toast.error(e),
  })

  const handleDownloadSoa = async (lang: 'EN' | 'EN_AR') => {
    if (!contactId) return
    setDownloading(lang)
    try {
      const res = await api.get<Blob>(`/commercial-invoices/soa/${contactId}/pdf`, {
        params: { from: fromDate, to: toDate, ...(lang === 'EN_AR' ? { lang: 'en_ar' } : {}) },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `SOA-${toDate}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      toast.success('Downloaded Statement of Account PDF')
    } catch (e) {
      toast.error(e, 'Could not download statement PDF')
    } finally {
      setDownloading(null)
    }
  }

  const cur = data?.currency || currency

  return (
    <>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: '1 1 320px' }}>
          <div style={{ minWidth: 220, flex: '1 1 220px', maxWidth: 320 }}>
            <label className="label" style={{ display: 'block', marginBottom: 4 }}>Customer account</label>
            <Select className="input input-sm" value={contactId} onChange={e => setSelectedContactId(e.target.value)} aria-label="Select customer">
              {!contacts.length && <option value="">No customers found</option>}
              {contacts.map(c => (
                <option key={c.id} value={c.id}>{c.company || c.name || c.phone || c.email}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="label" style={{ display: 'block', marginBottom: 4 }}>From</label>
            <input className="input input-sm" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} aria-label="Statement start date" />
          </div>
          <div>
            <label className="label" style={{ display: 'block', marginBottom: 4 }}>To</label>
            <input className="input input-sm" type="date" value={toDate} onChange={e => setToDate(e.target.value)} aria-label="Statement end date" />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" disabled={!contactId} loading={downloading === 'EN'} onClick={() => handleDownloadSoa('EN')}>
            <Download size={13} /> SOA PDF
          </Button>
          <Button size="sm" variant="secondary" disabled={!contactId} loading={downloading === 'EN_AR'} onClick={() => handleDownloadSoa('EN_AR')}>
            <Languages size={13} /> EN/AR
          </Button>
          <Button size="sm" variant="secondary" disabled={!contactId} loading={sendMut.isPending} onClick={() => sendMut.mutate('whatsapp')}>
            <MessageSquare size={13} /> WhatsApp
          </Button>
          <Button size="sm" variant="secondary" disabled={!contactId} loading={sendMut.isPending} onClick={() => sendMut.mutate('email')}>
            <Mail size={13} /> Email
          </Button>
        </div>
      </div>

      {!contactId ? (
        <EmptyState icon={<FileSpreadsheet size={20} />} title="Select a customer" description="Choose a customer above to view their statement of account and AR aging buckets." />
      ) : isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load statement" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : data ? (
        <>
          {/* Credit Limit Bar */}
          <div className="card" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                {data.customer.company || data.customer.name}
                {data.customer.trn ? <span className="text-xs text-secondary" style={{ marginLeft: 8 }}>TRN: {data.customer.trn}</span> : null}
              </div>
              <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                Credit limit: <strong>{data.customer.creditLimit > 0 ? formatMoney(data.customer.creditLimit, cur) : 'Not restricted'}</strong>
                {data.customer.creditLimit > 0 && data.closingBalance > data.customer.creditLimit && (
                  <span style={{ color: '#DC2626', fontWeight: 600, marginLeft: 8 }}>Limit exceeded</span>
                )}
              </div>
            </div>
            {isAdmin && (
              <Button size="sm" variant="secondary" onClick={() => setLimitModal(true)}>
                <ShieldAlert size={13} /> Set Credit Limit
              </Button>
            )}
          </div>

          {/* AR Aging Buckets */}
          <div className="grid-stats">
            <StatCard label="0–30 Days" value={formatMoney(data.aging.days0to30, cur)} sub="Current receivables" />
            <StatCard label="31–60 Days" value={formatMoney(data.aging.days31to60, cur)} sub="Follow up due" />
            <StatCard label="61–90 Days" value={formatMoney(data.aging.days61to90, cur)} sub="Overdue" />
            <StatCard label="90+ Days" value={formatMoney(data.aging.days90plus, cur)} sub="High priority" />
            <StatCard label="Closing Balance" value={formatMoney(data.closingBalance, cur)} sub={`Opening ${formatMoney(data.openingBalance, cur)}`} />
          </div>

          {/* Ledger Table */}
          <div className="card">
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Description</th>
                    <th style={{ textAlign: 'right' }}>Debit</th>
                    <th style={{ textAlign: 'right' }}>Credit</th>
                    <th style={{ textAlign: 'right' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <td className="tabular">{data.fromDate}</td>
                    <td style={{ fontWeight: 600 }}>Opening</td>
                    <td className="text-secondary">Balance brought forward</td>
                    <td style={{ textAlign: 'right' }}>—</td>
                    <td style={{ textAlign: 'right' }}>—</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(data.openingBalance, cur)}</td>
                  </tr>
                  {data.rows.map((r, idx) => (
                    <tr key={`${r.reference}-${idx}`}>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{r.isoDate}</td>
                      <td style={{ fontWeight: 600 }}>{r.reference}</td>
                      <td className="text-secondary">{r.description}</td>
                      <td className="tabular" style={{ textAlign: 'right' }}>{r.debit > 0 ? formatMoney(r.debit, cur) : '—'}</td>
                      <td className="tabular" style={{ textAlign: 'right', color: r.credit > 0 ? '#16A34A' : undefined }}>{r.credit > 0 ? formatMoney(r.credit, cur) : '—'}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(r.runningBalance, cur)}</td>
                    </tr>
                  ))}
                  {!data.rows.length && (
                    <tr>
                      <td colSpan={6} className="text-secondary" style={{ textAlign: 'center', padding: 20 }}>
                        No invoices, payments, or credit notes recorded in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {limitModal && (
            <CreditLimitModal
              contactId={data.customer.id}
              customerName={data.customer.company || data.customer.name}
              currentLimit={data.customer.creditLimit}
              currency={cur}
              onClose={() => setLimitModal(false)}
            />
          )}
        </>
      ) : null}
    </>
  )
}

function CreditLimitModal({
  contactId,
  customerName,
  currentLimit,
  currency,
  onClose,
}: {
  contactId: string
  customerName: string
  currentLimit: number
  currency: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [limit, setLimit] = useState(String(currentLimit || 0))
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const n = Number(limit)
      if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw new Error('Credit limit must be between 0 and 100,000,000.')
      setError(null)
      return api.patch(`/commercial-invoices/credit-limit/${contactId}`, { creditLimit: n }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Customer credit limit updated')
      qc.invalidateQueries({ queryKey: ['customer-soa'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={`Credit Limit — ${customerName}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save Limit</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <Field label={`Maximum Credit Limit (${currency})`} hint="Set to 0 to allow unlimited invoicing. CEO can override when exceeded.">
        <input className="input tabular" type="number" min={0} step="100" value={limit} onChange={e => setLimit(e.target.value)} />
      </Field>
    </Modal>
  )
}

function PdcVaultSection({ currency }: { currency: string }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [statusFilter, setStatusFilter] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [bounceTarget, setBounceTarget] = useState<PdcRecord | null>(null)
  const [bounceReason, setBounceReason] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['pdc-vault', statusFilter],
    queryFn: () =>
      api
        .get<{ data: PdcRecord[]; summary: { holdingTotal: number; dueSoonCount: number; clearedTotal: number; bouncedTotal: number } }>('/commercial-invoices/pdc', {
          params: statusFilter ? { status: statusFilter } : undefined,
        })
        .then(r => r.data),
  })

  const statusMut = useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: string; reason?: string }) =>
      api.patch(`/commercial-invoices/pdc/${id}/status`, { status, bounceReason: reason }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.status === 'CLEARED' ? 'Cheque cleared and linked invoice updated' : `Cheque marked ${PDC_STATUS_LABEL[vars.status] || vars.status}`)
      setBounceTarget(null)
      setBounceReason('')
      qc.invalidateQueries({ queryKey: ['pdc-vault'] })
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['customer-soa'] })
    },
    onError: e => toast.error(e),
  })

  const delMut = useMutation({
    mutationFn: (id: string) => api.delete(`/commercial-invoices/pdc/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Cheque removed')
      qc.invalidateQueries({ queryKey: ['pdc-vault'] })
    },
    onError: e => toast.error(e),
  })

  const reminderMut = useMutation({
    mutationFn: () => api.post<{ chequesFlagged: number; alertsSent: number }>('/commercial-invoices/pdc/run-reminders').then(r => r.data),
    onSuccess: r => toast.success(r.chequesFlagged > 0 ? `Sent alerts for ${r.chequesFlagged} maturing cheque(s)` : 'No unnotified cheques maturing within 3 days'),
    onError: e => toast.error(e),
  })

  const rows = data?.data || []
  const sum = data?.summary || { holdingTotal: 0, dueSoonCount: 0, clearedTotal: 0, bouncedTotal: 0 }

  return (
    <>
      <div className="grid-stats">
        <StatCard label="Cheques Held" value={formatMoney(sum.holdingTotal, currency)} sub="Awaiting clearance" />
        <StatCard label="Due Within 3 Days" value={sum.dueSoonCount} sub="Ready for bank deposit" />
        <StatCard label="Cleared" value={formatMoney(sum.clearedTotal, currency)} sub="Posted to AR" />
        <StatCard label="Bounced" value={formatMoney(sum.bouncedTotal, currency)} sub="Action required" />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Select className="input input-sm" style={{ width: 170 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter cheque status">
          <option value="">All statuses</option>
          <option value="HOLDING">Holding</option>
          <option value="DEPOSITED">Deposited</option>
          <option value="CLEARED">Cleared</option>
          <option value="BOUNCED">Bounced</option>
        </Select>
        {isManager && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" loading={reminderMut.isPending} onClick={() => reminderMut.mutate()}>
              <BellRing size={13} /> Check 3-Day Alerts
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={13} /> Register PDC
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load post-dated cheques" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Landmark size={20} />}
          title="No post-dated cheques recorded"
          description="Register customer post-dated cheques to track deposit dates, receive 3-day maturity reminders, and auto-post payments on clearance."
          action={isManager ? <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> Register PDC</Button> : undefined}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Cheque &amp; Bank</th>
                  <th>Customer / Invoice</th>
                  <th>Maturity Date</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  {isManager && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(c => (
                  <tr key={c.id}>
                    <td>
                      <div className="tabular" style={{ fontWeight: 600 }}>#{c.chequeNumber}</div>
                      <div className="text-xs text-secondary">{c.bankName}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{c.contact?.company || c.contact?.name || c.drawerName || '—'}</div>
                      <div className="text-xs text-tertiary">{c.invoice ? c.invoice.invoiceNumber : 'General account'}</div>
                    </td>
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                      <div>{new Date(c.maturityDate).toISOString().slice(0, 10)}</div>
                      {(c.urgency === 'DUE_SOON' || c.urgency === 'OVERDUE') && c.status !== 'BOUNCED' && (
                        <Badge color={c.urgency === 'OVERDUE' ? '#DC2626' : '#D97706'}>
                          {c.urgency === 'OVERDUE' ? 'Past maturity' : 'Due soon'}
                        </Badge>
                      )}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(c.amount, c.currency)}</td>
                    <td>
                      <Badge color={PDC_STATUS_COLOR[c.status] || '#64748B'}>{PDC_STATUS_LABEL[c.status] || c.status}</Badge>
                      {c.bounceReason && <div className="text-xs text-danger">{c.bounceReason}</div>}
                    </td>
                    {isManager && (
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                          {c.status === 'HOLDING' && (
                            <Button size="sm" variant="secondary" loading={statusMut.isPending} onClick={() => statusMut.mutate({ id: c.id, status: 'DEPOSITED' })}>
                              Deposit
                            </Button>
                          )}
                          {(c.status === 'HOLDING' || c.status === 'DEPOSITED') && (
                            <>
                              <Button size="sm" variant="primary" loading={statusMut.isPending} onClick={() => statusMut.mutate({ id: c.id, status: 'CLEARED' })}>
                                <Check size={12} /> Clear
                              </Button>
                              <Button size="sm" variant="danger" onClick={() => { setBounceTarget(c); setBounceReason('') }}>
                                <X size={12} /> Bounce
                              </Button>
                            </>
                          )}
                          {isAdmin && c.status !== 'CLEARED' && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Delete cheque"
                              aria-label="Delete cheque"
                              onClick={async () => (await confirmDialog({ title: `Delete cheque #${c.chequeNumber}?`, message: 'This cheque record will be removed.', confirmLabel: 'Delete', danger: true })) && delMut.mutate(c.id)}
                            >
                              <Trash2 size={14} color="var(--danger)" />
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

      {createOpen && <RegisterPdcModal onClose={() => setCreateOpen(false)} />}

      <Modal
        open={!!bounceTarget}
        onClose={() => setBounceTarget(null)}
        title={bounceTarget ? `Mark Cheque #${bounceTarget.chequeNumber} Bounced` : 'Bounced Cheque'}
        footer={
          <>
            <Button onClick={() => setBounceTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={statusMut.isPending}
              onClick={() => bounceTarget && statusMut.mutate({ id: bounceTarget.id, status: 'BOUNCED', reason: bounceReason || 'Insufficient funds' })}
            >
              Confirm Bounced
            </Button>
          </>
        }
      >
        <Field label="Bank Return Reason">
          <input className="input" value={bounceReason} onChange={e => setBounceReason(e.target.value)} placeholder="e.g., Insufficient funds / signature mismatch" />
        </Field>
      </Modal>
    </>
  )
}

function RegisterPdcModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data: contactsRes } = useContacts({ limit: 200 })
  const { data: invRes } = useQuery({
    queryKey: ['commercial-invoices-for-pdc'],
    queryFn: () => api.get<{ data: InvoiceOption[] }>('/commercial-invoices').then(r => r.data.data || []),
  })
  const contacts = contactsRes?.data ?? []
  const openInvoices = (invRes || []).filter(i => i.status !== 'VOID' && i.status !== 'PAID')

  const [contactId, setContactId] = useState('')
  const [invoiceId, setInvoiceId] = useState('')
  const [chequeNumber, setChequeNumber] = useState('')
  const [bankName, setBankName] = useState('')
  const [amount, setAmount] = useState('')
  const [maturityDate, setMaturityDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      if (chequeNumber.trim().length < 2) throw new Error('Please enter a valid cheque number.')
      if (bankName.trim().length < 2) throw new Error('Please enter the bank name.')
      const amt = Number(amount)
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Cheque amount must be greater than 0.')
      if (!maturityDate) throw new Error('Please select a maturity / deposit date.')
      setError(null)
      return api.post('/commercial-invoices/pdc', {
        contactId: contactId || undefined,
        invoiceId: invoiceId || undefined,
        chequeNumber: chequeNumber.trim(),
        bankName: bankName.trim(),
        amount: amt,
        maturityDate,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Post-dated cheque registered')
      qc.invalidateQueries({ queryKey: ['pdc-vault'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Register Post-Dated Cheque (PDC)"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Register Cheque</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Cheque Number *"><input className="input tabular" value={chequeNumber} onChange={e => setChequeNumber(e.target.value)} placeholder="000482" /></Field>
        <Field label="Issuing Bank *"><input className="input" value={bankName} onChange={e => setBankName(e.target.value)} placeholder="Emirates NBD" /></Field>
      </div>
      <div className="form-row">
        <Field label="Amount *"><input className="input tabular" type="number" min={1} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="25000" /></Field>
        <Field label="Maturity / Deposit Date *"><input className="input" type="date" value={maturityDate} onChange={e => setMaturityDate(e.target.value)} /></Field>
      </div>
      <Field label="Customer">
        <Select className="input" value={contactId} onChange={e => setContactId(e.target.value)}>
          <option value="">Select customer…</option>
          {contacts.map(c => <option key={c.id} value={c.id}>{c.company || c.name || c.phone}</option>)}
        </Select>
      </Field>
      <Field label="Linked Invoice (optional — auto-pays when cleared)">
        <Select className="input" value={invoiceId} onChange={e => setInvoiceId(e.target.value)}>
          <option value="">None (general account)</option>
          {openInvoices.map(i => (
            <option key={i.id} value={i.id}>
              {i.invoiceNumber} — {i.customerCompany || i.customerName || 'Customer'} (Due {formatMoney(i.balanceDue, i.currency)})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Received by salesman / vault slot" /></Field>
    </Modal>
  )
}

function CreditNotesSection({ currency }: { currency: string }) {
  const qc = useQueryClient()
  const isManager = useHasRole('MANAGER')
  const isAdmin = useHasRole('ADMIN')
  const [createOpen, setCreateOpen] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['credit-notes'],
    queryFn: () => api.get<{ data: CreditNoteRecord[] }>('/commercial-invoices/credit-notes').then(r => r.data.data || []),
  })

  const voidMut = useMutation({
    mutationFn: (id: string) => api.patch(`/commercial-invoices/credit-notes/${id}/void`).then(r => r.data),
    onSuccess: () => {
      toast.success('Credit note voided and invoice balance restored')
      qc.invalidateQueries({ queryKey: ['credit-notes'] })
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['customer-soa'] })
    },
    onError: e => toast.error(e),
  })

  const handleDownload = async (cn: CreditNoteRecord, lang: 'EN' | 'EN_AR') => {
    setDownloading(`${cn.id}-${lang}`)
    try {
      const res = await api.get<Blob>(`/commercial-invoices/credit-notes/${cn.id}/pdf`, {
        params: lang === 'EN_AR' ? { lang: 'en_ar' } : undefined,
        responseType: 'blob',
      })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `${cn.creditNoteNumber}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e) {
      toast.error(e, 'Could not download credit note PDF')
    } finally {
      setDownloading(null)
    }
  }

  const rows = data || []
  const totalIssued = rows.filter(r => r.status === 'ISSUED').reduce((s, r) => s + r.total, 0)

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="text-sm text-secondary">
          {rows.length} credit note(s) · Active credits: <strong>{formatMoney(totalIssued, currency)}</strong>
        </div>
        {isManager && (
          <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={13} /> Issue Credit Note
          </Button>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <QueryErrorCard title="Could not load credit notes" message={getErrorMessage(error)} onRetry={() => refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<FileText size={20} />}
          title="No tax credit notes issued"
          description="Issue UAE FTA-compliant credit notes against invoices for returns or post-invoice discounts."
          action={isManager ? <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> Issue Credit Note</Button> : undefined}
        />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Credit Note #</th>
                  <th>Invoice / Customer</th>
                  <th>Reason</th>
                  <th style={{ textAlign: 'right' }}>Subtotal</th>
                  <th style={{ textAlign: 'right' }}>VAT</th>
                  <th style={{ textAlign: 'right' }}>Total Credit</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(cn => (
                  <tr key={cn.id}>
                    <td>
                      <div className="tabular" style={{ fontWeight: 600 }}>{cn.creditNoteNumber}</div>
                      <div className="text-xs text-tertiary">{new Date(cn.issueDate).toISOString().slice(0, 10)}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{cn.invoice.invoiceNumber}</div>
                      <div className="text-xs text-secondary">{cn.contact?.company || cn.contact?.name || '—'}</div>
                    </td>
                    <td className="text-xs">{reasonLabel(cn.reason)}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(cn.subtotal, cn.currency)}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{formatMoney(cn.vatAmount, cn.currency)}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoney(cn.total, cn.currency)}</td>
                    <td><Badge color={cn.status === 'ISSUED' ? '#16A34A' : '#64748B'}>{cn.status === 'ISSUED' ? 'Issued' : 'Void'}</Badge></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <Button size="sm" loading={downloading === `${cn.id}-EN`} onClick={() => handleDownload(cn, 'EN')}>
                          <Download size={12} /> PDF
                        </Button>
                        <Button size="sm" variant="secondary" loading={downloading === `${cn.id}-EN_AR`} onClick={() => handleDownload(cn, 'EN_AR')}>
                          <Languages size={12} /> EN/AR
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          title="Export UAE MoF Peppol PINT-AE (UBL 2.1) Credit Note XML"
                          onClick={async () => {
                            try {
                              const res = await api.get<Blob>(`/commercial-invoices/credit-notes/${cn.id}/einvoice/xml`, { responseType: 'blob' })
                              const url = URL.createObjectURL(res.data)
                              const a = document.createElement('a')
                              a.href = url
                              a.download = `PINT-AE-${cn.creditNoteNumber}.xml`
                              a.click()
                              setTimeout(() => URL.revokeObjectURL(url), 10_000)
                              toast.success(`Exported PINT-AE-${cn.creditNoteNumber}.xml`)
                            } catch (e) {
                              toast.error(e)
                            }
                          }}
                        >
                          <Code2 size={12} /> XML
                        </Button>
                        {isAdmin && cn.status === 'ISSUED' && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Void credit note"
                            aria-label="Void credit note"
                            onClick={async () => (await confirmDialog({ title: `Void ${cn.creditNoteNumber}?`, message: 'The credited amount will be added back to the invoice balance.', confirmLabel: 'Void', danger: true })) && voidMut.mutate(cn.id)}
                          >
                            <Ban size={13} color="var(--danger)" />
                          </button>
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

      {createOpen && <IssueCreditNoteModal onClose={() => setCreateOpen(false)} />}
    </>
  )
}

function IssueCreditNoteModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const { data: invRes } = useQuery({
    queryKey: ['commercial-invoices-for-cn'],
    queryFn: () => api.get<{ data: InvoiceOption[] }>('/commercial-invoices').then(r => r.data.data || []),
  })
  const eligible = (invRes || []).filter(i => i.status !== 'VOID' && i.balanceDue > 0.01)
  const [invoiceId, setInvoiceId] = useState('')
  const effectiveInvoiceId = invoiceId || eligible[0]?.id || ''
  const selectedInv = eligible.find(i => i.id === effectiveInvoiceId)

  const [subtotal, setSubtotal] = useState('')
  const [vatRate, setVatRate] = useState('5')
  const [reason, setReason] = useState('RETURN')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const subNum = Math.max(0, Number(subtotal) || 0)
  const vatNum = Number(((subNum * Math.max(0, Number(vatRate) || 0)) / 100).toFixed(2))
  const totalPreview = Number((subNum + vatNum).toFixed(2))

  const save = useMutation({
    mutationFn: () => {
      if (!effectiveInvoiceId) throw new Error('Please select an active invoice.')
      if (subNum <= 0) throw new Error('Credit subtotal must be greater than 0.')
      if (selectedInv && totalPreview > selectedInv.balanceDue + 0.01) {
        throw new Error(`Total credit (${formatMoney(totalPreview, selectedInv.currency)}) exceeds invoice balance (${formatMoney(selectedInv.balanceDue, selectedInv.currency)}).`)
      }
      setError(null)
      return api.post('/commercial-invoices/credit-notes', {
        invoiceId: effectiveInvoiceId,
        subtotal: subNum,
        vatRate: Number(vatRate) || 0,
        reason,
        notes: notes.trim() || undefined,
      }).then(r => r.data)
    },
    onSuccess: () => {
      toast.success('Tax credit note issued')
      qc.invalidateQueries({ queryKey: ['credit-notes'] })
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['customer-soa'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Issue UAE Tax Credit Note"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!eligible.length} onClick={() => save.mutate()}>
            Issue Credit Note
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      {!eligible.length ? (
        <div className="text-sm text-secondary">No unpaid or partially paid invoices are available for credit adjustments.</div>
      ) : (
        <>
          <Field label="Original Invoice *">
            <Select className="input" value={effectiveInvoiceId} onChange={e => setInvoiceId(e.target.value)}>
              {eligible.map(i => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} — {i.customerCompany || i.customerName || 'Customer'} (Balance {formatMoney(i.balanceDue, i.currency)})
                </option>
              ))}
            </Select>
          </Field>
          <div className="form-row">
            <Field label={`Credit Subtotal (${selectedInv?.currency || 'AED'}) *`}>
              <input className="input tabular" type="number" min={0.01} step="0.01" value={subtotal} onChange={e => setSubtotal(e.target.value)} placeholder="1000.00" />
            </Field>
            <Field label="VAT Rate (%)">
              <input className="input tabular" type="number" min={0} max={100} step="0.5" value={vatRate} onChange={e => setVatRate(e.target.value)} />
            </Field>
          </div>
          <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-subtle)', marginBottom: 12, display: 'flex', justifyContent: 'space-between' }} className="text-xs tabular">
            <span>VAT Reversed: <strong>{formatMoney(vatNum, selectedInv?.currency || 'AED')}</strong></span>
            <span>Total Credit: <strong>{formatMoney(totalPreview, selectedInv?.currency || 'AED')}</strong></span>
          </div>
          <Field label="Reason">
            <Select className="input" value={reason} onChange={e => setReason(e.target.value)}>
              {CN_REASONS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
            </Select>
          </Field>
          <Field label="Remarks (optional)">
            <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Return reference or approval notes…" />
          </Field>
        </>
      )}
    </Modal>
  )
}
