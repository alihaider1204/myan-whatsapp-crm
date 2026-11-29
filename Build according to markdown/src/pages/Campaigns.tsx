import { useState } from 'react'
import { Plus, Search, Filter, Play, Pause, MoreHorizontal, Eye, Users, MessageSquare, TrendingUp, Calendar, ChevronRight } from 'lucide-react'

const campaigns = [
  { id: 1, name: 'Black Friday Flash Sale', status: 'running', audience: 45231, sent: 44980, delivered: 43850, read: 36940, replied: 8920, template: 'Flash Sale Promo', date: 'Nov 19, 2025 09:00', type: 'broadcast' },
  { id: 2, name: 'Customer Win-Back', status: 'scheduled', audience: 12450, sent: 0, delivered: 0, read: 0, replied: 0, template: 'Win-Back Offer', date: 'Nov 22, 2025 10:00', type: 'sequence' },
  { id: 3, name: 'Loyalty Rewards Q4', status: 'completed', audience: 28900, sent: 28900, delivered: 27650, read: 22100, replied: 5400, template: 'Loyalty Program', date: 'Nov 10, 2025 08:00', type: 'broadcast' },
  { id: 4, name: 'New Product Launch', status: 'draft', audience: 0, sent: 0, delivered: 0, read: 0, replied: 0, template: null, date: null, type: 'broadcast' },
  { id: 5, name: 'Holiday Collection 2025', status: 'scheduled', audience: 89120, sent: 0, delivered: 0, read: 0, replied: 0, template: 'Holiday Special', date: 'Dec 1, 2025 07:00', type: 'broadcast' },
]

const statusConfig: Record<string, { bg: string; color: string; label: string }> = {
  running: { bg: 'rgba(37,211,102,0.1)', color: '#25D366', label: 'Running' },
  scheduled: { bg: 'rgba(99,102,241,0.1)', color: '#6366F1', label: 'Scheduled' },
  completed: { bg: 'rgba(100,116,139,0.1)', color: '#64748B', label: 'Completed' },
  draft: { bg: 'rgba(245,158,11,0.1)', color: '#F59E0B', label: 'Draft' },
  paused: { bg: 'rgba(239,68,68,0.1)', color: '#EF4444', label: 'Paused' },
}

export default function Campaigns() {
  const [creating, setCreating] = useState(false)
  const [step, setStep] = useState(1)
  const [activeFilter, setActiveFilter] = useState('all')

  const filtered = activeFilter === 'all' ? campaigns : campaigns.filter(c => c.status === activeFilter)

  if (creating) {
    return (
      <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
          <button onClick={() => { setCreating(false); setStep(1) }} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 16px', cursor: 'pointer', fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)' }}>← Back</button>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Create Campaign</h1>
        </div>

        {/* Steps */}
        <div style={{ display: 'flex', gap: 0, marginBottom: 32, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 24px', alignItems: 'center' }}>
          {['Campaign Details', 'Select Audience', 'Choose Template', 'Schedule', 'Review'].map((s, i) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', flex: i < 4 ? 1 : undefined }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => setStep(i + 1)}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: step > i + 1 ? 'var(--primary)' : step === i + 1 ? 'var(--secondary)' : 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: step === i + 1 ? '#25D366' : step > i + 1 ? 'white' : 'var(--text-secondary)', border: step === i + 1 ? '2px solid var(--primary)' : 'none' }}>
                  {step > i + 1 ? '✓' : i + 1}
                </div>
                <span style={{ fontSize: 13, fontWeight: step === i + 1 ? 700 : 400, color: step === i + 1 ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{s}</span>
              </div>
              {i < 4 && <div style={{ flex: 1, height: 1, background: step > i + 1 ? 'var(--primary)' : 'var(--border)', margin: '0 12px', transition: 'background 0.3s' }} />}
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24 }}>
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 28 }}>
            {step === 1 && (
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 20 }}>Campaign Details</h3>
                <div style={{ marginBottom: 18 }}>
                  <label style={labelStyle}>Campaign Name</label>
                  <input placeholder="e.g. Black Friday Flash Sale" style={inputStyle} />
                </div>
                <div style={{ marginBottom: 18 }}>
                  <label style={labelStyle}>Campaign Type</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {['One-time Broadcast', 'Drip Sequence', 'Triggered', 'A/B Test'].map((t, i) => (
                      <div key={t} style={{ padding: '14px 16px', border: i === 0 ? '2px solid var(--primary)' : '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', background: i === 0 ? 'rgba(37,211,102,0.05)' : 'transparent' }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{t}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {['Send once to a segment', 'Series of messages', 'Behavior-based', 'Test variants'][i]}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ marginBottom: 18 }}>
                  <label style={labelStyle}>Description (optional)</label>
                  <textarea placeholder="Campaign goal and description..." style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }} />
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 20 }}>Select Audience</h3>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Audience Segment</label>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                    {['All Contacts', 'Custom Segment', 'Import CSV'].map((t, i) => (
                      <button key={t} style={{ padding: '8px 16px', border: i === 0 ? 'none' : '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, background: i === 0 ? 'var(--primary)' : 'var(--muted)', color: i === 0 ? 'white' : 'var(--text-secondary)' }}>{t}</button>
                    ))}
                  </div>
                  <div style={{ background: 'rgba(37,211,102,0.06)', border: '1px solid rgba(37,211,102,0.2)', borderRadius: 12, padding: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Users size={20} color="var(--primary)" />
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>89,432 contacts selected</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>All subscribed contacts with valid WhatsApp numbers</div>
                    </div>
                  </div>
                </div>
                <div>
                  <label style={labelStyle}>Filters</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {[{ label: 'Country', options: ['All', 'US', 'UK', 'UAE'] }, { label: 'Language', options: ['All', 'English', 'Arabic'] }, { label: 'Tag', options: ['All', 'VIP', 'Active', 'New'] }, { label: 'Last Contact', options: ['Any time', '7 days', '30 days'] }].map(f => (
                      <div key={f.label}>
                        <label style={{ ...labelStyle, fontSize: 12 }}>{f.label}</label>
                        <select style={inputStyle}>
                          {f.options.map(o => <option key={o}>{o}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 20 }}>Choose Template</h3>
                <div style={{ display: 'grid', gap: 10 }}>
                  {[
                    { name: 'Flash Sale Promo', category: 'Marketing', status: 'approved', preview: '🔥 FLASH SALE! Get {{1}}% off all products...' },
                    { name: 'Order Confirmation', category: 'Transactional', status: 'approved', preview: 'Your order #{{1}} has been confirmed...' },
                    { name: 'Win-Back Offer', category: 'Marketing', status: 'approved', preview: 'We miss you! Here\'s {{1}}% off your next purchase...' },
                  ].map((t, i) => (
                    <div key={t.name} style={{ padding: 16, border: i === 0 ? '2px solid var(--primary)' : '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', background: i === 0 ? 'rgba(37,211,102,0.03)' : 'transparent', transition: 'all 0.15s' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{t.name}</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'rgba(99,102,241,0.1)', color: 'var(--accent)', fontWeight: 600 }}>{t.category}</span>
                          <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'rgba(37,211,102,0.1)', color: 'var(--primary)', fontWeight: 600 }}>{t.status}</span>
                        </div>
                      </div>
                      <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{t.preview}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step === 4 && (
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 20 }}>Schedule Campaign</h3>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div>
                    <label style={labelStyle}>Send Date</label>
                    <input type="date" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Send Time</label>
                    <input type="time" style={inputStyle} />
                  </div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <label style={labelStyle}>Timezone</label>
                  <select style={inputStyle}>
                    <option>UTC+0 (London)</option>
                    <option>UTC+4 (Dubai)</option>
                    <option>UTC-5 (New York)</option>
                  </select>
                </div>
                <div style={{ marginTop: 16, background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)', marginBottom: 4 }}>Smart Scheduling</div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Based on your audience data, the best time to send is <strong>Tuesday at 10:00 AM</strong></div>
                </div>
              </div>
            )}

            {step === 5 && (
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 20 }}>Review & Launch</h3>
                {[
                  { label: 'Campaign Name', value: 'Black Friday Flash Sale' },
                  { label: 'Type', value: 'One-time Broadcast' },
                  { label: 'Audience', value: '89,432 contacts' },
                  { label: 'Template', value: 'Flash Sale Promo' },
                  { label: 'Schedule', value: 'Nov 20, 2025 at 10:00 AM UTC' },
                ].map(r => (
                  <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{r.label}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{r.value}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 24 }}>
              {step > 1 && <button onClick={() => setStep(step - 1)} style={{ ...btnSecondary }}>← Back</button>}
              <button onClick={() => { if (step < 5) setStep(step + 1); else { setCreating(false); setStep(1) } }} style={{ ...btnPrimary }}>
                {step === 5 ? '🚀 Launch Campaign' : 'Continue →'}
              </button>
            </div>
          </div>

          {/* Preview */}
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Message Preview</div>
            <div style={{ background: '#ECE5DD', borderRadius: 16, padding: 16, minHeight: 200 }}>
              <div style={{ background: 'white', borderRadius: '12px 12px 12px 4px', padding: '12px 14px', maxWidth: '85%', boxShadow: '0 1px 2px rgba(0,0,0,0.1)' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#25D366', marginBottom: 6 }}>Flash Sale Promo</div>
                <div style={{ fontSize: 13, color: '#111', lineHeight: 1.5 }}>
                  🔥 <strong>FLASH SALE!</strong> Get <strong>30%</strong> off all products this Black Friday!<br/><br/>
                  Use code: <strong>BF2025</strong><br/>
                  Valid until Nov 29, 2025<br/><br/>
                  Shop now →
                </div>
                <div style={{ fontSize: 11, color: '#8B949E', textAlign: 'right', marginTop: 8 }}>10:00 AM ✓✓</div>
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Est. Reach</span>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>89,432</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Est. Cost</span>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>$536.59</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Template</span>
                <span style={{ fontWeight: 700, color: 'var(--success)' }}>✓ Approved</span>
              </div>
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
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Campaigns</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Manage your WhatsApp broadcast campaigns</p>
        </div>
        <button onClick={() => setCreating(true)} style={btnPrimary}><Plus size={15} /> Create Campaign</button>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Campaigns', value: '24', icon: '📢' },
          { label: 'Messages Sent', value: '1.2M', icon: '✉️' },
          { label: 'Avg. Read Rate', value: '78.4%', icon: '👁' },
          { label: 'Avg. Reply Rate', value: '23.1%', icon: '💬' },
        ].map(s => (
          <div key={s.label} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 18px', display: 'flex', gap: 12, alignItems: 'center' }}>
            <span style={{ fontSize: 24 }}>{s.icon}</span>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>{s.value}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
        {['all', 'running', 'scheduled', 'completed', 'draft'].map(f => (
          <button key={f} onClick={() => setActiveFilter(f)} style={{ padding: '7px 16px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: activeFilter === f ? 'var(--primary)' : 'var(--card)', color: activeFilter === f ? 'white' : 'var(--text-secondary)', border: activeFilter !== f ? '1px solid var(--border)' : 'none', transition: 'all 0.15s', textTransform: 'capitalize' }}>{f}</button>
        ))}
      </div>

      {/* Campaigns List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {filtered.map(c => (
          <div key={c.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 20, transition: 'all 0.15s' }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none' }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{c.name}</div>
                <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 20, ...statusConfig[c.status] }}>{statusConfig[c.status].label}</span>
                <span style={{ fontSize: 11, padding: '2px 9px', borderRadius: 20, background: 'var(--muted)', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{c.type}</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', gap: 16 }}>
                {c.template && <span>Template: {c.template}</span>}
                {c.date && <span><Calendar size={11} style={{ display: 'inline', marginRight: 3 }} />{c.date}</span>}
              </div>
            </div>

            {/* Metrics */}
            {c.status !== 'draft' && c.status !== 'scheduled' && (
              <div style={{ display: 'flex', gap: 24 }}>
                {[
                  { label: 'Audience', value: c.audience.toLocaleString() },
                  { label: 'Delivered', value: c.delivered.toLocaleString(), pct: Math.round(c.delivered / c.audience * 100) + '%' },
                  { label: 'Read', value: Math.round(c.read / c.audience * 100) + '%', highlight: true },
                  { label: 'Replied', value: Math.round(c.replied / c.audience * 100) + '%' },
                ].map(m => (
                  <div key={m.label} style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: m.highlight ? 'var(--primary)' : 'var(--text-primary)' }}>{m.value}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{m.label}</div>
                  </div>
                ))}
              </div>
            )}
            {c.status === 'scheduled' && (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Users size={14} /> {c.audience.toLocaleString()} contacts
              </div>
            )}

            <div style={{ display: 'flex', gap: 6 }}>
              {c.status === 'running' && <button style={{ ...iconBtn }}><Pause size={15} color="var(--icon-color)" /></button>}
              {c.status === 'draft' && <button onClick={() => setCreating(true)} style={{ ...iconBtn }}><Play size={15} color="var(--icon-color)" /></button>}
              <button style={{ ...iconBtn }}><Eye size={15} color="var(--icon-color)" /></button>
              <button style={{ ...iconBtn }}><MoreHorizontal size={15} color="var(--icon-color)" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const btnPrimary: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white', transition: 'all 0.15s' }
const btnSecondary: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)', transition: 'all 0.15s' }
const iconBtn: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, background: 'transparent', border: '1px solid var(--border)', borderRadius: 9, cursor: 'pointer' }
const inputStyle: React.CSSProperties = { width: '100%', padding: '10px 13px', border: '1.5px solid var(--border)', borderRadius: 11, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', fontFamily: 'Inter, sans-serif' }
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }
