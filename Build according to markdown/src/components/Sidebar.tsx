import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, MessageSquare, Users, Megaphone, FileText,
  Bot, Zap, Radio, CreditCard, BarChart3, FileBarChart,
  Puzzle, Receipt, Settings, HelpCircle, LogOut, ChevronLeft,
  ChevronRight, Search, Building2, Workflow, ChevronDown
} from 'lucide-react'

const navItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
  { icon: MessageSquare, label: 'Inbox', path: '/inbox', badge: 12 },
  { icon: Users, label: 'Contacts', path: '/contacts' },
  { icon: Megaphone, label: 'Campaigns', path: '/campaigns' },
  { icon: FileText, label: 'Templates', path: '/templates' },
  { icon: Bot, label: 'Chatbot Builder', path: '/chatbot' },
  { icon: Workflow, label: 'Automation', path: '/automation' },
  { icon: Radio, label: 'Broadcast', path: '/broadcast' },
  { icon: CreditCard, label: 'CRM', path: '/crm' },
  { icon: Users, label: 'Teams', path: '/teams' },
  { icon: BarChart3, label: 'Analytics', path: '/analytics' },
  { icon: FileBarChart, label: 'Reports', path: '/reports' },
  { icon: Puzzle, label: 'Integrations', path: '/integrations' },
  { icon: Receipt, label: 'Billing', path: '/billing' },
  { icon: Settings, label: 'Settings', path: '/settings' },
]

const bottomItems = [
  { icon: HelpCircle, label: 'Help Center', path: '/help' },
  { icon: LogOut, label: 'Logout', path: '/login' },
]

const workspaces = ['Acme Corp', 'TechStart Inc', 'RetailPro']

interface SidebarProps {
  collapsed: boolean
  onCollapse: (v: boolean) => void
}

export default function Sidebar({ collapsed, onCollapse }: SidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [wsOpen, setWsOpen] = useState(false)
  const [activeWs, setActiveWs] = useState('Acme Corp')

  const isActive = (path: string) => location.pathname === path

  return (
    <aside
      style={{
        width: collapsed ? 72 : 260,
        minHeight: '100vh',
        background: 'var(--sidebar-bg)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        transition: 'width 0.25s cubic-bezier(0.4,0,0.2,1)',
        position: 'fixed',
        left: 0,
        top: 0,
        bottom: 0,
        zIndex: 50,
        overflow: 'hidden',
      }}
    >
      {/* Logo */}
      <div style={{ padding: collapsed ? '20px 16px' : '20px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10, minHeight: 72 }}>
        <div style={{
          width: 36, height: 36, borderRadius: 10, flexShrink: 0,
          background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(37,211,102,0.3)'
        }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
            <path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.37 5.07L2 22l5.08-1.34A9.94 9.94 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm4.9 13.33c-.21.6-1.24 1.15-1.7 1.21-.44.06-.85.27-2.87-.6-2.44-1.04-4-3.5-4.12-3.67-.12-.17-1-1.33-1-2.54 0-1.2.63-1.8.85-2.04.23-.24.5-.3.66-.3.17 0 .34 0 .49.01.16.01.37-.06.58.44.21.51.72 1.76.78 1.89.06.13.1.28.02.45-.08.17-.12.27-.24.42-.12.15-.25.33-.36.45-.12.12-.24.25-.1.49.14.24.6.99 1.29 1.6.89.79 1.63 1.03 1.87 1.15.24.12.38.1.52-.06.14-.16.6-.7.76-.94.16-.24.32-.2.54-.12.22.08 1.4.66 1.64.78.24.12.4.18.46.28.06.1.06.58-.15 1.19z"/>
          </svg>
        </div>
        {!collapsed && (
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-primary)', lineHeight: 1.2 }}>ChatFlow AI</div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 500 }}>WhatsApp Platform</div>
          </div>
        )}
      </div>

      {/* Workspace Switcher */}
      {!collapsed && (
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', position: 'relative' }}>
          <button
            onClick={() => setWsOpen(!wsOpen)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
              background: 'var(--muted)', borderRadius: 10, border: 'none', cursor: 'pointer',
              transition: 'background 0.15s'
            }}
          >
            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Building2 size={14} color="white" />
            </div>
            <div style={{ flex: 1, textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{activeWs}</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Business Account</div>
            </div>
            <ChevronDown size={14} color="var(--icon-color)" style={{ transform: wsOpen ? 'rotate(180deg)' : 'rotate(0)', transition: 'transform 0.2s' }} />
          </button>
          {wsOpen && (
            <div style={{
              position: 'absolute', top: '100%', left: 16, right: 16, background: 'var(--card)',
              border: '1px solid var(--border)', borderRadius: 12, boxShadow: 'var(--shadow-lg)',
              zIndex: 100, overflow: 'hidden', marginTop: 4
            }}>
              {workspaces.map(ws => (
                <button
                  key={ws}
                  onClick={() => { setActiveWs(ws); setWsOpen(false) }}
                  style={{
                    width: '100%', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8,
                    background: ws === activeWs ? 'rgba(37,211,102,0.08)' : 'transparent',
                    border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: ws === activeWs ? 600 : 400,
                    color: ws === activeWs ? 'var(--primary)' : 'var(--text-primary)', textAlign: 'left'
                  }}
                >
                  {ws}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search */}
      {!collapsed && (
        <div style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--muted)', borderRadius: 10 }}>
            <Search size={14} color="var(--icon-color)" />
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Search...</span>
            <kbd style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-secondary)', background: 'var(--border)', padding: '1px 5px', borderRadius: 4 }}>⌘K</kbd>
          </div>
        </div>
      )}

      {/* Nav Items */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: '4px 8px' }}>
        {navItems.map(({ icon: Icon, label, path, badge }) => (
          <button
            key={path}
            onClick={() => navigate(path)}
            title={collapsed ? label : undefined}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 10,
              padding: collapsed ? '10px 18px' : '9px 12px',
              borderRadius: 10, border: 'none', cursor: 'pointer',
              background: isActive(path) ? 'rgba(37,211,102,0.1)' : 'transparent',
              color: isActive(path) ? 'var(--primary)' : 'var(--text-secondary)',
              marginBottom: 2, transition: 'all 0.15s', justifyContent: collapsed ? 'center' : 'flex-start',
              position: 'relative'
            }}
            onMouseEnter={e => { if (!isActive(path)) (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
            onMouseLeave={e => { if (!isActive(path)) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
          >
            <Icon size={18} color={isActive(path) ? 'var(--primary)' : 'var(--icon-color)'} strokeWidth={isActive(path) ? 2.2 : 1.8} />
            {!collapsed && (
              <>
                <span style={{ fontSize: 13, fontWeight: isActive(path) ? 600 : 500, flex: 1, textAlign: 'left' }}>{label}</span>
                {badge && (
                  <span style={{
                    background: 'var(--primary)', color: 'white', fontSize: 10, fontWeight: 700,
                    borderRadius: 20, padding: '1px 7px', minWidth: 20, textAlign: 'center'
                  }}>{badge}</span>
                )}
              </>
            )}
            {collapsed && badge && (
              <span style={{
                position: 'absolute', top: 6, right: 8,
                width: 8, height: 8, borderRadius: '50%', background: 'var(--primary)'
              }} />
            )}
          </button>
        ))}
      </nav>

      {/* Bottom Items */}
      <div style={{ padding: '8px 8px 12px', borderTop: '1px solid var(--border)' }}>
        {/* Profile */}
        {!collapsed && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', marginBottom: 4 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg, #6366F1, #8B5CF6)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'white' }}>JD</span>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>John Doe</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Admin</div>
            </div>
          </div>
        )}
        {bottomItems.map(({ icon: Icon, label, path }) => (
          <button
            key={path}
            onClick={() => navigate(path)}
            title={collapsed ? label : undefined}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 10,
              padding: collapsed ? '10px 18px' : '9px 12px',
              borderRadius: 10, border: 'none', cursor: 'pointer',
              background: 'transparent', color: label === 'Logout' ? 'var(--danger)' : 'var(--text-secondary)',
              marginBottom: 2, transition: 'all 0.15s', justifyContent: collapsed ? 'center' : 'flex-start'
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = label === 'Logout' ? 'rgba(239,68,68,0.08)' : 'var(--muted)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
          >
            <Icon size={18} color={label === 'Logout' ? 'var(--danger)' : 'var(--icon-color)'} strokeWidth={1.8} />
            {!collapsed && <span style={{ fontSize: 13, fontWeight: 500 }}>{label}</span>}
          </button>
        ))}

        {/* Collapse Button */}
        <button
          onClick={() => onCollapse(!collapsed)}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '8px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: 'transparent', transition: 'background 0.15s', marginTop: 4
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={16} color="var(--icon-color)" /> : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 12 }}>
              <ChevronLeft size={16} color="var(--icon-color)" />
              <span>Collapse</span>
            </div>
          )}
        </button>
      </div>
    </aside>
  )
}
