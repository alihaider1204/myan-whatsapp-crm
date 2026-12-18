'use client'

import { memo, type ReactNode } from 'react'
import Link from 'next/link'
import { CheckCircle, Circle, ArrowRight, type LucideIcon } from 'lucide-react'
import { Avatar } from '@/components/ui'

/** Reusable smooth SVG sparkline for Hero KPI cards (zero chart library overhead). */
export const InlineSparkline = memo(function InlineSparkline({
  points,
  stroke = '#6EE7B7',
  width = 86,
  height = 36,
}: {
  points: number[]
  stroke?: string
  width?: number
  height?: number
}) {
  const safe = points.length >= 2 ? points : [10, 22, 18, 35, 30, 48]
  const min = Math.min(...safe)
  const max = Math.max(...safe)
  const span = max - min || 1
  const coords = safe.map((v, i) => {
    const x = 4 + (i / (safe.length - 1)) * (width - 10)
    const y = height - 6 - ((v - min) / span) * (height - 12)
    return [x, y] as const
  })
  const d = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const last = coords[coords.length - 1]

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d={d} stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="3.2" fill="#FFFFFF" stroke={stroke} strokeWidth="1.8" />
    </svg>
  )
})

/** Hero Dark-Emerald Gradient KPI Card (Card 1 in Reference Design). */
export const HeroSalesKpiCard = memo(function HeroSalesKpiCard({
  label,
  value,
  badgeText,
  footer,
  sparkPoints,
  onClick,
}: {
  label: string
  value: string
  badgeText?: string
  footer: string
  sparkPoints: number[]
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card card-interactive"
      style={{
        width: '100%',
        padding: '16px 18px',
        background: 'linear-gradient(135deg, #0D2922 0%, #0E4D3E 58%, #158063 100%)',
        color: '#FFFFFF',
        border: '1px solid rgba(255,255,255,0.12)',
        boxShadow: '0 8px 22px -10px rgba(13, 41, 34, 0.55)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
        <span style={{ fontSize: 12, fontWeight: 500, opacity: 0.88 }}>{label}</span>
        {badgeText && (
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'rgba(110, 231, 183, 0.2)',
              color: '#A7F3D0',
              whiteSpace: 'nowrap',
            }}
          >
            {badgeText}
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, width: '100%' }}>
        <div className="tabular" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.15 }}>
          {value}
        </div>
        <InlineSparkline points={sparkPoints} />
      </div>
      <div style={{ fontSize: 11.5, opacity: 0.85, textAlign: 'left' }}>{footer}</div>
    </button>
  )
})

/** Multi-Segment Pipeline Progress KPI Card (Card 2 in Reference Design). */
export const SegmentedBarKpiCard = memo(function SegmentedBarKpiCard({
  label,
  value,
  badgeText,
  segments,
  footer,
  onClick,
}: {
  label: string
  value: string
  badgeText?: string
  segments: Array<{ label: string; pct: number; color: string }>
  footer: string
  onClick?: () => void
}) {
  const totalPct = segments.reduce((s, x) => s + x.pct, 0)
  return (
    <button
      type="button"
      onClick={onClick}
      className="card card-interactive"
      style={{
        width: '100%',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)' }}>{label}</span>
        {badgeText && (
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'var(--primary-soft)',
              color: 'var(--primary-text)',
            }}
          >
            {badgeText}
          </span>
        )}
      </div>
      <div className="tabular" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--text-primary)', lineHeight: 1.15 }}>
        {value}
      </div>
      <div style={{ width: '100%', display: 'grid', gap: 5 }}>
        <div style={{ display: 'flex', height: 6, borderRadius: 99, overflow: 'hidden', background: 'var(--muted)', gap: 2 }}>
          {totalPct > 0 ? (
            segments.map(seg =>
              seg.pct > 0 ? (
                <span key={seg.label} style={{ width: `${seg.pct}%`, background: seg.color, borderRadius: 99 }} />
              ) : null,
            )
          ) : (
            <span style={{ width: '100%', background: 'var(--border)' }} />
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 10.5, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
          {segments.map(seg => (
            <span key={seg.label} className="tabular">{seg.label} {seg.pct}%</span>
          ))}
        </div>
      </div>
      <div className="text-xs text-secondary" style={{ textAlign: 'left' }}>{footer}</div>
    </button>
  )
})

/** Active Conversations KPI Card with Overlapping Team Avatar Stack (Card 3 in Reference Design). */
export const AvatarStackKpiCard = memo(function AvatarStackKpiCard({
  label,
  value,
  badgeText,
  avatars,
  footer,
  onClick,
}: {
  label: string
  value: string
  badgeText?: string
  avatars: Array<{ id: string; name: string }>
  footer: string
  onClick?: () => void
}) {
  const shown = avatars.slice(0, 4)
  const extra = Math.max(0, avatars.length - shown.length)
  return (
    <button
      type="button"
      onClick={onClick}
      className="card card-interactive"
      style={{
        width: '100%',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
        <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)' }}>{label}</span>
        {badgeText && (
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'var(--primary-soft)',
              color: 'var(--primary-text)',
              whiteSpace: 'nowrap',
            }}
          >
            {badgeText}
          </span>
        )}
      </div>
      <div className="tabular" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--text-primary)', lineHeight: 1.15 }}>
        {value}
      </div>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {shown.length > 0 ? (
          <>
            {shown.map((a, idx) => (
              <span key={a.id} style={{ marginLeft: idx === 0 ? 0 : -7, borderRadius: '50%', border: '2px solid var(--card)', display: 'inline-flex' }}>
                <Avatar name={a.name} seed={a.id} size={24} />
              </span>
            ))}
            {extra > 0 && (
              <span
                style={{
                  marginLeft: -5,
                  height: 24,
                  minWidth: 24,
                  padding: '0 6px',
                  borderRadius: 999,
                  background: 'var(--muted)',
                  border: '2px solid var(--card)',
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                +{extra}
              </span>
            )}
          </>
        ) : (
          <span className="text-xs text-tertiary">Active team online</span>
        )}
      </div>
      <div className="text-xs text-secondary" style={{ textAlign: 'left' }}>{footer}</div>
    </button>
  )
})

/** Action Required KPI Card with Semantic Tinted Status Pills (Card 4 in Reference Design). */
export const ActionPillsKpiCard = memo(function ActionPillsKpiCard({
  label,
  value,
  pills,
  footer,
  onClick,
}: {
  label: string
  value: string
  pills: Array<{ label: string; bg: string; color: string }>
  footer: string
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card card-interactive"
      style={{
        width: '100%',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', textAlign: 'left' }}>{label}</div>
      <div className="tabular" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--text-primary)', lineHeight: 1.15, textAlign: 'left' }}>
        {value}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {pills.map(p => (
          <span
            key={p.label}
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: 6,
              background: p.bg,
              color: p.color,
              whiteSpace: 'nowrap',
            }}
          >
            {p.label}
          </span>
        ))}
      </div>
      <div className="text-xs text-secondary" style={{ textAlign: 'left' }}>{footer}</div>
    </button>
  )
})

/** Compact 1-Line Workspace Setup Progress Strip (matches Reference Design). */
export const CompactSetupStrip = memo(function CompactSetupStrip({
  steps,
  continueHref,
}: {
  steps: Array<{ done: boolean; label: string; href: string }>
  continueHref: string
}) {
  const doneCount = steps.filter(s => s.done).length
  if (doneCount >= steps.length) return null
  return (
    <div className="card" style={{ padding: '12px 16px', marginBottom: 16, display: 'grid', gap: 9 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          Workspace Setup <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>· {doneCount} of {steps.length} complete</span>
        </div>
        <Link href={continueHref} className="link text-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          Continue setup <ArrowRight size={12} />
        </Link>
      </div>
      <div className="progress" style={{ height: 5 }}>
        <span style={{ width: `${Math.round((doneCount / steps.length) * 100)}%` }} />
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        {steps.map(s => (
          <Link
            key={s.label}
            href={s.href}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: s.done ? 500 : 500,
              color: s.done ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            {s.done ? <CheckCircle size={14} color="var(--primary)" /> : <Circle size={14} color="var(--border-strong)" />}
            <span>{s.label}</span>
          </Link>
        ))}
      </div>
    </div>
  )
})

/** Reusable Operations Pulse Metric Row. */
export const OperationsPulseRow = memo(function OperationsPulseRow({
  icon: Icon,
  color,
  label,
  sub,
  value,
  href,
}: {
  icon: LucideIcon
  color: string
  label: string
  sub: string
  value: ReactNode
  href: string
}) {
  return (
    <Link href={href} className="list-row" style={{ color: 'var(--text-primary)', padding: '11px 16px' }}>
      <span
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          background: `${color}15`,
          color,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Icon size={14} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.75, fontWeight: 600, lineHeight: 1.25 }}>{label}</div>
        <div className="text-xs text-secondary truncate" style={{ marginTop: 1 }}>{sub}</div>
      </div>
      <span className="tabular" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
        {value}
      </span>
    </Link>
  )
})
