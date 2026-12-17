'use client'

import {
  Children, Fragment, ReactNode, useEffect, useMemo, useRef, useState, useId, isValidElement, cloneElement,
  ButtonHTMLAttributes, ChangeEvent, CSSProperties, InputHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { AlertCircle, Check, ChevronDown, Loader2, RefreshCw, Search, X } from 'lucide-react'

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

export function QueryErrorCard({
  title = 'Could not load data',
  message = 'Check your connection and try again.',
  onRetry,
}: {
  title?: string
  message?: string
  onRetry?: () => void
}) {
  return (
    <div className="card empty" role="alert">
      <div className="empty-icon" style={{ color: 'var(--danger)' }}>
        <AlertCircle size={20} />
      </div>
      <div className="empty-title">{title}</div>
      <div className="empty-desc">{message}</div>
      {onRetry && (
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'center' }}>
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw size={13} /> Retry
          </Button>
        </div>
      )}
    </div>
  )
}

export function Field({ label, hint, children, error }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; error?: string | null }) {
  const fieldId = useId()
  type ControlProps = { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling' }
  const control =
    isValidElement<ControlProps>(children) &&
    ((typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type)) || children.type === Select)
      ? children
      : null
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

// ── Custom Themed Select Dropdown ───────────────

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
  group?: string
}

export interface SelectProps {
  id?: string
  name?: string
  value?: string | number | readonly string[]
  defaultValue?: string | number
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void
  onValueChange?: (value: string) => void
  options?: SelectOption[]
  children?: ReactNode
  placeholder?: string
  searchable?: boolean
  disabled?: boolean
  required?: boolean
  className?: string
  style?: CSSProperties
  title?: string
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling'
}

function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeToText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeToText(node.props.children)
  return ''
}

function extractOptionsFromChildren(children: ReactNode, group?: string): SelectOption[] {
  const out: SelectOption[] = []
  Children.forEach(children, child => {
    if (!isValidElement<{ value?: string | number; label?: string; disabled?: boolean; children?: ReactNode }>(child)) return
    if (child.type === Fragment) {
      out.push(...extractOptionsFromChildren(child.props.children, group))
    } else if (child.type === 'optgroup') {
      out.push(...extractOptionsFromChildren(child.props.children, child.props.label || group))
    } else if (child.type === 'option') {
      const text = nodeToText(child.props.children).trim()
      const val = child.props.value !== undefined ? String(child.props.value) : text
      out.push({ value: val, label: text || val, disabled: !!child.props.disabled, group })
    }
  })
  return out
}

export function Select({
  id,
  name,
  value,
  defaultValue,
  onChange,
  onValueChange,
  options: optionsProp,
  children,
  placeholder,
  searchable,
  disabled,
  className = '',
  style,
  title,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: SelectProps) {
  const listboxId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIdx, setHighlightIdx] = useState(0)
  const [uncontrolled, setUncontrolled] = useState(() => (defaultValue != null ? String(defaultValue) : ''))
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number; minWidth: number; maxWidth: number }>({
    top: 0,
    left: 0,
    minWidth: 160,
    maxWidth: 360,
  })

  const parsedOptions = useMemo(
    () => (optionsProp ? optionsProp : extractOptionsFromChildren(children)),
    [optionsProp, children],
  )

  const currentValue = value !== undefined ? String(value ?? '') : uncontrolled
  const selectedOption = parsedOptions.find(o => o.value === currentValue)
  const showSearch = searchable ?? parsedOptions.length >= 10
  const isSmall = className.includes('input-sm')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return parsedOptions
    return parsedOptions.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q) || (o.group || '').toLowerCase().includes(q))
  }, [parsedOptions, query])

  const updatePosition = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const spaceBelow = vh - rect.bottom
    const spaceAbove = rect.top
    const flipUp = spaceBelow < 220 && spaceAbove > spaceBelow
    const vwCap = Math.max(150, vw - 24)
    const minWidth = Math.min(Math.max(rect.width, 150), vwCap)
    const alignRight = rect.left > vw / 2 && rect.right - 12 >= minWidth
    const vertical = flipUp ? { bottom: vh - rect.top + 4 } : { top: rect.bottom + 4 }
    if (alignRight) {
      const right = Math.max(12, vw - rect.right)
      const maxWidth = Math.max(minWidth, Math.min(vwCap, vw - right - 12))
      setPos({ ...vertical, right, minWidth, maxWidth })
    } else {
      const left = Math.max(12, Math.min(rect.left, vw - minWidth - 12))
      const maxWidth = Math.max(minWidth, Math.min(vwCap, vw - left - 12))
      setPos({ ...vertical, left, minWidth, maxWidth })
    }
  }

  useEffect(() => {
    if (!open) return
    const onDocMouseDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return
      setOpen(false)
      setQuery('')
    }
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setQuery('')
      triggerRef.current?.focus()
    }
    const onWindowChange = () => updatePosition()
    document.addEventListener('mousedown', onDocMouseDown)
    window.addEventListener('keydown', onDocKeyDown, true)
    window.addEventListener('resize', onWindowChange)
    window.addEventListener('scroll', onWindowChange, true)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      window.removeEventListener('keydown', onDocKeyDown, true)
      window.removeEventListener('resize', onWindowChange)
      window.removeEventListener('scroll', onWindowChange, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus())
    }
  }, [open, showSearch])

  const clampedIdx = filtered.length > 0 ? Math.min(highlightIdx, filtered.length - 1) : -1

  useEffect(() => {
    if (!open || clampedIdx < 0 || !listRef.current) return
    const opt = listRef.current.querySelector<HTMLElement>(`[data-opt-idx="${clampedIdx}"]`)
    opt?.scrollIntoView({ block: 'nearest' })
  }, [open, clampedIdx])

  const selectValue = (nextVal: string) => {
    if (value === undefined) setUncontrolled(nextVal)
    onValueChange?.(nextVal)
    if (onChange) {
      const synthetic = {
        target: { value: nextVal, name: name || '' },
        currentTarget: { value: nextVal, name: name || '' },
      } as ChangeEvent<HTMLSelectElement>
      onChange(synthetic)
    }
    setOpen(false)
    setQuery('')
    triggerRef.current?.focus()
  }

  const toggleOpen = () => {
    if (disabled) return
    if (open) {
      setOpen(false)
      setQuery('')
    } else {
      updatePosition()
      const idx = Math.max(0, parsedOptions.findIndex(o => o.value === currentValue))
      setHighlightIdx(idx)
      setQuery('')
      setOpen(true)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        toggleOpen()
      } else if (filtered.length > 0) {
        setHighlightIdx(i => (i + 1) % filtered.length)
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        toggleOpen()
      } else if (filtered.length > 0) {
        setHighlightIdx(i => (i - 1 + filtered.length) % filtered.length)
      }
    } else if (e.key === 'Enter' || (e.key === ' ' && !showSearch)) {
      if (open) {
        e.preventDefault()
        const target = clampedIdx >= 0 ? filtered[clampedIdx] : null
        if (target && !target.disabled) selectValue(target.value)
      } else {
        e.preventDefault()
        toggleOpen()
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setQuery('')
      triggerRef.current?.focus()
    } else if (e.key === 'Tab' && open) {
      setOpen(false)
      setQuery('')
    }
  }

  const displayLabel = selectedOption?.label ?? placeholder ?? parsedOptions[0]?.label ?? ''
  const isPlaceholder = !selectedOption || (selectedOption.value === '' && parsedOptions.length > 1)
  const extraClass = className
    .split(/\s+/)
    .filter(c => c && c !== 'input')
    .join(' ')

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        title={title || displayLabel}
        disabled={disabled}
        className={`ui-select-trigger${isSmall ? ' input-sm' : ''}${extraClass ? ` ${extraClass}` : ''}`}
        style={style}
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
      >
        <span className={`ui-select-label${isPlaceholder ? ' placeholder' : ''}`}>{displayLabel || 'Select…'}</span>
        <ChevronDown size={isSmall ? 13 : 14} className="ui-select-chevron" aria-hidden="true" />
      </button>

      {open && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || 'Options'}
            className="ui-select-menu"
            style={{
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              right: pos.right,
              minWidth: pos.minWidth,
              maxWidth: pos.maxWidth,
            }}
            onKeyDown={handleKeyDown}
          >
            {showSearch && (
              <div className="ui-select-search">
                <Search size={13} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={e => {
                    setQuery(e.target.value)
                    setHighlightIdx(0)
                  }}
                  placeholder="Search options…"
                  aria-label="Filter options"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => setQuery('')}
                    style={{ background: 'none', border: 'none', padding: 0, display: 'flex', color: 'var(--icon-color)', cursor: 'pointer' }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
            <div ref={listRef} className="ui-select-list">
              {filtered.length === 0 ? (
                <div className="ui-select-empty">No matching options</div>
              ) : (
                filtered.map((opt, idx) => {
                  const prevGroup = idx > 0 ? filtered[idx - 1].group : undefined
                  const showGroup = opt.group && opt.group !== prevGroup
                  const isSelected = opt.value === currentValue
                  return (
                    <Fragment key={`${opt.value}-${idx}`}>
                      {showGroup && <div className="ui-select-group">{opt.group}</div>}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-opt-idx={idx}
                        data-highlighted={idx === clampedIdx}
                        disabled={opt.disabled}
                        className="ui-select-option"
                        onMouseDown={e => e.preventDefault()}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        onClick={() => !opt.disabled && selectValue(opt.value)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.label}</span>
                        {isSelected && <Check size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                      </button>
                    </Fragment>
                  )
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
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
    <span className="badge" style={{ background: `${color}16`, color, border: `1px solid ${color}2B` }}>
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

const openModalStack: string[] = []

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
  const modalId = useId()

  useEffect(() => {
    if (!open) return
    openModalStack.push(modalId)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.ui-select-menu')) return
      if (openModalStack[openModalStack.length - 1] !== modalId) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const idx = openModalStack.lastIndexOf(modalId)
      if (idx !== -1) openModalStack.splice(idx, 1)
    }
  }, [open, onClose, modalId])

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
