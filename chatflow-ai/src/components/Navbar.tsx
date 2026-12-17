'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useRouter, usePathname } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import {
  Search, Bell, Moon, Sun, ChevronDown, Plus, MessageSquare, Users, Megaphone, Settings,
  CreditCard, HelpCircle, LogOut, User, Menu, FileText, ArrowRight, Briefcase, Wrench, FileSpreadsheet,
} from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore, authActions, hasRole } from '@/store/auth.store'
import { toast } from '@/store/toast.store'
import { useNotifications, useMarkAllRead, useMarkNotificationRead } from '@/hooks/useNotifications'
import { useUpdatePresence, useMembers } from '@/hooks/useOrg'
import { Avatar, formatPhone, timeAgo } from './ui'
import type { Contact, Notification, Paginated, Presence } from '@/types/api'

interface NavbarProps {
  sidebarWidth: number
  darkMode: boolean
  onDarkMode: (v: boolean) => void
  onOpenMenu: () => void
  isMobile: boolean
}

const PAGES = [
  { label: 'Dashboard', path: '/dashboard' },
  { label: 'Inbox (WhatsApp)', path: '/inbox' },
  { label: 'Contacts / Customers', path: '/contacts' },
  { label: 'CRM — Pipeline & Leads', path: '/crm' },
  { label: 'Follow-up & Tasks', path: '/crm?tab=tasks' },
  { label: 'Incoming Leads', path: '/crm?tab=incoming' },
  { label: 'Sales Targets', path: '/crm?tab=targets' },
  { label: 'Sales Commissions & Payouts', path: '/crm?tab=commissions' },
  { label: 'Quotations & Billing', path: '/quotations' },
  { label: 'Sales Orders, Gate Pass & POD', path: '/quotations?tab=orders' },
  { label: 'Commercial Invoices & AR', path: '/quotations?tab=invoices' },
  { label: 'Customer SOA, PDC & Credit Notes', path: '/quotations?tab=finance' },
  { label: 'UAE FTA VAT Return & ERP Export', path: '/quotations?tab=finance&sub=vat' },
  { label: 'UAE 9% Corporate Tax P&L Estimate', path: '/quotations?tab=finance&sub=corporate-tax' },
  { label: 'Bank Slips & UAE TRN Validator', path: '/quotations?tab=finance&sub=bank-slips' },
  { label: 'Procurement, Suppliers & Purchase Orders', path: '/quotations?tab=procurement' },
  { label: 'Warehouses & Stock Transfers', path: '/quotations?tab=inventory' },
  { label: 'Service & Maintenance', path: '/service' },
  { label: 'HR & Payroll', path: '/hr' },
  { label: 'My Payslip (PDF)', path: '/hr?tab=payslip' },
  { label: 'Expense Claims & Salary Advances', path: '/hr?tab=expenses' },
  { label: 'HR Employee Documents', path: '/hr?tab=documents' },
  { label: 'End-of-Service Settlement (EOSB)', path: '/hr?tab=extensions&sub=eosb' },
  { label: 'Company Asset Register', path: '/hr?tab=extensions&sub=assets' },
  { label: 'Public Holidays & Overtime', path: '/hr?tab=extensions&sub=overtime' },
  { label: 'UAE HR Letters (Salary Cert / NOC / Offer PDF)', path: '/hr?tab=parity&sub=letters' },
  { label: '30-Day Leave Accrual & Air Ticket Tracker', path: '/hr?tab=parity&sub=benefits' },
  { label: 'Company PRO & License Compliance Vault', path: '/hr?tab=parity&sub=pro-vault' },
  { label: 'Shift & Technician Roster Planner', path: '/hr?tab=parity&sub=roster' },
  { label: 'Recruitment & Talent Pool', path: '/recruitment' },
  { label: 'CEO Monitor', path: '/ceo' },
  { label: 'Reports & Sales Insights', path: '/reports' },
  { label: 'Analytics', path: '/analytics' },
  { label: 'Campaigns', path: '/campaigns' },
  { label: 'Templates', path: '/templates' },
  { label: 'Chatbot Builder', path: '/chatbot' },
  { label: 'Automation', path: '/automation' },
  { label: 'Team & Discount Rules', path: '/teams' },
  { label: 'Security & Permissions Matrix', path: '/teams?tab=security' },
  { label: 'Integrations', path: '/integrations' },
  { label: 'Company Tax / VAT / Bank Settings', path: '/settings?section=organization' },
  { label: 'CEO Weekly Executive Digest', path: '/settings?section=power&sub=digest' },
  { label: 'Internal @mentions & Activity Feed', path: '/settings?section=power&sub=mentions' },
  { label: 'Bulk Actions & Saved Filter Views', path: '/settings?section=power&sub=bulk' },
  { label: 'Custom Fields Builder', path: '/settings?section=power&sub=fields' },
  { label: 'Activity & Audit Logs', path: '/settings?section=audit' },
  { label: 'Billing', path: '/billing' },
  { label: 'Help', path: '/help' },
]

const PRESENCE: Array<{ value: Presence; label: string; color: string }> = [
  { value: 'ONLINE', label: 'Online', color: '#16A34A' },
  { value: 'BUSY', label: 'Busy', color: '#D97706' },
  { value: 'AWAY', label: 'Away', color: '#98A2B3' },
]

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Executive Dashboard',
  '/inbox': 'WhatsApp Inbox',
  '/contacts': 'Contacts & Accounts',
  '/crm': 'CRM Pipeline & Leads',
  '/quotations': 'Quotations, Orders & Finance',
  '/service': 'Service & Maintenance',
  '/hr': 'HR, Attendance & UAE Payroll',
  '/recruitment': 'Recruitment & Hiring',
  '/campaigns': 'Broadcast Campaigns',
  '/templates': 'WhatsApp Templates',
  '/chatbot': 'Chatbot Builder',
  '/automation': 'Workflow Automation',
  '/ceo': 'CEO Executive Monitor',
  '/analytics': 'Analytics',
  '/reports': 'Reports & Exports',
  '/teams': 'Team & Permissions',
  '/integrations': 'Integrations',
  '/billing': 'Subscription & Billing',
  '/settings': 'Workspace Settings',
  '/help': 'Help & Support',
}

export default function Navbar({ sidebarWidth, darkMode, onDarkMode, onOpenMenu, isMobile }: NavbarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const routeTitle = ROUTE_TITLES[pathname] || 'MYAN Group CRM'
  const user = useAuthStore(s => s.user)
  const { data: notifData } = useNotifications()
  const markAllRead = useMarkAllRead()
  const markRead = useMarkNotificationRead()
  const updatePresence = useUpdatePresence()
  const { data: members } = useMembers()

  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const debounced = useDebounced(query.trim(), 250)

  const notifRef = useRef<HTMLDivElement>(null)
  const profileRef = useRef<HTMLDivElement>(null)
  const quickRef = useRef<HTMLDivElement>(null)

  const notifications = notifData?.data || []
  const unread = notifData?.unread ?? notifications.filter(n => !n.isRead).length
  const myPresence = (members || []).find(m => m.userId === user?.id)?.presence || 'ONLINE'
  const presenceMeta = PRESENCE.find(p => p.value === myPresence) || { label: 'Offline', color: '#98A2B3' }

  const { data: contactResults, isFetching: searching } = useQuery({
    queryKey: ['global-search', debounced],
    queryFn: () => api.get<Paginated<Contact>>('/contacts', { params: { search: debounced, limit: 6 } }).then(r => r.data.data),
    enabled: searchOpen && debounced.length >= 2,
    meta: { silent: true },
  })

  const pages = useMemo(() => PAGES.filter(p => !query || p.label.toLowerCase().includes(query.toLowerCase())).slice(0, 8), [query])

  const paletteItems = useMemo(() => {
    const items: Array<{ key: string; kind: 'contact' | 'page'; label: string; sub?: string; path: string; seed?: string }> = []
    if (debounced.length >= 2 && contactResults?.length) {
      for (const c of contactResults) {
        items.push({
          key: `c-${c.id}`,
          kind: 'contact',
          label: c.name || formatPhone(c.phone),
          sub: c.phone && c.name ? formatPhone(c.phone) : undefined,
          path: `/contacts?open=${c.id}`,
          seed: c.id,
        })
      }
    }
    for (const p of pages) {
      items.push({ key: `p-${p.path}`, kind: 'page', label: p.label, path: p.path })
    }
    return items
  }, [debounced, contactResults, pages])

  const clampedPaletteIdx = paletteItems.length ? Math.min(selectedIdx, paletteItems.length - 1) : 0

  const displayName = user ? `${user.firstName} ${user.lastName}`.trim() : 'User'

  const closeSearch = () => {
    setSearchOpen(false)
    setQuery('')
    setSelectedIdx(0)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
      if (e.key === 'Escape') {
        setSearchOpen(false)
        setNotifOpen(false)
        setProfileOpen(false)
        setQuickOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (notifRef.current && !notifRef.current.contains(t)) setNotifOpen(false)
      if (profileRef.current && !profileRef.current.contains(t)) setProfileOpen(false)
      if (quickRef.current && !quickRef.current.contains(t)) setQuickOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const go = (path: string) => {
    setQuickOpen(false)
    setProfileOpen(false)
    closeSearch()
    setNotifOpen(false)
    router.push(path)
  }

  const openNotification = (n: Notification) => {
    if (!n.isRead) markRead.mutate(n.id)
    const d = (n.data || {}) as Record<string, unknown>
    if (typeof d.link === 'string' && d.link.startsWith('/')) go(d.link)
    else if (d.conversationId) go(`/inbox?c=${d.conversationId}`)
    else if (d.quotationId) go('/quotations')
    else if (d.employeeDocumentId) go('/hr?tab=documents')
    else if (d.reportType) go('/ceo')
    else if (d.campaignId) go('/campaigns')
    else if (d.taskId) go('/crm?tab=tasks')
    else if (d.templateId) go('/templates')
    else setNotifOpen(false)
  }

  return (
    <>
    <header
      className="app-navbar"
      style={{
        position: 'fixed', top: 0, right: 0, left: sidebarWidth, height: 58,
        background: 'color-mix(in srgb, var(--card) 92%, transparent)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
        borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', padding: isMobile ? '0 12px' : '0 24px', gap: 12,
        zIndex: 40, transition: 'left 0.2s ease',
      }}
    >
      {isMobile && (
        <button type="button" aria-label="Open menu" onClick={onOpenMenu} className="icon-btn">
          <Menu size={18} />
        </button>
      )}

      {!isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexShrink: 1 }}>
          <span className="text-xs text-tertiary truncate" style={{ maxWidth: 160 }}>{user?.orgName || 'Workspace'}</span>
          <span className="text-xs text-tertiary">/</span>
          <span className="truncate" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{routeTitle}</span>
        </div>
      )}

      <div style={{ flex: 1 }} />

      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        aria-label="Search contacts or jump to a page"
        className="search"
        style={{
          flex: isMobile ? '0 0 auto' : '0 1 340px',
          width: isMobile ? 'auto' : 320,
          cursor: 'pointer',
          textAlign: 'left',
          minWidth: 0,
          boxShadow: 'none',
          background: 'var(--bg-subtle)',
          padding: isMobile ? '0 10px' : undefined,
        }}
      >
        <Search size={15} />
        {!isMobile && <span className="truncate" style={{ fontSize: 13, color: 'var(--text-tertiary)', flex: 1 }}>Search contacts, quotes, HR…</span>}
        {!isMobile && <kbd className="kbd">⌘K</kbd>}
      </button>

      <div ref={quickRef} style={{ position: 'relative' }}>
        <button type="button" onClick={() => setQuickOpen(!quickOpen)} className="btn btn-primary" aria-label="Quick create" aria-expanded={quickOpen} style={{ paddingRight: 10 }}>
          <Plus size={15} />
          {!isMobile && <span>Quick New</span>}
          <ChevronDown size={13} style={{ opacity: 0.85 }} />
        </button>
        {quickOpen && (
          <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: 0, width: 244 }}>
            <div className="dropdown-label">Sales &amp; Operations</div>
            {[
              { icon: FileSpreadsheet, label: 'New quotation', path: '/quotations' },
              { icon: Briefcase, label: 'New CRM deal', path: '/crm' },
              { icon: Users, label: 'Add contact', path: '/contacts?new=1' },
              { icon: MessageSquare, label: 'New WhatsApp chat', path: '/inbox?new=1' },
              { icon: Wrench, label: 'Log service ticket', path: '/service' },
            ].map(({ icon: Icon, label, path }) => (
              <button key={label} type="button" onClick={() => go(path)} className="dropdown-item">
                <Icon size={15} /> {label}
              </button>
            ))}
            {hasRole(user, 'MANAGER') && (
              <>
                <div className="dropdown-sep" />
                <div className="dropdown-label">HR &amp; Campaigns</div>
                <button type="button" onClick={() => go('/hr?tab=parity&sub=letters')} className="dropdown-item">
                  <FileText size={15} /> Issue UAE HR letter
                </button>
                <button type="button" onClick={() => go('/campaigns?new=1')} className="dropdown-item">
                  <Megaphone size={15} /> Create campaign
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <button type="button" onClick={() => onDarkMode(!darkMode)} className="icon-btn" title={darkMode ? 'Light mode' : 'Dark mode'} aria-label="Toggle dark mode">
        {darkMode ? <Sun size={17} /> : <Moon size={17} />}
      </button>

      <div ref={notifRef} style={{ position: 'relative' }}>
        <button type="button" onClick={() => setNotifOpen(!notifOpen)} className="icon-btn" aria-label={`Notifications (${unread} unread)`}>
          <Bell size={17} />
          {unread > 0 && (
            <span style={{ position: 'absolute', top: 5, right: 5, width: 8, height: 8, borderRadius: '50%', background: 'var(--danger)', border: '2px solid var(--background)' }} />
          )}
        </button>
        {notifOpen && (
          <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: isMobile ? -90 : 0, width: 360, maxWidth: 'calc(100vw - 24px)', maxHeight: 460, overflow: 'auto', padding: 0 }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, background: 'var(--card)', zIndex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                Notifications
                {unread > 0 && <span style={{ marginLeft: 8, fontWeight: 400, color: 'var(--text-secondary)' }}>{unread} unread</span>}
              </div>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={() => markAllRead.mutate(undefined, { onSuccess: () => toast.success('All notifications marked as read') })}
                  className="btn btn-ghost btn-sm"
                >
                  Mark all read
                </button>
              )}
            </div>
            {notifications.length === 0 && <div style={{ padding: 32, textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>You&apos;re all caught up</div>}
            {notifications.map(n => (
              <button
                key={n.id}
                type="button"
                onClick={() => openNotification(n)}
                style={{ width: '100%', padding: '11px 16px', borderBottom: '1px solid var(--border)', background: 'transparent', display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', border: 'none', textAlign: 'left' }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--muted)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <span style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: !n.isRead ? 'var(--primary)' : 'transparent', marginTop: 7 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, color: 'var(--text-primary)', fontWeight: !n.isRead ? 600 : 400 }}>{n.title}</span>
                  {n.body && <span className="truncate" style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginTop: 1 }}>{n.body}</span>}
                  <span style={{ display: 'block', fontSize: 11, color: 'var(--text-tertiary)', marginTop: 3 }}>{timeAgo(n.createdAt)} ago</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div ref={profileRef} style={{ position: 'relative' }}>
        <button type="button" onClick={() => setProfileOpen(!profileOpen)} className="icon-btn" style={{ width: 'auto', padding: '0 4px', gap: 6 }} aria-label="Account menu" aria-expanded={profileOpen}>
          <Avatar name={displayName} seed={user?.id} size={28} status={presenceMeta.color} />
          {!isMobile && <ChevronDown size={13} />}
        </button>
        {profileOpen && (
          <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: 0, width: 240 }}>
            <div style={{ padding: '8px 10px 10px', display: 'flex', gap: 10, alignItems: 'center' }}>
              <Avatar name={displayName} seed={user?.id} size={32} />
              <div style={{ minWidth: 0 }}>
                <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{displayName}</div>
                <div className="truncate" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{user?.email}</div>
              </div>
            </div>
            <div className="dropdown-sep" />
            <div className="dropdown-label">Status</div>
            {PRESENCE.map(p => (
              <button
                key={p.value}
                type="button"
                onClick={() => {
                  if (myPresence !== p.value) {
                    updatePresence.mutate(p.value, { onSuccess: () => toast.info(`Status set to ${p.label}`) })
                  }
                  setProfileOpen(false)
                }}
                className="dropdown-item"
                style={{ fontWeight: myPresence === p.value ? 600 : 400 }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color, marginLeft: 3, marginRight: 3 }} /> {p.label}
              </button>
            ))}
            <div className="dropdown-sep" />
            {[
              { label: 'Profile', path: '/settings?section=profile', icon: User },
              { label: 'Settings', path: '/settings', icon: Settings },
              ...(hasRole(user, 'ADMIN') ? [{ label: 'Billing', path: '/billing', icon: CreditCard }] : []),
              { label: 'Help & support', path: '/help', icon: HelpCircle },
            ].map(({ label, path, icon: Icon }) => (
              <button key={label} type="button" onClick={() => go(path)} className="dropdown-item">
                <Icon size={14} /> {label}
              </button>
            ))}
            <div className="dropdown-sep" />
            <button
              type="button"
              onClick={async () => {
                setProfileOpen(false)
                await authActions.logout()
                toast.flash('info', 'Signed out safely')
                window.location.href = '/login'
              }}
              className="dropdown-item dropdown-item-danger"
            >
              <LogOut size={14} /> Log out
            </button>
          </div>
        )}
      </div>
    </header>

      {searchOpen && typeof document !== 'undefined' && createPortal(
        <div className="modal-backdrop" style={{ alignItems: 'flex-start', paddingTop: isMobile ? 16 : 96 }} onMouseDown={e => e.target === e.currentTarget && closeSearch()}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Quick search" style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <Search size={17} color="var(--icon-color)" />
              <input
                autoFocus
                value={query}
                onChange={e => {
                  setQuery(e.target.value)
                  setSelectedIdx(0)
                }}
                placeholder="Search contacts or jump to any module (↑↓ to navigate, Enter to open)…"
                style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, color: 'var(--text-primary)', background: 'transparent', minWidth: 0 }}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setSelectedIdx(i => (paletteItems.length ? (i + 1) % paletteItems.length : 0))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setSelectedIdx(i => (paletteItems.length ? (i - 1 + paletteItems.length) % paletteItems.length : 0))
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    const active = paletteItems[clampedPaletteIdx]
                    if (active) go(active.path)
                  }
                }}
              />
              <kbd className="kbd" style={{ cursor: 'pointer' }} onClick={closeSearch}>Esc</kbd>
            </div>
            <div style={{ padding: 6, maxHeight: 420, overflowY: 'auto' }}>
              {debounced.length >= 2 && (
                <>
                  <div className="dropdown-label">Contacts {searching && '…'}</div>
                  {(contactResults || []).map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseEnter={() => setSelectedIdx(idx)}
                      onClick={() => go(`/contacts?open=${c.id}`)}
                      className="dropdown-item"
                      style={{
                        padding: '8px 10px',
                        background: clampedPaletteIdx === idx ? 'var(--primary-soft)' : undefined,
                        color: clampedPaletteIdx === idx ? 'var(--primary-text)' : undefined,
                      }}
                    >
                      <Avatar name={c.name || formatPhone(c.phone)} seed={c.id} size={24} />
                      <span style={{ fontWeight: 500 }}>{c.name || formatPhone(c.phone)}</span>
                      {c.phone && c.name && <span style={{ color: 'var(--text-secondary)', marginLeft: 'auto', fontSize: 12 }}>{formatPhone(c.phone)}</span>}
                    </button>
                  ))}
                  {!searching && !contactResults?.length && <div style={{ padding: '6px 10px 10px', fontSize: 13, color: 'var(--text-secondary)' }}>No contacts found</div>}
                </>
              )}
              <div className="dropdown-label">Jump to Module</div>
              {pages.map((item, idx) => {
                const flatIdx = (debounced.length >= 2 ? (contactResults?.length || 0) : 0) + idx
                const active = clampedPaletteIdx === flatIdx
                return (
                  <button
                    key={item.path}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(flatIdx)}
                    onClick={() => go(item.path)}
                    className="dropdown-item"
                    style={{
                      padding: '8px 10px',
                      background: active ? 'var(--primary-soft)' : undefined,
                      color: active ? 'var(--primary-text)' : undefined,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <ArrowRight size={14} style={{ color: active ? 'var(--primary)' : undefined }} />
                    {item.label}
                  </button>
                )
              })}
              {!pages.length && <div style={{ padding: '6px 10px 10px', fontSize: 13, color: 'var(--text-secondary)' }}>No pages match</div>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
