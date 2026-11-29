'use client'

import { ReactNode, useEffect, useState, useId, isValidElement, cloneElement, ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes } from 'react'
import { create } from 'zustand'
import { Loader2, Search, X } from 'lucide-react'

// ── Buttons ─────────────────────────────────────

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'secondary',
  size,
  loading,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'lg' | 'icon'; loading?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`}
    >
      {loading && <Loader2 size={14} className="spin" />}
      {children}
    </button>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="spin" color="var(--icon-color)" />
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 24, color: 'var(--text-secondary)', fontSize: 13 }}>
      <Spinner size={16} /> {label}
    </div>
  )
}

// ── Brand ───────────────────────────────────────

export function Logo({ size = 32, radius }: { size?: number; radius?: number }) {
  const icon = Math.round(size * 0.56)
  return (
    <span className="logo-mark" style={{ width: size, height: size, borderRadius: radius ?? Math.round(size / 4) }} aria-hidden>
      <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-4.6A8.4 8.4 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" />
        <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
      </svg>
    </span>
  )
}

// ── Layout helpers ──────────────────────────────

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div style={{ minWidth: 0 }}>
        <h1 className="page-title">{title}</h1>
        {subtitle && <div className="page-subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  )
}

export function Card({ title, actions, children, className = '', style, bodyStyle, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties; bodyStyle?: CSSProperties; padded?: boolean }) {
  return (
    <section className={`card ${className}`} style={style}>
      {(title || actions) && (
        <div className="card-header">
          {title && <div className="card-title">{title}</div>}
          {actions && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{actions}</div>}
        </div>
      )}
      <div className={padded ? 'card-body' : ''} style={bodyStyle}>{children}</div>
    </section>
  )
}

export function StatCard({ label, value, sub, icon, onClick }: { label: ReactNode; value: ReactNode; sub?: ReactNode; icon?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <div className="stat-label">
        <span>{label}</span>
        {icon && <span className="stat-icon">{icon}</span>}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </>
  )
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="card card-interactive stat" style={{ width: '100%' }}>
        {inner}
      </button>
    )
  }
  return <div className="card stat">{inner}</div>
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {description && <div className="empty-desc">{description}</div>}
      {action && <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>{action}</div>}
    </div>
  )
}

export function Field({ label, hint, children, error }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; error?: string | null }) {
  const fieldId = useId()
  type ControlProps = { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling' }
  const control = isValidElement<ControlProps>(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type) ? children : null
  const controlId = control?.props.id || fieldId
  const helpId = `${fieldId}-help`
  return (
    <div className="field">
      {label && <label className="label" htmlFor={control ? controlId : undefined}>{label}</label>}
      {control ? cloneElement(control, { id: controlId, 'aria-describedby': [control.props['aria-describedby'], error || hint ? helpId : null].filter(Boolean).join(' ') || undefined, 'aria-invalid': error ? true : control.props['aria-invalid'] }) : children}
      {error ? <div id={helpId} className="hint" style={{ color: 'var(--danger)' }}>{error}</div> : hint ? <div id={helpId} className="hint">{hint}</div> : null}
    </div>
  )
}

export function SearchInput({ value, onChange, onClear, className = '', style, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void; onClear?: () => void; className?: string; style?: CSSProperties }) {
  return (
    <div className={`search ${className}`} style={style}>
      <Search size={15} />
      <input {...props} value={value} onChange={e => onChange(e.target.value)} />
      {value && (
        <button type="button" aria-label="Clear" onClick={() => (onClear ? onClear() : onChange(''))} style={{ background: 'none', border: 'none', padding: 0, display: 'flex', color: 'var(--icon-color)' }}>
          <X size={14} />
        </button>
      )}
    </div>
  )
}

export function Badge({ color = '#64748B', dot, children }: { color?: string; dot?: boolean; children: ReactNode }) {
  return (
    <span className="badge" style={{ background: `${color}1A`, color }}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  )
}

/** Deterministic, low-saturation tint for avatars so the UI stays calm. */
export function avatarTint(seed?: string | null) {
  const s = String(seed || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h)
  const hue = Math.abs(h) % 360
  // Lightness comes from CSS variables so the same tint works in dark mode
  return { background: `hsl(${hue} 30% var(--avatar-bg-l))`, color: `hsl(${hue} 36% var(--avatar-fg-l))` }
}

export function Avatar({ name, seed, size = 32, status, style }: { name?: string | null; seed?: string | null; size?: number; status?: string | null; style?: CSSProperties }) {
  const tint = avatarTint(seed || name)
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)), ...tint, ...style }}>
      {initials(name)}
      {status && <span className="avatar-status" style={{ background: status }} />}
    </span>
  )
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <div role="alert" className="callout callout-danger" style={{ marginBottom: 16, whiteSpace: 'pre-line' }}>
      {children}
    </div>
  )
}

export function Pagination({ page, totalPages, onChange, summary }: { page: number; totalPages: number; onChange: (p: number) => void; summary?: ReactNode }) {
  if (totalPages <= 1) return null
  return (
    <div className="table-footer">
      <span>{summary ?? `Page ${page} of ${totalPages}`}</span>
      <div style={{ display: 'flex', gap: 6 }}>
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
        <Button size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, items, ariaLabel, style }: { value: T; onChange: (v: T) => void; items: Array<{ id: T; label: ReactNode; count?: number }>; ariaLabel?: string; style?: CSSProperties }) {
  return (
    <div role="tablist" className="tabs" aria-label={ariaLabel} style={style}>
      {items.map(t => (
        <button key={t.id} type="button" role="tab" className="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}
          {typeof t.count === 'number' && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

// ── Modal ───────────────────────────────────────

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 520,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: width }}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="modal-title">{title}</h2>
            {description && <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{description}</div>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="icon-btn">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  )
}

// ── Confirm / prompt dialogs (replace window.confirm / window.prompt) ──

type DialogRequest = {
  title: string
  message?: ReactNode
  confirmLabel?: string
  danger?: boolean
  input?: { label?: string; placeholder?: string; initial?: string }
  resolve: (value: string | boolean | null) => void
}

// `seq` changes with every request so each dialog mounts with fresh input state
const useDialogStore = create<{ current: DialogRequest | null; seq: number; set: (d: DialogRequest | null) => void }>(set => ({
  current: null,
  seq: 0,
  set: current => set(s => ({ current, seq: s.seq + 1 })),
}))

export function confirmDialog(opts: { title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise(resolve => useDialogStore.getState().set({ ...opts, resolve: v => resolve(!!v) }))
}

export function promptDialog(opts: { title: string; message?: ReactNode; label?: string; placeholder?: string; initial?: string; confirmLabel?: string }): Promise<string | null> {
  return new Promise(resolve =>
    useDialogStore.getState().set({
      title: opts.title,
      message: opts.message,
      confirmLabel: opts.confirmLabel || 'Save',
      input: { label: opts.label, placeholder: opts.placeholder, initial: opts.initial },
      resolve: v => resolve(typeof v === 'string' ? v : null),
    }),
  )
}

export function DialogHost() {
  const current = useDialogStore(s => s.current)
  const seq = useDialogStore(s => s.seq)
  return current ? <Dialog key={seq} current={current} /> : null
}

function Dialog({ current }: { current: DialogRequest }) {
  const setCurrent = useDialogStore(s => s.set)
  const [value, setValue] = useState(current.input?.initial || '')

  const close = (result: string | boolean | null) => {
    current.resolve(result)
    setCurrent(null)
  }
  const submit = () => close(current.input ? value.trim() || null : true)

  return (
    <Modal
      open
      onClose={() => close(current.input ? null : false)}
      title={current.title}
      width={440}
      footer={
        <>
          <Button onClick={() => close(current.input ? null : false)}>Cancel</Button>
          <Button variant={current.danger ? 'danger' : 'primary'} onClick={submit} disabled={!!current.input && !value.trim()}>
            {current.confirmLabel || 'Confirm'}
          </Button>
        </>
      }
    >
      {current.message && <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55, marginBottom: current.input ? 16 : 0 }}>{current.message}</div>}
      {current.input && (
        <Field label={current.input.label}>
          <input
            autoFocus
            className="input"
            value={value}
            placeholder={current.input.placeholder}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && value.trim() && submit()}
          />
        </Field>
      )}
    </Modal>
  )
}

// ── Formatting helpers ──────────────────────────

export function formatPhone(phone?: string | null) {
  if (!phone) return ''
  const digits = String(phone).replace(/\D/g, '')
  if (!digits) return String(phone)
  if (digits.length === 11 && digits.startsWith('1')) return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`
  return `+${digits}`
}

export function formatDateTime(value?: string | Date | null) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatDate(value?: string | Date | null) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatMoney(value: number | null | undefined, currency = 'USD') {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0))
  } catch {
    return `${currency} ${Number(value || 0).toLocaleString()}`
  }
}

export function initials(name?: string | null, fallback = '?') {
  const n = String(name || '').trim()
  if (!n) return fallback
  if (/^\+?[\d\s-]+$/.test(n)) return n.replace(/\D/g, '').slice(-2) || fallback
  const parts = n.split(/\s+/).filter(Boolean)
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function timeAgo(value?: string | Date | null) {
  if (!value) return ''
  const diff = Date.now() - new Date(value).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
