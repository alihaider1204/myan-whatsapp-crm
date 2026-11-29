import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import { TrendingUp, TrendingDown, MessageSquare, Users, Megaphone, DollarSign, Clock, Star, ArrowRight, MoreHorizontal } from 'lucide-react'

const messageData = [
  { day: 'Mon', sent: 1200, received: 980 },
  { day: 'Tue', sent: 1890, received: 1560 },
  { day: 'Wed', sent: 1400, received: 1100 },
  { day: 'Thu', sent: 2100, received: 1750 },
  { day: 'Fri', sent: 2400, received: 2000 },
  { day: 'Sat', sent: 1600, received: 1300 },
  { day: 'Sun', sent: 980, received: 800 },
]

const campaignData = [
  { name: 'Summer', delivered: 89, read: 72, replied: 34 },
  { name: 'Flash', delivered: 95, read: 81, replied: 42 },
  { name: 'Loyalty', delivered: 78, read: 65, replied: 28 },
  { name: 'Promo', delivered: 92, read: 78, replied: 38 },
  { name: 'Reminder', delivered: 85, read: 70, replied: 31 },
]

const pieData = [
  { name: 'Resolved', value: 68, color: '#25D366' },
  { name: 'Active', value: 22, color: '#6366F1' },
  { name: 'Pending', value: 10, color: '#F59E0B' },
]

const topAgents = [
  { name: 'Sarah Kim', avatar: 'SK', msgs: 234, rating: 4.9, resolved: 89, status: 'online' },
  { name: 'Mike Roberts', avatar: 'MR', msgs: 187, rating: 4.7, resolved: 72, status: 'online' },
  { name: 'Anna Lee', avatar: 'AL', msgs: 156, rating: 4.8, resolved: 65, status: 'away' },
  { name: 'David Park', avatar: 'DP', msgs: 142, rating: 4.6, resolved: 58, status: 'offline' },
]

const recentActivity = [
  { type: 'message', text: 'New conversation from Emma Watson', time: '2m ago', icon: '💬' },
  { type: 'campaign', text: 'Campaign "Flash Sale" reached 12,000 contacts', time: '15m ago', icon: '📢' },
  { type: 'template', text: 'Template "Order Confirmation" approved', time: '1h ago', icon: '✅' },
  { type: 'contact', text: '142 new contacts imported from CSV', time: '2h ago', icon: '👥' },
  { type: 'bot', text: 'Chatbot "Support Bot" escalated 3 conversations', time: '3h ago', icon: '🤖' },
]

const upcomingCampaigns = [
  { name: 'Black Friday Early Access', date: 'Nov 20, 2025', audience: '45,231', status: 'scheduled' },
  { name: 'Customer Re-engagement', date: 'Nov 22, 2025', audience: '12,450', status: 'draft' },
  { name: 'Holiday Wishlist', date: 'Dec 1, 2025', audience: '89,120', status: 'scheduled' },
]

const kpis = [
  { label: 'Messages Sent', value: '24,891', change: +12.4, icon: MessageSquare, color: '#25D366', bg: 'rgba(37,211,102,0.1)' },
  { label: 'Active Conversations', value: '1,247', change: +8.1, icon: Users, color: '#6366F1', bg: 'rgba(99,102,241,0.1)' },
  { label: 'Campaign Reach', value: '89,432', change: +24.7, icon: Megaphone, color: '#F59E0B', bg: 'rgba(245,158,11,0.1)' },
  { label: 'Revenue Generated', value: '$48,290', change: +18.2, icon: DollarSign, color: '#3B82F6', bg: 'rgba(59,130,246,0.1)' },
  { label: 'Avg Response Time', value: '4.2 min', change: -15.3, icon: Clock, color: '#EF4444', bg: 'rgba(239,68,68,0.1)' },
  { label: 'CSAT Score', value: '4.8/5.0', change: +2.1, icon: Star, color: '#8B5CF6', bg: 'rgba(139,92,246,0.1)' },
]

export default function Dashboard() {
  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 28 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Dashboard</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Good morning, John. Here's what's happening today.</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {['Today', '7 Days', '30 Days'].map((t, i) => (
            <button key={t} style={{
              padding: '8px 16px', borderRadius: 10, border: i === 0 ? 'none' : '1px solid var(--border)',
              background: i === 0 ? 'var(--primary)' : 'var(--card)', color: i === 0 ? 'white' : 'var(--text-secondary)',
              fontSize: 13, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s'
            }}>{t}</button>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 16, marginBottom: 24 }}>
        {kpis.map(kpi => (
          <div key={kpi.label} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: '18px 16px', transition: 'all 0.2s', cursor: 'default' }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: kpi.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <kpi.icon size={18} color={kpi.color} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700, color: kpi.change > 0 ? 'var(--success)' : 'var(--danger)' }}>
                {kpi.change > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {Math.abs(kpi.change)}%
              </div>
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 4 }}>{kpi.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 20, marginBottom: 20 }}>
        {/* Message Volume Area Chart */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Message Volume</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>This week</div>
            </div>
            <div style={{ display: 'flex', gap: 16, fontSize: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#25D366' }} />
                <span style={{ color: 'var(--text-secondary)' }}>Sent</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#6366F1' }} />
                <span style={{ color: 'var(--text-secondary)' }}>Received</span>
              </div>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={messageData}>
              <defs>
                <linearGradient id="sentGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#25D366" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#25D366" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="recvGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366F1" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#6366F1" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="day" tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }} />
              <Area type="monotone" dataKey="sent" stroke="#25D366" strokeWidth={2} fill="url(#sentGrad)" />
              <Area type="monotone" dataKey="received" stroke="#6366F1" strokeWidth={2} fill="url(#recvGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Conversation Status Pie */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Conversation Status</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>Total 1,247 active</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <PieChart width={160} height={160}>
              <Pie data={pieData} cx={80} cy={80} innerRadius={50} outerRadius={75} paddingAngle={3} dataKey="value">
                {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
            </PieChart>
          </div>
          <div style={{ marginTop: 12 }}>
            {pieData.map(d => (
              <div key={d.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: d.color }} />
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{d.name}</span>
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{d.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
        {/* Campaign Performance Bar Chart */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Campaign Performance</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Last 5 campaigns (%)</div>
            </div>
            <button style={{ fontSize: 12, color: 'var(--primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
              View all <ArrowRight size={13} />
            </button>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={campaignData} barSize={12} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }} />
              <Bar dataKey="delivered" fill="#25D366" radius={[4, 4, 0, 0]} />
              <Bar dataKey="read" fill="#6366F1" radius={[4, 4, 0, 0]} />
              <Bar dataKey="replied" fill="#F59E0B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Top Agents */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Top Agents</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>This week</div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {topAgents.map((agent, i) => (
              <div key={agent.name} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', width: 16, textAlign: 'right' }}>{i + 1}</div>
                <div style={{ position: 'relative' }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: `linear-gradient(135deg, hsl(${i * 70 + 120}, 60%, 50%), hsl(${i * 70 + 160}, 60%, 40%))`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'white' }}>{agent.avatar}</span>
                  </div>
                  <div style={{ position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, borderRadius: '50%', background: agent.status === 'online' ? 'var(--success)' : agent.status === 'away' ? 'var(--warning)' : 'var(--border)', border: '2px solid white' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{agent.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{agent.msgs} messages · {agent.resolved}% resolved</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <Star size={12} color="#F59E0B" fill="#F59E0B" />
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{agent.rating}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Row */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* Recent Activity */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Recent Activity</div>
          {recentActivity.map((a, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, marginBottom: 14, alignItems: 'flex-start' }}>
              <div style={{ width: 32, height: 32, borderRadius: 9, background: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>
                {a.icon}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>{a.text}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{a.time}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Upcoming Campaigns */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Upcoming Campaigns</div>
            <button style={{ fontSize: 12, color: 'var(--primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>+ New</button>
          </div>
          {upcomingCampaigns.map(c => (
            <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14, padding: '12px 14px', background: 'var(--muted)', borderRadius: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 3 }}>{c.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{c.date} · {c.audience} contacts</div>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20,
                background: c.status === 'scheduled' ? 'rgba(37,211,102,0.1)' : 'rgba(245,158,11,0.1)',
                color: c.status === 'scheduled' ? 'var(--primary)' : 'var(--warning)'
              }}>
                {c.status}
              </span>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                <MoreHorizontal size={16} color="var(--icon-color)" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
