import { AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import { TrendingUp, TrendingDown, Download, Calendar } from 'lucide-react'
import { useState } from 'react'

const msgData = [
  { date: 'Nov 1', sent: 4200, received: 3800, delivered: 4100 },
  { date: 'Nov 5', sent: 5800, received: 5200, delivered: 5700 },
  { date: 'Nov 8', sent: 4900, received: 4400, delivered: 4800 },
  { date: 'Nov 11', sent: 7200, received: 6500, delivered: 7100 },
  { date: 'Nov 14', sent: 6800, received: 6200, delivered: 6700 },
  { date: 'Nov 17', sent: 8900, received: 8100, delivered: 8800 },
  { date: 'Nov 19', sent: 9400, received: 8600, delivered: 9300 },
]

const revenueData = [
  { month: 'Jul', revenue: 42000, cost: 8200 },
  { month: 'Aug', revenue: 58000, cost: 9800 },
  { month: 'Sep', revenue: 51000, cost: 8900 },
  { month: 'Oct', revenue: 73000, cost: 11200 },
  { month: 'Nov', revenue: 89000, cost: 13400 },
]

const responseTimeData = [
  { hour: '00', avg: 8.2 }, { hour: '04', avg: 12.4 }, { hour: '08', avg: 4.1 },
  { hour: '12', avg: 3.8 }, { hour: '16', avg: 4.5 }, { hour: '20', avg: 6.2 },
]

const csatData = [
  { rating: '5 ⭐', count: 68, color: '#25D366' },
  { rating: '4 ⭐', count: 19, color: '#22C55E' },
  { rating: '3 ⭐', count: 8, color: '#F59E0B' },
  { rating: '2 ⭐', count: 3, color: '#EF4444' },
  { rating: '1 ⭐', count: 2, color: '#DC2626' },
]

const kpis = [
  { label: 'Total Messages', value: '2,847,293', change: +14.2, color: '#25D366', icon: '✉️' },
  { label: 'Delivery Rate', value: '98.7%', change: +0.3, color: '#22C55E', icon: '✅' },
  { label: 'Read Rate', value: '81.4%', change: +4.1, color: '#6366F1', icon: '👁' },
  { label: 'Response Rate', value: '34.2%', change: +8.9, color: '#F59E0B', icon: '💬' },
  { label: 'Avg Response Time', value: '4.2 min', change: -18.4, color: '#3B82F6', icon: '⏱' },
  { label: 'CSAT Score', value: '4.8/5', change: +2.1, color: '#8B5CF6', icon: '⭐' },
]

export default function Analytics() {
  const [period, setPeriod] = useState('30d')

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Analytics</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Track messaging performance and insights</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ display: 'flex', gap: 2, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: 3 }}>
            {['7d', '30d', '90d', '1y'].map(p => (
              <button key={p} onClick={() => setPeriod(p)} style={{ padding: '6px 12px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: period === p ? 'var(--primary)' : 'transparent', color: period === p ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s' }}>{p}</button>
            ))}
          </div>
          <button style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 500, color: 'var(--text-secondary)' }}>
            <Download size={14} /> Export
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 14, marginBottom: 24 }}>
        {kpis.map(kpi => (
          <div key={kpi.label} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 14px', transition: 'all 0.2s' }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
              <span style={{ fontSize: 18 }}>{kpi.icon}</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: kpi.change > 0 ? 'var(--success)' : 'var(--danger)', display: 'flex', alignItems: 'center', gap: 2 }}>
                {kpi.change > 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}{Math.abs(kpi.change)}%
              </span>
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 3 }}>{kpi.value}</div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{kpi.label}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 20, marginBottom: 20 }}>
        {/* Message Volume */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 20 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Message Volume</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Daily sent, received, delivered</div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              {[{ color: '#25D366', label: 'Sent' }, { color: '#6366F1', label: 'Received' }, { color: '#F59E0B', label: 'Delivered' }].map(l => (
                <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: l.color }} />{l.label}
                </div>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={msgData}>
              <defs>
                {[{ id: 'g1', color: '#25D366' }, { id: 'g2', color: '#6366F1' }, { id: 'g3', color: '#F59E0B' }].map(g => (
                  <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={g.color} stopOpacity={0.12} />
                    <stop offset="95%" stopColor={g.color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }} />
              <Area type="monotone" dataKey="sent" stroke="#25D366" strokeWidth={2} fill="url(#g1)" />
              <Area type="monotone" dataKey="received" stroke="#6366F1" strokeWidth={2} fill="url(#g2)" />
              <Area type="monotone" dataKey="delivered" stroke="#F59E0B" strokeWidth={2} fill="url(#g3)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* CSAT */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Customer Satisfaction</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>Based on 4,287 ratings</div>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, marginBottom: 16 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 48, fontWeight: 900, color: 'var(--primary)' }}>4.8</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>out of 5.0</div>
            </div>
          </div>
          {csatData.map(d => (
            <div key={d.rating} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', width: 28 }}>{d.rating.split(' ')[0]}</span>
              <div style={{ flex: 1, height: 8, background: 'var(--muted)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${d.count}%`, background: d.color, borderRadius: 4, transition: 'width 0.5s' }} />
              </div>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', width: 32, textAlign: 'right' }}>{d.count}%</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* Revenue */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Revenue Attribution</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>Revenue generated from WhatsApp campaigns</div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={revenueData} barSize={20} barGap={8}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} tickFormatter={v => '$' + (v/1000) + 'k'} />
              <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }} formatter={(v: number) => ['$' + v.toLocaleString()]} />
              <Bar dataKey="revenue" fill="#25D366" radius={[4, 4, 0, 0]} />
              <Bar dataKey="cost" fill="rgba(239,68,68,0.3)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Response Time */}
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Avg Response Time</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>By hour of day (minutes)</div>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={responseTimeData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="hour" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} tickFormatter={v => v + ':00'} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} tickFormatter={v => v + 'm'} />
              <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }} formatter={(v: number) => [v + ' min', 'Avg Time']} />
              <Line type="monotone" dataKey="avg" stroke="#6366F1" strokeWidth={2.5} dot={{ fill: '#6366F1', strokeWidth: 0, r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
