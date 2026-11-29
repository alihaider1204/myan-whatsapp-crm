import { useState } from 'react'
import { Plus, MoreHorizontal, Mail, Shield, Search, UserPlus, Crown, User } from 'lucide-react'

const members = [
  { id: 1, name: 'John Doe', email: 'john@acmecorp.com', role: 'Admin', status: 'active', avatar: 'JD', joined: 'Jan 2024', conversations: 0, lastActive: 'Now', color: '#6366F1' },
  { id: 2, name: 'Sarah Kim', email: 'sarah@acmecorp.com', role: 'Agent', status: 'online', avatar: 'SK', joined: 'Feb 2024', conversations: 234, lastActive: 'Now', color: '#25D366' },
  { id: 3, name: 'Mike Roberts', email: 'mike@acmecorp.com', role: 'Agent', status: 'online', avatar: 'MR', joined: 'Mar 2024', conversations: 187, lastActive: '5m ago', color: '#F59E0B' },
  { id: 4, name: 'Anna Lee', email: 'anna@acmecorp.com', role: 'Supervisor', status: 'away', avatar: 'AL', joined: 'Apr 2024', conversations: 156, lastActive: '30m ago', color: '#3B82F6' },
  { id: 5, name: 'David Park', email: 'david@acmecorp.com', role: 'Agent', status: 'offline', avatar: 'DP', joined: 'May 2024', conversations: 142, lastActive: '2h ago', color: '#EF4444' },
  { id: 6, name: 'Emma Wilson', email: 'emma@acmecorp.com', role: 'Agent', status: 'offline', avatar: 'EW', joined: 'Jun 2024', conversations: 98, lastActive: 'Yesterday', color: '#8B5CF6' },
]

const roles = [
  { name: 'Admin', desc: 'Full access to all settings and features', permissions: ['Manage team', 'Billing', 'API access', 'All features'], color: '#6366F1' },
  { name: 'Supervisor', desc: 'Can manage agents and view all conversations', permissions: ['View all conversations', 'Assign agents', 'Reports', 'Analytics'], color: '#F59E0B' },
  { name: 'Agent', desc: 'Can handle assigned conversations', permissions: ['Own conversations', 'Reply to customers', 'Basic templates'], color: '#25D366' },
  { name: 'Read-only', desc: 'Can view but not interact', permissions: ['View conversations', 'View analytics'], color: '#64748B' },
]

const statusConfig: Record<string, { color: string; label: string }> = {
  online: { color: '#22C55E', label: 'Online' },
  away: { color: '#F59E0B', label: 'Away' },
  offline: { color: '#9CA3AF', label: 'Offline' },
  active: { color: '#6366F1', label: 'Active' },
}

export default function Teams() {
  const [activeTab, setActiveTab] = useState<'members' | 'roles'>('members')
  const [inviting, setInviting] = useState(false)

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Team Management</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Manage team members, roles, and permissions</p>
        </div>
        <button onClick={() => setInviting(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white' }}>
          <UserPlus size={15} /> Invite Member
        </button>
      </div>

      {/* Invite Modal */}
      {inviting && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', backdropFilter: 'blur(4px)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setInviting(false)}>
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 20, padding: 32, width: 480, boxShadow: 'var(--shadow-lg)' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 6 }}>Invite Team Member</div>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 24 }}>Send an invitation email to add a new team member</p>
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle}>Email address</label>
              <input type="email" placeholder="colleague@company.com" style={inputStyle} />
            </div>
            <div style={{ marginBottom: 24 }}>
              <label style={labelStyle}>Role</label>
              <select style={inputStyle}>
                <option>Agent</option>
                <option>Supervisor</option>
                <option>Admin</option>
                <option>Read-only</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => setInviting(false)} style={{ padding: '10px 20px', background: 'var(--muted)', border: 'none', borderRadius: 11, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'var(--text-secondary)' }}>Cancel</button>
              <button onClick={() => setInviting(false)} style={{ padding: '10px 20px', background: 'var(--primary)', border: 'none', borderRadius: 11, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={15} /> Send Invitation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Total Members', value: members.length, icon: User },
          { label: 'Online Now', value: members.filter(m => m.status === 'online').length, icon: User },
          { label: 'Active Conversations', value: '127', icon: User },
          { label: 'Avg Response Time', value: '4.2m', icon: User },
        ].map(s => (
          <div key={s.label} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 18px' }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)' }}>{s.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 2, marginBottom: 20, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 11, padding: 3, width: 'fit-content' }}>
        {(['members', 'roles'] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)} style={{ padding: '8px 20px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: activeTab === tab ? 'var(--primary)' : 'transparent', color: activeTab === tab ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s', textTransform: 'capitalize' }}>{tab}</button>
        ))}
      </div>

      {activeTab === 'members' && (
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                {['Member', 'Role', 'Status', 'Conversations', 'Last Active', ''].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {members.map(m => (
                <tr key={m.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ position: 'relative' }}>
                        <div style={{ width: 36, height: 36, borderRadius: '50%', background: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: 'white' }}>{m.avatar}</span>
                        </div>
                        <div style={{ position: 'absolute', bottom: 1, right: 1, width: 8, height: 8, borderRadius: '50%', background: statusConfig[m.status]?.color || '#999', border: '1.5px solid white' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                          {m.name}
                          {m.role === 'Admin' && <Crown size={12} color="#F59E0B" />}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{m.email}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 20, background: 'var(--muted)', color: 'var(--text-secondary)' }}>{m.role}</span>
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: statusConfig[m.status]?.color || '#999' }} />
                      <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{statusConfig[m.status]?.label}</span>
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {m.conversations > 0 ? m.conversations : '—'}
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{m.lastActive}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                      <MoreHorizontal size={16} color="var(--icon-color)" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'roles' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
          {roles.map(role => (
            <div key={role.name} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 22 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: role.color + '18', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Shield size={18} color={role.color} />
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{role.name}</div>
                </div>
                <button style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>Edit</button>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>{role.desc}</p>
              <div>
                {role.permissions.map(p => (
                  <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
                    <div style={{ width: 16, height: 16, borderRadius: 4, background: role.color + '20', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <div style={{ width: 6, height: 6, borderRadius: '50%', background: role.color }} />
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{p}</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-secondary)' }}>
                {members.filter(m => m.role === role.name).length} member{members.filter(m => m.role === role.name).length !== 1 ? 's' : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const inputStyle: React.CSSProperties = { width: '100%', padding: '10px 13px', border: '1.5px solid var(--border)', borderRadius: 11, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', fontFamily: 'Inter, sans-serif' }
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }
