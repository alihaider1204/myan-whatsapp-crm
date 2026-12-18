'use client'

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import {
  LayoutGrid, MessageSquare, Users, Megaphone, FileText, Bot, BarChart3, Workflow,
  Puzzle, Receipt, Settings, LogOut, PanelLeftClose, PanelLeftOpen, ChevronDown, HelpCircle,
  UsersRound, Briefcase, Check, Clock, UserCheck, Wrench, ShieldCheck, LineChart,
  FileSpreadsheet, Search, Zap, type LucideIcon,
} from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore, authActions, hasRole } from '@/store/auth.store'
import { useUnreadCount } from '@/hooks/useConversations'
import { useSocketStore } from '@/store/socket.store'
import { toast } from '@/store/toast.store'
import { Avatar } from './ui'
import type { Role } from '@/types/api'

type NavItem = { icon: LucideIcon; label: string; path: string; minRole?: Role }
type NavSection = { id: string; section: string; railIcon: LucideIcon; defaultPath: string; items: NavItem[] }

const NAV: NavSection[] = [
  {
    id: 'sales',
    section: 'Sales & CRM',
    railIcon: LayoutGrid,
    defaultPath: '/dashboard',
    items: [
      { icon: LayoutGrid, label: 'Dashboard', path: '/dashboard' },
      { icon: MessageSquare, label: 'WhatsApp Inbox', path: '/inbox' },
      { icon: Users, label: 'Contacts', path: '/contacts' },
      { icon: Briefcase, label: 'Deals & Leads', path: '/crm' },
    ],
  },
  {
    id: 'commercial',
    section: 'Commercial & Service',
    railIcon: FileSpreadsheet,
    defaultPath: '/quotations',
    items: [
      { icon: FileSpreadsheet, label: 'Quotations & Finance', path: '/quotations' },
      { icon: Wrench, label: 'Service & AMC', path: '/service' },
    ],
  },
  {
    id: 'hr',
    section: 'People & UAE HR',
    railIcon: UsersRound,
    defaultPath: '/hr',
    items: [
      { icon: Clock, label: 'HR & Payroll', path: '/hr' },
      { icon: UserCheck, label: 'Recruitment', path: '/recruitment', minRole: 'MANAGER' },
    ],
  },
  {
    id: 'engage',
    section: 'Engage & AI',
    railIcon: Zap,
    defaultPath: '/automation',
    items: [
      { icon: Megaphone, label: 'Campaigns', path: '/campaigns', minRole: 'MANAGER' },
      { icon: FileText, label: 'Templates', path: '/templates' },
      { icon: Bot, label: 'Chatbot', path: '/chatbot' },
      { icon: Workflow, label: 'Automation', path: '/automation' },
    ],
  },
  {
    id: 'executive',
    section: 'Executive',
    railIcon: BarChart3,
    defaultPath: '/ceo',
    items: [
      { icon: ShieldCheck, label: 'CEO Monitor', path: '/ceo', minRole: 'MANAGER' },
      { icon: LineChart, label: 'Analytics', path: '/analytics' },
      { icon: BarChart3, label: 'Reports', path: '/reports' },
      { icon: UsersRound, label: 'Team & Roles', path: '/teams' },
      { icon: Puzzle, label: 'Integrations', path: '/integrations' },
      { icon: Receipt, label: 'Billing', path: '/billing', minRole: 'ADMIN' },
      { icon: Settings, label: 'Settings', path: '/settings' },
    ],
  },
]

interface SidebarProps {
  collapsed: boolean
  onCollapse: (v: boolean) => void
  mobileOpen: boolean
  onMobileClose: () => void
  isMobile: boolean
}

export default memo(function Sidebar({ collapsed, onCollapse, mobileOpen, onMobileClose, isMobile }: SidebarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const user = useAuthStore(s => s.user)
  const socketConnected = useSocketStore(s => s.connected)
  const { data: unread = 0 } = useUnreadCount()
  const { data: orgs = [] } = useQuery({
    queryKey: ['my-orgs'],
    queryFn: () => api.get('/auth/orgs').then(r => r.data as Array<{ id: string; name: string; role: string }>),
    staleTime: 5 * 60_000,
    meta: { silent: true },
  })

  const [wsOpen, setWsOpen] = useState(false)
  const [navFilter, setNavFilter] = useState('')
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
  const [loggingOut, setLoggingOut] = useState(false)
  const [switchingOrg, setSwitchingOrg] = useState(false)
  const wsRef = useRef<HTMLDivElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)

  const narrow = collapsed && !isMobile
  const orgName = user?.orgName || 'Workspace'
  const displayName = user ? `${user.firstName} ${user.lastName}`.trim() : 'User'
  const roleLabel = (user?.role || 'AGENT').charAt(0) + (user?.role || 'AGENT').slice(1).toLowerCase()
  const isActive = (path: string) => pathname === path || pathname.startsWith(path + '/')

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wsRef.current && !wsRef.current.contains(e.target as Node)) setWsOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault()
        if (narrow) onCollapse(false)
        setTimeout(() => filterRef.current?.focus(), 40)
      }
    }
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      window.removeEventListener('keydown', onKey)
    }
  }, [narrow, onCollapse])

  const go = (path: string) => {
    router.push(path)
    if (isMobile) onMobileClose()
  }

  const switchOrg = async (orgId: string) => {
    setWsOpen(false)
    if (orgId === user?.orgId || switchingOrg) return
    setSwitchingOrg(true)
    try {
      const targetName = orgs.find(o => o.id === orgId)?.name
      await authActions.switchOrg(orgId)
      toast.flash('success', targetName ? `Switched workspace to ${targetName}` : 'Workspace switched')
      window.location.assign(pathname || '/dashboard')
    } catch (err) {
      setSwitchingOrg(false)
      toast.error(err)
    }
  }

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    await authActions.logout()
    toast.flash('info', 'Signed out safely')
    window.location.replace('/login')
  }

  const filteredSections = useMemo(() => {
    const q = navFilter.trim().toLowerCase()
    return NAV.map(group => {
      const visible = group.items.filter(item => {
        if (item.minRole && !hasRole(user, item.minRole)) return false
        if (!q) return true
        const displayLabel = item.path === '/ceo' ? (hasRole(user, 'OWNER') ? 'CEO Monitor' : 'Team Monitor') : item.label
        return displayLabel.toLowerCase().includes(q) || group.section.toLowerCase().includes(q)
      })
      return { ...group, items: visible }
    }).filter(g => g.items.length > 0)
  }, [navFilter, user])

  const activeSectionId = useMemo(() => {
    for (const g of NAV) {
      if (g.items.some(i => pathname === i.path || pathname.startsWith(i.path + '/'))) return g.id
    }
    return 'sales'
  }, [pathname])

  const toggleSection = (id: string) =>
    setCollapsedSections(prev => ({ ...prev, [id]: !prev[id] }))

  return (
    <>
      {isMobile && mobileOpen && (
        <div onClick={onMobileClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', backdropFilter: 'blur(2px)', zIndex: 49 }} />
      )}
      <aside
        aria-label="Main navigation"
        className={`app-sidebar${mobileOpen ? ' open' : ''}`}
        style={{
          width: narrow ? 54 : 276,
          background: 'var(--sidebar-bg)',
          borderRight: '1px solid var(--sidebar-border)',
          display: 'flex',
          flexDirection: 'row',
          transition: 'width 0.18s ease, transform 0.2s ease',
          position: 'fixed',
          left: 0,
          top: 0,
          bottom: 0,
          zIndex: 50,
          overflow: 'hidden',
          transform: isMobile && !mobileOpen ? 'translateX(-100%)' : 'none',
        }}
      >
        {/* Far-Left Slim Icon Rail (54px) */}
        <div className="sidebar-rail" aria-label="Workspace sections">
          <button
            type="button"
            onClick={() => go('/dashboard')}
            title="MYAN Group CRM"
            aria-label="MYAN Group CRM Home"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              border: 'none',
              background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: 15,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px -2px rgba(5, 150, 105, 0.45)',
              marginBottom: 8,
              cursor: 'pointer',
            }}
          >
            M
          </button>

          {NAV.map(sec => {
            const RailIcon = sec.railIcon
            const isCurrentSec = activeSectionId === sec.id
            const firstPermitted = sec.items.find(i => !i.minRole || hasRole(user, i.minRole))
            if (!firstPermitted) return null
            return (
              <button
                key={sec.id}
                type="button"
                className="rail-btn"
                title={sec.section}
                aria-label={sec.section}
                aria-current={isCurrentSec ? 'true' : undefined}
                onMouseEnter={() => router.prefetch(firstPermitted.path)}
                onClick={() => {
                  setCollapsedSections(prev => ({ ...prev, [sec.id]: false }))
                  go(firstPermitted.path)
                }}
              >
                <RailIcon size={17} strokeWidth={1.9} />
              </button>
            )
          })}

          <div style={{ flex: 1 }} />

          <button
            type="button"
            className="rail-btn"
            title="Settings"
            aria-label="Settings"
            aria-current={isActive('/settings') ? 'true' : undefined}
            onMouseEnter={() => router.prefetch('/settings')}
            onClick={() => go('/settings')}
          >
            <Settings size={17} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="rail-btn"
            title="Help & support"
            aria-label="Help & support"
            aria-current={isActive('/help') ? 'true' : undefined}
            onClick={() => go('/help')}
          >
            <HelpCircle size={17} strokeWidth={1.9} />
          </button>
          {!isMobile && (
            <button
              type="button"
              className="rail-btn"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => onCollapse(!collapsed)}
            >
              {collapsed ? <PanelLeftOpen size={17} strokeWidth={1.9} /> : <PanelLeftClose size={17} strokeWidth={1.9} />}
            </button>
          )}
        </div>

        {/* Crisp Light Secondary Navigation Panel (222px) */}
        {!narrow && (
          <div className="sidebar-panel">
            {/* Workspace Switcher */}
            <div ref={wsRef} style={{ padding: '12px 12px 8px', position: 'relative' }}>
              <button
                type="button"
                onClick={() => setWsOpen(!wsOpen)}
                aria-expanded={wsOpen}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-subtle)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="truncate" style={{ display: 'block', fontSize: 12.75, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.25 }}>
                    {orgName}
                  </span>
                  <span className="truncate" style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 500, marginTop: 1 }}>
                    Enterprise
                  </span>
                </span>
                <ChevronDown size={14} style={{ color: 'var(--icon-color)', flexShrink: 0 }} />
              </button>

              {wsOpen && (
                <div className="dropdown" style={{ top: 'calc(100% - 2px)', left: 12, right: 12 }}>
                  {orgs.length > 1 && <div className="dropdown-label">Switch Company</div>}
                  {orgs.map(o => (
                    <button key={o.id} type="button" onClick={() => switchOrg(o.id)} className="dropdown-item" style={{ justifyContent: 'space-between' }}>
                      <span className="truncate">{o.name}</span>
                      {o.id === user?.orgId && <Check size={14} style={{ color: 'var(--primary)' }} />}
                    </button>
                  ))}
                  {orgs.length > 0 && <div className="dropdown-sep" />}
                  <button type="button" onClick={() => { setWsOpen(false); go('/settings') }} className="dropdown-item"><Settings size={14} /> Workspace settings</button>
                  <button type="button" onClick={() => { setWsOpen(false); go('/teams') }} className="dropdown-item"><UsersRound size={14} /> Manage team</button>
                </div>
              )}

              {/* Live Navigation Filter */}
              <div className="sidebar-filter" style={{ marginTop: 8 }}>
                <Search size={13} />
                <input
                  ref={filterRef}
                  value={navFilter}
                  onChange={e => setNavFilter(e.target.value)}
                  placeholder="Filter navigation…"
                  aria-label="Filter navigation"
                />
                {!navFilter && <kbd className="kbd" style={{ height: 17, fontSize: 10 }}>⌘/</kbd>}
              </div>
            </div>

            {/* Collapsible Section Tree */}
            <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {filteredSections.map(group => {
                const isGroupCollapsed = !navFilter.trim() && !!collapsedSections[group.id]
                return (
                  <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <button
                      type="button"
                      className="nav-section-btn"
                      aria-expanded={!isGroupCollapsed}
                      onClick={() => toggleSection(group.id)}
                    >
                      <span>{group.section}</span>
                      <ChevronDown
                        size={12}
                        style={{
                          transform: isGroupCollapsed ? 'rotate(-90deg)' : 'none',
                          transition: 'transform 0.14s ease',
                        }}
                      />
                    </button>
                    {!isGroupCollapsed &&
                      group.items.map(({ icon: Icon, label, path }) => {
                        const displayLabel = path === '/ceo' ? (hasRole(user, 'OWNER') ? 'CEO Monitor' : 'Team Monitor') : label
                        const active = isActive(path)
                        const badge = path === '/inbox' ? Math.min(unread, 99) : 0
                        return (
                          <button
                            key={path}
                            type="button"
                            onMouseEnter={() => router.prefetch(path)}
                            onClick={() => go(path)}
                            aria-current={active ? 'page' : undefined}
                            className="nav-item"
                          >
                            <Icon size={15} strokeWidth={1.9} />
                            <span className="truncate" style={{ flex: 1 }}>{displayLabel}</span>
                            {badge > 0 && <span className="nav-count">{badge}</span>}
                          </button>
                        )
                      })}
                  </div>
                )
              })}
              {filteredSections.length === 0 && (
                <div className="text-xs text-tertiary" style={{ padding: '14px 8px', textAlign: 'center' }}>
                  No matching pages
                </div>
              )}
            </nav>

            {/* Bottom Live Status Pill & User Footer */}
            <div style={{ padding: '8px 12px 12px', borderTop: '1px solid var(--sidebar-border)', display: 'grid', gap: 8 }}>
              <div className="sidebar-live-pill" title={socketConnected ? 'Real-time updates connected' : 'Connecting real-time sync…'}>
                <span
                  className="sidebar-live-dot"
                  style={socketConnected ? undefined : { background: '#D97706', boxShadow: '0 0 0 3px rgba(217,119,6,0.2)' }}
                />
                <span className="truncate">{socketConnected ? 'WhatsApp & CRM Live' : 'Syncing Workspace…'}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => go('/settings?section=profile')}
                  className="nav-item"
                  style={{ flex: 1, height: 38, padding: '0 6px' }}
                >
                  <Avatar name={displayName} seed={user?.id} size={28} />
                  <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <span className="truncate" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>{displayName}</span>
                    <span className="truncate" style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 400 }}>{roleLabel}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="icon-btn"
                  title="Log out"
                  aria-label="Log out"
                  style={{ opacity: loggingOut ? 0.6 : 1 }}
                >
                  <LogOut size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  )
})
