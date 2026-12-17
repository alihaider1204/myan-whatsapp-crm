'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { AlertCircle, CheckCircle2, PackageCheck, PenTool, RotateCcw, Truck } from 'lucide-react'
import { API_URL } from '@/lib/api'

interface PublicPodData {
  doNumber: string
  gatePassNumber?: string | null
  soNumber?: string | null
  lpoNumber?: string | null
  status: string
  vehiclePlate?: string | null
  driverName?: string | null
  driverPhone?: string | null
  deliveryAddress?: string | null
  warehouseName?: string | null
  dispatchedAt?: string | null
  deliveredAt?: string | null
  customer: { company?: string | null; name?: string | null }
  org?: { name: string; phone?: string | null; email?: string | null; address?: string | null } | null
  items: Array<{ sku?: string | null; name: string; quantity: number; serialNumbers?: string | null }>
  pod?: {
    signedByName: string
    signedByPhone?: string | null
    signedAt: string
    signatureDataUrl?: string | null
    notes?: string | null
  } | null
}

export default function PublicDeliveryPodPage() {
  const params = useParams<{ token: string }>()
  const token = String(params?.token || '')
  const [data, setData] = useState<PublicPodData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [signedByName, setSignedByName] = useState('')
  const [signedByPhone, setSignedByPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [hasStroke, setHasStroke] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)

  useEffect(() => {
    if (!token) return
    let active = true
    fetch(`${API_URL}/public/pod/${encodeURIComponent(token)}`)
      .then(async r => {
        const j = await r.json().catch(() => null)
        if (!r.ok) throw new Error(j?.message || 'Delivery POD link is invalid')
        return j as PublicPodData
      })
      .then(d => {
        if (!active) return
        setData(d)
        if (d.customer?.name) setSignedByName(d.customer.name)
      })
      .catch(e => active && setError(e?.message || 'Could not load Delivery Order'))
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [token])

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!
    const rect = c.getBoundingClientRect()
    return { x: ((e.clientX - rect.left) * c.width) / rect.width, y: ((e.clientY - rect.top) * c.height) / rect.height }
  }
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    if (!c) return
    c.setPointerCapture(e.pointerId)
    const ctx = c.getContext('2d')
    if (!ctx) return
    drawingRef.current = true
    const p = getPos(e)
    ctx.strokeStyle = '#0F172A'
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return
    const ctx = canvasRef.current.getContext('2d')
    if (!ctx) return
    const p = getPos(e)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    setHasStroke(true)
  }
  const onUp = () => { drawingRef.current = false }
  const clearSig = () => {
    const c = canvasRef.current
    if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setHasStroke(false)
  }

  const handleSubmit = async () => {
    if (!signedByName.trim()) {
      setActionError('Please enter the receiver name')
      return
    }
    setActionError('')
    setSubmitting(true)
    try {
      const signatureDataUrl = hasStroke && canvasRef.current ? canvasRef.current.toDataURL('image/png') : undefined
      const r = await fetch(`${API_URL}/public/pod/${encodeURIComponent(token)}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signedByName: signedByName.trim(),
          signedByPhone: signedByPhone.trim() || undefined,
          notes: notes.trim() || undefined,
          signatureDataUrl,
        }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.message || 'Failed to save Proof of Delivery')
      setData(j)
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : 'Could not submit signature')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', color: '#475569' }}>
        Loading Delivery Order…
      </div>
    )
  }

  if (error || !data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', padding: 20 }}>
        <div style={{ maxWidth: 420, width: '100%', background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 24, textAlign: 'center' }}>
          <AlertCircle size={32} color="#DC2626" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Delivery POD Unavailable</div>
          <div style={{ fontSize: 13.5, color: '#64748B' }}>{error || 'Invalid delivery link'}</div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F8FAFC', padding: '20px 14px 48px', color: '#0F172A' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ background: '#0F172A', color: '#FFFFFF', borderRadius: 14, padding: '20px 22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 12, color: '#A7F3D0', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Truck size={14} /> Proof of Delivery (POD) &amp; Gate Pass
              </div>
              <h1 style={{ margin: '4px 0 0', fontSize: 20, fontWeight: 700 }}>{data.org?.name || 'MYAN Group'}</h1>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{data.doNumber}</div>
              {data.gatePassNumber && <div style={{ fontSize: 12, color: '#CBD5E1' }}>Gate Pass: {data.gatePassNumber}</div>}
            </div>
          </div>
        </div>

        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Deliver To</div>
              <div style={{ fontWeight: 700, fontSize: 14, marginTop: 2 }}>{data.customer.company || data.customer.name || 'Customer'}</div>
              {data.deliveryAddress && <div style={{ fontSize: 12.5, color: '#475569', marginTop: 2 }}>{data.deliveryAddress}</div>}
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Transport &amp; Order</div>
              <div style={{ fontSize: 13, marginTop: 2 }}>SO: <strong>{data.soNumber || '—'}</strong>{data.lpoNumber ? ` · LPO: ${data.lpoNumber}` : ''}</div>
              <div style={{ fontSize: 12.5, color: '#475569' }}>Truck: {data.vehiclePlate || '—'} · Driver: {data.driverName || '—'}</div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', marginBottom: 8 }}>Delivered Equipment / Items</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.items.map((it, idx) => (
                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#F8FAFC', borderRadius: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{it.name}</div>
                    <div style={{ fontSize: 12, color: '#64748B' }}>
                      {it.sku ? `SKU: ${it.sku}` : ''}{it.serialNumbers ? ` · Serial: ${it.serialNumbers}` : ''}
                    </div>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#059669' }}>× {it.quantity}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {data.pod ? (
          <div style={{ background: '#ECFDF5', borderRadius: 12, border: '1px solid #86EFAC', padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065F46', fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
              <PackageCheck size={18} /> Delivery Confirmed &amp; E-Signed
            </div>
            <div style={{ fontSize: 13.5, color: '#0F172A' }}>
              Received by <strong>{data.pod.signedByName}</strong>
              {data.pod.signedByPhone ? ` (${data.pod.signedByPhone})` : ''} on{' '}
              {new Date(data.pod.signedAt).toLocaleString('en-GB')}
            </div>
            {data.pod.notes && <div style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>Notes: {data.pod.notes}</div>}
            {data.pod.signatureDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.pod.signatureDataUrl}
                alt="Customer POD Signature"
                style={{ marginTop: 12, maxHeight: 110, background: '#FFFFFF', borderRadius: 8, border: '1px solid #A7F3D0', padding: 8 }}
              />
            )}
          </div>
        ) : (
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Confirm Receipt of Goods</div>
            <div style={{ fontSize: 13, color: '#64748B', marginBottom: 14 }}>
              Sign below to confirm all machines/items were delivered in good condition.
            </div>
            {actionError && (
              <div style={{ padding: '10px 12px', borderRadius: 8, background: '#FEF2F2', color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>
                {actionError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Receiver Full Name *</label>
                <input value={signedByName} onChange={e => setSignedByName(e.target.value)} placeholder="Receiver name" style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Receiver Mobile</label>
                <input value={signedByPhone} onChange={e => setSignedByPhone(e.target.value)} placeholder="+971 50 000 0000" style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }} />
              </div>
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Condition / Delivery Remarks (optional)</label>
              <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Received complete and in good working order" style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }} />
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <PenTool size={13} /> Receiver Signature (finger or stylus)
                </label>
                <button type="button" onClick={clearSig} style={{ background: 'none', border: 'none', color: '#64748B', fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <RotateCcw size={12} /> Clear
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={660}
                height={150}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerLeave={onUp}
                style={{ width: '100%', height: 140, background: '#F8FAFC', border: '1.5px dashed #94A3B8', borderRadius: 10, touchAction: 'none', cursor: 'crosshair', display: 'block' }}
              />
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              style={{ width: '100%', display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, background: '#059669', color: '#FFFFFF', border: 'none', padding: '12px 20px', borderRadius: 10, fontSize: 14.5, fontWeight: 700, cursor: 'pointer', opacity: submitting ? 0.7 : 1 }}
            >
              <CheckCircle2 size={17} /> {submitting ? 'Confirming Delivery…' : 'Confirm Delivery & Sign POD'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
