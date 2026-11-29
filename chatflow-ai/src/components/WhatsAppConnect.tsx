'use client'

import { useState } from 'react'
import { Copy } from 'lucide-react'
import { useConnectWhatsapp, useWhatsappSetupInfo } from '@/hooks/useOrg'
import { toast } from '@/store/toast.store'
import { getErrorMessage } from '@/lib/api'
import { Button, ErrorText, Field, Modal } from './ui'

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

/** Connect a WhatsApp Cloud API number with credentials from Meta Business Suite. */
export default function WhatsAppConnect({ open, onClose, onConnected }: { open: boolean; onClose: () => void; onConnected?: () => void }) {
  const { data: setup } = useWhatsappSetupInfo(open)
  const connect = useConnectWhatsapp()
  const [form, setForm] = useState({ phoneNumberId: '', wabaId: '', accessToken: '', displayName: '', phoneNumber: '' })
  const [error, setError] = useState<string | null>(null)
  const isMock = setup?.provider === 'mock'

  const submit = () => {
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

  const valid = form.phoneNumberId.trim() && form.wabaId.trim() && form.accessToken.trim() && (!isMock || form.phoneNumber.trim())

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Connect a WhatsApp number"
      description="Use the credentials from your WhatsApp Business Platform app in Meta for Developers."
      width={640}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit} loading={connect.isPending} disabled={!valid}>Verify & connect</Button></>}
    >
      <ErrorText>{error}</ErrorText>
      <ol style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, paddingLeft: 18, margin: '0 0 16px' }}>
        <li>In <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="link">Meta for Developers</a>, open your app → WhatsApp → API Setup.</li>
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
    </Modal>
  )
}
