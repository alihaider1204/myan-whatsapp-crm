'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { CheckCircle2, Download, FileText, PenTool, RotateCcw, Send, Building2, Calendar, ShieldCheck, AlertCircle, Upload, ExternalLink, Landmark } from 'lucide-react'
import { API_URL } from '@/lib/api'

interface PublicQuotation {
  quoteNumber: string
  currentRevision: number
  status: string
  currency: string
  exchangeRateToAed?: number
  paymentLinkUrl?: string | null
  subtotal: number
  discountPercent: number
  discountAmount: number
  totalExclVat: number
  vatAmount: number
  total: number
  amountInWords: string
  validUntil?: string | null
  paymentTerms?: string | null
  notes?: string | null
  createdAt: string
  customer: {
    name?: string | null
    company?: string | null
    phone?: string | null
    email?: string | null
    trn?: string | null
    address?: string | null
  }
  org: {
    name: string
    tagline?: string | null
    primaryColor: string
    accentColor: string
    logoUrl?: string | null
    trn?: string | null
    tradeLicenseNumber?: string | null
    phone?: string | null
    email?: string | null
    address?: string | null
    bankDetails?: string | null
    termsAndConditions?: string | null
  }
  items: Array<{
    sku?: string | null
    name: string
    category?: string | null
    description?: string | null
    specs?: Array<{ label: string; value: string }>
    quantity: number
    unitPrice: number
    vatRate: number
    vatAmount: number
    netAmount: number
  }>
  signature?: {
    signedByName: string
    signedByTitle?: string | null
    poNumber?: string | null
    signatureDataUrl?: string | null
    signedAt: string
  } | null
  revisionRequestNote?: string | null
  canRespond: boolean
  linkedInvoices?: Array<{
    id: string
    invoiceNumber: string
    type: string
    status: string
    currency: string
    total: number
    balanceDue: number
    paymentLinkUrl?: string | null
  }>
  paymentProofs?: Array<{
    id: string
    amount: number
    currency: string
    paymentMethod: string
    transferReference?: string | null
    bankName?: string | null
    status: string
    rejectionReason?: string | null
    createdAt: string
  }>
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(iso?: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function PublicQuotationPortalPage() {
  const params = useParams<{ token: string }>()
  const token = String(params?.token || '')
  const [quote, setQuote] = useState<PublicQuotation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // E-Signature form state
  const [signerName, setSignerName] = useState('')
  const [signerTitle, setSignerTitle] = useState('')
  const [poNumber, setPoNumber] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [hasStroke, setHasStroke] = useState(false)

  // Revision request state
  const [showRevision, setShowRevision] = useState(false)
  const [revNote, setRevNote] = useState('')
  const [revSent, setRevSent] = useState(false)

  // Bank transfer slip / cheque upload state
  const [proofAmount, setProofAmount] = useState('')
  const [proofMethod, setProofMethod] = useState<'BANK_TRANSFER' | 'CHEQUE'>('BANK_TRANSFER')
  const [proofBank, setProofBank] = useState('')
  const [proofRef, setProofRef] = useState('')
  const [proofSlipUrl, setProofSlipUrl] = useState('')
  const [proofSubmitting, setProofSubmitting] = useState(false)
  const [proofMsg, setProofMsg] = useState('')
  const [proofErr, setProofErr] = useState('')

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)

  useEffect(() => {
    if (!token) return
    let active = true
    fetch(`${API_URL}/public/quotations/${encodeURIComponent(token)}`)
      .then(async r => {
        const data = await r.json().catch(() => null)
        if (!r.ok) throw new Error(data?.message || 'Quotation link is invalid or expired')
        return data as PublicQuotation
      })
      .then(data => {
        if (!active) return
        setQuote(data)
        if (data.customer?.name) setSignerName(data.customer.name)
        setProofAmount(String(Number(data.total || 0).toFixed(2)))
      })
      .catch(err => {
        if (active) setError(err?.message || 'Could not load quotation')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [token])

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawingRef.current = true
    const pt = getCanvasPoint(e)
    ctx.strokeStyle = '#0F172A'
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    setHasStroke(true)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return
    const ctx = canvasRef.current.getContext('2d')
    if (!ctx) return
    const pt = getCanvasPoint(e)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }

  const onPointerUp = () => {
    drawingRef.current = false
  }

  const clearSignature = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx?.clearRect(0, 0, canvas.width, canvas.height)
    setHasStroke(false)
  }

  const handleAccept = async () => {
    if (!signerName.trim()) {
      setActionError('Please enter your full name before signing.')
      return
    }
    setSubmitting(true)
    setActionError('')
    try {
      const signatureDataUrl = hasStroke && canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined
      const res = await fetch(`${API_URL}/public/quotations/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          signedByName: signerName.trim(),
          signedByTitle: signerTitle.trim() || undefined,
          poNumber: poNumber.trim() || undefined,
          signatureDataUrl,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.message || 'Could not submit acceptance')
      setQuote(data)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to accept quotation')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRequestRevision = async () => {
    if (!revNote.trim()) {
      setActionError('Please describe the changes you need.')
      return
    }
    setSubmitting(true)
    setActionError('')
    try {
      const res = await fetch(`${API_URL}/public/quotations/${encodeURIComponent(token)}/request-revision`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note: revNote.trim() }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.message || 'Could not send revision request')
      setQuote(data)
      setRevSent(true)
      setShowRevision(false)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to request revision')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', color: '#475569', fontSize: 14 }}>
        Loading quotation…
      </div>
    )
  }

  if (error || !quote) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: 24 }}>
        <div style={{ maxWidth: 440, width: '100%', background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 28, textAlign: 'center' }}>
          <AlertCircle size={36} color="#DC2626" style={{ margin: '0 auto 12px' }} />
          <h1 style={{ fontSize: 18, fontWeight: 700, color: '#0F172A', marginBottom: 8 }}>Quotation Unavailable</h1>
          <p style={{ fontSize: 14, color: '#64748B', margin: 0 }}>{error || 'This link may have expired or been removed.'}</p>
        </div>
      </div>
    )
  }

  const primary = /^#[0-9a-fA-F]{6}$/.test(quote.org.primaryColor || '') ? quote.org.primaryColor : '#0F172A'
  const accent = /^#[0-9a-fA-F]{6}$/.test(quote.org.accentColor || '') ? quote.org.accentColor : '#059669'

  return (
    <div style={{ minHeight: '100vh', background: '#F1F5F9', color: '#0F172A', padding: '24px 14px 64px' }}>
      <div style={{ maxWidth: 880, margin: '0 auto', display: 'grid', gap: 16 }}>
        {/* Branded Company Header */}
        <div style={{ background: primary, color: '#FFFFFF', borderRadius: 14, padding: '22px 24px', borderBottom: `4px solid ${accent}`, boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#CBD5E1', marginBottom: 6 }}>
                <Building2 size={13} /> Commercial Quotation Portal
              </div>
              <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{quote.org.name}</h1>
              {quote.org.tagline && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#CBD5E1' }}>{quote.org.tagline}</p>}
              <div style={{ marginTop: 8, fontSize: 12, color: '#94A3B8', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {quote.org.trn && <span>TRN: {quote.org.trn}</span>}
                {quote.org.tradeLicenseNumber && <span>License: {quote.org.tradeLicenseNumber}</span>}
                {quote.org.phone && <span>{quote.org.phone}</span>}
                {quote.org.email && <span>{quote.org.email}</span>}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{quote.quoteNumber}</div>
              <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 2 }}>Revision {quote.currentRevision} · {fmtDate(quote.createdAt)}</div>
              <div style={{ marginTop: 10, display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <a
                  href={`${API_URL}/public/quotations/${encodeURIComponent(token)}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FFFFFF', color: '#0F172A', padding: '7px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, textDecoration: 'none' }}
                >
                  <Download size={14} /> Brochure PDF
                </a>
                <a
                  href={`${API_URL}/public/quotations/${encodeURIComponent(token)}/pdf?mode=compact`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.14)', color: '#FFFFFF', padding: '7px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, textDecoration: 'none', border: '1px solid rgba(255,255,255,0.25)' }}
                >
                  <FileText size={14} /> 1-Page PDF
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Verified Accepted & E-Signed Banner */}
        {quote.status === 'ACCEPTED' && (
          <div style={{ background: '#ECFDF5', border: '1.5px solid #10B981', borderRadius: 12, padding: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <CheckCircle2 size={24} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#065F46' }}>Quotation Accepted &amp; Digitally Signed</div>
                {quote.signature ? (
                  <div style={{ fontSize: 13, color: '#047857', marginTop: 3 }}>
                    Signed by <strong>{quote.signature.signedByName}</strong>
                    {quote.signature.signedByTitle ? ` (${quote.signature.signedByTitle})` : ''}
                    {quote.signature.poNumber ? ` · PO #${quote.signature.poNumber}` : ''} on {fmtDate(quote.signature.signedAt)}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: '#047857', marginTop: 3 }}>Accepted on {fmtDate(quote.createdAt)}</div>
                )}
              </div>
            </div>
            {quote.signature?.signatureDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={quote.signature.signatureDataUrl}
                alt="Customer signature"
                style={{ height: 54, background: '#FFFFFF', borderRadius: 8, border: '1px solid #A7F3D0', padding: 4 }}
              />
            )}
          </div>
        )}

        {revSent && (
          <div style={{ background: '#FFFBEB', border: '1px solid #F59E0B', borderRadius: 10, padding: '12px 16px', fontSize: 13.5, color: '#92400E' }}>
            Your revision request has been sent to {quote.org.name}. Our sales team will update and resend this quotation shortly.
          </div>
        )}

        {/* Customer & Terms Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 18 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Prepared For</div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{quote.customer.company || quote.customer.name || 'Valued Customer'}</div>
            {quote.customer.name && quote.customer.company && <div style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>Attn: {quote.customer.name}</div>}
            {quote.customer.trn && <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>TRN: {quote.customer.trn}</div>}
            {quote.customer.address && <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>{quote.customer.address}</div>}
          </div>
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 18 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Commercial Terms</div>
            <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: 5 }}><Calendar size={13} /> Valid Until</span>
                <strong>{fmtDate(quote.validUntil)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B' }}>Currency</span>
                <strong>{quote.currency}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span style={{ color: '#64748B' }}>Payment Terms</span>
                <strong style={{ textAlign: 'right' }}>{quote.paymentTerms || 'Standard'}</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Line Items Table */}
        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', fontSize: 11.5, color: '#64748B', textTransform: 'uppercase' }}>
                  <th style={{ padding: '11px 16px' }}>Item / Equipment</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right' }}>Qty</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right' }}>Unit Price</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right' }}>VAT</th>
                  <th style={{ padding: '11px 16px', textAlign: 'right' }}>Line Net</th>
                </tr>
              </thead>
              <tbody>
                {quote.items.map((it, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 600 }}>{it.name}</div>
                      {it.sku && <div style={{ fontSize: 11.5, color: '#64748B' }}>SKU: {it.sku}</div>}
                      {it.specs && it.specs.length > 0 && (
                        <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>
                          {it.specs.slice(0, 4).map(s => `${s.label}: ${s.value}`).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{it.quantity}</td>
                    <td style={{ padding: '12px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(it.unitPrice, quote.currency)}</td>
                    <td style={{ padding: '12px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#64748B' }}>{it.vatRate}%</td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(it.netAmount, quote.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ padding: 18, background: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 18, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 280px', fontSize: 12.5, color: '#475569' }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#64748B', marginBottom: 4 }}>Amount in Words</div>
              <div style={{ fontWeight: 600, color: '#0F172A' }}>{quote.amountInWords}</div>
              {quote.org.bankDetails && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#059669', marginBottom: 4 }}>Bank / Payment Details</div>
                  <pre style={{ margin: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{quote.org.bankDetails}</pre>
                </div>
              )}
            </div>
            <div style={{ minWidth: 250, display: 'grid', gap: 6, fontSize: 13.5, fontVariantNumeric: 'tabular-nums' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#64748B' }}>Subtotal</span><span>{fmtMoney(quote.subtotal, quote.currency)}</span></div>
              {quote.discountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}><span>Discount ({quote.discountPercent}%)</span><span>- {fmtMoney(quote.discountAmount, quote.currency)}</span></div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#64748B' }}>Total Excl. VAT</span><span>{fmtMoney(quote.totalExclVat, quote.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#64748B' }}>VAT Amount</span><span>{fmtMoney(quote.vatAmount, quote.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #0F172A', paddingTop: 8, marginTop: 4, fontSize: 16, fontWeight: 800 }}>
                <span>Grand Total</span>
                <span style={{ color: accent }}>{fmtMoney(quote.total, quote.currency)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Interactive E-Signature & Acceptance Panel */}
        {quote.canRespond && (
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1.5px solid #059669', padding: 22, boxShadow: '0 6px 20px rgba(5,150,105,0.08)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <ShieldCheck size={20} color="#059669" />
              <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Approve &amp; Electronically Sign Quotation</h2>
            </div>
            <p style={{ fontSize: 13, color: '#64748B', margin: '0 0 16px' }}>
              Confirm this quotation online to immediately notify {quote.org.name} and lock in pricing &amp; delivery scheduling.
            </p>

            {actionError && (
              <div role="alert" style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: 8, padding: '9px 12px', fontSize: 13, marginBottom: 14 }}>
                {actionError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Full Name *</label>
                <input
                  value={signerName}
                  onChange={e => setSignerName(e.target.value)}
                  placeholder="Your full name"
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Title / Designation</label>
                <input
                  value={signerTitle}
                  onChange={e => setSignerTitle(e.target.value)}
                  placeholder="e.g. Managing Director / Procurement"
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>PO Number (optional)</label>
                <input
                  value={poNumber}
                  onChange={e => setPoNumber(e.target.value)}
                  placeholder="e.g. PO-2026-441"
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }}
                />
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <PenTool size={13} /> Draw Signature Below (mouse or finger)
                </label>
                <button
                  type="button"
                  onClick={clearSignature}
                  style={{ background: 'none', border: 'none', color: '#64748B', fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <RotateCcw size={12} /> Clear
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={680}
                height={140}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={onPointerUp}
                style={{ width: '100%', height: 130, background: '#F8FAFC', border: '1.5px dashed #94A3B8', borderRadius: 10, touchAction: 'none', cursor: 'crosshair', display: 'block' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                disabled={submitting}
                onClick={handleAccept}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#059669', color: '#FFFFFF', border: 'none', padding: '10px 20px', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: submitting ? 0.7 : 1 }}
              >
                <CheckCircle2 size={16} /> {submitting ? 'Submitting…' : 'Accept & Sign Quotation'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowRevision(v => !v)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1', padding: '10px 16px', borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}
              >
                Request Revision
              </button>
            </div>

            {showRevision && (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid #E2E8F0' }}>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>What changes would you like?</label>
                <textarea
                  rows={3}
                  value={revNote}
                  onChange={e => setRevNote(e.target.value)}
                  placeholder="e.g. Please update quantity to 2 units or include delivery to Sharjah Industrial Area…"
                  style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5, marginBottom: 10 }}
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRequestRevision}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                >
                  <Send size={13} /> Send Revision Request
                </button>
              </div>
            )}
          </div>
        )}

        {quote.org.termsAndConditions && (
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 18, fontSize: 12.5, color: '#475569' }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#64748B', marginBottom: 6 }}>Terms &amp; Conditions</div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{quote.org.termsAndConditions}</div>
          </div>
        )}

        {/* Online Payment Link & UAE Bank Transfer Slip Upload */}
        <div id="payment-proof" style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Landmark size={16} color="#059669" /> Online Payment &amp; Bank Transfer Slip Upload
              </div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 2 }}>
                Transferred via UAE IBAN or issued a cheque? Upload your transfer receipt below for instant Accounts verification.
              </div>
            </div>
            {(quote.paymentLinkUrl || quote.linkedInvoices?.find(i => i.paymentLinkUrl)?.paymentLinkUrl) && (
              <a
                href={quote.paymentLinkUrl || quote.linkedInvoices?.find(i => i.paymentLinkUrl)?.paymentLinkUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6, background: '#059669', color: '#FFFFFF',
                  padding: '9px 16px', borderRadius: 8, fontSize: 13.5, fontWeight: 700, textDecoration: 'none',
                }}
              >
                <ExternalLink size={14} /> Pay Online Now
              </a>
            )}
          </div>

          {proofMsg && (
            <div style={{ padding: '10px 12px', borderRadius: 8, background: '#ECFDF5', color: '#065F46', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
              {proofMsg}
            </div>
          )}
          {proofErr && (
            <div style={{ padding: '10px 12px', borderRadius: 8, background: '#FEF2F2', color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>
              {proofErr}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Amount ({quote.currency}) *</label>
              <input
                type="number"
                step="0.01"
                value={proofAmount}
                onChange={e => setProofAmount(e.target.value)}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Payment Method</label>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['BANK_TRANSFER', 'CHEQUE'] as const).map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setProofMethod(m)}
                    style={{
                      flex: 1, height: 36, borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
                      border: proofMethod === m ? '1.5px solid #059669' : '1px solid #CBD5E1',
                      background: proofMethod === m ? '#ECFDF5' : '#FFFFFF',
                      color: proofMethod === m ? '#065F46' : '#334155',
                    }}
                  >
                    {m === 'BANK_TRANSFER' ? 'IBAN Transfer' : 'Cheque'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Bank Name</label>
              <input
                value={proofBank}
                onChange={e => setProofBank(e.target.value)}
                placeholder="e.g. Emirates NBD / ADCB / Wio"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Transfer / Cheque Ref #</label>
              <input
                value={proofRef}
                onChange={e => setProofRef(e.target.value)}
                placeholder="e.g. FT26123456"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5 }}
              />
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Upload Receipt / Cheque Photo (PNG, JPG, or PDF — max 2.5 MB) *</label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={e => {
                const f = e.target.files?.[0]
                if (!f) return
                if (f.size > 2.5 * 1024 * 1024) {
                  setProofErr('File is too large (max 2.5 MB)')
                  return
                }
                setProofErr('')
                const rd = new FileReader()
                rd.onload = () => setProofSlipUrl(String(rd.result || ''))
                rd.readAsDataURL(f)
              }}
              style={{ width: '100%', padding: 6, borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
            />
          </div>

          <button
            type="button"
            disabled={proofSubmitting}
            onClick={async () => {
              if (!proofSlipUrl) {
                setProofErr('Please select your bank transfer slip or cheque photo first')
                return
              }
              setProofErr('')
              setProofMsg('')
              setProofSubmitting(true)
              try {
                const r = await fetch(`${API_URL}/public/quotations/${encodeURIComponent(token)}/payment-proof`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    payerName: signerName.trim() || quote.customer.name || quote.customer.company || 'Customer',
                    amount: Number(proofAmount),
                    currency: quote.currency,
                    paymentMethod: proofMethod,
                    bankName: proofBank.trim() || undefined,
                    transferReference: proofRef.trim() || undefined,
                    slipDataUrl: proofSlipUrl,
                  }),
                })
                const j = await r.json().catch(() => null)
                if (!r.ok) throw new Error(j?.message || 'Upload failed')
                setProofMsg(j?.message || 'Payment slip uploaded')
                setProofSlipUrl('')
                setProofRef('')
                setQuote(prev => (prev ? { ...prev, paymentProofs: [j, ...(prev.paymentProofs || [])] } : prev))
              } catch (err: unknown) {
                setProofErr(err instanceof Error ? err.message : 'Could not upload payment slip')
              } finally {
                setProofSubmitting(false)
              }
            }}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, background: '#0F172A', color: '#FFFFFF',
              border: 'none', padding: '9px 16px', borderRadius: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', opacity: proofSubmitting ? 0.7 : 1,
            }}
          >
            <Upload size={14} /> {proofSubmitting ? 'Uploading…' : 'Submit Bank Slip for Verification'}
          </button>

          {quote.paymentProofs && quote.paymentProofs.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 8 }}>Submitted Payment Slips</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {quote.paymentProofs.map(p => (
                  <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', background: '#F8FAFC', borderRadius: 8, fontSize: 12.5 }}>
                    <div>
                      <strong>{fmtMoney(p.amount, p.currency)}</strong> · {p.bankName || p.paymentMethod.replace(/_/g, ' ')}
                      {p.transferReference ? ` · Ref: ${p.transferReference}` : ''}
                    </div>
                    <span
                      style={{
                        padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                        background: p.status === 'VERIFIED' ? '#DCFCE7' : p.status === 'REJECTED' ? '#FEE2E2' : '#FEF3C7',
                        color: p.status === 'VERIFIED' ? '#166534' : p.status === 'REJECTED' ? '#991B1B' : '#92400E',
                      }}
                    >
                      {p.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
