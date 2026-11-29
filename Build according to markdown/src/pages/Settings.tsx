import { useState } from 'react'
import { Building2, Globe, Bell, Key, Shield, FileText, User, Palette, Clock, ChevronRight, Check, Upload } from 'lucide-react'

const sections = [
  { id: 'organization', icon: Building2, label: 'Organization' },
  { id: 'workspace', icon: Globe, label: 'Workspace' },
  { id: 'branding', icon: Palette, label: 'Branding' },
  { id: 'hours', icon: Clock, label: 'Business Hours' },
  { id: 'notifications', icon: Bell, label: 'Notifications' },
  { id: 'api', icon: Key, label: 'API Keys' },
  { id: 'security', icon: Shield, label: 'Security' },
  { id: 'audit', icon: FileText, label: 'Audit Logs' },
  { id: 'profile', icon: User, label: 'Profile' },
]

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export default function Settings() {
  const [activeSection, setActiveSection] = useState('organization')
  const [hoursEnabled, setHoursEnabled] = useState<Record<string, boolean>>({ Monday: true, Tuesday: true, Wednesday: true, Thursday: true, Friday: true, Saturday: false, Sunday: false })

  const apiKeys = [
    { name: 'Production API Key', key: 'cf_live_••••••••••••••••4x8q', created: 'Oct 1, 2025', last: '2 hours ago' },
    { name: 'Test API Key', key: 'cf_test_••••••••••••••••9p2m', created: 'Sep 15, 2025', last: '5 days ago' },
  ]

  const auditLogs = [
    { action: 'API Key created', user: 'John Doe', ip: '192.168.1.1', time: 'Nov 19, 2025 10:22' },
    { action: 'Team member invited', user: 'John Doe', ip: '192.168.1.1', time: 'Nov 18, 2025 14:55' },
    { action: 'Webhook configured', user: 'Sarah Kim', ip: '10.0.0.24', time: 'Nov 17, 2025 09:12' },
    { action: 'Integration connected: HubSpot', user: 'Mike Roberts', ip: '10.0.0.12', time: 'Nov 16, 2025 16:40' },
    { action: 'Campaign launched: Black Friday', user: 'John Doe', ip: '192.168.1.1', time: 'Nov 15, 2025 08:00' },
  ]

  return (
    <div style={{ display: 'flex', padding: 28, gap: 24, fontFamily: 'Inter, sans-serif' }}>
      {/* Settings Sidebar */}
      <div style={{ width: 220, flexShrink: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>Settings</div>
        {sections.map(s => (
          <button key={s.id} onClick={() => setActiveSection(s.id)} style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: activeSection === s.id ? 'rgba(37,211,102,0.1)' : 'transparent',
            color: activeSection === s.id ? 'var(--primary)' : 'var(--text-secondary)',
            marginBottom: 2, transition: 'all 0.15s'
          }}>
            <s.icon size={16} color={activeSection === s.id ? 'var(--primary)' : 'var(--icon-color)'} />
            <span style={{ fontSize: 13, fontWeight: activeSection === s.id ? 700 : 500 }}>{s.label}</span>
          </button>
        ))}
      </div>

      {/* Settings Content */}
      <div style={{ flex: 1 }}>
        {activeSection === 'organization' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>Organization</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Manage your organization settings</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 28, paddingBottom: 24, borderBottom: '1px solid var(--border)' }}>
                <div style={{ width: 72, height: 72, borderRadius: 16, background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                  <span style={{ fontSize: 24, fontWeight: 900, color: 'white' }}>A</span>
                  <button style={{ position: 'absolute', bottom: -4, right: -4, width: 24, height: 24, borderRadius: '50%', background: 'var(--card)', border: '2px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Upload size={11} color="var(--icon-color)" />
                  </button>
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Acme Corp</div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Organization ID: org_abc123xyz</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                {[
                  { label: 'Organization Name', value: 'Acme Corp' },
                  { label: 'Email Domain', value: 'acmecorp.com' },
                  { label: 'Industry', value: 'E-commerce' },
                  { label: 'Company Size', value: '51-200 employees' },
                  { label: 'Country', value: 'United States' },
                  { label: 'Timezone', value: 'UTC-5 (New York)' },
                ].map(f => (
                  <div key={f.label}>
                    <label style={labelStyle}>{f.label}</label>
                    <input defaultValue={f.value} style={inputStyle} />
                  </div>
                ))}
              </div>
              <button style={{ marginTop: 20, padding: '10px 20px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={15} /> Save Changes
              </button>
            </div>
          </div>
        )}

        {activeSection === 'hours' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>Business Hours</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Set when your team is available for live conversations</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
              {days.map(day => (
                <div key={day} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ width: 28, height: 16, borderRadius: 8, background: hoursEnabled[day] ? 'var(--primary)' : 'var(--muted)', cursor: 'pointer', position: 'relative', transition: 'background 0.2s', flexShrink: 0, border: '1px solid var(--border)' }}
                    onClick={() => setHoursEnabled(prev => ({ ...prev, [day]: !prev[day] }))}>
                    <div style={{ position: 'absolute', top: 1, left: hoursEnabled[day] ? 12 : 1, width: 12, height: 12, borderRadius: '50%', background: 'white', transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
                  </div>
                  <div style={{ width: 100, fontSize: 14, fontWeight: 500, color: hoursEnabled[day] ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{day}</div>
                  {hoursEnabled[day] ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="time" defaultValue="09:00" style={{ ...inputStyle, width: 110 }} />
                      <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>to</span>
                      <input type="time" defaultValue="18:00" style={{ ...inputStyle, width: 110 }} />
                    </div>
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Closed</span>
                  )}
                </div>
              ))}
              <button style={{ marginTop: 20, padding: '10px 20px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white' }}>
                Save Hours
              </button>
            </div>
          </div>
        )}

        {activeSection === 'api' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>API Keys</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Manage your API keys for third-party integrations</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>Your API Keys</div>
                <button style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', background: 'var(--primary)', border: 'none', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, color: 'white' }}>
                  + Generate New Key
                </button>
              </div>
              {apiKeys.map(k => (
                <div key={k.name} style={{ background: 'var(--muted)', borderRadius: 12, padding: 16, marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{k.name}</div>
                    <button style={{ fontSize: 12, color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Revoke</button>
                  </div>
                  <div style={{ fontFamily: 'monospace', fontSize: 13, color: 'var(--text-secondary)', background: 'var(--card)', padding: '8px 12px', borderRadius: 8, marginBottom: 8 }}>{k.key}</div>
                  <div style={{ display: 'flex', gap: 20, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <span>Created: {k.created}</span>
                    <span>Last used: {k.last}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeSection === 'audit' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>Audit Logs</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Track all security and configuration events</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                    {['Action', 'User', 'IP Address', 'Timestamp'].map(h => (
                      <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'var(--muted)' }}
                      onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent' }}>
                      <td style={{ padding: '14px 16px', fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{log.action}</td>
                      <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{log.user}</td>
                      <td style={{ padding: '14px 16px', fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{log.ip}</td>
                      <td style={{ padding: '14px 16px', fontSize: 12, color: 'var(--text-secondary)' }}>{log.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeSection === 'profile' && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>Profile</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Manage your personal account settings</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 28, paddingBottom: 24, borderBottom: '1px solid var(--border)' }}>
                <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'linear-gradient(135deg, #6366F1, #8B5CF6)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                  <span style={{ fontSize: 24, fontWeight: 900, color: 'white' }}>JD</span>
                  <button style={{ position: 'absolute', bottom: -4, right: -4, width: 24, height: 24, borderRadius: '50%', background: 'var(--card)', border: '2px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Upload size={11} color="var(--icon-color)" />
                  </button>
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>John Doe</div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Administrator</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={labelStyle}>First Name</label>
                  <input defaultValue="John" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Last Name</label>
                  <input defaultValue="Doe" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Email</label>
                  <input type="email" defaultValue="john@acmecorp.com" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Phone</label>
                  <input type="tel" defaultValue="+1 555 000 0000" style={inputStyle} />
                </div>
              </div>
              <div style={{ marginTop: 16 }}>
                <label style={labelStyle}>New Password</label>
                <input type="password" placeholder="Leave blank to keep current" style={inputStyle} />
              </div>
              <button style={{ marginTop: 20, padding: '10px 20px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Check size={15} /> Save Profile
              </button>
            </div>
          </div>
        )}

        {/* Default sections */}
        {!['organization', 'hours', 'api', 'audit', 'profile'].includes(activeSection) && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>{sections.find(s => s.id === activeSection)?.label}</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Configure your {sections.find(s => s.id === activeSection)?.label?.toLowerCase()} settings</p>
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 48, textAlign: 'center' }}>
              <div style={{ width: 64, height: 64, borderRadius: 16, background: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                {(() => { const s = sections.find(sec => sec.id === activeSection); return s ? <s.icon size={28} color="var(--icon-color)" /> : null })()}
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>{sections.find(s => s.id === activeSection)?.label} Settings</div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>Configure your settings here</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const inputStyle: React.CSSProperties = { width: '100%', padding: '10px 13px', border: '1.5px solid var(--border)', borderRadius: 11, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', fontFamily: 'Inter, sans-serif', transition: 'border-color 0.15s' }
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }
