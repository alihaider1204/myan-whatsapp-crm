'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus, PlusCircle, ChevronDown, Search, Download, Send, Package, Palette, History, Trash2, Edit, RefreshCw, ShieldCheck, Check, X, Images, Upload, UserPlus, FileSpreadsheet, Receipt, Link2, BellRing, PenTool, Building2, Languages, Landmark, Ship, ClipboardList } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useContacts, useCreateContact } from '@/hooks/useContacts'
import { useOrg } from '@/hooks/useOrg'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, PageHeader, confirmDialog, formatDate, formatMoney, Select } from '@/components/ui'
import type { Contact, Paginated, ProductItem, ProductSpec, QuotationAttachmentPage, QuotationRecord, QuotationTemplateConfig } from '@/types/api'

const CommercialInvoicesTab = dynamic(() => import('@/components/CommercialInvoicesTab'), {
  loading: () => <Loading label="Loading invoices…" />,
})
const WarehouseInventoryPanel = dynamic(
  () => import('@/components/WarehouseInventoryPanel').then(m => ({ default: m.WarehouseInventoryPanel })),
  { loading: () => <Loading label="Loading warehouse stock…" /> },
)
const FinanceArToolsPanel = dynamic(
  () => import('@/components/FinanceArToolsPanel').then(m => ({ default: m.FinanceArToolsPanel })),
  { loading: () => <Loading label="Loading SOA, PDC & Credit Notes…" /> },
)
const ProcurementPanel = dynamic(
  () => import('@/components/ProcurementPanel').then(m => ({ default: m.ProcurementPanel })),
  { loading: () => <Loading label="Loading procurement & suppliers…" /> },
)
const OrderToCashPanel = dynamic(
  () => import('@/components/OrderToCashPanel').then(m => ({ default: m.OrderToCashPanel })),
  { loading: () => <Loading label="Loading Sales Orders & Gate Passes…" /> },
)

const DEFAULT_FX_TO_AED: Record<string, number> = {
  AED: 1,
  USD: 3.6725,
  EUR: 3.98,
  GBP: 4.66,
  SAR: 0.9793,
  OMR: 9.539,
  QAR: 1.0089,
  PKR: 0.0132,
}

const STATUS_COLORS: Record<string, string> = {
  DRAFT: '#64748B',
  PENDING_APPROVAL: '#D97706',
  APPROVED: '#0D9488',
  REJECTED: '#DC2626',
  SENT: '#2563EB',
  ACCEPTED: '#16A34A',
  DECLINED: '#DC2626',
}

const CURRENCY_OPTIONS = [
  { code: 'AED', label: 'AED — UAE Dirham' },
  { code: 'PKR', label: 'PKR — Pakistani Rupee' },
  { code: 'OMR', label: 'OMR — Omani Rial' },
  { code: 'SAR', label: 'SAR — Saudi Riyal' },
  { code: 'USD', label: 'USD — US Dollar' },
  { code: 'EUR', label: 'EUR — Euro' },
  { code: 'GBP', label: 'GBP — British Pound' },
  { code: 'QAR', label: 'QAR — Qatari Riyal' },
  { code: 'KWD', label: 'KWD — Kuwaiti Dinar' },
  { code: 'BHD', label: 'BHD — Bahraini Dinar' },
]

const pageThumbCache = new Map<string, string>()

async function normalizeImageForPdf(file: File): Promise<File> {
  if (file.type === 'image/jpeg' || file.type === 'image/png') return file
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) return file
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'page'
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' })
}

function AttachmentPageThumb({ pageId, title, height = 140 }: { pageId: string; title: string; height?: number }) {
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null)
  const cached = pageThumbCache.get(pageId) ?? null
  const src = cached || (loaded?.id === pageId ? loaded.url : null)

  useEffect(() => {
    if (pageThumbCache.has(pageId)) return
    let active = true
    api
      .get<Blob>(`/quotations/pages/${pageId}/image`, { responseType: 'blob' })
      .then(res => {
        const url = URL.createObjectURL(res.data)
        pageThumbCache.set(pageId, url)
        if (active) setLoaded({ id: pageId, url })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [pageId])

  if (!src) {
    return (
      <div
        style={{
          height,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-subtle)',
          color: 'var(--text-tertiary)',
          fontSize: 11,
        }}
      >
        <Images size={18} />
      </div>
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={title}
      style={{
        width: '100%',
        height,
        objectFit: 'cover',
        display: 'block',
        background: '#fff',
      }}
    />
  )
}

async function openQuotationPdf(
  quotationId: string,
  quoteNumber: string,
  rev?: number,
  mode: 'brochure' | 'compact' = 'brochure',
  lang?: 'EN' | 'EN_AR',
) {
  const params: Record<string, string | number> = {}
  if (rev) params.rev = rev
  if (mode === 'compact') params.mode = 'compact'
  if (lang === 'EN_AR') params.lang = 'en_ar'
  const res = await api.get<Blob>(`/quotations/${quotationId}/pdf`, {
    params: Object.keys(params).length ? params : undefined,
    responseType: 'blob',
  })
  const url = URL.createObjectURL(res.data)
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.download = `${quoteNumber}${rev ? `-Rev${rev}` : ''}${mode === 'compact' ? '-1Page' : ''}${lang === 'EN_AR' ? '-EN-AR' : ''}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export default function Quotations() {
  const searchParams = useSearchParams()
  const isOwner = useHasRole('OWNER')
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')
  const { data: org } = useOrg()
  const currency = org?.currency || 'AED'
  const orgName = org?.name || 'Company'
  const defaultVatRate = org?.vatRate ?? 5
  const canViewCost = org?.currentPermissions?.canViewCostPrice ?? isAdmin
  const canViewMargin = org?.currentPermissions?.canViewProfitMargin ?? isAdmin
  const urlTab = searchParams.get('tab')
  type QuoteTab = 'quotes' | 'orders' | 'invoices' | 'finance' | 'procurement' | 'inventory' | 'approvals' | 'products' | 'pages' | 'template'
  const derivedTab: QuoteTab =
    urlTab === 'orders' ||
    urlTab === 'invoices' ||
    urlTab === 'finance' ||
    urlTab === 'procurement' ||
    urlTab === 'inventory' ||
    urlTab === 'approvals' ||
    urlTab === 'products' ||
    urlTab === 'pages' ||
    urlTab === 'template'
      ? urlTab
      : 'quotes'
  const [tabOverride, setTabOverride] = useState<{ forUrl: string | null; value: QuoteTab } | null>(null)
  const tab: QuoteTab = tabOverride && tabOverride.forUrl === urlTab ? tabOverride.value : derivedTab
  const setTab = (next: QuoteTab) => setTabOverride({ forUrl: urlTab, value: next })

  return (
    <div className="page">
      <PageHeader
        title="Quotations & Billing"
        subtitle={`Manage quotations, sales orders, gate passes, tax invoices, statements, PDC cheques, VAT, corporate tax, and warehouse stock in ${currency}.`}
      />
      <div className="tabs-line" role="tablist" style={{ marginBottom: 18 }}>
        <button type="button" role="tab" aria-selected={tab === 'quotes'} className={`tab-line${tab === 'quotes' ? ' active' : ''}`} onClick={() => setTab('quotes')}>
          <FileText size={14} /> Quotations
        </button>
        <button type="button" role="tab" aria-selected={tab === 'orders'} className={`tab-line${tab === 'orders' ? ' active' : ''}`} onClick={() => setTab('orders')}>
          <ClipboardList size={14} /> Sales Orders &amp; Gate Pass
        </button>
        <button type="button" role="tab" aria-selected={tab === 'invoices'} className={`tab-line${tab === 'invoices' ? ' active' : ''}`} onClick={() => setTab('invoices')}>
          <Receipt size={14} /> Invoices &amp; AR
        </button>
        <button type="button" role="tab" aria-selected={tab === 'finance'} className={`tab-line${tab === 'finance' ? ' active' : ''}`} onClick={() => setTab('finance')}>
          <Landmark size={14} /> SOA, PDC &amp; VAT
        </button>
        {isManager && (
          <button type="button" role="tab" aria-selected={tab === 'procurement'} className={`tab-line${tab === 'procurement' ? ' active' : ''}`} onClick={() => setTab('procurement')}>
            <Ship size={14} /> Procurement &amp; POs
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === 'inventory'} className={`tab-line${tab === 'inventory' ? ' active' : ''}`} onClick={() => setTab('inventory')}>
          <Building2 size={14} /> Warehouses &amp; Stock
        </button>
        {isOwner && (
          <button type="button" role="tab" aria-selected={tab === 'approvals'} className={`tab-line${tab === 'approvals' ? ' active' : ''}`} onClick={() => setTab('approvals')}>
            <ShieldCheck size={14} /> CEO Approvals
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === 'products'} className={`tab-line${tab === 'products' ? ' active' : ''}`} onClick={() => setTab('products')}>
          <Package size={14} /> Equipment Catalog
        </button>
        <button type="button" role="tab" aria-selected={tab === 'pages'} className={`tab-line${tab === 'pages' ? ' active' : ''}`} onClick={() => setTab('pages')}>
          <Images size={14} /> Attachment Pages
        </button>
        {isAdmin && (
          <button type="button" role="tab" aria-selected={tab === 'template'} className={`tab-line${tab === 'template' ? ' active' : ''}`} onClick={() => setTab('template')}>
            <Palette size={14} /> Company PDF Template
          </button>
        )}
      </div>

      {tab === 'quotes' && (
        <QuotationsTab
          currency={currency}
          orgName={orgName}
          defaultVatRate={defaultVatRate}
          isManager={isManager}
          canViewCost={canViewCost}
          canViewMargin={canViewMargin}
          onConvertedToInvoice={() => setTab('invoices')}
          onConvertedToOrder={() => setTab('orders')}
        />
      )}
      {tab === 'orders' && <OrderToCashPanel currency={currency} onInvoiceCreated={() => setTab('invoices')} />}
      {tab === 'invoices' && <CommercialInvoicesTab currency={currency} />}
      {tab === 'finance' && <FinanceArToolsPanel currency={currency} />}
      {tab === 'procurement' && isManager && <ProcurementPanel currency={currency} />}
      {tab === 'inventory' && <WarehouseInventoryPanel />}
      {tab === 'approvals' && isOwner && <ApprovalsTab isOwner={isOwner} />}
      {tab === 'products' && (
        <ProductsTab
          currency={currency}
          orgName={orgName}
          isAdmin={isAdmin}
          isManager={isManager}
          canViewCost={canViewCost}
          canViewMargin={canViewMargin}
        />
      )}
      {tab === 'pages' && <AttachmentPagesTab orgName={orgName} currency={currency} isManager={isManager} />}
      {tab === 'template' && isAdmin && <TemplateTab />}
    </div>
  )
}

function ApprovalsTab({ isOwner }: { isOwner: boolean }) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['quotation-approvals', isOwner ? 'all' : 'org'],
    queryFn: () => api.get<Paginated<QuotationRecord>>('/quotations/approvals', { params: { ...(isOwner ? { scope: 'all' } : {}), limit: 50 } }).then(r => r.data),
  })
  const [reviseTarget, setReviseTarget] = useState<QuotationRecord | null>(null)
  const [revisedDiscount, setRevisedDiscount] = useState('')
  const [rejectTarget, setRejectTarget] = useState<QuotationRecord | null>(null)
  const [note, setNote] = useState('')

  const decide = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      api.post(`/quotations/${id}/approve`, payload).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(vars.payload.action === 'APPROVE' ? 'Discount approved' : vars.payload.action === 'REJECT' ? 'Discount rejected' : 'Price revised & approved')
      setReviseTarget(null)
      setRejectTarget(null)
      setNote('')
      qc.invalidateQueries({ queryKey: ['quotation-approvals'] })
      qc.invalidateQueries({ queryKey: ['quotations'] })
    },
    onError: e => toast.error(e),
  })

  const rows = data?.data ?? []
  if (isLoading) return <Loading />
  if (!rows.length) {
    return <EmptyState icon={<ShieldCheck size={20} />} title="No pending discount approvals" description="All salesman quotations across your companies are within discount limits." />
  }

  return (
    <>
      <div style={{ display: 'grid', gap: 12 }}>
        {rows.map(q => (
          <div key={q.id} className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{q.quoteNumber}</span>
                  <Badge color="#D97706">Rev {q.currentRevision}</Badge>
                  <Badge color="#64748B">{q.currency}</Badge>
                </div>
                <div className="text-xs text-secondary" style={{ marginTop: 3 }}>
                  {q.org?.name || 'Company'} · Salesman: {q.createdBy ? `${q.createdBy.firstName} ${q.createdBy.lastName}` : '—'} · Customer: {q.contact?.name || q.contact?.phone || '—'}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 'auto' }}>
                <div style={{ fontWeight: 700, fontSize: 16 }} className="tabular">{formatMoney(q.total, q.currency)}</div>
                <div className="text-xs" style={{ color: '#D97706', fontWeight: 600 }}>Requested Discount: {q.discountPercent}% (-{formatMoney(q.discountAmount, q.currency)})</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--bg-subtle)' }} className="text-xs tabular">
              <span>Subtotal: <strong>{formatMoney(q.subtotal, q.currency)}</strong></span>
              <span>Discount: <strong>{q.discountPercent}% (-{formatMoney(q.discountAmount, q.currency)})</strong></span>
              <span>Grand Total: <strong>{formatMoney(q.total, q.currency)}</strong></span>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <Button variant="primary" size="sm" loading={decide.isPending} onClick={() => decide.mutate({ id: q.id, payload: { action: 'APPROVE' } })}>
                <Check size={14} /> Approve
              </Button>
              <Button size="sm" onClick={() => { setReviseTarget(q); setRevisedDiscount(String(q.discountPercent)); setNote('') }}>
                <Edit size={14} /> Revise Price / Discount
              </Button>
              <Button size="sm" variant="danger" loading={decide.isPending} onClick={() => { setRejectTarget(q); setNote('Discount exceeds policy limit') }}>
                <X size={14} /> Reject
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={!!reviseTarget}
        onClose={() => setReviseTarget(null)}
        title={reviseTarget ? `Revise ${reviseTarget.quoteNumber}` : 'Revise quotation'}
        footer={
          <>
            <Button onClick={() => setReviseTarget(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={decide.isPending}
              onClick={() => reviseTarget && decide.mutate({ id: reviseTarget.id, payload: { action: 'REVISE', revisedDiscountPercent: Number(revisedDiscount), note } })}
            >
              Approve Revised Price &amp; Regenerate PDF
            </Button>
          </>
        }
      >
        {reviseTarget && (
          <>
            <Field label="Approved Discount (%)" hint={`Salesman requested ${reviseTarget.discountPercent}% on ${formatMoney(reviseTarget.subtotal, reviseTarget.currency)}`}>
              <input className="input tabular" type="number" min={0} max={100} step={0.5} value={revisedDiscount} onChange={e => setRevisedDiscount(e.target.value)} />
            </Field>
            <Field label="CEO Note to Salesman">
              <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Approved up to 7% max for cash payment." />
            </Field>
          </>
        )}
      </Modal>

      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget ? `Reject ${rejectTarget.quoteNumber}` : 'Reject discount'}
        footer={
          <>
            <Button onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={decide.isPending}
              onClick={() => rejectTarget && decide.mutate({ id: rejectTarget.id, payload: { action: 'REJECT', note: note.trim() || 'Discount exceeds policy limit' } })}
            >
              Confirm Rejection
            </Button>
          </>
        }
      >
        {rejectTarget && (
          <Field label="Rejection Reason (sent to salesman)" hint={`Requested ${rejectTarget.discountPercent}% discount (${formatMoney(rejectTarget.total, rejectTarget.currency)})`}>
            <textarea className="input" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Discount too high — resubmit at max 8% discount." autoFocus />
          </Field>
        )}
      </Modal>
    </>
  )
}

function QuotationsTab({
  currency,
  orgName,
  defaultVatRate,
  isManager,
  canViewCost,
  canViewMargin,
  onConvertedToInvoice,
  onConvertedToOrder,
}: {
  currency: string
  orgName: string
  defaultVatRate: number
  isManager: boolean
  canViewCost: boolean
  canViewMargin: boolean
  onConvertedToInvoice: () => void
  onConvertedToOrder: () => void
}) {
  const qc = useQueryClient()
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlContactId = searchParams.get('contactId') || ''
  const urlLeadId = searchParams.get('leadId') || ''
  const urlCustomerName = searchParams.get('customerName') || ''

  const { data, isLoading } = useQuery({
    queryKey: ['quotations'],
    queryFn: () => api.get<Paginated<QuotationRecord>>('/quotations', { params: { limit: 50 } }).then(r => r.data),
  })
  const { data: productsRes } = useQuery({
    queryKey: ['quotation-products'],
    queryFn: () => api.get<Paginated<ProductItem>>('/quotations/products', { params: { all: 'true' } }).then(r => r.data),
  })
  const { data: pages = [] } = useQuery({
    queryKey: ['quotation-pages'],
    queryFn: () => api.get<QuotationAttachmentPage[]>('/quotations/pages').then(r => r.data),
  })
  const { data: contactsRes } = useContacts({ limit: 100 })

  const [builder, setBuilder] = useState<
    | { mode: 'new'; prefillContactId?: string; prefillLeadId?: string; prefillName?: string; prefillContact?: Contact }
    | { mode: 'revise'; quote: QuotationRecord }
    | null
  >(() =>
    urlContactId || urlLeadId
      ? { mode: 'new', prefillContactId: urlContactId || undefined, prefillLeadId: urlLeadId || undefined, prefillName: urlCustomerName || undefined }
      : null,
  )
  const [addPartyOpen, setAddPartyOpen] = useState(false)
  const [sendTarget, setSendTarget] = useState<QuotationRecord | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const closeBuilder = () => {
    setBuilder(null)
    if (urlContactId || urlLeadId) {
      router.replace('/quotations', { scroll: false })
    }
  }

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/quotations/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Quotation deleted')
      qc.invalidateQueries({ queryKey: ['quotations'] })
    },
    onError: e => toast.error(e),
  })

  const setQuoteStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'SENT' | 'ACCEPTED' | 'DECLINED' }) =>
      api.post<QuotationRecord>(`/quotations/${id}/status`, { status }).then(r => r.data),
    onSuccess: (_d, vars) => {
      toast.success(
        vars.status === 'ACCEPTED' ? 'Quotation marked Accepted' : vars.status === 'DECLINED' ? 'Quotation marked Declined' : 'Quotation marked Sent',
      )
      qc.invalidateQueries({ queryKey: ['quotations'] })
      qc.invalidateQueries({ queryKey: ['executive-summary'] })
    },
    onError: e => toast.error(e),
  })

  const convertToInvoice = useMutation({
    mutationFn: ({ id, type }: { id: string; type: 'TAX_INVOICE' | 'PROFORMA' }) =>
      api.post<{ invoiceNumber: string }>(`/commercial-invoices/from-quotation/${id}`, { type }).then(r => r.data),
    onSuccess: d => {
      toast.success(`Created ${d.invoiceNumber} — ready in Invoices & AR`)
      qc.invalidateQueries({ queryKey: ['commercial-invoices'] })
      qc.invalidateQueries({ queryKey: ['party-balances'] })
      qc.invalidateQueries({ queryKey: ['quotations'] })
      onConvertedToInvoice()
    },
    onError: e => toast.error(e),
  })

  const convertToOrder = useMutation({
    mutationFn: (id: string) => api.post<{ soNumber: string }>(`/order-to-cash/sales-orders/from-quotation/${id}`, {}).then(r => r.data),
    onSuccess: d => {
      toast.success(`Created Sales Order ${d.soNumber} — ready to reserve stock & dispatch`)
      qc.invalidateQueries({ queryKey: ['sales-orders'] })
      onConvertedToOrder()
    },
    onError: e => toast.error(e),
  })

  const runFollowUps = useMutation({
    mutationFn: () =>
      api.post<{ tasksCreated: number; quotesNudged: number; amcRemindersCreated: number }>('/quotations/run-followups').then(r => r.data),
    onSuccess: d => {
      const total = d.tasksCreated + d.amcRemindersCreated
      toast.success(total > 0 ? `Created ${d.tasksCreated} quote follow-ups & ${d.amcRemindersCreated} AMC renewal tasks` : 'All sent quotations & AMCs are up to date')
      qc.invalidateQueries({ queryKey: ['quotations'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
    },
    onError: e => toast.error(e),
  })

  const handleCopyShareLink = async (q: QuotationRecord) => {
    try {
      const res = await api.post<{ token: string; path: string }>(`/quotations/${q.id}/share-link`).then(r => r.data)
      const fullUrl = `${window.location.origin}${res.path}`
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl)
        toast.success(`Customer E-Sign link copied for ${q.quoteNumber}`)
      } else {
        window.open(fullUrl, '_blank', 'noopener,noreferrer')
      }
      qc.invalidateQueries({ queryKey: ['quotations'] })
    } catch (e) {
      toast.error(e, 'Could not generate share link')
    }
  }

  const rows = data?.data ?? []
  const products = productsRes?.data ?? []
  const contacts = contactsRes?.data ?? []

  const handleDownload = async (q: QuotationRecord, rev?: number, mode: 'brochure' | 'compact' = 'brochure', lang?: 'EN' | 'EN_AR') => {
    setDownloadingId(`${q.id}-${mode}-${lang || 'EN'}`)
    try {
      await openQuotationPdf(q.id, q.quoteNumber, rev, mode, lang)
    } catch (e) {
      toast.error(e, 'Could not download PDF')
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div className="text-sm text-secondary">
          {data?.total ?? 0} quotations · Active company: <strong>{orgName}</strong> ({currency})
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isManager && (
            <Button variant="secondary" loading={runFollowUps.isPending} onClick={() => runFollowUps.mutate()} title="Auto-create follow-up tasks for unanswered / expiring sent quotations and expiring AMCs">
              <BellRing size={14} /> Run Follow-Ups
            </Button>
          )}
          <Button variant="secondary" onClick={() => setAddPartyOpen(true)}>
            <UserPlus size={15} /> Add New Party
          </Button>
          <Button variant="primary" onClick={() => setBuilder({ mode: 'new' })}>
            <Plus size={15} /> Make a Quotation
          </Button>
        </div>
      </div>
      {isLoading ? (
        <Loading />
      ) : !rows.length ? (
        <EmptyState icon={<FileText size={20} />} title="No quotations yet" description="Create a multi-page PDF quotation from your equipment catalog and company attachment pages." />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Quote #</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Attachments</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(q => {
                  const attachedCount = Array.isArray(q.attachmentPageIds) ? q.attachmentPageIds.length : 0
                  return (
                    <tr key={q.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600 }}>{q.quoteNumber}</div>
                        <div className="text-xs text-secondary">Rev {q.currentRevision} · {formatDate(q.createdAt)}</div>
                      </td>
                      <td style={{ maxWidth: 210 }} title={q.contact?.name || q.contact?.phone || '—'}>
                        <div className="truncate" style={{ fontWeight: 500 }}>{q.contact?.name || q.contact?.phone || '—'}</div>
                        {(q.customerCompany || q.contact?.company) && (
                          <div className="text-xs text-secondary truncate">{q.customerCompany || q.contact?.company}</div>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Badge color={STATUS_COLORS[q.status] || '#64748B'}>{q.status.replace('_', ' ')}</Badge>
                        {q.signedAt && (
                          <div className="text-xs" style={{ color: '#047857', fontWeight: 600, marginTop: 3, display: 'flex', alignItems: 'center', gap: 3 }} title={`Signed by ${q.signedByName || 'Customer'}`}>
                            <PenTool size={10} /> E-Signed
                          </div>
                        )}
                        {!q.signedAt && Number(q.publicViewCount || 0) > 0 && (
                          <div className="text-xs text-secondary" style={{ marginTop: 2 }}>Viewed {q.publicViewCount}×</div>
                        )}
                        {q.revisionRequestNote && !q.signedAt && (
                          <div className="text-xs" style={{ color: '#D97706', fontWeight: 600, marginTop: 2 }} title={q.revisionRequestNote}>Revision requested</div>
                        )}
                      </td>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600 }}>{formatMoney(q.total, q.currency)}</div>
                        <div className="text-xs text-secondary">
                          {Number(q.vatAmount || 0) > 0 && <span>incl. {formatMoney(q.vatAmount || 0, q.currency)} VAT</span>}
                          {q.discountPercent > 0 && <span>{Number(q.vatAmount || 0) > 0 ? ' · ' : ''}-{q.discountPercent}% disc.</span>}
                        </div>
                        {canViewMargin && q.profitMargin != null && (
                          <div className="text-xs" style={{ color: '#047857', fontWeight: 600 }} title="Internal margin — never printed on PDF">
                            Margin: {formatMoney(q.profitMargin, q.currency)}{q.marginPercent != null ? ` (${q.marginPercent}%)` : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setBuilder({ mode: 'revise', quote: q })}
                          title={attachedCount > 0 ? 'View or edit attached PDF pages' : 'Add attachment pages to this quotation'}
                        >
                          <Images size={12} /> {attachedCount > 0 ? `${attachedCount} ${attachedCount === 1 ? 'page' : 'pages'} · Edit` : '+ Add Pages'}
                        </Button>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="table-actions" style={{ justifyContent: 'flex-end', gap: 3 }}>
                          <Button size="sm" loading={downloadingId === `${q.id}-brochure-EN`} onClick={() => handleDownload(q, undefined, 'brochure')} title="Download Full Brochure PDF">
                            <Download size={13} /> PDF
                          </Button>
                          <Button size="sm" variant="secondary" loading={downloadingId === `${q.id}-compact-EN`} onClick={() => handleDownload(q, undefined, 'compact')} title="Download 1-Page Commercial Quotation PDF">
                            1-Page
                          </Button>
                          <Button size="sm" variant="secondary" loading={downloadingId === `${q.id}-compact-EN_AR`} onClick={() => handleDownload(q, undefined, 'compact', 'EN_AR')} title="Download Bilingual English + Arabic Quotation PDF">
                            <Languages size={12} /> EN/AR
                          </Button>
                          {q.status !== 'PENDING_APPROVAL' && q.status !== 'REJECTED' && (
                            <>
                              <Button size="sm" onClick={() => setSendTarget(q)} title="Send PDF via WhatsApp or Email">
                                <Send size={13} />
                              </Button>
                              <button
                                type="button"
                                className="icon-btn"
                                title="Copy Shareable Customer E-Sign Link"
                                aria-label="Copy Shareable Customer E-Sign Link"
                                onClick={() => handleCopyShareLink(q)}
                              >
                                <Link2 size={14} />
                              </button>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={convertToOrder.isPending}
                                onClick={() => convertToOrder.mutate(q.id)}
                                title="Create Sales Order (Reserve Stock, Proforma, Gate Pass & Delivery POD)"
                              >
                                <ClipboardList size={12} /> Sales Order
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={convertToInvoice.isPending}
                                onClick={() => convertToInvoice.mutate({ id: q.id, type: 'TAX_INVOICE' })}
                                title="Convert Quotation to UAE Tax Invoice"
                              >
                                <Receipt size={12} /> Invoice
                              </Button>
                            </>
                          )}
                          {(q.status === 'SENT' || q.status === 'APPROVED' || q.status === 'DRAFT') && (
                            <>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ color: '#16A34A' }}
                                title="Mark Customer Accepted"
                                aria-label="Mark Customer Accepted"
                                onClick={() => setQuoteStatus.mutate({ id: q.id, status: 'ACCEPTED' })}
                              >
                                <Check size={14} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ color: '#DC2626' }}
                                title="Mark Customer Declined"
                                aria-label="Mark Customer Declined"
                                onClick={() => setQuoteStatus.mutate({ id: q.id, status: 'DECLINED' })}
                              >
                                <X size={14} />
                              </button>
                            </>
                          )}
                          <button type="button" className="icon-btn" title="New revision" aria-label="New revision" onClick={() => setBuilder({ mode: 'revise', quote: q })}>
                            <RefreshCw size={14} />
                          </button>
                          <button type="button" className="icon-btn" title="Revision history" aria-label="Revision history" onClick={() => setHistoryId(q.id)}>
                            <History size={14} />
                          </button>
                          {isManager && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ color: 'var(--danger)' }}
                              title="Delete"
                              aria-label="Delete quotation"
                              onClick={async () => (await confirmDialog({ title: 'Delete quotation?', confirmLabel: 'Delete', danger: true })) && del.mutate(q.id)}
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

      {addPartyOpen && (
        <AddNewPartyModal
          onCreated={party => {
            setAddPartyOpen(false)
            setBuilder({ mode: 'new', prefillContactId: party.id, prefillContact: party })
          }}
          onClose={() => setAddPartyOpen(false)}
        />
      )}

      {builder && (
        <QuotationBuilderModal
          mode={builder.mode}
          quote={builder.mode === 'revise' ? builder.quote : undefined}
          prefillContactId={builder.mode === 'new' ? builder.prefillContactId : undefined}
          prefillLeadId={builder.mode === 'new' ? builder.prefillLeadId : undefined}
          prefillName={builder.mode === 'new' ? builder.prefillName : undefined}
          prefillContact={builder.mode === 'new' ? builder.prefillContact : undefined}
          defaultCurrency={currency}
          defaultVatRate={defaultVatRate}
          orgName={orgName}
          isManager={isManager}
          canViewCost={canViewCost}
          canViewMargin={canViewMargin}
          products={products}
          contacts={contacts}
          quotations={rows}
          availablePages={pages}
          onClose={closeBuilder}
        />
      )}

      {historyId && <RevisionHistoryModal id={historyId} onClose={() => setHistoryId(null)} />}
      {sendTarget && <SendQuotationModal quote={sendTarget} onClose={() => setSendTarget(null)} />}
    </>
  )
}

function SendQuotationModal({ quote, onClose }: { quote: QuotationRecord; onClose: () => void }) {
  const qc = useQueryClient()
  const [channel, setChannel] = useState<'whatsapp' | 'email' | 'both'>('whatsapp')
  const [email, setEmail] = useState(quote.contact?.email || '')
  const [error, setError] = useState<string | null>(null)

  const send = useMutation({
    mutationFn: () =>
      api.post(`/quotations/${quote.id}/send`, {
        channel,
        ...(channel !== 'whatsapp' ? { email: email.trim() } : {}),
      }).then(r => r.data),
    onSuccess: () => {
      toast.success(
        channel === 'both'
          ? 'Quotation PDF sent via WhatsApp & Email'
          : channel === 'email'
            ? 'Quotation PDF sent via Email'
            : 'Quotation PDF sent via WhatsApp',
      )
      qc.invalidateQueries({ queryKey: ['quotations'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const needsEmail = channel === 'email' || channel === 'both'

  return (
    <Modal
      open
      onClose={onClose}
      title={`Send ${quote.quoteNumber}`}
      description={`Choose how to deliver Rev ${quote.currentRevision} (${formatMoney(quote.total, quote.currency)}) to ${quote.contact?.name || quote.contact?.phone || 'customer'}.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={send.isPending} disabled={needsEmail && !email.includes('@')} onClick={() => send.mutate()}>
            <Send size={14} /> Send Quotation
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
        <label className="radio-card" data-checked={channel === 'whatsapp'}>
          <input type="radio" name="quote-channel" checked={channel === 'whatsapp'} onChange={() => setChannel('whatsapp')} />
          <span>
            <span className="radio-card-title">Send via WhatsApp</span>
            <span className="radio-card-desc" style={{ display: 'block' }}>Sends the PDF directly to the customer&apos;s WhatsApp chat.</span>
          </span>
        </label>
        <label className="radio-card" data-checked={channel === 'email'}>
          <input type="radio" name="quote-channel" checked={channel === 'email'} onChange={() => setChannel('email')} />
          <span>
            <span className="radio-card-title">Send via Email</span>
            <span className="radio-card-desc" style={{ display: 'block' }}>Sends from your company mailbox with the PDF attached.</span>
          </span>
        </label>
        <label className="radio-card" data-checked={channel === 'both'}>
          <input type="radio" name="quote-channel" checked={channel === 'both'} onChange={() => setChannel('both')} />
          <span>
            <span className="radio-card-title">Send via Both (WhatsApp + Email)</span>
            <span className="radio-card-desc" style={{ display: 'block' }}>Delivers simultaneously on WhatsApp and Email.</span>
          </span>
        </label>
      </div>
      {needsEmail && (
        <Field label="Recipient Email">
          <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="customer@company.com" />
        </Field>
      )}
    </Modal>
  )
}

function AttachmentPagePickerModal({
  orgName,
  pages,
  initialSelectedIds,
  onConfirm,
  onClose,
}: {
  orgName: string
  pages: QuotationAttachmentPage[]
  initialSelectedIds: string[]
  onConfirm: (orderedIds: string[]) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds)
  const [uploading, setUploading] = useState(false)

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    const newlyUploadedIds: string[] = []
    try {
      for (const rawFile of Array.from(files)) {
        const file = await normalizeImageForPdf(rawFile)
        const fd = new FormData()
        fd.append('file', file)
        fd.append('title', rawFile.name.replace(/\.[^.]+$/, ''))
        const res = await api.post<QuotationAttachmentPage>('/quotations/pages', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        newlyUploadedIds.push(res.data.id)
      }
      await qc.invalidateQueries({ queryKey: ['quotation-pages'] })
      if (newlyUploadedIds.length) {
        setSelectedIds(prev => [...prev, ...newlyUploadedIds])
        toast.success(`Uploaded ${newlyUploadedIds.length} page ${newlyUploadedIds.length === 1 ? 'picture' : 'pictures'}`)
      }
    } catch (e) {
      toast.error(e, 'Upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Select Attachment Pages — ${orgName}`}
      description="Click page pictures in the exact order you want them added to the PDF (1, 2, 3, 4…), then click Add Selected Pages."
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              style={{ display: 'none' }}
              onChange={e => handleUploadFiles(e.target.files)}
            />
            <Button size="sm" loading={uploading} onClick={() => fileInputRef.current?.click()}>
              <Upload size={13} /> Upload Pages
            </Button>
            {selectedIds.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
                Clear ({selectedIds.length})
              </Button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={() => onConfirm(selectedIds)}>
              Add Selected Pages ({selectedIds.length})
            </Button>
          </div>
        </div>
      }
    >
      {!pages.length ? (
        <EmptyState
          icon={<Images size={22} />}
          title="No attachment page pictures yet"
          description={`Upload PDF page pictures for ${orgName}. Once uploaded, click them in order (1, 2, 3…) to attach them to any quotation.`}
          action={
            <Button variant="primary" loading={uploading} onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> Upload Page Pictures
            </Button>
          }
        />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))',
            gap: 10,
            maxHeight: 420,
            overflowY: 'auto',
            padding: 2,
          }}
        >
          {pages.map(p => {
            const orderIdx = selectedIds.indexOf(p.id)
            const isSelected = orderIdx !== -1
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleSelect(p.id)}
                aria-pressed={isSelected}
                data-page-id={p.id}
                data-selected-order={isSelected ? orderIdx + 1 : ''}
                style={{
                  position: 'relative',
                  padding: 0,
                  textAlign: 'left',
                  borderRadius: 10,
                  overflow: 'hidden',
                  cursor: 'pointer',
                  background: 'var(--card)',
                  border: isSelected ? '2.5px solid var(--primary)' : '1px solid var(--border)',
                  boxShadow: isSelected ? '0 0 0 3px var(--ring)' : 'none',
                  transition: 'border-color 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease',
                }}
              >
                <AttachmentPageThumb pageId={p.id} title={p.title} height={155} />
                <span
                  aria-label={isSelected ? `Selected page number ${orderIdx + 1}` : 'Not selected'}
                  style={{
                    position: 'absolute',
                    top: 8,
                    right: 8,
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 13,
                    background: isSelected ? '#1877F2' : 'rgba(15, 23, 42, 0.45)',
                    color: '#FFFFFF',
                    border: '2px solid #FFFFFF',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.28)',
                  }}
                >
                  {isSelected ? orderIdx + 1 : ''}
                </span>
                <div
                  className="text-xs truncate"
                  title={p.title}
                  style={{
                    padding: '6px 8px',
                    fontWeight: isSelected ? 600 : 500,
                    background: isSelected ? 'var(--bg-subtle)' : 'var(--card)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {p.title}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

function AddNewPartyModal({
  initialQuery = '',
  submitLabel = 'Save & Make a Quotation',
  onCreated,
  onClose,
}: {
  initialQuery?: string
  submitLabel?: string
  onCreated: (party: Contact) => void
  onClose: () => void
}) {
  const createContact = useCreateContact()
  const trimmedInit = initialQuery.trim()
  const initIsPhone = /^[\d+\s()-]{5,}$/.test(trimmedInit)
  const [name, setName] = useState('')
  const [company, setCompany] = useState(initIsPhone ? '' : trimmedInit)
  const [phone, setPhone] = useState(initIsPhone ? trimmedInit : '')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleSave = () => {
    setError(null)
    if (!name.trim()) return setError('Customer name is required')
    if (!company.trim()) return setError('Company name is required')
    if (!phone.trim()) return setError('Phone number is required (include country code, e.g. +971501234567)')
    createContact.mutate(
      {
        name: name.trim(),
        company: company.trim(),
        phone: phone.trim(),
        email: email.trim() || null,
      },
      {
        onSuccess: party => {
          toast.success(`Party "${party.company || party.name}" created`)
          onCreated(party)
        },
        onError: e => setError(getErrorMessage(e)),
      },
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Add New Party"
      description="Enter the customer's details and company name to save the party and attach it to your quotation."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={createContact.isPending} onClick={handleSave}>
            <FileText size={14} /> {submitLabel}
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Customer Name *">
          <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Tariq Al-Mansoor" autoFocus />
        </Field>
        <Field label="Company Name *">
          <input className="input" value={company} onChange={e => setCompany(e.target.value)} placeholder="e.g. 360 Wellness LLC" />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Phone Number *" hint="Include country code (+92 / +971 / +968)">
          <input className="input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+971526119533" />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="buyer@company.com" />
        </Field>
      </div>
    </Modal>
  )
}

type PartyQuoteStat = { count: number; total: number; currency: string }

function partyPrimaryLabel(c: Contact) {
  return c.company?.trim() || c.name?.trim() || c.phone || 'Unnamed Party'
}

function PartyCombobox({
  contacts,
  selectedContact,
  selectedId,
  quoteStatsByContact,
  onSelect,
  onRequestAddParty,
}: {
  contacts: Contact[]
  selectedContact: Contact | null
  selectedId: string
  quoteStatsByContact: Map<string, PartyQuoteStat>
  onSelect: (contact: Contact | null) => void
  onRequestAddParty: (initialQuery: string) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  // Debounce server-side contact search for large directories (>100 contacts)
  useEffect(() => {
    const trimmed = query.trim()
    if (!open || trimmed.length < 2) {
      const id = setTimeout(() => setDebouncedQuery(''), 0)
      return () => clearTimeout(id)
    }
    const id = setTimeout(() => setDebouncedQuery(trimmed), 220)
    return () => clearTimeout(id)
  }, [query, open])

  const { data: remoteRes, isFetching: remoteFetching } = useContacts(
    { search: debouncedQuery, limit: 30 },
    open && debouncedQuery.length >= 2,
  )

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [open])

  const { data: partyBalances = {} } = useQuery({
    queryKey: ['party-balances'],
    queryFn: () =>
      api.get<Record<string, { totalInvoiced: number; totalPaid: number; balanceDue: number; invoiceCount: number; currency: string }>>('/commercial-invoices/party-balances').then(r => r.data),
    staleTime: 30_000,
  })

  const filteredContacts = useMemo(() => {
    const byId = new Map<string, Contact>()
    for (const c of contacts) byId.set(c.id, c)
    if (selectedContact) byId.set(selectedContact.id, selectedContact)
    for (const c of remoteRes?.data ?? []) byId.set(c.id, c)

    const all = Array.from(byId.values())
    const q = query.trim().toLowerCase()
    const digits = q.replace(/\D/g, '')

    const matched = q
      ? all.filter(c => {
          const company = (c.company || '').toLowerCase()
          const name = (c.name || '').toLowerCase()
          const email = (c.email || '').toLowerCase()
          const phone = (c.phone || '').toLowerCase()
          const phoneDigits = phone.replace(/\D/g, '')
          return (
            company.includes(q) ||
            name.includes(q) ||
            email.includes(q) ||
            phone.includes(q) ||
            (digits.length >= 3 && phoneDigits.includes(digits))
          )
        })
      : all

    // Sort: selected first when idle, otherwise prioritize prefix matches on company/name
    return matched.sort((a, b) => {
      if (!q) {
        if (a.id === selectedId) return -1
        if (b.id === selectedId) return 1
        return partyPrimaryLabel(a).localeCompare(partyPrimaryLabel(b))
      }
      const aStarts = partyPrimaryLabel(a).toLowerCase().startsWith(q) ? 0 : 1
      const bStarts = partyPrimaryLabel(b).toLowerCase().startsWith(q) ? 0 : 1
      if (aStarts !== bStarts) return aStarts - bStarts
      return partyPrimaryLabel(a).localeCompare(partyPrimaryLabel(b))
    })
  }, [contacts, selectedContact, remoteRes, query, selectedId])

  const clampedIndex = filteredContacts.length > 0 ? Math.min(activeIndex, filteredContacts.length - 1) : -1

  // Scroll highlighted option into view
  useEffect(() => {
    if (!open || clampedIndex < 0 || !listRef.current) return
    const opt = listRef.current.querySelector<HTMLElement>(`[data-party-index="${clampedIndex}"]`)
    opt?.scrollIntoView({ block: 'nearest' })
  }, [open, clampedIndex])

  const commitSelection = (c: Contact) => {
    onSelect(c)
    setOpen(false)
    setQuery('')
  }

  const triggerAddParty = () => {
    const q = query.trim()
    setOpen(false)
    setQuery('')
    onRequestAddParty(q)
  }

  const displayValue = open ? query : selectedContact ? partyPrimaryLabel(selectedContact) : ''

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <Search
          size={14}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 10,
            color: open ? 'var(--primary)' : 'var(--icon-color)',
            pointerEvents: 'none',
          }}
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="party-combobox-listbox"
          aria-label="Search or select party"
          className="input"
          value={displayValue}
          placeholder={selectedContact ? partyPrimaryLabel(selectedContact) : 'Search party by company, name, or phone…'}
          style={{
            paddingLeft: 32,
            paddingRight: selectedId || query ? 54 : 32,
            borderColor: open ? 'var(--primary)' : undefined,
            boxShadow: open ? '0 0 0 3px var(--ring)' : undefined,
          }}
          onFocus={() => {
            setOpen(true)
            setActiveIndex(0)
          }}
          onClick={() => {
            if (!open) {
              setOpen(true)
              setActiveIndex(0)
            }
          }}
          onChange={e => {
            setQuery(e.target.value)
            setActiveIndex(0)
            if (!open) setOpen(true)
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (!open) {
                setOpen(true)
                setActiveIndex(0)
              } else if (filteredContacts.length > 0) {
                setActiveIndex(i => (i + 1) % filteredContacts.length)
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (open && filteredContacts.length > 0) {
                setActiveIndex(i => (i - 1 + filteredContacts.length) % filteredContacts.length)
              }
            } else if (e.key === 'Enter' && open) {
              e.preventDefault()
              if (clampedIndex >= 0 && filteredContacts[clampedIndex]) {
                commitSelection(filteredContacts[clampedIndex])
              } else {
                triggerAddParty()
              }
            } else if (e.key === 'Escape' && open) {
              e.preventDefault()
              e.stopPropagation()
              setOpen(false)
              setQuery('')
              inputRef.current?.blur()
            }
          }}
        />
        <div
          style={{
            position: 'absolute',
            right: 6,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
          }}
        >
          {(selectedId || query) && (
            <button
              type="button"
              aria-label="Clear party"
              title="Clear party"
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setQuery('')
                onSelect(null)
                inputRef.current?.focus()
                setOpen(true)
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: 4,
                display: 'flex',
                alignItems: 'center',
                color: 'var(--icon-color)',
                cursor: 'pointer',
                borderRadius: 4,
              }}
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            aria-label={open ? 'Close party list' : 'Open party list'}
            tabIndex={-1}
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              if (open) {
                setOpen(false)
                setQuery('')
              } else {
                setOpen(true)
                setActiveIndex(0)
                inputRef.current?.focus()
              }
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 4,
              display: 'flex',
              alignItems: 'center',
              color: 'var(--icon-color)',
              cursor: 'pointer',
              borderRadius: 4,
            }}
          >
            <ChevronDown size={15} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s ease' }} />
          </button>
        </div>
      </div>

      {open && (
        <div
          id="party-combobox-listbox"
          role="listbox"
          aria-label="Party list"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            minWidth: 'min(360px, calc(100vw - 48px))',
            maxWidth: 'calc(100vw - 48px)',
            width: '100%',
            zIndex: 60,
            background: 'var(--card)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-lg)',
            overflow: 'hidden',
          }}
        >
          {/* Sticky top bar: + Add Party on left, Total Quoted column header on right */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 12px',
              borderBottom: '1px solid var(--border)',
              background: 'var(--muted)',
            }}
          >
            <button
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={triggerAddParty}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'none',
                border: 'none',
                padding: '2px 4px',
                borderRadius: 6,
                color: 'var(--primary-text)',
                fontWeight: 600,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <PlusCircle size={15} />
              <span>Add Party</span>
            </button>
            <span className="text-xs" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              Party Balance
            </span>
          </div>

          {/* Scrollable options list */}
          <div ref={listRef} style={{ maxHeight: 248, overflowY: 'auto' }}>
            {filteredContacts.length === 0 ? (
              <div style={{ padding: '16px 12px', textAlign: 'center' }}>
                <div className="text-xs text-secondary" style={{ marginBottom: 8 }}>
                  {remoteFetching
                    ? 'Searching parties…'
                    : query.trim()
                      ? `No party matching "${query.trim()}"`
                      : 'No saved parties yet'}
                </div>
                {!remoteFetching && (
                  <Button size="sm" variant="secondary" type="button" onMouseDown={e => e.preventDefault()} onClick={triggerAddParty}>
                    <UserPlus size={13} />
                    {query.trim() ? `Add "${query.trim()}" as New Party` : 'Add New Party'}
                  </Button>
                )}
              </div>
            ) : (
              filteredContacts.map((c, idx) => {
                const isSelected = c.id === selectedId
                const isHighlighted = idx === clampedIndex
                const stat = quoteStatsByContact.get(c.id)
                const primary = partyPrimaryLabel(c)
                const hasCompanyAndName = Boolean(c.company?.trim() && c.name?.trim() && c.company.trim() !== c.name.trim())
                const secondaryParts = [c.phone, hasCompanyAndName ? c.name : null].filter(Boolean)
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-party-index={idx}
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => commitSelection(c)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '9px 12px',
                      border: 'none',
                      borderBottom: '1px solid var(--border)',
                      background: isSelected
                        ? 'var(--primary-soft)'
                        : isHighlighted
                          ? 'var(--muted)'
                          : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        className="truncate"
                        style={{
                          fontWeight: 600,
                          fontSize: 13.5,
                          color: 'var(--text-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span className="truncate">{primary}</span>
                        {isSelected && <Check size={13} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                      </div>
                      {secondaryParts.length > 0 && (
                        <div className="text-xs truncate" style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                          {secondaryParts.join(' · ')}
                        </div>
                      )}
                    </div>
                    <div style={{ flexShrink: 0, textAlign: 'right' }} className="tabular">
                      {(() => {
                        const bal = partyBalances[c.id]
                        if (bal) {
                          return (
                            <>
                              <div style={{ fontSize: 13, fontWeight: 700, color: bal.balanceDue > 0 ? '#DC2626' : '#16A34A' }}>
                                {formatMoney(bal.balanceDue, bal.currency)}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                {bal.balanceDue > 0 ? 'AR Balance' : 'Settled'} · {bal.invoiceCount} inv
                              </div>
                            </>
                          )
                        }
                        return (
                          <>
                            <div style={{ fontSize: 13, fontWeight: stat ? 600 : 500, color: stat ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>
                              {stat ? formatMoney(stat.total, stat.currency) : '0'}
                            </div>
                            {stat && (
                              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                {stat.count} {stat.count === 1 ? 'quote' : 'quotes'}
                              </div>
                            )}
                          </>
                        )
                      })()}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function QuotationBuilderModal({
  mode,
  quote,
  prefillContactId,
  prefillLeadId,
  prefillName,
  prefillContact,
  defaultCurrency,
  defaultVatRate,
  orgName,
  isManager,
  canViewCost,
  canViewMargin,
  products,
  contacts,
  quotations,
  availablePages,
  onClose,
}: {
  mode: 'new' | 'revise'
  quote?: QuotationRecord
  prefillContactId?: string
  prefillLeadId?: string
  prefillName?: string
  prefillContact?: Contact
  defaultCurrency: string
  defaultVatRate: number
  orgName: string
  isManager: boolean
  canViewCost: boolean
  canViewMargin: boolean
  products: ProductItem[]
  contacts: Contact[]
  quotations: QuotationRecord[]
  availablePages: QuotationAttachmentPage[]
  onClose: () => void
}) {
  const qc = useQueryClient()
  const initialContactId = quote?.contactId || prefillContactId || ''
  const matchedInitial = prefillContact || contacts.find(c => c.id === initialContactId) || null

  const [contactId, setContactId] = useState(initialContactId)
  const [selectedContactObj, setSelectedContactObj] = useState<Contact | null>(matchedInitial)
  const [customerName, setCustomerName] = useState(quote?.contact?.name || matchedInitial?.name || prefillName || '')
  const [customerCompany, setCustomerCompany] = useState(quote?.customerCompany || quote?.contact?.company || matchedInitial?.company || '')
  const [customerPhone, setCustomerPhone] = useState(quote?.contact?.phone || matchedInitial?.phone || '')
  const [customerEmail, setCustomerEmail] = useState(quote?.contact?.email || matchedInitial?.email || '')
  const [customerTrn, setCustomerTrn] = useState(quote?.customerTrn || quote?.contact?.trn || matchedInitial?.trn || '')
  const [customerAddress, setCustomerAddress] = useState(quote?.customerAddress || quote?.contact?.address || matchedInitial?.address || '')
  const [paymentTerms, setPaymentTerms] = useState(quote?.paymentTerms || matchedInitial?.paymentTerms || '50% advance, 50% on delivery')
  const [inlineAddParty, setInlineAddParty] = useState<string | null>(null)
  const [inlineAddProductIdx, setInlineAddProductIdx] = useState<number | null>(null)
  const [quoteCurrency, setQuoteCurrency] = useState(quote?.currency || defaultCurrency)
  const [exchangeRateToAed, setExchangeRateToAed] = useState(() =>
    String((quote as (QuotationRecord & { exchangeRateToAed?: number }) | undefined)?.exchangeRateToAed || DEFAULT_FX_TO_AED[(quote?.currency || defaultCurrency).toUpperCase()] || 1),
  )
  const [discountPercent, setDiscountPercent] = useState(String(quote?.discountPercent ?? 0))
  const [validUntil, setValidUntil] = useState(quote?.validUntil ? quote.validUntil.slice(0, 10) : '')
  const [notes, setNotes] = useState(quote?.notes || '')
  const [attachmentPageIds, setAttachmentPageIds] = useState<string[]>(quote?.attachmentPageIds || [])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [productQuery, setProductQuery] = useState('')
  const [items, setItems] = useState<Array<{ productId: string; name: string; quantity: number; unitPrice: number; vatRate: number }>>(() =>
    quote?.items?.length
      ? quote.items.map(i => ({
          productId: i.productId || '',
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          vatRate: i.vatRate ?? defaultVatRate,
        }))
      : [{ productId: '', name: '', quantity: 1, unitPrice: 0, vatRate: defaultVatRate }],
  )
  const [error, setError] = useState<string | null>(null)

  const quoteStatsByContact = useMemo(() => {
    const map = new Map<string, PartyQuoteStat>()
    for (const q of quotations) {
      if (!q.contactId) continue
      const prev = map.get(q.contactId)
      if (prev) {
        prev.count += 1
        prev.total += Number(q.total || 0)
      } else {
        map.set(q.contactId, { count: 1, total: Number(q.total || 0), currency: q.currency || defaultCurrency })
      }
    }
    return map
  }, [quotations, defaultCurrency])

  const resolvedSelectedContact = useMemo(
    () => (contactId ? contacts.find(c => c.id === contactId) || (selectedContactObj?.id === contactId ? selectedContactObj : null) : null),
    [contactId, contacts, selectedContactObj],
  )

  // When contacts finish loading for a URL-prefilled contactId, sync their details once
  const hydratedContactRef = useRef(!!matchedInitial)
  useEffect(() => {
    if (hydratedContactRef.current || !contactId) return
    const found = contacts.find(c => c.id === contactId)
    if (!found) return
    hydratedContactRef.current = true
    queueMicrotask(() => {
      setSelectedContactObj(found)
      setCustomerName(prev => prev || found.name || '')
      setCustomerCompany(prev => prev || found.company || '')
      setCustomerPhone(prev => prev || found.phone || '')
      setCustomerEmail(prev => prev || found.email || '')
    })
  }, [contactId, contacts])

  const selectParty = (party: Contact | null) => {
    setContactId(party?.id || '')
    setSelectedContactObj(party)
    if (party) {
      setCustomerName(party.name || '')
      setCustomerCompany(party.company || '')
      setCustomerPhone(party.phone || '')
      setCustomerEmail(party.email || '')
      setCustomerTrn(party.trn || '')
      setCustomerAddress(party.address || '')
      if (party.paymentTerms) setPaymentTerms(party.paymentTerms)
    } else {
      setCustomerName('')
      setCustomerCompany('')
      setCustomerPhone('')
      setCustomerEmail('')
      setCustomerTrn('')
      setCustomerAddress('')
    }
  }

  const pageById = new Map(availablePages.map(p => [p.id, p]))
  const productById = useMemo(() => new Map(products.map(p => [p.id, p])), [products])

  const save = useMutation({
    mutationFn: () => {
      if (!customerCompany.trim()) {
        throw new Error('Please enter the customer company name before generating the quotation')
      }
      const payload = {
        contactId: contactId || null,
        leadId: quote?.leadId || prefillLeadId || undefined,
        customerName: customerName.trim() || undefined,
        customerCompany: customerCompany.trim(),
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        customerTrn: customerTrn.trim() || undefined,
        customerAddress: customerAddress.trim() || undefined,
        paymentTerms: paymentTerms.trim() || undefined,
        currency: quoteCurrency,
        exchangeRateToAed: quoteCurrency === 'AED' ? 1 : Number(exchangeRateToAed || DEFAULT_FX_TO_AED[quoteCurrency] || 1),
        discountPercent: Number(discountPercent || 0),
        validUntil: validUntil ? new Date(`${validUntil}T23:59:59Z`).toISOString() : undefined,
        notes: notes || null,
        attachmentPageIds,
        items: items.map(i => ({
          productId: i.productId || undefined,
          name: i.name,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          vatRate: Number(i.vatRate || 0),
        })),
      }
      return mode === 'new'
        ? api.post<QuotationRecord>('/quotations', payload).then(r => r.data)
        : api.post<QuotationRecord>(`/quotations/${quote!.id}/revisions`, payload).then(r => r.data)
    },
    onSuccess: async q => {
      toast.success(mode === 'new' ? `Quotation ${q.quoteNumber} generated` : `Saved Rev ${q.currentRevision}`)
      qc.invalidateQueries({ queryKey: ['quotations'] })
      qc.invalidateQueries({ queryKey: ['contacts'] })
      qc.invalidateQueries({ queryKey: ['executive-summary'] })
      onClose()
      try {
        await openQuotationPdf(q.id, q.quoteNumber, q.currentRevision)
      } catch {
        // user can also download from the table
      }
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const subtotal = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unitPrice || 0), 0)
  const discPct = Number(discountPercent || 0)
  const disc = (subtotal * discPct) / 100
  const totalExclVat = Math.max(0, subtotal - disc)
  const rawVat = items.reduce((s, i) => s + (Number(i.quantity || 0) * Number(i.unitPrice || 0) * Number(i.vatRate || 0)) / 100, 0)
  const vatAmount = subtotal > 0 ? rawVat * (1 - discPct / 100) : 0
  const total = totalExclVat + vatAmount
  const estimatedCost = items.reduce((s, i) => {
    const p = i.productId ? productById.get(i.productId) : undefined
    return p?.purchaseCost != null ? s + Number(i.quantity || 0) * Number(p.purchaseCost) : s
  }, 0)
  const hasAnyCost = items.some(i => i.productId && productById.get(i.productId)?.purchaseCost != null)
  const estimatedProfit = totalExclVat - estimatedCost
  const estimatedMarginPct = totalExclVat > 0 ? (estimatedProfit / totalExclVat) * 100 : 0

  const pickProduct = (idx: number, productId: string) => {
    const p = products.find(x => x.id === productId)
    setItems(prev => prev.map((row, i) => (i === idx ? { ...row, productId, name: p ? p.name : row.name, unitPrice: p ? p.sellingPrice : row.unitPrice } : row)))
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={mode === 'new' ? `Make a Quotation — ${orgName}` : `New revision for ${quote?.quoteNumber}`}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
              {mode === 'new' ? 'Generate PDF' : 'Create Revision & Generate PDF'}
            </Button>
          </>
        }
      >
        <ErrorText>{error}</ErrorText>
        <div
          className="form-row"
          style={mode === 'new' ? { gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' } : undefined}
        >
          {mode === 'new' && (
            <div style={{ gridColumn: 'span 1' }}>
              <Field label="Party *">
                <PartyCombobox
                  contacts={contacts}
                  selectedContact={resolvedSelectedContact}
                  selectedId={contactId}
                  quoteStatsByContact={quoteStatsByContact}
                  onSelect={selectParty}
                  onRequestAddParty={q => setInlineAddParty(q)}
                />
              </Field>
            </div>
          )}
          <Field label="Currency">
            <Select
              className="input"
              value={quoteCurrency}
              aria-label="Quotation currency"
              onChange={e => {
                const next = e.target.value
                setQuoteCurrency(next)
                setExchangeRateToAed(String(DEFAULT_FX_TO_AED[next] ?? 1))
              }}
            >
              {CURRENCY_OPTIONS.map(c => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </Select>
          </Field>
          {quoteCurrency !== 'AED' && (
            <Field label={`FX Rate (1 ${quoteCurrency} = AED)`}>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                className="input"
                value={exchangeRateToAed}
                onChange={e => setExchangeRateToAed(e.target.value)}
              />
            </Field>
          )}
        </div>

        <div
          style={{
            marginBottom: 12,
            padding: 10,
            borderRadius: 10,
            border: !customerCompany.trim() ? '1.5px solid #D97706' : '1px solid var(--border)',
            background: 'var(--bg-subtle)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="text-xs" style={{ fontWeight: 600 }}>Customer Details (Printed on Quotation PDF)</span>
            {!customerCompany.trim() && (
              <span className="text-xs" style={{ color: '#B45309', fontWeight: 600 }}>Company Name required</span>
            )}
          </div>
          <div className="form-row" style={{ gap: 8 }}>
            <Field label="Customer Name">
              <input className="input input-sm" value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Customer full name" />
            </Field>
            <Field label="Company Name *">
              <input
                className="input input-sm"
                value={customerCompany}
                onChange={e => setCustomerCompany(e.target.value)}
                placeholder="Ask customer & enter company name…"
                aria-label="Customer company name"
              />
            </Field>
          </div>
          <div className="form-row" style={{ gap: 8, marginTop: 4 }}>
            <Field label="Phone Number">
              <input className="input input-sm" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="+971 / +92 / +968…" />
            </Field>
            <Field label="Email">
              <input className="input input-sm" type="email" value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} placeholder="customer@company.com" />
            </Field>
          </div>
          <div className="form-row" style={{ gap: 8, marginTop: 4 }}>
            <Field label="Customer TRN">
              <input className="input input-sm" value={customerTrn} onChange={e => setCustomerTrn(e.target.value)} placeholder="Tax Registration Number (optional)" />
            </Field>
            <Field label="Customer Address">
              <input className="input input-sm" value={customerAddress} onChange={e => setCustomerAddress(e.target.value)} placeholder="City / Industrial area (optional)" />
            </Field>
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
            <span className="text-xs" style={{ fontWeight: 600 }}>Products from Price List ({products.length})</span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {products.length > 8 && (
                <input
                  className="input input-sm"
                  style={{ width: 160 }}
                  value={productQuery}
                  onChange={e => setProductQuery(e.target.value)}
                  placeholder="Filter products…"
                  aria-label="Filter products"
                />
              )}
              {isManager && (
                <Button size="sm" variant="secondary" type="button" onClick={() => setInlineAddProductIdx(items.length)}>
                  <Package size={12} /> + New Product
                </Button>
              )}
              <Button size="sm" type="button" onClick={() => setItems(prev => [...prev, { productId: '', name: '', quantity: 1, unitPrice: 0, vatRate: defaultVatRate }])}>
                <Plus size={12} /> Add item
              </Button>
            </div>
          </div>
          {items.map((row, idx) => {
            const q = productQuery.trim().toLowerCase()
            const filteredProducts = q
              ? products.filter(
                  p =>
                    p.id === row.productId ||
                    p.name.toLowerCase().includes(q) ||
                    p.sku.toLowerCase().includes(q) ||
                    (p.brand || '').toLowerCase().includes(q) ||
                    (p.category || '').toLowerCase().includes(q),
                )
              : products
            const selectedProd = row.productId ? productById.get(row.productId) : undefined
            const lineBase = Number(row.quantity || 0) * Number(row.unitPrice || 0)
            const lineVat = (lineBase * Number(row.vatRate || 0)) / 100
            return (
              <div key={idx} style={{ padding: 8, borderRadius: 8, border: '1px solid var(--border)', marginBottom: 8, display: 'grid', gap: 6, minWidth: 0 }}>
                <div className="form-row" style={{ gap: 6 }}>
                  <Select className="input" aria-label="Select product" value={row.productId} onChange={e => pickProduct(idx, e.target.value)}>
                    <option value="">Select product…</option>
                    {filteredProducts.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} ({formatMoney(p.sellingPrice, p.currency)}){typeof p.stockQuantity === 'number' && p.stockQuantity > 0 ? ` · Stock: ${p.stockQuantity}` : ''}
                      </option>
                    ))}
                  </Select>
                  <input className="input" style={{ minWidth: 0 }} placeholder="Product / Item name" aria-label="Product or item name" value={row.name} onChange={e => setItems(prev => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '72px minmax(0, 1fr) 130px 32px', gap: 6, alignItems: 'center' }}>
                  <input className="input tabular" type="number" min={1} placeholder="Qty" aria-label="Quantity" value={row.quantity} onChange={e => setItems(prev => prev.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) } : x)))} />
                  <input className="input tabular" type="number" min={0} step="0.01" placeholder={`Price (${quoteCurrency})`} aria-label="Unit price" value={row.unitPrice} onChange={e => setItems(prev => prev.map((x, i) => (i === idx ? { ...x, unitPrice: Number(e.target.value) } : x)))} />
                  <Select
                    className="input"
                    value={String(row.vatRate)}
                    aria-label="Line VAT rate"
                    onChange={e => setItems(prev => prev.map((x, i) => (i === idx ? { ...x, vatRate: Number(e.target.value) } : x)))}
                  >
                    <option value={String(defaultVatRate || 5)}>{defaultVatRate || 5}% VAT</option>
                    <option value="0">No VAT (0%)</option>
                  </Select>
                  <button type="button" className="icon-btn" aria-label="Remove item" disabled={items.length === 1} onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}>
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="text-xs text-secondary tabular" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span>
                    {selectedProd && typeof selectedProd.stockQuantity === 'number' ? `Stock: ${selectedProd.stockQuantity}` : ''}
                    {canViewCost && selectedProd?.purchaseCost != null ? `${selectedProd && typeof selectedProd.stockQuantity === 'number' ? ' · ' : ''}P.Price: ${formatMoney(selectedProd.purchaseCost, quoteCurrency)}` : ''}
                  </span>
                  <span>
                    Line Net: <strong>{formatMoney(lineBase + lineVat, quoteCurrency)}</strong>
                    {lineVat > 0 ? ` (incl. ${formatMoney(lineVat, quoteCurrency)} VAT)` : ''}
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        <div className="form-row">
          <Field label="Discount (%)">
            <input className="input tabular" type="number" min={0} max={100} step="0.5" value={discountPercent} onChange={e => setDiscountPercent(e.target.value)} />
          </Field>
          <Field label="Valid Until">
            <input className="input" type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)} />
          </Field>
        </div>

        <Field label="Payment Terms">
          <input className="input" value={paymentTerms} onChange={e => setPaymentTerms(e.target.value)} placeholder="e.g. 50% advance, 50% on delivery" />
        </Field>

        <div style={{ marginBottom: 12, padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div>
              <div className="text-xs" style={{ fontWeight: 600 }}>Attachment Pages ({attachmentPageIds.length} selected)</div>
              <div className="text-xs text-secondary">Click pages in order (1, 2, 3, 4…) to include them inside the generated PDF.</div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setPickerOpen(true)}>
              <Images size={13} /> {attachmentPageIds.length ? `Edit Pages (${attachmentPageIds.length})` : 'Select Attachment Pages'}
            </Button>
          </div>
          {attachmentPageIds.length > 0 && (
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', marginTop: 10, paddingBottom: 2 }}>
              {attachmentPageIds.map((pid, idx) => {
                const p = pageById.get(pid)
                return (
                  <div
                    key={pid}
                    style={{
                      position: 'relative',
                      width: 74,
                      flexShrink: 0,
                      borderRadius: 8,
                      overflow: 'hidden',
                      border: '1.5px solid var(--primary)',
                      background: 'var(--card)',
                    }}
                  >
                    <AttachmentPageThumb pageId={pid} title={p?.title || `Page ${idx + 1}`} height={88} />
                    <span
                      style={{
                        position: 'absolute',
                        top: 4,
                        left: 4,
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        background: '#1877F2',
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1.5px solid #fff',
                      }}
                    >
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove page ${idx + 1}`}
                      onClick={() => setAttachmentPageIds(prev => prev.filter(x => x !== pid))}
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: 'rgba(15,23,42,0.75)',
                        color: '#fff',
                        border: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <Field label="Notes">
          <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Delivery schedule or special remarks…" />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10, alignItems: 'start' }}>
          {canViewMargin && hasAnyCost ? (
            <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--muted)' }} className="text-xs tabular">
              <div style={{ fontWeight: 700, color: 'var(--primary-text)', marginBottom: 4 }}>Internal Margin (Never Printed on PDF)</div>
              {canViewCost && <div>Total Cost: <strong>{formatMoney(estimatedCost, quoteCurrency)}</strong></div>}
              <div>Gross Profit: <strong style={{ color: estimatedProfit >= 0 ? '#16A34A' : '#DC2626' }}>{formatMoney(estimatedProfit, quoteCurrency)}</strong></div>
              <div>Margin: <strong>{estimatedMarginPct.toFixed(1)}%</strong></div>
            </div>
          ) : (
            <div />
          )}
          <div className="text-sm tabular" style={{ textAlign: 'right' }}>
            <div>Subtotal: <strong>{formatMoney(subtotal, quoteCurrency)}</strong></div>
            {disc > 0 && <div className="text-secondary">Discount ({discPct}%): -{formatMoney(disc, quoteCurrency)}</div>}
            {vatAmount > 0 && (
              <>
                <div className="text-secondary">Total Excl. VAT: <strong>{formatMoney(totalExclVat, quoteCurrency)}</strong></div>
                <div className="text-secondary">VAT Amount: <strong>{formatMoney(vatAmount, quoteCurrency)}</strong></div>
              </>
            )}
            <div style={{ fontSize: 15, marginTop: 4 }}>
              Grand Total{vatAmount > 0 ? ' (Incl. VAT)' : ''}: <strong>{formatMoney(total, quoteCurrency)}</strong>
            </div>
          </div>
        </div>
      </Modal>

      {inlineAddProductIdx !== null && (
        <ProductModal
          product="new"
          currency={quoteCurrency}
          canViewCost={canViewCost}
          onCreated={created => {
            setItems(prev => {
              const next = [...prev]
              const targetIdx = next.length === 1 && !next[0].name.trim() && !next[0].productId ? 0 : inlineAddProductIdx
              const row = { productId: created.id, name: created.name, quantity: 1, unitPrice: created.sellingPrice, vatRate: defaultVatRate }
              if (targetIdx < next.length) next[targetIdx] = row
              else next.push(row)
              return next
            })
            setInlineAddProductIdx(null)
          }}
          onClose={() => setInlineAddProductIdx(null)}
        />
      )}

      {inlineAddParty !== null && (
        <AddNewPartyModal
          initialQuery={inlineAddParty}
          submitLabel="Save & Select Party"
          onCreated={party => {
            selectParty(party)
            setInlineAddParty(null)
          }}
          onClose={() => setInlineAddParty(null)}
        />
      )}

      {pickerOpen && (
        <AttachmentPagePickerModal
          orgName={orgName}
          pages={availablePages}
          initialSelectedIds={attachmentPageIds}
          onConfirm={orderedIds => {
            setAttachmentPageIds(orderedIds)
            setPickerOpen(false)
            toast.success(`${orderedIds.length} ${orderedIds.length === 1 ? 'page' : 'pages'} added to quotation`)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  )
}

function RevisionHistoryModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ['quotation', id],
    queryFn: () => api.get<QuotationRecord>(`/quotations/${id}`).then(r => r.data),
  })
  return (
    <Modal open onClose={onClose} title={data ? `Revisions — ${data.quoteNumber}` : 'Revision history'} footer={<Button onClick={onClose}>Close</Button>}>
      {isLoading || !data ? (
        <Loading />
      ) : (
        <div className="card">
          {(data.revisions || []).map(rev => (
            <div key={rev.id} className="list-row" style={{ padding: '12px 14px', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Revision {rev.revisionNumber}</div>
                <div className="text-xs text-secondary">
                  Total: {formatMoney(rev.total, data.currency)}
                  {rev.discountPercent > 0 ? ` · ${rev.discountPercent}% discount` : ''}
                  {' · '}{formatDate(rev.createdAt)}
                </div>
              </div>
              <Button size="sm" onClick={() => openQuotationPdf(data.id, data.quoteNumber, rev.revisionNumber)}>
                <Download size={13} /> PDF
              </Button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

function ProductsTab({
  currency,
  orgName,
  isAdmin,
  isManager,
  canViewCost,
  canViewMargin,
}: {
  currency: string
  orgName: string
  isAdmin: boolean
  isManager: boolean
  canViewCost: boolean
  canViewMargin: boolean
}) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['quotation-products'],
    queryFn: () => api.get<Paginated<ProductItem>>('/quotations/products', { params: { all: 'true' } }).then(r => r.data),
  })
  const [editing, setEditing] = useState<ProductItem | 'new' | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [search, setSearch] = useState('')
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/quotations/products/${id}`).then(r => r.data),
    onSuccess: (_d, deletedId) => {
      toast.success('Product deleted')
      qc.setQueryData<Paginated<ProductItem>>(['quotation-products'], prev =>
        prev ? { ...prev, data: prev.data.filter(p => p.id !== deletedId), total: Math.max(0, prev.total - 1) } : prev,
      )
      qc.invalidateQueries({ queryKey: ['quotation-products'] })
    },
    onError: e => toast.error(e),
  })
  const allRows = data?.data ?? []
  const q = search.trim().toLowerCase()
  const rows = q
    ? allRows.filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q),
      )
    : allRows

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="text-sm text-secondary">
            {rows.length} of {allRows.length} products in <strong>{orgName}</strong> price list ({currency})
          </div>
          {allRows.length > 0 && (
            <input
              className="input input-sm"
              style={{ width: 220 }}
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name, SKU, brand, category…"
              aria-label="Search products"
            />
          )}
        </div>
        {isManager && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <FileSpreadsheet size={15} /> Import Excel / CSV
            </Button>
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus size={15} /> Add product
            </Button>
          </div>
        )}
      </div>
      {isLoading ? (
        <Loading />
      ) : !allRows.length ? (
        <EmptyState
          icon={<Package size={20} />}
          title="No products in price list yet"
          description={`Upload your ERP stock Excel (.xlsx) or CSV sheet to import all ${orgName} products & selling prices in one click, or add products manually.`}
          action={
            isManager ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button variant="primary" onClick={() => setImportOpen(true)}>
                  <FileSpreadsheet size={15} /> Import Excel / CSV
                </Button>
                <Button variant="secondary" onClick={() => setEditing('new')}>
                  <Plus size={15} /> Add product
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : !rows.length ? (
        <EmptyState icon={<Package size={20} />} title="No matching products" description="Try a different search keyword." />
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product / Equipment</th>
                  <th className="hide-mobile">Category</th>
                  <th className="hide-mobile">Stock</th>
                  {canViewCost && <th className="hide-mobile">Cost (P.Price)</th>}
                  <th>Selling Price</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(p => (
                  <tr key={p.id}>
                    <td className="tabular" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{p.sku}</td>
                    <td>
                      <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{p.name}</span>
                        {p.condition === 'USED' && <Badge color="#D97706">Used</Badge>}
                      </div>
                      <div className="text-xs text-secondary">
                        {[p.brand, p.modelNumber, p.machineType, `${(p.specs || []).length} specs`].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="text-secondary hide-mobile">{p.category || '—'}</td>
                    <td className="tabular hide-mobile" style={{ whiteSpace: 'nowrap' }}>
                      <span>{p.stockQuantity ?? 0}</span>
                      {p.isLowStock && <span style={{ marginLeft: 6 }}><Badge color="#DC2626">Low</Badge></span>}
                    </td>
                    {canViewCost && (
                      <td className="tabular hide-mobile text-secondary" style={{ whiteSpace: 'nowrap' }}>
                        {p.purchaseCost != null ? formatMoney(p.purchaseCost, p.currency || currency) : '—'}
                      </td>
                    )}
                    <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{formatMoney(p.sellingPrice, p.currency || currency)}</div>
                      {canViewMargin && p.profitMarginPercent != null && (
                        <div className="text-xs" style={{ color: '#047857' }}>{p.profitMarginPercent}% margin</div>
                      )}
                    </td>
                    <td>
                      <div className="table-actions" style={{ justifyContent: 'flex-end' }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          title="View equipment specifications"
                          onClick={() =>
                            toast.info(
                              `${p.name} (${p.sku}) — ${formatMoney(p.sellingPrice, p.currency || currency)}${[p.brand && `Brand: ${p.brand}`, p.powerRequirement && `Power: ${p.powerRequirement}`, p.warranty && `Warranty: ${p.warranty}`, ...(p.specs || []).map(s => `${s.label}: ${s.value}`)].filter(Boolean).length ? ` · ${[p.brand && `Brand: ${p.brand}`, p.powerRequirement && `Power: ${p.powerRequirement}`, p.warranty && `Warranty: ${p.warranty}`, ...(p.specs || []).map(s => `${s.label}: ${s.value}`)].filter(Boolean).join(', ')}` : ''}`,
                            )
                          }
                        >
                          Specs
                        </Button>
                        {isManager && <button type="button" className="icon-btn" title="Edit" onClick={() => setEditing(p)}><Edit size={14} /></button>}
                        {isAdmin && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ color: 'var(--danger)' }}
                            title="Delete"
                            onClick={async () => (await confirmDialog({ title: 'Delete product?', confirmLabel: 'Delete', danger: true })) && del.mutate(p.id)}
                          >
                            <Trash2 size={14} />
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
      {editing && <ProductModal product={editing} currency={currency} canViewCost={canViewCost} onClose={() => setEditing(null)} />}
      {importOpen && <ImportProductsModal orgName={orgName} currency={currency} onClose={() => setImportOpen(false)} />}
    </>
  )
}

interface ProductImportSummary {
  message: string
  totalRows: number
  created: number
  updated: number
  skipped: number
  invalid: number
  errors: string[]
}

function ImportProductsModal({ orgName, currency, onClose }: { orgName: string; currency: string; onClose: () => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [updateExisting, setUpdateExisting] = useState(true)
  const [downloadingTpl, setDownloadingTpl] = useState(false)
  const [result, setResult] = useState<ProductImportSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const upload = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Please choose an Excel (.xlsx) or CSV file')
      const fd = new FormData()
      fd.append('file', file)
      fd.append('updateExisting', String(updateExisting))
      return api
        .post<ProductImportSummary>('/quotations/products/import', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        .then(r => r.data)
    },
    onSuccess: data => {
      setResult(data)
      setError(null)
      toast.success(data.message)
      qc.invalidateQueries({ queryKey: ['quotation-products'] })
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const downloadTemplate = async () => {
    setDownloadingTpl(true)
    try {
      const res = await api.get<Blob>('/quotations/products/import-template', { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `Stock-Price-List-Template-${currency}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e) {
      toast.error(e, 'Could not download sample template')
    } finally {
      setDownloadingTpl(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Import Stock / Price List — ${orgName}`}
      description={`Upload an Excel (.xlsx) or CSV export from your accounting ERP to load all stock items and selling prices into ${orgName} (${currency}).`}
      footer={
        result ? (
          <Button variant="primary" onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={upload.isPending} disabled={!file} onClick={() => upload.mutate()}>
              <Upload size={14} /> Upload &amp; Import
            </Button>
          </>
        )
      }
    >
      <ErrorText>{error}</ErrorText>
      {result ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ padding: 14, borderRadius: 10, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>{result.message}</div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }} className="text-xs tabular">
              <span>Total rows: <strong>{result.totalRows}</strong></span>
              <span style={{ color: '#16A34A' }}>Created: <strong>{result.created}</strong></span>
              <span style={{ color: '#2563EB' }}>Updated: <strong>{result.updated}</strong></span>
              {result.skipped > 0 && <span>Skipped: <strong>{result.skipped}</strong></span>}
              {result.invalid > 0 && <span style={{ color: '#DC2626' }}>Invalid: <strong>{result.invalid}</strong></span>}
            </div>
          </div>
          {result.errors?.length > 0 && (
            <div className="text-xs" style={{ color: '#B45309', padding: 10, borderRadius: 8, background: 'rgba(217,119,6,0.08)' }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Skipped / Invalid Rows:</div>
              {result.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="text-xs text-secondary" style={{ lineHeight: 1.6 }}>
            Auto-detected ERP columns: <strong>Product Name / Item</strong> and <strong>Selling Price / Rate</strong> (required), plus optional <strong>SKU / Code</strong>, <strong>Category</strong>, <strong>Description</strong>, and <strong>Currency</strong> (defaults to <strong>{currency}</strong>).
            {' '}
            <button
              type="button"
              className="link"
              onClick={downloadTemplate}
              disabled={downloadingTpl}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 'inherit' }}
            >
              {downloadingTpl ? 'Downloading…' : `Download sample Excel (.xlsx)`}
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            style={{ display: 'none' }}
            onChange={e => {
              setFile(e.target.files?.[0] || null)
              setError(null)
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            style={{
              width: '100%',
              padding: '22px 16px',
              border: '1.5px dashed var(--border-strong)',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              display: 'grid',
              justifyItems: 'center',
              gap: 6,
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              fontSize: 13,
            }}
          >
            <FileSpreadsheet size={22} />
            {file ? (
              <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                {file.name} · {Math.max(1, Math.ceil(file.size / 1024))} KB
              </span>
            ) : (
              <span>Choose an Excel (.xlsx) or CSV file <span className="text-tertiary">(max 10 MB · up to 5,000 items)</span></span>
            )}
          </button>
          <label className="check" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={updateExisting} onChange={e => setUpdateExisting(e.target.checked)} />
            <span className="text-xs">Update prices &amp; details for products that already exist in {orgName}</span>
          </label>
        </div>
      )}
    </Modal>
  )
}

function ProductModal({
  product,
  currency,
  canViewCost,
  onCreated,
  onClose,
}: {
  product: ProductItem | 'new'
  currency: string
  canViewCost: boolean
  onCreated?: (p: ProductItem) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const isNew = product === 'new'
  const [sku, setSku] = useState(isNew ? '' : product.sku)
  const [name, setName] = useState(isNew ? '' : product.name)
  const [brand, setBrand] = useState(isNew ? '' : product.brand || '')
  const [category, setCategory] = useState(isNew ? '' : product.category || '')
  const [condition, setCondition] = useState(isNew ? 'NEW' : product.condition || 'NEW')
  const [description, setDescription] = useState(isNew ? '' : product.description || '')
  const [sellingPrice, setSellingPrice] = useState(isNew ? '' : String(product.sellingPrice))
  const [purchaseCost, setPurchaseCost] = useState(isNew ? '' : product.purchaseCost != null ? String(product.purchaseCost) : '')
  const [stockQuantity, setStockQuantity] = useState(isNew ? '0' : String(product.stockQuantity ?? 0))
  const [minStock, setMinStock] = useState(isNew ? '0' : String(product.minStock ?? 0))
  const [stockAvailability, setStockAvailability] = useState(isNew ? 'IN_STOCK' : product.stockAvailability || 'IN_STOCK')
  const [modelNumber, setModelNumber] = useState(isNew ? '' : product.modelNumber || '')
  const [machineType, setMachineType] = useState(isNew ? '' : product.machineType || '')
  const [manufacturer, setManufacturer] = useState(isNew ? '' : product.manufacturer || '')
  const [originCountry, setOriginCountry] = useState(isNew ? '' : product.originCountry || '')
  const [powerRequirement, setPowerRequirement] = useState(isNew ? '' : product.powerRequirement || '')
  const [dimensions, setDimensions] = useState(isNew ? '' : product.dimensions || '')
  const [weightKg, setWeightKg] = useState(isNew ? '' : product.weightKg != null ? String(product.weightKg) : '')
  const [warranty, setWarranty] = useState(isNew ? '' : product.warranty || '')
  const [videoUrl, setVideoUrl] = useState(isNew ? '' : product.videoUrl || '')
  const [imageUrl, setImageUrl] = useState(isNew ? '' : product.imageUrls?.[0] || '')
  const [specs, setSpecs] = useState<ProductSpec[]>(isNew ? [{ label: '', value: '' }] : product.specs?.length ? product.specs : [{ label: '', value: '' }])
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        sku,
        name,
        brand: brand.trim() || null,
        category: category.trim() || null,
        condition,
        description: description.trim() || null,
        sellingPrice: Number(sellingPrice),
        ...(canViewCost ? { purchaseCost: purchaseCost.trim() !== '' ? Number(purchaseCost) : null } : {}),
        stockQuantity: Number(stockQuantity || 0),
        minStock: Number(minStock || 0),
        stockAvailability,
        modelNumber: modelNumber.trim() || null,
        machineType: machineType || null,
        manufacturer: manufacturer.trim() || null,
        originCountry: originCountry.trim() || null,
        powerRequirement: powerRequirement.trim() || null,
        dimensions: dimensions.trim() || null,
        weightKg: weightKg.trim() !== '' ? Number(weightKg) : null,
        warranty: warranty.trim() || null,
        videoUrl: videoUrl.trim() || null,
        currency,
        imageUrls: imageUrl.trim() ? [imageUrl.trim()] : [],
        specs: specs.filter(s => s.label.trim() && s.value.trim()),
      }
      return isNew
        ? api.post<ProductItem>('/quotations/products', payload).then(r => r.data)
        : api.patch<ProductItem>(`/quotations/products/${product.id}`, payload).then(r => r.data)
    },
    onSuccess: saved => {
      toast.success(isNew ? 'Product added' : 'Product updated')
      qc.setQueryData<Paginated<ProductItem>>(['quotation-products'], prev => {
        if (!prev) return prev
        const data = isNew ? [saved, ...prev.data] : prev.data.map(p => (p.id === saved.id ? saved : p))
        return { ...prev, data, total: isNew ? prev.total + 1 : prev.total }
      })
      qc.invalidateQueries({ queryKey: ['quotation-products'] })
      if (isNew && onCreated) onCreated(saved)
      else onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add product / machinery to price list' : `Edit ${product.sku}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="SKU *"><input className="input" value={sku} onChange={e => setSku(e.target.value)} placeholder="EXC-210D" /></Field>
        <Field label="Category"><input className="input" value={category} onChange={e => setCategory(e.target.value)} placeholder="CNC Routers / Edge Banders" /></Field>
      </div>
      <Field label="Product / Equipment Name *"><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Edge Banding Machine Elite P6" /></Field>
      <div className="form-row">
        <Field label="Brand"><input className="input" value={brand} onChange={e => setBrand(e.target.value)} placeholder="e.g. Altendorf / SCM / Felder" /></Field>
        <Field label="Condition">
          <Select className="input" value={condition} onChange={e => setCondition(e.target.value)}>
            <option value="NEW">New</option>
            <option value="USED">Used</option>
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label={`Selling Price — S.Price (${currency}) *`}>
          <input className="input tabular" type="number" min={0} step="0.01" value={sellingPrice} onChange={e => setSellingPrice(e.target.value)} />
        </Field>
        {canViewCost && (
          <Field label={`Purchase Cost — P.Price (${currency})`} hint="Internal only — never printed on PDF">
            <input className="input tabular" type="number" min={0} step="0.01" value={purchaseCost} onChange={e => setPurchaseCost(e.target.value)} />
          </Field>
        )}
      </div>
      <div className="form-row">
        <Field label="Stock Quantity"><input className="input tabular" type="number" min={0} value={stockQuantity} onChange={e => setStockQuantity(e.target.value)} /></Field>
        <Field label="Minimum Stock Alert"><input className="input tabular" type="number" min={0} value={minStock} onChange={e => setMinStock(e.target.value)} /></Field>
      </div>
      <div className="form-row">
        <Field label="Stock Availability">
          <Select className="input" value={stockAvailability} onChange={e => setStockAvailability(e.target.value)}>
            <option value="IN_STOCK">In Stock</option>
            <option value="ON_ORDER">On Order</option>
            <option value="OUT_OF_STOCK">Out of Stock</option>
          </Select>
        </Field>
        <Field label="Machine Type">
          <Select className="input" value={machineType} onChange={e => setMachineType(e.target.value)}>
            <option value="">Select type…</option>
            <option value="MANUAL">Manual</option>
            <option value="SEMI_AUTOMATIC">Semi-Automatic</option>
            <option value="AUTOMATIC">Automatic</option>
            <option value="CNC">CNC</option>
          </Select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Model Number"><input className="input" value={modelNumber} onChange={e => setModelNumber(e.target.value)} placeholder="e.g. F 92T" /></Field>
        <Field label="Origin Country"><input className="input" value={originCountry} onChange={e => setOriginCountry(e.target.value)} placeholder="e.g. Italy / Germany / China" /></Field>
      </div>
      <div className="form-row">
        <Field label="Manufacturer"><input className="input" value={manufacturer} onChange={e => setManufacturer(e.target.value)} /></Field>
        <Field label="Warranty"><input className="input" value={warranty} onChange={e => setWarranty(e.target.value)} placeholder="e.g. 12 Months" /></Field>
      </div>
      <div className="form-row">
        <Field label="Power Requirement"><input className="input" value={powerRequirement} onChange={e => setPowerRequirement(e.target.value)} placeholder="e.g. 380V / 3-Phase / 12 kW" /></Field>
        <Field label="Dimensions / Weight (kg)">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 6 }}>
            <input className="input" value={dimensions} onChange={e => setDimensions(e.target.value)} placeholder="L × W × H" />
            <input className="input tabular" type="number" min={0} value={weightKg} onChange={e => setWeightKg(e.target.value)} placeholder="kg" />
          </div>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Machine Photograph URL"><input className="input" value={imageUrl} onChange={e => setImageUrl(e.target.value)} placeholder="https://… (PNG or JPG)" /></Field>
        <Field label="Product Video URL"><input className="input" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://youtube.com/…" /></Field>
      </div>
      <Field label="Description"><textarea className="input" rows={2} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span className="text-xs" style={{ fontWeight: 600 }}>Additional Technical Specifications</span>
          <Button size="sm" onClick={() => setSpecs(prev => [...prev, { label: '', value: '' }])}><Plus size={12} /> Spec</Button>
        </div>
        {specs.map((s, idx) => (
          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 32px', gap: 6, marginBottom: 6 }}>
            <input className="input" placeholder="e.g. Engine Power" value={s.label} onChange={e => setSpecs(prev => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))} />
            <input className="input" placeholder="e.g. 122 kW / 164 HP" value={s.value} onChange={e => setSpecs(prev => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))} />
            <button type="button" className="icon-btn" onClick={() => setSpecs(prev => prev.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
          </div>
        ))}
      </div>
    </Modal>
  )
}

function AttachmentPagesTab({ orgName, currency, isManager }: { orgName: string; currency: string; isManager: boolean }) {
  const qc = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)

  const { data: pages = [], isLoading } = useQuery({
    queryKey: ['quotation-pages'],
    queryFn: () => api.get<QuotationAttachmentPage[]>('/quotations/pages').then(r => r.data),
  })

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/quotations/pages/${id}`).then(r => r.data),
    onSuccess: (_d, id) => {
      pageThumbCache.delete(id)
      toast.success('Attachment page deleted')
      qc.invalidateQueries({ queryKey: ['quotation-pages'] })
    },
    onError: e => toast.error(e),
  })

  const handleUpload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      let count = 0
      for (const rawFile of Array.from(files)) {
        const file = await normalizeImageForPdf(rawFile)
        const fd = new FormData()
        fd.append('file', file)
        fd.append('title', rawFile.name.replace(/\.[^.]+$/, ''))
        await api.post('/quotations/pages', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
        count++
      }
      await qc.invalidateQueries({ queryKey: ['quotation-pages'] })
      toast.success(`Uploaded ${count} ${count === 1 ? 'page picture' : 'page pictures'} for ${orgName}`)
    } catch (e) {
      toast.error(e, 'Upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{orgName} — PDF Attachment Pages ({currency})</div>
          <div className="text-xs text-secondary">
            Upload your company&apos;s quotation brochure/spec/terms page images here. Each company has its own separate page gallery.
          </div>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            style={{ display: 'none' }}
            onChange={e => handleUpload(e.target.files)}
          />
          <Button variant="primary" loading={uploading} onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} /> Upload Page Pictures
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : !pages.length ? (
        <EmptyState
          icon={<Images size={22} />}
          title="No PDF attachment pages uploaded"
          description={`Upload PNG or JPG pictures of your ${orgName} brochure, specs, or company profile pages. When creating a quotation, click them in order (1, 2, 3, 4…) to include them in the generated PDF.`}
          action={
            <Button variant="primary" loading={uploading} onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} /> Upload Page Pictures
            </Button>
          }
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 14 }}>
          {pages.map((p, idx) => (
            <div key={p.id} className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <AttachmentPageThumb pageId={p.id} title={p.title} height={200} />
              <div style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="text-xs truncate" style={{ fontWeight: 600 }} title={p.title}>{p.title}</div>
                  <div className="text-xs text-tertiary">Page #{idx + 1} · {Math.max(1, Math.round(p.size / 1024))} KB</div>
                </div>
                {isManager && (
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ color: 'var(--danger)', flexShrink: 0 }}
                    title="Delete page"
                    aria-label={`Delete ${p.title}`}
                    onClick={async () => (await confirmDialog({ title: `Delete "${p.title}"?`, confirmLabel: 'Delete', danger: true })) && del.mutate(p.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function TemplateTab() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['quotation-template'],
    queryFn: () => api.get<QuotationTemplateConfig>('/quotations/template').then(r => r.data),
  })
  const [draft, setDraft] = useState<QuotationTemplateConfig | null>(null)
  const form = draft || data

  const save = useMutation({
    mutationFn: (body: QuotationTemplateConfig) => api.patch<QuotationTemplateConfig>('/quotations/template', body).then(r => r.data),
    onSuccess: updated => {
      setDraft(updated)
      qc.setQueryData(['quotation-template'], updated)
      qc.invalidateQueries({ queryKey: ['org'] })
      toast.success('Company quotation template & currency saved')
    },
    onError: e => toast.error(e),
  })

  if (isLoading || !form) return <Loading />

  return (
    <div className="card" style={{ padding: 20, maxWidth: 740 }}>
      <div className="form-row">
        <Field label="Company Display Name"><input className="input" value={form.companyDisplayName} onChange={e => setDraft({ ...form, companyDisplayName: e.target.value })} /></Field>
        <Field label="Company Default Currency" hint="Pakistan: PKR · Dubai/UAE: AED · Oman: OMR">
          <Select className="input" value={form.currency || 'AED'} onChange={e => setDraft({ ...form, currency: e.target.value })}>
            {CURRENCY_OPTIONS.map(c => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Tagline"><input className="input" value={form.tagline || ''} onChange={e => setDraft({ ...form, tagline: e.target.value })} /></Field>
      <div className="form-row">
        <Field label="Primary Brand Color"><input className="input" type="color" value={form.primaryColor} onChange={e => setDraft({ ...form, primaryColor: e.target.value })} /></Field>
        <Field label="Accent Color"><input className="input" type="color" value={form.accentColor} onChange={e => setDraft({ ...form, accentColor: e.target.value })} /></Field>
      </div>
      <div className="form-row">
        <Field label="Cover Page Title"><input className="input" value={form.coverTitle} onChange={e => setDraft({ ...form, coverTitle: e.target.value })} /></Field>
        <Field label="Logo URL (PNG/JPG)"><input className="input" value={form.logoUrl || ''} onChange={e => setDraft({ ...form, logoUrl: e.target.value })} /></Field>
      </div>
      <Field label="Terms & Conditions"><textarea className="input" rows={6} value={form.termsAndConditions} onChange={e => setDraft({ ...form, termsAndConditions: e.target.value })} /></Field>
      <div className="form-row">
        <Field label="Back Cover Headline"><input className="input" value={form.backCoverTitle} onChange={e => setDraft({ ...form, backCoverTitle: e.target.value })} /></Field>
        <Field label="Footer Text"><input className="input" value={form.footerText || ''} onChange={e => setDraft({ ...form, footerText: e.target.value })} /></Field>
      </div>
      <Field label="Back Cover Contact Details"><textarea className="input" rows={3} value={form.backCoverContact || ''} onChange={e => setDraft({ ...form, backCoverContact: e.target.value })} /></Field>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(form)}>Save company template</Button>
      </div>
    </div>
  )
}
