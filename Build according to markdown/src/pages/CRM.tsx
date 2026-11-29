import { useState } from 'react'
import { Plus, MoreHorizontal, Phone, Mail, Calendar, DollarSign, TrendingUp, Filter, Search } from 'lucide-react'

const stages = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']

const deals = [
  { id: 1, name: 'Enterprise Package - Acme Corp', contact: 'John Smith', stage: 'Negotiation', value: 48000, probability: 75, dueDate: 'Nov 25', assignee: 'Sarah K.', activity: 'Call scheduled' },
  { id: 2, name: 'Starter Plan - TechStart', contact: 'Maria Garcia', stage: 'Proposal', value: 12000, probability: 60, dueDate: 'Dec 1', assignee: 'Mike R.', activity: 'Proposal sent' },
  { id: 3, name: 'Growth Upgrade - RetailPro', contact: 'James Lee', stage: 'Qualified', value: 28800, probability: 45, dueDate: 'Dec 10', assignee: 'Anna L.', activity: 'Demo done' },
  { id: 4, name: 'Custom Integration - MegaCorp', contact: 'Priya Sharma', stage: 'Lead', value: 96000, probability: 20, dueDate: 'Jan 15', assignee: 'Sarah K.', activity: 'Intro call' },
  { id: 5, name: 'Team License - EduGlobal', contact: 'Chen Wei', stage: 'Won', value: 36000, probability: 100, dueDate: 'Nov 15', assignee: 'Mike R.', activity: 'Contract signed' },
]

const pipelineByStage = stages.slice(0, 4).map(stage => ({
  stage,
  deals: deals.filter(d => d.stage === stage),
}))

export default function CRM() {
  const [view, setView] = useState<'pipeline' | 'list'>('pipeline')
  const [addingDeal, setAddingDeal] = useState(false)

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>CRM</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Manage leads, deals, and pipeline</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ display: 'flex', gap: 2, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: 3 }}>
            {(['pipeline', 'list'] as const).map(v => (
              <button key={v} onClick={() => setView(v)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: view === v ? 'var(--primary)' : 'transparent', color: view === v ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s', textTransform: 'capitalize' }}>{v}</button>
            ))}
          </div>
          <button onClick={() => setAddingDeal(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white' }}>
            <Plus size={15} /> Add Deal
          </button>
        </div>
      </div>

      {/* Pipeline Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Pipeline', value: '$220,800', icon: DollarSign, color: '#25D366' },
          { label: 'Deals This Month', value: '18', icon: TrendingUp, color: '#6366F1' },
          { label: 'Win Rate', value: '64.3%', icon: TrendingUp, color: '#F59E0B' },
          { label: 'Avg. Deal Size', value: '$44,160', icon: DollarSign, color: '#3B82F6' },
        ].map(s => (
          <div key={s.label} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 11, background: s.color + '15', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <s.icon size={20} color={s.color} />
            </div>
            <div>
              <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>{s.value}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {view === 'pipeline' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, overflowX: 'auto' }}>
          {pipelineByStage.map(({ stage, deals: stageDeals }) => (
            <div key={stage} style={{ background: 'var(--muted)', borderRadius: 16, padding: 14, minHeight: 400 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{stage}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 1 }}>
                    {stageDeals.length} deals · ${stageDeals.reduce((s, d) => s + d.value, 0).toLocaleString()}
                  </div>
                </div>
                <button style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, width: 28, height: 28, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Plus size={13} color="var(--icon-color)" />
                </button>
              </div>

              {stageDeals.map(deal => (
                <div key={deal.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginBottom: 8, cursor: 'pointer', transition: 'all 0.15s' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-1px)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6, lineHeight: 1.3 }}>{deal.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 8 }}>{deal.contact}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>${deal.value.toLocaleString()}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', background: 'var(--muted)', padding: '2px 7px', borderRadius: 20 }}>{deal.probability}%</span>
                  </div>
                  <div style={{ height: 4, background: 'var(--muted)', borderRadius: 2, marginBottom: 8, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${deal.probability}%`, background: 'var(--primary)', borderRadius: 2 }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Due {deal.dueDate}</div>
                    <div style={{ fontSize: 11, background: 'rgba(99,102,241,0.08)', color: 'var(--accent)', padding: '2px 7px', borderRadius: 20, fontWeight: 600 }}>{deal.assignee}</div>
                  </div>
                </div>
              ))}

              {stageDeals.length === 0 && (
                <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-secondary)', fontSize: 13 }}>
                  No deals here yet
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                {['Deal Name', 'Contact', 'Stage', 'Value', 'Probability', 'Due Date', 'Assignee', ''].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {deals.map(deal => (
                <tr key={deal.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s', cursor: 'pointer' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{deal.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{deal.activity}</div>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{deal.contact}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <span style={{
                      fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
                      background: deal.stage === 'Won' ? 'rgba(37,211,102,0.1)' : deal.stage === 'Lost' ? 'rgba(239,68,68,0.1)' : 'rgba(99,102,241,0.1)',
                      color: deal.stage === 'Won' ? 'var(--primary)' : deal.stage === 'Lost' ? 'var(--danger)' : 'var(--accent)'
                    }}>{deal.stage}</span>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>${deal.value.toLocaleString()}</td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ flex: 1, height: 4, background: 'var(--muted)', borderRadius: 2, overflow: 'hidden', maxWidth: 80 }}>
                        <div style={{ height: '100%', width: `${deal.probability}%`, background: 'var(--primary)', borderRadius: 2 }} />
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{deal.probability}%</span>
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{deal.dueDate}</td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{deal.assignee}</td>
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
    </div>
  )
}
