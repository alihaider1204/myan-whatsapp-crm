import { useState } from 'react'
import { Check, Plus, Settings, ExternalLink } from 'lucide-react'

const integrations = [
  { id: 'meta', name: 'Meta Business', category: 'Core', desc: 'Connect your Meta Business account for WhatsApp API access.', connected: true, logo: 'f', color: '#0866FF' },
  { id: 'shopify', name: 'Shopify', category: 'E-commerce', desc: 'Sync orders, products, and customer data automatically.', connected: true, logo: '⬛', color: '#96BF48' },
  { id: 'hubspot', name: 'HubSpot', category: 'CRM', desc: 'Sync contacts, deals, and activities with HubSpot CRM.', connected: false, logo: '⚙', color: '#FF7A59' },
  { id: 'salesforce', name: 'Salesforce', category: 'CRM', desc: 'Bi-directional sync with Salesforce CRM and Marketing Cloud.', connected: false, logo: '☁', color: '#00A1E0' },
  { id: 'stripe', name: 'Stripe', category: 'Payments', desc: 'Track revenue and send payment notifications via WhatsApp.', connected: true, logo: 'S', color: '#635BFF' },
  { id: 'google', name: 'Google Sheets', category: 'Productivity', desc: 'Export conversations and analytics directly to Sheets.', connected: false, logo: '📊', color: '#34A853' },
  { id: 'zapier', name: 'Zapier', category: 'Automation', desc: 'Connect ChatFlow AI with 5,000+ apps via Zapier workflows.', connected: false, logo: 'Z', color: '#FF4A00' },
  { id: 'slack', name: 'Slack', category: 'Team', desc: 'Get WhatsApp notifications and alerts in your Slack channels.', connected: false, logo: '#', color: '#4A154B' },
  { id: 'webhook', name: 'Custom Webhook', category: 'Developer', desc: 'Send real-time events to any HTTP endpoint you configure.', connected: true, logo: '⚡', color: '#6366F1' },
  { id: 'restapi', name: 'REST API', category: 'Developer', desc: 'Full API access to build custom integrations and workflows.', connected: true, logo: '{}', color: '#0F172A' },
  { id: 'woocommerce', name: 'WooCommerce', category: 'E-commerce', desc: 'Sync WooCommerce orders and customers with ChatFlow AI.', connected: false, logo: '🛍', color: '#7F54B3' },
  { id: 'klaviyo', name: 'Klaviyo', category: 'Marketing', desc: 'Coordinate WhatsApp and email marketing campaigns.', connected: false, logo: 'K', color: '#000000' },
]

const categories = ['All', 'Core', 'CRM', 'E-commerce', 'Payments', 'Productivity', 'Automation', 'Team', 'Developer', 'Marketing']

export default function Integrations() {
  const [activeCategory, setActiveCategory] = useState('All')
  const [connecting, setConnecting] = useState<string | null>(null)
  const [connectedIds, setConnectedIds] = useState<Set<string>>(new Set(integrations.filter(i => i.connected).map(i => i.id)))

  const filtered = activeCategory === 'All' ? integrations : integrations.filter(i => i.category === activeCategory)

  const handleConnect = (id: string) => {
    setConnecting(id)
    setTimeout(() => {
      setConnectedIds(prev => { const n = new Set(prev); n.add(id); return n })
      setConnecting(null)
    }, 1500)
  }

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Integrations</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Connect your favorite tools to ChatFlow AI</p>
        </div>
        <button style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--secondary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white' }}>
          <ExternalLink size={15} /> API Documentation
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'flex', gap: 24, marginBottom: 24, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 24px' }}>
        {[
          { label: 'Connected', value: connectedIds.size, color: 'var(--success)' },
          { label: 'Available', value: integrations.length, color: 'var(--text-secondary)' },
          { label: 'API Calls Today', value: '14,820', color: 'var(--accent)' },
          { label: 'Webhooks Fired', value: '3,291', color: 'var(--primary)' },
        ].map(s => (
          <div key={s.label} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: s.color }}>{s.value}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{s.label}</div>
            <div style={{ width: 1, height: 32, background: 'var(--border)', marginLeft: 14 }} />
          </div>
        ))}
      </div>

      {/* Category Filter */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' }}>
        {categories.map(c => (
          <button key={c} onClick={() => setActiveCategory(c)} style={{ padding: '6px 14px', borderRadius: 9, border: activeCategory !== c ? '1px solid var(--border)' : 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: activeCategory === c ? 'var(--primary)' : 'var(--card)', color: activeCategory === c ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s' }}>{c}</button>
        ))}
      </div>

      {/* Integration Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
        {filtered.map(int => (
          <div key={int.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 22, transition: 'all 0.2s' }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
              <div style={{ width: 46, height: 46, borderRadius: 12, background: int.color + '15', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0, border: `1px solid ${int.color}25` }}>
                {int.logo}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{int.name}</div>
                  {connectedIds.has(int.id) && (
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(37,211,102,0.1)', color: 'var(--primary)', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 3 }}>
                      <Check size={9} />Connected
                    </span>
                  )}
                </div>
                <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 20, background: 'var(--muted)', color: 'var(--text-secondary)', fontWeight: 600 }}>{int.category}</span>
              </div>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 16 }}>{int.desc}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              {connectedIds.has(int.id) ? (
                <>
                  <button style={{ flex: 1, padding: '9px', background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Settings size={13} /> Configure
                  </button>
                  <button style={{ padding: '9px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>
                    Disconnect
                  </button>
                </>
              ) : (
                <button onClick={() => handleConnect(int.id)} style={{ flex: 1, padding: '9px', background: connecting === int.id ? 'var(--muted)' : 'var(--primary)', border: 'none', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, color: connecting === int.id ? 'var(--text-secondary)' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, transition: 'all 0.15s' }}>
                  {connecting === int.id ? 'Connecting...' : <><Plus size={13} />Connect</>}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
