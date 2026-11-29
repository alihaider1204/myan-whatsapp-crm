import { useState } from 'react'
import { Search, Bell, Globe, Moon, Sun, ChevronDown, Command, Plus, MessageSquare, Users, Megaphone, X } from 'lucide-react'

interface NavbarProps {
  sidebarWidth: number
  darkMode: boolean
  onDarkMode: (v: boolean) => void
}

const notifications = [
  { id: 1, text: 'New conversation from Sarah Johnson', time: '2m ago', unread: true, type: 'message' },
  { id: 2, text: 'Campaign "Summer Sale" completed', time: '15m ago', unread: true, type: 'campaign' },
  { id: 3, text: 'Template approved by Meta', time: '1h ago', unread: false, type: 'template' },
  { id: 4, text: 'Integration connected: HubSpot', time: '2h ago', unread: false, type: 'integration' },
]

export default function Navbar({ sidebarWidth, darkMode, onDarkMode }: NavbarProps) {
  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [quickActionsOpen, setQuickActionsOpen] = useState(false)
  const [lang, setLang] = useState('EN')

  const unread = notifications.filter(n => n.unread).length

  return (
    <header style={{
      position: 'fixed', top: 0, right: 0, left: sidebarWidth,
      height: 64, background: 'rgba(248,250,252,0.9)', backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)', borderBottom: '1px solid var(--border)',
      display: 'flex', alignItems: 'center', padding: '0 24px', gap: 12,
      zIndex: 40, transition: 'left 0.25s cubic-bezier(0.4,0,0.2,1)'
    }}>
      {/* Global Search */}
      <button
        onClick={() => setSearchOpen(true)}
        style={{
          flex: 1, maxWidth: 400, display: 'flex', alignItems: 'center', gap: 10,
          padding: '8px 14px', background: 'var(--card)', border: '1px solid var(--border)',
          borderRadius: 12, cursor: 'pointer', transition: 'all 0.15s', textAlign: 'left'
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--primary)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 0 0 3px rgba(37,211,102,0.1)' }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = 'none' }}
      >
        <Search size={15} color="var(--icon-color)" />
        <span style={{ fontSize: 13, color: 'var(--text-secondary)', flex: 1 }}>Search contacts, conversations...</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <kbd style={{ fontSize: 10, color: 'var(--text-secondary)', background: 'var(--muted)', padding: '2px 6px', borderRadius: 5, fontFamily: 'monospace' }}>⌘</kbd>
          <kbd style={{ fontSize: 10, color: 'var(--text-secondary)', background: 'var(--muted)', padding: '2px 6px', borderRadius: 5, fontFamily: 'monospace' }}>K</kbd>
        </div>
      </button>

      <div style={{ flex: 1 }} />

      {/* Quick Actions */}
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => setQuickActionsOpen(!quickActionsOpen)}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px',
            background: 'var(--primary)', color: 'white', border: 'none', borderRadius: 12,
            cursor: 'pointer', fontSize: 13, fontWeight: 600, transition: 'all 0.15s'
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--primary-dark)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--primary)' }}
        >
          <Plus size={15} />
          <span>New</span>
          <ChevronDown size={13} style={{ transform: quickActionsOpen ? 'rotate(180deg)' : 'rotate(0)', transition: 'transform 0.2s' }} />
        </button>
        {quickActionsOpen && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 8px)', right: 0, background: 'var(--card)',
            border: '1px solid var(--border)', borderRadius: 14, boxShadow: 'var(--shadow-lg)',
            width: 200, overflow: 'hidden', zIndex: 100
          }}>
            {[
              { icon: MessageSquare, label: 'New Conversation' },
              { icon: Users, label: 'Add Contact' },
              { icon: Megaphone, label: 'Create Campaign' },
            ].map(({ icon: Icon, label }) => (
              <button
                key={label}
                onClick={() => setQuickActionsOpen(false)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                  padding: '11px 16px', background: 'transparent', border: 'none',
                  cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)', fontWeight: 500,
                  transition: 'background 0.12s', textAlign: 'left'
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
              >
                <Icon size={15} color="var(--icon-color)" />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Language */}
      <button
        onClick={() => setLang(lang === 'EN' ? 'AR' : 'EN')}
        style={{
          display: 'flex', alignItems: 'center', gap: 4, padding: '8px 12px',
          background: 'transparent', border: '1px solid var(--border)', borderRadius: 10,
          cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)',
          transition: 'all 0.15s'
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
      >
        <Globe size={14} color="var(--icon-color)" />
        {lang}
      </button>

      {/* Dark Mode */}
      <button
        onClick={() => onDarkMode(!darkMode)}
        style={{
          width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'transparent', border: '1px solid var(--border)', borderRadius: 10,
          cursor: 'pointer', transition: 'all 0.15s'
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
      >
        {darkMode ? <Sun size={16} color="var(--icon-color)" /> : <Moon size={16} color="var(--icon-color)" />}
      </button>

      {/* Notifications */}
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => setNotifOpen(!notifOpen)}
          style={{
            width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'transparent', border: '1px solid var(--border)', borderRadius: 10,
            cursor: 'pointer', position: 'relative', transition: 'all 0.15s'
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
        >
          <Bell size={16} color="var(--icon-color)" />
          {unread > 0 && (
            <span style={{
              position: 'absolute', top: 6, right: 6, width: 8, height: 8,
              background: 'var(--danger)', borderRadius: '50%', border: '2px solid white'
            }} />
          )}
        </button>
        {notifOpen && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 8px)', right: 0, background: 'var(--card)',
            border: '1px solid var(--border)', borderRadius: 16, boxShadow: 'var(--shadow-lg)',
            width: 340, zIndex: 100
          }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Notifications</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{unread} unread</div>
              </div>
              <button onClick={() => setNotifOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                <X size={16} color="var(--icon-color)" />
              </button>
            </div>
            {notifications.map(n => (
              <div key={n.id} style={{
                padding: '12px 20px', borderBottom: '1px solid var(--border)',
                background: n.unread ? 'rgba(37,211,102,0.04)' : 'transparent',
                display: 'flex', gap: 12, alignItems: 'flex-start', cursor: 'pointer',
                transition: 'background 0.12s'
              }}>
                <div style={{
                  width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
                  background: n.unread ? 'var(--primary)' : 'transparent',
                  border: n.unread ? 'none' : '2px solid var(--border)', marginTop: 5
                }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: n.unread ? 500 : 400, marginBottom: 2 }}>{n.text}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{n.time}</div>
                </div>
              </div>
            ))}
            <div style={{ padding: '12px 20px', textAlign: 'center' }}>
              <button style={{ fontSize: 13, color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>
                View all notifications
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile */}
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => setProfileOpen(!profileOpen)}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
            background: 'transparent', border: '1px solid var(--border)', borderRadius: 12,
            cursor: 'pointer', transition: 'all 0.15s'
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
        >
          <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'linear-gradient(135deg, #6366F1, #8B5CF6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'white' }}>JD</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>John Doe</span>
            <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Admin</span>
          </div>
          <ChevronDown size={12} color="var(--icon-color)" />
        </button>
        {profileOpen && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 8px)', right: 0, background: 'var(--card)',
            border: '1px solid var(--border)', borderRadius: 14, boxShadow: 'var(--shadow-lg)',
            width: 200, overflow: 'hidden', zIndex: 100
          }}>
            {['Profile', 'Settings', 'Billing', 'Help', '—', 'Log out'].map(item => (
              item === '—' ? (
                <div key={item} style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
              ) : (
                <button
                  key={item}
                  style={{
                    width: '100%', padding: '10px 16px', background: 'transparent', border: 'none',
                    cursor: 'pointer', fontSize: 13, color: item === 'Log out' ? 'var(--danger)' : 'var(--text-primary)',
                    fontWeight: 500, textAlign: 'left', transition: 'background 0.12s'
                  }}
                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                  onClick={() => setProfileOpen(false)}
                >
                  {item}
                </button>
              )
            ))}
          </div>
        )}
      </div>

      {/* Command Palette Modal */}
      {searchOpen && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', backdropFilter: 'blur(4px)',
            zIndex: 200, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 100
          }}
          onClick={() => setSearchOpen(false)}
        >
          <div
            style={{
              background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 20,
              boxShadow: 'var(--shadow-lg)', width: 580, overflow: 'hidden', animation: 'fadeIn 0.15s ease'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
              <Search size={18} color="var(--icon-color)" />
              <input
                autoFocus
                placeholder="Search contacts, conversations, campaigns..."
                style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, color: 'var(--text-primary)', background: 'transparent' }}
              />
              <kbd style={{ fontSize: 10, color: 'var(--text-secondary)', background: 'var(--muted)', padding: '2px 8px', borderRadius: 5 }}>ESC</kbd>
            </div>
            <div style={{ padding: '12px 0' }}>
              {['Dashboard', 'Inbox', 'Contacts', 'Campaigns', 'Templates'].map(item => (
                <button
                  key={item}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px',
                    background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 13,
                    color: 'var(--text-primary)', textAlign: 'left', transition: 'background 0.12s'
                  }}
                  onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                >
                  <Command size={14} color="var(--icon-color)" />
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </header>
  )
}
