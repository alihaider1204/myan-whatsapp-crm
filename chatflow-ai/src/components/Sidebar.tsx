'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import {
  LayoutDashboard, MessageSquare, Users, Megaphone, FileText, Bot, BarChart3, Workflow,
  Puzzle, Receipt, Settings, LogOut, PanelLeftClose, PanelLeftOpen, ChevronsUpDown, HelpCircle,
  UsersRound, Briefcase, Check, Clock, UserCheck, Wrench, ShieldCheck, LineChart, FileSpreadsheet, type LucideIcon,
} from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore, authActions, hasRole } from '@/store/auth.store'
import { useUnreadCount } from '@/hooks/useConversations'
import { toast } from '@/store/toast.store'
import { Avatar, Logo } from './ui'
import type { Role } from '@/types/api'

type NavItem = { icon: LucideIcon; label: string; path: string; minRole?: Role }

const NAV: Array<{ section?: string; items: NavItem[] }> = [
  {
    section: 'Sales & CRM',
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
      { icon: MessageSquare, label: 'WhatsApp Inbox', path: '/inbox' },
      { icon: Users, label: 'Contacts', path: '/contacts' },
      { icon: Briefcase, label: 'Deals & Leads', path: '/crm' },
    ],
  },
  {
    section: 'Commercial & Service',
    items: [
      { icon: FileSpreadsheet, label: 'Quotations & Finance', path: '/quotations' },
      { icon: Wrench, label: 'Service & AMC', path: '/service' },
    ],
  },
  {
    section: 'People & UAE HR',
    items: [
      { icon: Clock, label: 'HR & Payroll', path: '/hr' },
      { icon: UserCheck, label: 'Recruitment', path: '/recruitment', minRole: 'MANAGER' },
    ],
  },
  {
    section: 'Engage & AI',
    items: [
      { icon: Megaphone, label: 'Campaigns', path: '/campaigns', minRole: 'MANAGER' },
      { icon: FileText, label: 'Templates', path: '/templates' },
      { icon: Bot, label: 'Chatbot', path: '/chatbot' },
      { icon: Workflow, label: 'Automation', path: '/automation' },
    ],
  },
  {
    section: 'Executive & Admin',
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

export default function Sidebar({ collapsed, onCollapse, mobileOpen, onMobileClose, isMobile }: SidebarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const user = useAuthStore(s => s.user)
  const { data: unread = 0 } = useUnreadCount()
  const { data: orgs = [] } = useQuery({
    queryKey: ['my-orgs'],
    queryFn: () => api.get('/auth/orgs').then(r => r.data as Array<{ id: string; name: string; role: string }>),
    staleTime: 5 * 60_000,
    meta: { silent: true },
  })
  const [wsOpen, setWsOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const wsRef = useRef<HTMLDivElement>(null)

  const narrow = collapsed && !isMobile
  const orgName = user?.orgName || 'Workspace'
  const displayName = user ? `${user.firstName} ${user.lastName}`.trim() : 'User'
  const roleLabel = (user?.role || 'AGENT').charAt(0) + (user?.role || 'AGENT').slice(1).toLowerCase()
  const isActive = (path: string) => pathname === path || pathname.startsWith(path + '/')

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wsRef.current && !wsRef.current.contains(e.target as Node)) setWsOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const go = (path: string) => {
    router.push(path)
    if (isMobile) onMobileClose()
  }

  const [switchingOrg, setSwitchingOrg] = useState(false)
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

  const renderItem = ({ icon: Icon, label, path }: NavItem) => {
    const displayLabel = path === '/ceo' ? (hasRole(user, 'OWNER') ? 'CEO Monitor' : 'Team Monitor') : label
    const active = isActive(path)
    const badge = path === '/inbox' ? Math.min(unread, 99) : 0
    return (
      <button
        key={path}
        type="button"
        onClick={() => go(path)}
        title={narrow ? displayLabel : undefined}
        aria-current={active ? 'page' : undefined}
        className={`nav-item ${narrow ? 'nav-item-narrow' : ''}`}
      >
        <Icon size={17} strokeWidth={1.9} />
        {!narrow && <span className="truncate" style={{ flex: 1 }}>{displayLabel}</span>}
        {!narrow && badge > 0 && <span className="nav-count">{badge}</span>}
        {narrow && badge > 0 && <span className="nav-dot" />}
      </button>
    )
  }

  return (
    <>
      {isMobile && mobileOpen && (
        <div onClick={onMobileClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', zIndex: 49 }} />
      )}
      <aside
        aria-label="Main navigation"
        className={`app-sidebar${mobileOpen ? ' open' : ''}`}
        style={{
          width: narrow ? 66 : 254,
          background: 'var(--sidebar-bg)',
          borderRight: '1px solid var(--sidebar-border)',
          display: 'flex',
          flexDirection: 'column',
          transition: 'width 0.2s ease, transform 0.2s ease',
          position: 'fixed', left: 0, top: 0, bottom: 0, zIndex: 50,
          overflow: 'hidden',
          transform: isMobile && !mobileOpen ? 'translateX(-100%)' : 'none',
        }}
      >
        {/* Workspace switcher / brand */}
        <div ref={wsRef} style={{ padding: narrow ? '14px 12px 10px' : '14px 12px 10px', position: 'relative', borderBottom: '1px solid var(--sidebar-border)' }}>
          <button
            type="button"
            onClick={() => !narrow && setWsOpen(!wsOpen)}
            aria-expanded={wsOpen}
            aria-label={narrow ? orgName : undefined}
            title={narrow ? orgName : undefined}
            className="nav-item"
            style={{
              height: 48,
              padding: narrow ? 0 : '0 10px',
              justifyContent: narrow ? 'center' : 'flex-start',
              gap: 10,
              border: narrow ? 'none' : '1px solid var(--sidebar-border)',
              background: narrow ? 'transparent' : 'var(--sidebar-surface)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <Logo size={28} />
            {!narrow && (
              <>
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <span className="truncate" style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#F8FAFC', lineHeight: 1.25 }}>{orgName}</span>
                  <span className="truncate" style={{ display: 'block', fontSize: 11, color: '#94A3B8', fontWeight: 500 }}>MYAN Group CRM</span>
                </span>
                <ChevronsUpDown size={14} style={{ color: '#94A3B8' }} />
              </>
            )}
          </button>
          {wsOpen && !narrow && (
            <div className="dropdown" style={{ top: 'calc(100% - 4px)', left: 12, right: 12 }}>
              {orgs.length > 1 && <div className="dropdown-label">Workspaces</div>}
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
        </div>

        <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '4px 12px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {NAV.map((group, gi) => {
            const items = group.items.filter(item => !item.minRole || hasRole(user, item.minRole))
            if (!items.length) return null
            return (
              <div key={group.section || gi} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {group.section && !narrow && <div className="nav-section">{group.section}</div>}
                {group.section && narrow && <div style={{ height: 1, background: 'var(--sidebar-border)', margin: '8px 10px' }} />}
                {items.map(renderItem)}
              </div>
            )
          })}
        </nav>

        <div style={{ padding: '8px 12px 12px', borderTop: '1px solid var(--sidebar-border)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <button type="button" onClick={() => go('/help')} title={narrow ? 'Help' : undefined} aria-current={isActive('/help') ? 'page' : undefined} className={`nav-item ${narrow ? 'nav-item-narrow' : ''}`}>
            <HelpCircle size={17} strokeWidth={1.9} />
            {!narrow && <span>Help & support</span>}
          </button>
          {!isMobile && (
            <button type="button" onClick={() => onCollapse(!collapsed)} className={`nav-item ${narrow ? 'nav-item-narrow' : ''}`} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
              {collapsed ? <PanelLeftOpen size={17} strokeWidth={1.9} /> : <PanelLeftClose size={17} strokeWidth={1.9} />}
              {!narrow && <span>Collapse</span>}
            </button>
          )}
          <div style={{ height: 1, background: 'var(--sidebar-border)', margin: '6px 0' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: narrow ? 0 : '2px', justifyContent: narrow ? 'center' : 'flex-start' }}>
            <button
              type="button"
              onClick={() => go('/settings?section=profile')}
              title={narrow ? displayName : 'Your profile'}
              className="nav-item"
              style={{ flex: narrow ? undefined : 1, height: 42, padding: narrow ? 0 : '0 8px', width: narrow ? 40 : undefined, justifyContent: narrow ? 'center' : 'flex-start', background: narrow ? 'transparent' : 'var(--sidebar-surface)', borderRadius: 'var(--radius)' }}
            >
              <Avatar name={displayName} seed={user?.id} size={28} />
              {!narrow && (
                <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <span className="truncate" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#F8FAFC', lineHeight: 1.25 }}>{displayName}</span>
                  <span className="truncate" style={{ display: 'block', fontSize: 11, color: '#94A3B8', fontWeight: 500 }}>{roleLabel}</span>
                </span>
              )}
            </button>
            {!narrow && (
              <button type="button" onClick={handleLogout} disabled={loggingOut} className="icon-btn" title="Log out" aria-label="Log out" style={{ opacity: loggingOut ? 0.6 : 1 }}>
                <LogOut size={15} />
              </button>
            )}
          </div>
          {narrow && (
            <button type="button" onClick={handleLogout} disabled={loggingOut} className="nav-item nav-item-narrow" title="Log out" aria-label="Log out">
              <LogOut size={17} strokeWidth={1.9} />
            </button>
          )}
        </div>
      </aside>
    </>
  )
}
