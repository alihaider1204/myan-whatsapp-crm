import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  MessageSquare, Bot, Megaphone, BarChart3, Zap, Users, Puzzle,
  ArrowRight, ChevronRight, Check, Star, Play, Globe, Shield, Clock,
  TrendingUp, Send, Inbox, Settings, Menu, X
} from 'lucide-react'

const features = [
  { icon: MessageSquare, title: 'Smart Messaging', desc: 'Manage all customer conversations in one unified inbox with AI-powered suggestions.', color: '#25D366' },
  { icon: Bot, title: 'Chatbot Builder', desc: 'Build powerful chatbots with our drag-and-drop builder — no code required.', color: '#6366F1' },
  { icon: Megaphone, title: 'Campaigns', desc: 'Send targeted broadcast messages and campaigns to your customer segments.', color: '#F59E0B' },
  { icon: Users, title: 'CRM Integration', desc: 'Sync contacts, deals, and pipelines with your favorite CRM tools seamlessly.', color: '#3B82F6' },
  { icon: BarChart3, title: 'Analytics', desc: 'Deep insights into message performance, agent productivity, and customer satisfaction.', color: '#EF4444' },
  { icon: Zap, title: 'Automation', desc: 'Automate repetitive tasks with smart triggers, conditions, and actions.', color: '#8B5CF6' },
  { icon: Puzzle, title: 'Integrations', desc: 'Connect 50+ tools including Shopify, Salesforce, HubSpot, and Zapier.', color: '#EC4899' },
  { icon: Bot, title: 'AI Assistant', desc: 'Let AI draft replies, categorize conversations, and surface key insights.', color: '#10B981' },
]

const integrations = [
  { name: 'WhatsApp', color: '#25D366', logo: '💬' },
  { name: 'Meta', color: '#0866FF', logo: 'f' },
  { name: 'Shopify', color: '#96BF48', logo: '⬛' },
  { name: 'HubSpot', color: '#FF7A59', logo: '⚙' },
  { name: 'Salesforce', color: '#00A1E0', logo: '☁' },
  { name: 'Google Sheets', color: '#34A853', logo: '📊' },
  { name: 'Zapier', color: '#FF4A00', logo: 'Z' },
  { name: 'Slack', color: '#4A154B', logo: '#' },
  { name: 'Stripe', color: '#635BFF', logo: 'S' },
]

const plans = [
  {
    name: 'Starter', price: 49, period: 'month',
    desc: 'Perfect for small businesses getting started.',
    features: ['3 Team Members', '1,000 Conversations/mo', '2 WhatsApp Numbers', 'Basic Chatbots', 'Email Support'],
    color: '#6366F1', cta: 'Start Free Trial'
  },
  {
    name: 'Growth', price: 149, period: 'month', popular: true,
    desc: 'For growing teams that need more power.',
    features: ['10 Team Members', '10,000 Conversations/mo', '5 WhatsApp Numbers', 'Advanced Chatbots', 'CRM Integration', 'Analytics', 'Priority Support'],
    color: '#25D366', cta: 'Start Free Trial'
  },
  {
    name: 'Enterprise', price: 499, period: 'month',
    desc: 'Full power for large scale operations.',
    features: ['Unlimited Members', 'Unlimited Conversations', 'Unlimited Numbers', 'AI Assistant', 'Custom Integrations', 'White Label', 'SLA Support', 'Dedicated Manager'],
    color: '#0F172A', cta: 'Contact Sales'
  },
]

const testimonials = [
  { name: 'Sarah Ahmed', role: 'CEO, RetailPro', avatar: 'SA', rating: 5, text: 'ChatFlow AI transformed how we handle customer support. Response times dropped by 70% and customer satisfaction is at an all-time high.' },
  { name: 'Marcus Chen', role: 'Head of Growth, TechStart', avatar: 'MC', rating: 5, text: 'The chatbot builder is incredibly powerful. We automated 60% of our support queries without writing a single line of code.' },
  { name: 'Priya Sharma', role: 'Operations Director, EcomGlobal', avatar: 'PS', rating: 5, text: 'The campaign analytics alone paid for itself in the first month. We now know exactly which messages convert and which don\'t.' },
]

const stats = [
  { value: '50K+', label: 'Active Businesses' },
  { value: '2B+', label: 'Messages Sent' },
  { value: '99.9%', label: 'Uptime SLA' },
  { value: '4.9/5', label: 'Customer Rating' },
]

export default function Landing() {
  const navigate = useNavigate()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [billingAnnual, setBillingAnnual] = useState(false)

  return (
    <div style={{ fontFamily: 'Inter, sans-serif', color: 'var(--text-primary)', background: 'var(--background)' }}>
      {/* Navbar */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 100, background: 'rgba(248,250,252,0.92)',
        backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
        borderBottom: '1px solid var(--border)'
      }}>
        <div style={{ maxWidth: 1440, margin: '0 auto', padding: '0 32px', display: 'flex', alignItems: 'center', height: 68 }}>
          {/* Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(37,211,102,0.3)' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
                <path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.37 5.07L2 22l5.08-1.34A9.94 9.94 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2z"/>
              </svg>
            </div>
            <span style={{ fontWeight: 800, fontSize: 18, color: 'var(--text-primary)' }}>ChatFlow AI</span>
          </div>

          {/* Nav Links */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 40px', flex: 1 }}>
            {['Features', 'Pricing', 'Solutions', 'Integrations', 'Developers', 'Blog'].map(item => (
              <button key={item} style={{ padding: '6px 14px', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)', borderRadius: 8, transition: 'all 0.15s' }}
                onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-primary)'; (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-secondary)'; (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}>
                {item}
              </button>
            ))}
          </div>

          {/* CTA */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button onClick={() => navigate('/login')} style={{ padding: '8px 18px', background: 'transparent', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', transition: 'all 0.15s' }}>
              Log in
            </button>
            <button onClick={() => navigate('/register')} style={{ padding: '8px 20px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white', transition: 'all 0.15s', boxShadow: '0 4px 12px rgba(37,211,102,0.3)' }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--primary-dark)' }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--primary)' }}>
              Start Free Trial
            </button>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section style={{ padding: '100px 32px 80px', maxWidth: 1440, margin: '0 auto', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
        {/* Background decoration */}
        <div style={{ position: 'absolute', top: -100, left: '50%', transform: 'translateX(-50%)', width: 800, height: 500, background: 'radial-gradient(ellipse at center, rgba(37,211,102,0.08) 0%, transparent 70%)', pointerEvents: 'none' }} />

        {/* Badge */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 16px', background: 'rgba(37,211,102,0.08)', border: '1px solid rgba(37,211,102,0.2)', borderRadius: 100, marginBottom: 24 }}>
          <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--primary)' }} className="pulse-green" />
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary)' }}>WhatsApp Business API Platform</span>
        </div>

        {/* Heading */}
        <h1 style={{ fontSize: 'clamp(40px, 6vw, 72px)', fontWeight: 900, lineHeight: 1.1, color: 'var(--text-primary)', marginBottom: 24, maxWidth: 900, margin: '0 auto 24px' }}>
          The WhatsApp Business Platform
          <br />
          <span style={{ background: 'linear-gradient(135deg, #25D366, #128C7E)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            Built for Scale
          </span>
        </h1>

        <p style={{ fontSize: 20, color: 'var(--text-secondary)', maxWidth: 640, margin: '0 auto 40px', lineHeight: 1.6 }}>
          Send campaigns, automate support, build chatbots, and manage your entire customer communication — all from one powerful platform.
        </p>

        {/* CTAs */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, marginBottom: 60 }}>
          <button
            onClick={() => navigate('/register')}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '14px 28px',
              background: 'var(--primary)', border: 'none', borderRadius: 14, cursor: 'pointer',
              fontSize: 16, fontWeight: 700, color: 'white', boxShadow: '0 8px 24px rgba(37,211,102,0.35)',
              transition: 'all 0.2s'
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-2px)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 12px 32px rgba(37,211,102,0.4)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(0)'; (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 8px 24px rgba(37,211,102,0.35)' }}
          >
            Start Free — No Card Required
            <ArrowRight size={18} />
          </button>
          <button
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '14px 24px',
              background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, cursor: 'pointer',
              fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', transition: 'all 0.15s'
            }}
          >
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={12} color="white" fill="white" />
            </div>
            Watch Demo
          </button>
        </div>

        {/* Trust badges */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 32, flexWrap: 'wrap', marginBottom: 60 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 13 }}>
            <Shield size={15} color="var(--success)" />
            Meta Official Partner
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 13 }}>
            <Check size={15} color="var(--success)" />
            GDPR Compliant
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 13 }}>
            <Globe size={15} color="var(--info)" />
            180+ Countries
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', fontSize: 13 }}>
            <Clock size={15} color="var(--warning)" />
            99.9% Uptime SLA
          </div>
        </div>

        {/* Dashboard Preview */}
        <div style={{
          position: 'relative', borderRadius: 20, overflow: 'hidden',
          border: '1px solid var(--border)', boxShadow: '0 32px 80px rgba(0,0,0,0.12)',
          background: 'var(--card)', maxWidth: 1100, margin: '0 auto'
        }}>
          {/* Browser chrome */}
          <div style={{ padding: '14px 20px', background: 'var(--muted)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#EF4444' }} />
            <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#F59E0B' }} />
            <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#22C55E' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--card)', padding: '4px 12px', borderRadius: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                <Shield size={11} /> app.chatflowai.com
              </div>
            </div>
          </div>
          {/* Dashboard Mini Preview */}
          <div style={{ display: 'flex', height: 420 }}>
            {/* Mini Sidebar */}
            <div style={{ width: 56, background: 'var(--secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '12px 0', gap: 4 }}>
              {[LayoutDashboard, MessageSquare, Users, Megaphone, Bot, BarChart3].map((Icon, i) => (
                <div key={i} style={{ width: 36, height: 36, borderRadius: 8, background: i === 0 ? 'rgba(37,211,102,0.2)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                  <Icon size={16} color={i === 0 ? '#25D366' : 'rgba(255,255,255,0.4)'} />
                </div>
              ))}
            </div>
            {/* Main content */}
            <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 14, overflow: 'hidden' }}>
              {/* KPI row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                {[
                  { label: 'Messages Sent', value: '24,891', change: '+12%', color: '#25D366' },
                  { label: 'Active Conversations', value: '1,247', change: '+8%', color: '#6366F1' },
                  { label: 'Campaign Reach', value: '89,432', change: '+24%', color: '#F59E0B' },
                  { label: 'Response Rate', value: '94.2%', change: '+3%', color: '#3B82F6' },
                ].map(kpi => (
                  <div key={kpi.label} style={{ background: 'var(--muted)', borderRadius: 12, padding: '12px 14px' }}>
                    <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginBottom: 4 }}>{kpi.label}</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>{kpi.value}</div>
                    <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>{kpi.change}</div>
                  </div>
                ))}
              </div>
              {/* Chart area */}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, flex: 1 }}>
                <div style={{ background: 'var(--muted)', borderRadius: 12, padding: '12px 14px' }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>Message Volume</div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120 }}>
                    {[65, 80, 55, 90, 70, 95, 85, 100, 75, 88, 92, 78].map((h, i) => (
                      <div key={i} style={{ flex: 1, background: i === 11 ? 'var(--primary)' : 'rgba(37,211,102,0.2)', borderRadius: '3px 3px 0 0', height: `${h}%`, transition: 'height 0.3s' }} />
                    ))}
                  </div>
                </div>
                <div style={{ background: 'var(--muted)', borderRadius: 12, padding: '12px 14px' }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>Top Agents</div>
                  {[{ name: 'Sarah K.', msgs: 234 }, { name: 'Mike R.', msgs: 187 }, { name: 'Anna L.', msgs: 156 }].map(a => (
                    <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 11 }}>
                      <span style={{ color: 'var(--text-secondary)' }}>{a.name}</span>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{a.msgs}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section style={{ padding: '60px 32px', background: 'var(--secondary)', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 40 }}>
          {stats.map(stat => (
            <div key={stat.label} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 48, fontWeight: 900, color: 'var(--primary)', lineHeight: 1 }}>{stat.value}</div>
              <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', marginTop: 8, fontWeight: 500 }}>{stat.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section style={{ padding: '100px 32px', maxWidth: 1440, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 64 }}>
          <div style={{ display: 'inline-block', padding: '6px 16px', background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 100, marginBottom: 16 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>Platform Features</span>
          </div>
          <h2 style={{ fontSize: 48, fontWeight: 900, color: 'var(--text-primary)', marginBottom: 16 }}>Everything you need to scale</h2>
          <p style={{ fontSize: 18, color: 'var(--text-secondary)', maxWidth: 540, margin: '0 auto' }}>
            A complete suite of tools to manage your WhatsApp customer communication at any scale.
          </p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20 }}>
          {features.map(f => (
            <div key={f.title} style={{
              background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16,
              padding: '28px 24px', cursor: 'pointer', transition: 'all 0.2s',
              position: 'relative', overflow: 'hidden'
            }}
              onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-4px)'; (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-lg)'; (e.currentTarget as HTMLDivElement).style.borderColor = f.color + '40' }}
              onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)'; (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.borderColor = 'var(--border)' }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: f.color + '15', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <f.icon size={22} color={f.color} />
              </div>
              <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>{f.title}</h3>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{f.desc}</p>
              <div style={{ position: 'absolute', top: 16, right: 16 }}>
                <ChevronRight size={16} color="var(--border)" />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Integrations */}
      <section style={{ padding: '80px 32px', background: 'var(--muted)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', textAlign: 'center' }}>
          <h2 style={{ fontSize: 36, fontWeight: 900, marginBottom: 12 }}>Connects with your stack</h2>
          <p style={{ fontSize: 16, color: 'var(--text-secondary)', marginBottom: 48 }}>Integrate with the tools your team already uses</p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap' }}>
            {integrations.map(int => (
              <div key={int.name} style={{
                background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14,
                padding: '16px 24px', display: 'flex', alignItems: 'center', gap: 10,
                transition: 'all 0.15s', cursor: 'pointer', boxShadow: 'var(--shadow-sm)'
              }}
                onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-sm)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: int.color + '18', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
                  {int.logo}
                </div>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{int.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section style={{ padding: '100px 32px', maxWidth: 1200, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 64 }}>
          <h2 style={{ fontSize: 42, fontWeight: 900, marginBottom: 12 }}>Loved by businesses worldwide</h2>
          <p style={{ fontSize: 16, color: 'var(--text-secondary)' }}>Join 50,000+ companies transforming customer communication</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24 }}>
          {testimonials.map(t => (
            <div key={t.name} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 20, padding: 28 }}>
              <div style={{ display: 'flex', gap: 2, marginBottom: 16 }}>
                {Array.from({ length: t.rating }).map((_, i) => (
                  <Star key={i} size={16} color="#F59E0B" fill="#F59E0B" />
                ))}
              </div>
              <p style={{ fontSize: 15, color: 'var(--text-primary)', lineHeight: 1.7, marginBottom: 20 }}>"{t.text}"</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'white' }}>{t.avatar}</span>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.role}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section style={{ padding: '100px 32px', background: 'var(--muted)' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', textAlign: 'center' }}>
          <h2 style={{ fontSize: 48, fontWeight: 900, marginBottom: 12 }}>Simple, transparent pricing</h2>
          <p style={{ fontSize: 16, color: 'var(--text-secondary)', marginBottom: 32 }}>No hidden fees. Cancel anytime.</p>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: 4, marginBottom: 48 }}>
            <button onClick={() => setBillingAnnual(false)} style={{ padding: '8px 20px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 600, background: !billingAnnual ? 'var(--primary)' : 'transparent', color: !billingAnnual ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s' }}>Monthly</button>
            <button onClick={() => setBillingAnnual(true)} style={{ padding: '8px 20px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 600, background: billingAnnual ? 'var(--primary)' : 'transparent', color: billingAnnual ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: 6 }}>
              Annual
              <span style={{ background: 'rgba(37,211,102,0.15)', color: 'var(--primary)', padding: '1px 7px', borderRadius: 20, fontSize: 11, fontWeight: 700 }}>-20%</span>
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24 }}>
            {plans.map(plan => (
              <div key={plan.name} style={{
                background: plan.popular ? 'var(--secondary)' : 'var(--card)',
                border: plan.popular ? '2px solid var(--primary)' : '1px solid var(--border)',
                borderRadius: 20, padding: 32, position: 'relative',
                transform: plan.popular ? 'scale(1.03)' : 'none',
                boxShadow: plan.popular ? '0 20px 60px rgba(37,211,102,0.2)' : 'none'
              }}>
                {plan.popular && (
                  <div style={{
                    position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)',
                    background: 'var(--primary)', color: 'white', fontSize: 12, fontWeight: 700,
                    padding: '4px 16px', borderRadius: 20
                  }}>Most Popular</div>
                )}
                <div style={{ fontSize: 20, fontWeight: 800, color: plan.popular ? 'white' : 'var(--text-primary)', marginBottom: 8 }}>{plan.name}</div>
                <div style={{ fontSize: 13, color: plan.popular ? 'rgba(255,255,255,0.6)' : 'var(--text-secondary)', marginBottom: 24 }}>{plan.desc}</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginBottom: 28 }}>
                  <span style={{ fontSize: 48, fontWeight: 900, color: plan.popular ? 'white' : 'var(--text-primary)' }}>${billingAnnual ? Math.floor(plan.price * 0.8) : plan.price}</span>
                  <span style={{ fontSize: 14, color: plan.popular ? 'rgba(255,255,255,0.5)' : 'var(--text-secondary)' }}>/{plan.period}</span>
                </div>
                <div style={{ marginBottom: 28 }}>
                  {plan.features.map(f => (
                    <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <Check size={15} color={plan.popular ? 'var(--primary)' : 'var(--success)'} />
                      <span style={{ fontSize: 14, color: plan.popular ? 'rgba(255,255,255,0.8)' : 'var(--text-primary)', fontWeight: 500 }}>{f}</span>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => navigate('/register')}
                  style={{
                    width: '100%', padding: '13px', background: plan.popular ? 'var(--primary)' : 'transparent',
                    border: plan.popular ? 'none' : '1px solid var(--border)', borderRadius: 12,
                    cursor: 'pointer', fontSize: 15, fontWeight: 700,
                    color: plan.popular ? 'white' : 'var(--text-primary)', transition: 'all 0.15s'
                  }}
                >
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Banner */}
      <section style={{ padding: '80px 32px' }}>
        <div style={{ maxWidth: 900, margin: '0 auto', background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)', borderRadius: 28, padding: '64px 80px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: -60, right: -60, width: 300, height: 300, background: 'radial-gradient(circle, rgba(37,211,102,0.15) 0%, transparent 70%)' }} />
          <div style={{ position: 'absolute', bottom: -40, left: -40, width: 200, height: 200, background: 'radial-gradient(circle, rgba(99,102,241,0.15) 0%, transparent 70%)' }} />
          <h2 style={{ fontSize: 48, fontWeight: 900, color: 'white', marginBottom: 16 }}>Ready to grow?</h2>
          <p style={{ fontSize: 18, color: 'rgba(255,255,255,0.65)', marginBottom: 36, maxWidth: 480, margin: '0 auto 36px' }}>
            Join 50,000+ businesses using ChatFlow AI to transform their customer communication.
          </p>
          <button
            onClick={() => navigate('/register')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '15px 32px',
              background: 'var(--primary)', border: 'none', borderRadius: 14, cursor: 'pointer',
              fontSize: 16, fontWeight: 700, color: 'white', boxShadow: '0 8px 24px rgba(37,211,102,0.4)', transition: 'all 0.2s'
            }}
          >
            Start Your Free Trial
            <ArrowRight size={18} />
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer style={{ background: 'var(--secondary)', color: 'white', padding: '64px 32px 32px' }}>
        <div style={{ maxWidth: 1440, margin: '0 auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', gap: 48, marginBottom: 48 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="white"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.37 5.07L2 22l5.08-1.34A9.94 9.94 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2z"/></svg>
                </div>
                <span style={{ fontWeight: 800, fontSize: 18 }}>ChatFlow AI</span>
              </div>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)', lineHeight: 1.7, maxWidth: 240 }}>
                The most powerful WhatsApp Business API platform for modern enterprises.
              </p>
              <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
                {['Twitter', 'LinkedIn', 'GitHub', 'YouTube'].map(s => (
                  <button key={s} style={{ width: 36, height: 36, borderRadius: 9, background: 'rgba(255,255,255,0.08)', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: 600, transition: 'background 0.15s' }}
                    onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.15)' }}
                    onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.08)' }}>
                    {s[0]}
                  </button>
                ))}
              </div>
            </div>
            {[
              { title: 'Product', links: ['Features', 'Pricing', 'Integrations', 'Changelog', 'Roadmap'] },
              { title: 'Solutions', links: ['E-commerce', 'Healthcare', 'Finance', 'Education', 'Real Estate'] },
              { title: 'Developers', links: ['Documentation', 'API Reference', 'SDKs', 'Webhooks', 'Status'] },
              { title: 'Company', links: ['About', 'Blog', 'Careers', 'Press', 'Contact'] },
            ].map(col => (
              <div key={col.title}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'white', marginBottom: 16 }}>{col.title}</div>
                {col.links.map(link => (
                  <div key={link} style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', marginBottom: 10, cursor: 'pointer', transition: 'color 0.12s' }}
                    onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.color = 'rgba(255,255,255,0.9)' }}
                    onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.color = 'rgba(255,255,255,0.5)' }}>
                    {link}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)' }}>© 2025 ChatFlow AI. All rights reserved.</div>
            <div style={{ display: 'flex', gap: 20 }}>
              {['Privacy Policy', 'Terms', 'Security', 'Cookies'].map(l => (
                <span key={l} style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', cursor: 'pointer' }}>{l}</span>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}

function LayoutDashboard(props: any) { return <svg {...props} xmlns="http://www.w3.org/2000/svg" width={props.size || 24} height={props.size || 24} viewBox="0 0 24 24" fill="none" stroke={props.color || 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg> }
