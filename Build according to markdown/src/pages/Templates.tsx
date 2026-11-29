import { useState } from 'react'
import { Plus, Search, Filter, Eye, Edit, Copy, MoreHorizontal, CheckCircle, Clock, XCircle } from 'lucide-react'

const templates = [
  { id: 1, name: 'Flash Sale Promo', category: 'Marketing', status: 'approved', language: 'English', body: '🔥 FLASH SALE! Get {{1}}% off all products! Use code: {{2}}. Valid until {{3}}. Shop now → {{4}}', vars: 4, lastUsed: 'Nov 19' },
  { id: 2, name: 'Order Confirmation', category: 'Transactional', status: 'approved', language: 'English', body: 'Hi {{1}}, your order #{{2}} has been confirmed! Estimated delivery: {{3}}. Track your order: {{4}}', vars: 4, lastUsed: 'Nov 19' },
  { id: 3, name: 'Shipping Notification', category: 'Transactional', status: 'approved', language: 'English', body: 'Great news, {{1}}! Your order #{{2}} has shipped via {{3}}. Track it here: {{4}}', vars: 4, lastUsed: 'Nov 18' },
  { id: 4, name: 'Win-Back Offer', category: 'Marketing', status: 'approved', language: 'English', body: 'Hey {{1}}, we miss you! Here\'s {{2}}% off your next purchase. Code: {{3}}. Expires: {{4}}', vars: 4, lastUsed: 'Nov 15' },
  { id: 5, name: 'Appointment Reminder', category: 'Utility', status: 'pending', language: 'English', body: 'Reminder: You have an appointment on {{1}} at {{2}}. Reply CONFIRM or CANCEL.', vars: 2, lastUsed: 'Never' },
  { id: 6, name: 'OTP Verification', category: 'Authentication', status: 'approved', language: 'English', body: 'Your {{1}} verification code is: {{2}}. This code expires in {{3}} minutes.', vars: 3, lastUsed: 'Nov 19' },
  { id: 7, name: 'Customer Feedback', category: 'Utility', status: 'rejected', language: 'English', body: 'Hi {{1}}! How was your experience with us? Rate us 1-5 or tap below 👇', vars: 1, lastUsed: 'Never' },
]

const statusConfig = {
  approved: { icon: CheckCircle, color: '#22C55E', bg: 'rgba(34,197,94,0.1)', label: 'Approved' },
  pending: { icon: Clock, color: '#F59E0B', bg: 'rgba(245,158,11,0.1)', label: 'Pending' },
  rejected: { icon: XCircle, color: '#EF4444', bg: 'rgba(239,68,68,0.1)', label: 'Rejected' },
}

const categoryColors: Record<string, string> = {
  Marketing: '#6366F1', Transactional: '#25D366', Utility: '#3B82F6', Authentication: '#F59E0B'
}

export default function Templates() {
  const [creating, setCreating] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState('All')

  const filtered = templates.filter(t =>
    (activeCategory === 'All' || t.category === activeCategory) &&
    t.name.toLowerCase().includes(search.toLowerCase())
  )

  if (creating) {
    return (
      <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <button onClick={() => setCreating(false)} style={{ padding: '8px 16px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>← Back</button>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Create Template</h1>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={labelStyle}>Template Name</label>
                <input placeholder="e.g. Order Confirmation" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Category</label>
                <select style={inputStyle}>
                  <option>Marketing</option>
                  <option>Transactional</option>
                  <option>Utility</option>
                  <option>Authentication</option>
                </select>
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={labelStyle}>Language</label>
              <select style={inputStyle}>
                <option>English</option>
                <option>Arabic</option>
                <option>Spanish</option>
                <option>French</option>
              </select>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={labelStyle}>Header (optional)</label>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                {['None', 'Text', 'Image', 'Video', 'Document'].map((h, i) => (
                  <button key={h} style={{ padding: '6px 12px', borderRadius: 8, border: i === 0 ? 'none' : '1px solid var(--border)', background: i === 0 ? 'var(--primary)' : 'var(--muted)', color: i === 0 ? 'white' : 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{h}</button>
                ))}
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={labelStyle}>Body</label>
              <textarea
                placeholder="Hello {{1}}, your order {{2}} has been confirmed!"
                style={{ ...inputStyle, minHeight: 120, resize: 'vertical' }}
              />
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Use &#123;&#123;1&#125;&#125;, &#123;&#123;2&#125;&#125;, etc. for dynamic variables</div>
            </div>
            <div style={{ marginBottom: 20 }}>
              <label style={labelStyle}>Footer (optional)</label>
              <input placeholder="Powered by Acme Corp" style={inputStyle} />
            </div>
            <div style={{ marginBottom: 20 }}>
              <label style={labelStyle}>Buttons (optional)</label>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                {['Call to Action', 'Quick Reply', 'Visit Website'].map(b => (
                  <button key={b} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--muted)', color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Plus size={11} />{b}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={() => setCreating(false)} style={{ padding: '11px 24px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white' }}>
              Submit for Approval
            </button>
          </div>

          {/* Preview */}
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Preview</div>
            <div style={{ background: '#ECE5DD', borderRadius: 16, padding: 20, minHeight: 300 }}>
              <div style={{ background: 'white', borderRadius: '12px 12px 12px 4px', maxWidth: '85%', overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,0.1)' }}>
                <div style={{ padding: '12px 14px' }}>
                  <div style={{ fontSize: 13, color: '#111', lineHeight: 1.5 }}>
                    Hello <strong style={{ background: '#FFF3CD', padding: '1px 3px', borderRadius: 3 }}>{'{{1}}'}</strong>, your order{' '}
                    <strong style={{ background: '#FFF3CD', padding: '1px 3px', borderRadius: 3 }}>{'{{2}}'}</strong> has been confirmed!
                  </div>
                  <div style={{ fontSize: 11, color: '#8B949E', textAlign: 'right', marginTop: 6 }}>10:00 AM ✓✓</div>
                </div>
                <div style={{ borderTop: '1px solid #eee' }}>
                  <button style={{ width: '100%', padding: '10px', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 13, color: '#25D366', fontWeight: 600 }}>Track Order →</button>
                </div>
              </div>
            </div>
            <div style={{ marginTop: 16, background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--warning)', marginBottom: 4 }}>Review Checklist</div>
              {['No promotional content in transactional templates', 'Variables have clear context', 'No URLs to non-business websites'].map(item => (
                <div key={item} style={{ display: 'flex', gap: 6, marginBottom: 4, fontSize: 12, color: 'var(--text-secondary)', alignItems: 'flex-start' }}>
                  <CheckCircle size={12} color="var(--success)" style={{ flexShrink: 0, marginTop: 1 }} />{item}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Message Templates</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Create and manage Meta-approved message templates</p>
        </div>
        <button onClick={() => setCreating(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white' }}>
          <Plus size={15} /> Create Template
        </button>
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', flex: 1, maxWidth: 300 }}>
          <Search size={14} color="var(--icon-color)" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search templates..." style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 13, color: 'var(--text-primary)', flex: 1 }} />
        </div>
        {['All', 'Marketing', 'Transactional', 'Utility', 'Authentication'].map(c => (
          <button key={c} onClick={() => setActiveCategory(c)} style={{ padding: '7px 14px', borderRadius: 9, border: activeCategory !== c ? '1px solid var(--border)' : 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: activeCategory === c ? 'var(--primary)' : 'var(--card)', color: activeCategory === c ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s' }}>{c}</button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 14 }}>
        {filtered.map(t => {
          const StatusIcon = statusConfig[t.status as keyof typeof statusConfig].icon
          const statusCfg = statusConfig[t.status as keyof typeof statusConfig]
          return (
            <div key={t.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, transition: 'all 0.15s' }}
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)' }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 5 }}>{t.name}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: (categoryColors[t.category] || '#999') + '15', color: categoryColors[t.category] || '#999' }}>{t.category}</span>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'var(--muted)', color: 'var(--text-secondary)' }}>{t.language}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, background: statusCfg.bg, alignSelf: 'flex-start' }}>
                  <StatusIcon size={12} color={statusCfg.color} />
                  <span style={{ fontSize: 11, fontWeight: 700, color: statusCfg.color }}>{statusCfg.label}</span>
                </div>
              </div>
              <div style={{ background: 'var(--muted)', borderRadius: 10, padding: '10px 12px', marginBottom: 12, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, fontFamily: 'monospace' }}>
                {t.body.slice(0, 100)}{t.body.length > 100 ? '...' : ''}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 16, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <span>{t.vars} variables</span>
                  <span>Last used: {t.lastUsed}</span>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button onClick={() => setPreview(preview === t.id ? null : t.id)} style={iconBtn}><Eye size={13} color="var(--icon-color)" /></button>
                  <button style={iconBtn}><Copy size={13} color="var(--icon-color)" /></button>
                  <button style={iconBtn}><Edit size={13} color="var(--icon-color)" /></button>
                  <button style={iconBtn}><MoreHorizontal size={13} color="var(--icon-color)" /></button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const iconBtn: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, background: 'transparent', border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }
const inputStyle: React.CSSProperties = { width: '100%', padding: '10px 13px', border: '1.5px solid var(--border)', borderRadius: 11, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', fontFamily: 'Inter, sans-serif' }
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }
