'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail, Plus, RefreshCw, Trash2 } from 'lucide-react'
import api, { getErrorMessage } from '@/lib/api'
import { useHasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { Badge, Button, EmptyState, ErrorText, Field, Loading, Modal, confirmDialog, formatDate } from './ui'

interface MailboxAccount {
  id: string
  email: string
  displayName: string | null
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
  status: string
  lastSyncedAt?: string | null
  lastError?: string | null
  autoAssign: boolean
}

export default function MailboxSection() {
  const qc = useQueryClient()
  const isAdmin = useHasRole('ADMIN')
  const isManager = useHasRole('MANAGER')
  const [open, setOpen] = useState(false)

  const { data: boxes = [], isLoading } = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api.get<MailboxAccount[]>('/mailbox').then(r => r.data),
    enabled: isManager,
  })

  const sync = useMutation({
    mutationFn: (id: string) => api.post<{ imported: number }>(`/mailbox/${id}/sync`).then(r => r.data),
    onSuccess: d => {
      toast.success(`Mailbox synced (${d.imported} new email(s))`)
      qc.invalidateQueries({ queryKey: ['mailboxes'] })
      qc.invalidateQueries({ queryKey: ['conversations'] })
    },
    onError: e => {
      toast.error(e)
      qc.invalidateQueries({ queryKey: ['mailboxes'] })
    },
  })

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/mailbox/${id}`).then(r => r.data),
    onSuccess: () => {
      toast.success('Mailbox disconnected')
      qc.invalidateQueries({ queryKey: ['mailboxes'] })
    },
    onError: e => toast.error(e),
  })

  if (!isManager) return null

  return (
    <div style={{ marginTop: 32 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="section-title" style={{ marginBottom: 2 }}>
            <Mail size={16} /> Company Mailbox (IMAP / SMTP Unified Inbox)
          </h2>
          <p className="text-xs text-secondary">
            Connect your company&apos;s official sales email (e.g. info@company.com) to receive &amp; reply inside Inbox and send PDF quotations via email.
          </p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
            <Plus size={14} /> Connect Mailbox
          </Button>
        )}
      </div>

      {isLoading ? (
        <Loading />
      ) : !boxes.length ? (
        <div className="card">
          <EmptyState
            icon={<Mail size={20} />}
            title="No company mailbox connected"
            description="Connect your IMAP/SMTP mailbox so incoming sales emails auto-assign to salesmen in Inbox."
          />
        </div>
      ) : (
        <div className="card">
          {boxes.map(b => (
            <div key={b.id} className="list-row" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{b.displayName ? `${b.displayName} (${b.email})` : b.email}</span>
                  <Badge color={b.status === 'CONNECTED' ? '#16A34A' : b.status === 'UNVERIFIED' ? '#D97706' : '#DC2626'} dot>
                    {b.status === 'UNVERIFIED' ? 'UNVERIFIED (SMTP NOT CHECKED)' : b.status}
                  </Badge>
                  {b.autoAssign && <Badge color="#2563EB">Alternating Assign</Badge>}
                </div>
                <div className="text-xs text-secondary" style={{ marginTop: 3 }}>
                  IMAP {b.imapHost}:{b.imapPort} · SMTP {b.smtpHost}:{b.smtpPort}
                  {b.lastSyncedAt ? ` · Last synced ${formatDate(b.lastSyncedAt)}` : ''}
                </div>
                {b.lastError && <div className="text-xs text-danger" style={{ marginTop: 2 }}>{b.lastError}</div>}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Button size="sm" loading={sync.isPending && sync.variables === b.id} onClick={() => sync.mutate(b.id)}>
                  <RefreshCw size={13} /> Sync Now
                </Button>
                {isAdmin && (
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ color: 'var(--danger)' }}
                    title="Disconnect"
                    aria-label="Disconnect mailbox"
                    onClick={async () => (await confirmDialog({ title: `Disconnect ${b.email}?`, confirmLabel: 'Disconnect', danger: true })) && del.mutate(b.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {open && <ConnectMailboxModal onClose={() => setOpen(false)} />}
    </div>
  )
}

function ConnectMailboxModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [imapHost, setImapHost] = useState('')
  const [imapPort, setImapPort] = useState('993')
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('465')
  const [password, setPassword] = useState('')
  const [autoAssign, setAutoAssign] = useState(true)
  const [verifyConnection, setVerifyConnection] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () =>
      api.post('/mailbox', {
        email: email.trim(),
        displayName: displayName.trim() || undefined,
        imapHost: imapHost.trim(),
        imapPort: Number(imapPort || 993),
        smtpHost: smtpHost.trim(),
        smtpPort: Number(smtpPort || 465),
        password,
        autoAssign,
        verifyConnection,
      }).then(r => r.data),
    onSuccess: () => {
      toast.success('Company mailbox connected')
      qc.invalidateQueries({ queryKey: ['mailboxes'] })
      onClose()
    },
    onError: e => setError(getErrorMessage(e)),
  })

  const valid = email.includes('@') && imapHost.trim() && smtpHost.trim() && password.length > 0

  return (
    <Modal
      open
      onClose={onClose}
      title="Connect Company Mailbox"
      description="Enter IMAP & SMTP settings for your company sales email (e.g. info@myqequipment.com)."
      width={600}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            Connect Mailbox
          </Button>
        </>
      }
    >
      <ErrorText>{error}</ErrorText>
      <div className="form-row">
        <Field label="Mailbox Email"><input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="info@myqequipment.com" /></Field>
        <Field label="Display Name (optional)"><input className="input" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="MYQ Equipment Sales" /></Field>
      </div>
      <div className="form-row">
        <Field label="IMAP Host"><input className="input" value={imapHost} onChange={e => setImapHost(e.target.value)} placeholder="imap.gmail.com" /></Field>
        <Field label="IMAP Port"><input className="input tabular" type="number" value={imapPort} onChange={e => setImapPort(e.target.value)} /></Field>
      </div>
      <div className="form-row">
        <Field label="SMTP Host"><input className="input" value={smtpHost} onChange={e => setSmtpHost(e.target.value)} placeholder="smtp.gmail.com" /></Field>
        <Field label="SMTP Port"><input className="input tabular" type="number" value={smtpPort} onChange={e => setSmtpPort(e.target.value)} /></Field>
      </div>
      <Field label="Password / App Password"><input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" /></Field>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <label className="check"><input type="checkbox" checked={autoAssign} onChange={e => setAutoAssign(e.target.checked)} /> Auto-assign incoming emails alternately</label>
        <label className="check"><input type="checkbox" checked={verifyConnection} onChange={e => setVerifyConnection(e.target.checked)} /> Verify IMAP &amp; SMTP on save</label>
      </div>
    </Modal>
  )
}
