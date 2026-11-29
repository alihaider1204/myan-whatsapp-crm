import { useState } from 'react'
import { Search, Filter, Plus, Download, Upload, MoreHorizontal, Phone, Mail, Tag, Trash2, Edit } from 'lucide-react'

const contacts = [
  { id: 1, name: 'Sarah Johnson', phone: '+1 555 234 5678', email: 'sarah@example.com', country: '🇺🇸 US', tags: ['VIP', 'Active'], lastContact: 'Nov 19, 2025', status: 'subscribed', spent: '$2,840', orders: 14 },
  { id: 2, name: 'Ahmed Al-Rashid', phone: '+971 50 123 4567', email: 'ahmed@corp.ae', country: '🇦🇪 UAE', tags: ['Enterprise', 'Premium'], lastContact: 'Nov 18, 2025', status: 'subscribed', spent: '$12,400', orders: 38 },
  { id: 3, name: 'Emma Watson', phone: '+44 20 1234 5678', email: 'emma@gmail.com', country: '🇬🇧 UK', tags: ['New'], lastContact: 'Nov 19, 2025', status: 'subscribed', spent: '$180', orders: 2 },
  { id: 4, name: 'Carlos Mendez', phone: '+52 55 1234 5678', email: 'carlos@mx.com', country: '🇲🇽 MX', tags: ['Support'], lastContact: 'Nov 17, 2025', status: 'unsubscribed', spent: '$560', orders: 6 },
  { id: 5, name: 'Priya Sharma', phone: '+91 98765 43210', email: 'priya@in.com', country: '🇮🇳 IN', tags: ['Refund', 'Active'], lastContact: 'Nov 19, 2025', status: 'subscribed', spent: '$890', orders: 9 },
  { id: 6, name: 'James Miller', phone: '+1 555 987 6543', email: 'james@co.com', country: '🇺🇸 US', tags: ['Loyal', 'VIP'], lastContact: 'Nov 15, 2025', status: 'subscribed', spent: '$5,200', orders: 28 },
  { id: 7, name: 'Yuki Tanaka', phone: '+81 90 1234 5678', email: 'yuki@jp.com', country: '🇯🇵 JP', tags: ['Premium'], lastContact: 'Nov 14, 2025', status: 'subscribed', spent: '$3,100', orders: 16 },
  { id: 8, name: 'Lucas Silva', phone: '+55 11 9876 5432', email: 'lucas@br.com', country: '🇧🇷 BR', tags: ['New', 'Active'], lastContact: 'Nov 19, 2025', status: 'subscribed', spent: '$240', orders: 3 },
]

const tagColors: Record<string, string> = {
  VIP: '#F59E0B', Active: '#25D366', Enterprise: '#6366F1', Premium: '#8B5CF6',
  New: '#3B82F6', Support: '#F59E0B', Refund: '#EF4444', Loyal: '#10B981'
}

export default function Contacts() {
  const [view, setView] = useState<'table' | 'grid'>('table')
  const [selected, setSelected] = useState<number[]>([])
  const [search, setSearch] = useState('')

  const filtered = contacts.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search))

  const toggleSelect = (id: number) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  const toggleAll = () => setSelected(selected.length === filtered.length ? [] : filtered.map(c => c.id))

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Contacts</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>{contacts.length.toLocaleString()} total contacts</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button style={btnSecondary}><Download size={15} /> Export</button>
          <button style={btnSecondary}><Upload size={15} /> Import CSV</button>
          <button style={btnPrimary}><Plus size={15} /> Add Contact</button>
        </div>
      </div>

      {/* Toolbar */}
      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: '14px 18px', marginBottom: 20, display: 'flex', gap: 12, alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--muted)', borderRadius: 10, padding: '8px 12px', flex: 1, maxWidth: 340 }}>
          <Search size={14} color="var(--icon-color)" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search contacts..." style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 13, color: 'var(--text-primary)', flex: 1 }} />
        </div>
        <button style={btnSecondary}><Filter size={14} /> Filter</button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {(['table', 'grid'] as const).map(v => (
            <button key={v} onClick={() => setView(v)} style={{
              padding: '7px 14px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
              background: view === v ? 'var(--primary)' : 'transparent',
              color: view === v ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s', textTransform: 'capitalize'
            }}>{v}</button>
          ))}
        </div>
        {selected.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 14px', background: 'rgba(239,68,68,0.08)', borderRadius: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{selected.length} selected</span>
            <button style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>Delete</button>
            <button style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--info)', fontWeight: 600 }}>Add to campaign</button>
          </div>
        )}
      </div>

      {view === 'table' ? (
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--muted)' }}>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>
                  <input type="checkbox" checked={selected.length === filtered.length} onChange={toggleAll} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                </th>
                {['Contact', 'Phone', 'Country', 'Tags', 'Last Contact', 'Total Spent', 'Status', ''].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => (
                <tr key={c.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggleSelect(c.id)} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 34, height: 34, borderRadius: '50%', background: `hsl(${c.id * 47}, 60%, 50%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'white' }}>{c.name.split(' ').map(n => n[0]).join('')}</span>
                      </div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{c.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.email}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{c.phone}</td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{c.country}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {c.tags.map(t => (
                        <span key={t} style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: (tagColors[t] || '#999') + '18', color: tagColors[t] || '#999' }}>
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{c.lastContact}</td>
                  <td style={{ padding: '14px 16px', fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{c.spent}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <span style={{
                      fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
                      background: c.status === 'subscribed' ? 'rgba(37,211,102,0.1)' : 'rgba(239,68,68,0.1)',
                      color: c.status === 'subscribed' ? 'var(--primary)' : 'var(--danger)'
                    }}>
                      {c.status}
                    </span>
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button style={{ ...iconBtn, width: 30, height: 30 }} title="Call"><Phone size={13} color="var(--icon-color)" /></button>
                      <button style={{ ...iconBtn, width: 30, height: 30 }} title="Edit"><Edit size={13} color="var(--icon-color)" /></button>
                      <button style={{ ...iconBtn, width: 30, height: 30 }} title="More"><MoreHorizontal size={13} color="var(--icon-color)" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Pagination */}
          <div style={{ padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Showing {filtered.length} of {contacts.length} contacts</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, '...', 8].map((p, i) => (
                <button key={i} style={{
                  width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer', fontSize: 13,
                  background: p === 1 ? 'var(--primary)' : 'var(--card)',
                  color: p === 1 ? 'white' : 'var(--text-secondary)', fontWeight: p === 1 ? 700 : 400
                }}>{p}</button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
          {filtered.map(c => (
            <div key={c.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, transition: 'all 0.2s', cursor: 'pointer' }}
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: '50%', background: `hsl(${c.id * 47}, 60%, 50%)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'white' }}>{c.name.split(' ').map(n => n[0]).join('')}</span>
                </div>
                <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20, background: c.status === 'subscribed' ? 'rgba(37,211,102,0.1)' : 'rgba(239,68,68,0.1)', color: c.status === 'subscribed' ? 'var(--primary)' : 'var(--danger)', alignSelf: 'flex-start' }}>{c.status}</span>
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 3 }}>{c.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 2 }}>{c.phone}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>{c.country}</div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 12 }}>
                {c.tags.map(t => (
                  <span key={t} style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 20, background: (tagColors[t] || '#999') + '18', color: tagColors[t] || '#999' }}>{t}</span>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Spent <strong style={{ color: 'var(--text-primary)' }}>{c.spent}</strong></div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.orders} orders</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const btnPrimary: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px',
  background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer',
  fontSize: 14, fontWeight: 600, color: 'white', transition: 'all 0.15s'
}
const btnSecondary: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px',
  background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer',
  fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)', transition: 'all 0.15s'
}
const iconBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer'
}
