'use client'

import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, QrCode, Cloud, RefreshCw, CheckCircle2 } from 'lucide-react'
import {
  useConnectWhatsapp,
  useWhatsappSetupInfo,
  useWhatsappQrStatus,
  useStartWhatsappQr,
  type WhatsappQrStatus,
} from '@/hooks/useOrg'
import { useSocketStore } from '@/store/socket.store'
import { toast } from '@/store/toast.store'
import { getErrorMessage } from '@/lib/api'
import { Badge, Button, ErrorText, Field, Loading, Modal } from './ui'

function CopyField({ label, value }: { label: string; value?: string }) {
  return (
    <Field label={label}>
      <div className="copy-field">
        <input className="input" readOnly value={value || ''} onFocus={e => e.target.select()} />
        <Button aria-label={`Copy ${label.toLowerCase()}`} onClick={() => value && navigator.clipboard.writeText(value).then(() => toast.success('Copied'))}><Copy size={14} /></Button>
      </div>
    </Field>
  )
}

/** Connect a WhatsApp number via WhatsApp Web QR Scan (no Meta approval) or Meta Cloud API. */
export default function WhatsAppConnect({ open, onClose, onConnected }: { open: boolean; onClose: () => void; onConnected?: () => void }) {
  const qc = useQueryClient()
  const socket = useSocketStore(s => s.socket)
  const { data: setup } = useWhatsappSetupInfo(open)
  const [mode, setMode] = useState<'qr' | 'meta'>('qr')

  // QR Scan state
  const [qrName, setQrName] = useState('')
  const [qrError, setQrError] = useState<string | null>(null)
  const startQr = useStartWhatsappQr()
  const { data: qrState } = useWhatsappQrStatus(open && mode === 'qr', open && mode === 'qr' ? 2000 : false)

  // Meta Cloud API state
  const connect = useConnectWhatsapp()
  const [form, setForm] = useState({ phoneNumberId: '', wabaId: '', accessToken: '', displayName: '', phoneNumber: '' })
  const [error, setError] = useState<string | null>(null)
  const isMock = setup?.provider === 'mock'

  useEffect(() => {
    if (!open || !socket) return
    const onQr = (snap: WhatsappQrStatus) => {
      qc.setQueryData(['whatsapp-qr-status'], snap)
      if (snap.status === 'CONNECTED') {
        qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] })
        toast.success(`WhatsApp linked${snap.phoneNumber ? ` (${snap.phoneNumber})` : ''}`)
        onConnected?.()
        onClose()
      }
    }
    socket.on('whatsapp:qr', onQr)
    return () => {
      socket.off('whatsapp:qr', onQr)
    }
  }, [open, socket, qc, onConnected, onClose])

  useEffect(() => {
    if (open && mode === 'qr' && qrState?.status === 'CONNECTED') {
      qc.invalidateQueries({ queryKey: ['whatsapp-accounts'] })
    }
  }, [open, mode, qrState?.status, qc])

  const handleStartQr = () => {
    setQrError(null)
    startQr.mutate(
      { displayName: qrName.trim() || undefined },
      { onError: e => setQrError(getErrorMessage(e)) },
    )
  }

  const submitMeta = () => {
    setError(null)
    connect.mutate(
      {
        phoneNumberId: form.phoneNumberId.trim(),
        wabaId: form.wabaId.trim(),
        accessToken: form.accessToken.trim(),
        displayName: form.displayName.trim() || undefined,
        phoneNumber: form.phoneNumber.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success('WhatsApp number connected')
          setForm({ phoneNumberId: '', wabaId: '', accessToken: '', displayName: '', phoneNumber: '' })
          onConnected?.()
          onClose()
        },
        onError: e => setError(getErrorMessage(e)),
      },
    )
  }

  const metaValid = form.phoneNumberId.trim() && form.wabaId.trim() && form.accessToken.trim() && (!isMock || form.phoneNumber.trim())

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Connect a WhatsApp number"
      description="Link your company's WhatsApp Business phone by scanning a QR code, or connect via Meta Cloud API."
      width={640}
      footer={
        mode === 'qr' ? (
          <>
            <Button onClick={onClose}>Close</Button>
            {qrState?.status !== 'CONNECTED' && (
              <Button variant="primary" onClick={handleStartQr} loading={startQr.isPending || qrState?.status === 'CONNECTING'}>
                <RefreshCw size={14} /> {qrState?.qrDataUrl ? 'Refresh QR' : 'Generate QR Code'}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={submitMeta} loading={connect.isPending} disabled={!metaValid}>Verify &amp; connect</Button>
          </>
        )
      }
    >
      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button type="button" role="tab" aria-selected={mode === 'qr'} className="tab" onClick={() => setMode('qr')}>
          <QrCode size={14} /> Scan QR Code (WhatsApp Web)
        </button>
        <button type="button" role="tab" aria-selected={mode === 'meta'} className="tab" onClick={() => setMode('meta')}>
          <Cloud size={14} /> Meta Cloud API
        </button>
      </div>

      {mode === 'qr' ? (
        <div>
          <ErrorText>{qrError || qrState?.lastError}</ErrorText>
          <Field label="Company / Label (optional)" hint="Shown in Integrations & Inbox for this WhatsApp line">
            <input
              className="input"
              value={qrName}
              onChange={e => setQrName(e.target.value)}
              placeholder="e.g. MYQ Equipment UAE Sales"
              disabled={qrState?.status === 'CONNECTED'}
            />
          </Field>

          {qrState?.status === 'CONNECTED' ? (
            <div className="callout callout-success" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={18} />
              <div>
                <div style={{ fontWeight: 600 }}>WhatsApp QR Linked ({qrState.phoneNumber})</div>
                <div className="text-xs">Ready for 2-way chat, outbound lead initiation, and PDF quotation delivery.</div>
              </div>
            </div>
          ) : qrState?.qrDataUrl ? (
            <div style={{ display: 'grid', justifyItems: 'center', gap: 12, padding: '16px 12px', border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <Badge color="#2563EB" dot>Waiting for WhatsApp scan…</Badge>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrState.qrDataUrl} alt="WhatsApp QR Code" style={{ width: 240, height: 240, borderRadius: 8, background: '#fff', padding: 8 }} />
              <ol style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6, paddingLeft: 18, margin: 0, textAlign: 'left', maxWidth: 420 }}>
                <li>Open <strong>WhatsApp</strong> or <strong>WhatsApp Business</strong> on your phone.</li>
                <li>Tap <strong>Settings → Linked Devices → Link a Device</strong>.</li>
                <li>Point your phone camera at this QR code to link immediately.</li>
              </ol>
            </div>
          ) : qrState?.status === 'CONNECTING' ? (
            <div style={{ padding: 24, textAlign: 'center' }}>
              <Loading />
              <div className="text-xs text-secondary" style={{ marginTop: 8 }}>Generating WhatsApp QR session…</div>
            </div>
          ) : (
            <div className="callout">
              Click <strong>Generate QR Code</strong> below to pair your WhatsApp Business phone without Meta Business Verification or message templates.
            </div>
          )}
        </div>
      ) : (
        <div>
          <ErrorText>{error}</ErrorText>
          <ol style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, paddingLeft: 18, margin: '0 0 16px' }}>
            <li>In <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className="link">Meta for Developers</a>, open your app → WhatsApp → API Setup.</li>
            <li>Copy the <strong>Phone number ID</strong> and <strong>WhatsApp Business Account ID</strong>.</li>
            <li>Create a <strong>permanent System User access token</strong> with <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code> permissions.</li>
            <li>Under WhatsApp → Configuration, set the webhook below and subscribe to <code>messages</code> and <code>message_template_status_update</code>.</li>
          </ol>
          {setup && (
            <div className="callout" style={{ marginBottom: 16 }}>
              <CopyField label="Callback URL" value={setup.webhookUrl} />
              <CopyField label="Verify token" value={setup.verifyToken} />
            </div>
          )}
          {isMock && <div className="callout callout-info" style={{ marginBottom: 16 }}>Development mode: messages are simulated and credentials are not checked with Meta.</div>}
          <div className="form-row">
            <Field label="Phone number ID"><input className="input" value={form.phoneNumberId} onChange={e => setForm({ ...form, phoneNumberId: e.target.value })} placeholder="1182888838252082" /></Field>
            <Field label="WhatsApp Business Account ID"><input className="input" value={form.wabaId} onChange={e => setForm({ ...form, wabaId: e.target.value })} placeholder="1665070271652311" /></Field>
          </div>
          <Field label="Access token"><input className="input" type="password" value={form.accessToken} onChange={e => setForm({ ...form, accessToken: e.target.value })} placeholder="EAAG…" autoComplete="off" /></Field>
          <div className="form-row">
            <Field label="Display name (optional)"><input className="input" value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} placeholder="Acme Support" /></Field>
            <Field label={isMock ? 'Phone number' : 'Phone number (optional)'} hint={isMock ? undefined : 'Filled automatically from Meta'}>
              <input className="input" value={form.phoneNumber} onChange={e => setForm({ ...form, phoneNumber: e.target.value })} placeholder="+1 555 123 4567" />
            </Field>
          </div>
        </div>
      )}
    </Modal>
  )
}
