import { Check, CreditCard, Download, TrendingUp, Zap, ArrowRight } from 'lucide-react'

const plans = [
  { name: 'Starter', price: 49, features: ['3 Team Members', '1,000 Conversations/mo', '2 Numbers', 'Basic Chatbots', 'Email Support'] },
  { name: 'Growth', price: 149, current: true, features: ['10 Team Members', '10,000 Conversations/mo', '5 Numbers', 'Advanced Chatbots', 'CRM Integration', 'Analytics', 'Priority Support'] },
  { name: 'Enterprise', price: 499, features: ['Unlimited Members', 'Unlimited Conversations', 'Unlimited Numbers', 'AI Assistant', 'White Label', 'SLA', 'Dedicated Manager'] },
]

const invoices = [
  { id: 'INV-2025-11', date: 'Nov 1, 2025', amount: 149, status: 'paid' },
  { id: 'INV-2025-10', date: 'Oct 1, 2025', amount: 149, status: 'paid' },
  { id: 'INV-2025-09', date: 'Sep 1, 2025', amount: 149, status: 'paid' },
  { id: 'INV-2025-08', date: 'Aug 1, 2025', amount: 149, status: 'paid' },
]

export default function Billing() {
  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Billing</h1>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Manage your subscription and payment details</p>
      </div>

      {/* Current Plan */}
      <div style={{ background: 'linear-gradient(135deg, #0F172A, #1E293B)', borderRadius: 20, padding: 28, marginBottom: 24, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: -40, right: -40, width: 200, height: 200, background: 'radial-gradient(circle, rgba(37,211,102,0.15) 0%, transparent 70%)' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>Current Plan</div>
            <div style={{ fontSize: 32, fontWeight: 900, color: 'white', marginBottom: 4 }}>Growth Plan</div>
            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)' }}>$149/month · Renews Dec 1, 2025</div>
            <div style={{ display: 'flex', gap: 16, marginTop: 16 }}>
              {[{ label: 'Conversations', used: 7240, limit: 10000 }, { label: 'Team Members', used: 6, limit: 10 }].map(u => (
                <div key={u.label}>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 4 }}>{u.label}: {u.used.toLocaleString()} / {u.limit.toLocaleString()}</div>
                  <div style={{ width: 160, height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${(u.used / u.limit) * 100}%`, background: u.used / u.limit > 0.8 ? '#EF4444' : '#25D366', borderRadius: 3 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <button style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '11px 20px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'white', boxShadow: '0 4px 16px rgba(37,211,102,0.3)' }}>
            <Zap size={15} /> Upgrade Plan
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24, marginBottom: 24 }}>
        {/* Plans */}
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Available Plans</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {plans.map(plan => (
              <div key={plan.name} style={{ background: 'var(--card)', border: plan.current ? '2px solid var(--primary)' : '1px solid var(--border)', borderRadius: 16, padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 16 }}>
                {plan.current && <div style={{ width: 4, height: '100%', background: 'var(--primary)', borderRadius: 4, flexShrink: 0 }} />}
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{plan.name}</span>
                    {plan.current && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(37,211,102,0.1)', color: 'var(--primary)' }}>Current</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                    {plan.features.slice(0, 4).map(f => (
                      <span key={f} style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 3 }}>
                        <Check size={11} color="var(--success)" />{f}
                      </span>
                    ))}
                    {plan.features.length > 4 && <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>+{plan.features.length - 4} more</span>}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)' }}>${plan.price}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>/month</div>
                  {!plan.current && (
                    <button style={{ marginTop: 8, padding: '7px 14px', background: 'var(--primary)', border: 'none', borderRadius: 9, cursor: 'pointer', fontSize: 12, fontWeight: 700, color: 'white' }}>
                      {plan.price > 149 ? 'Upgrade' : 'Downgrade'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Payment Method</div>
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 44, height: 28, background: 'linear-gradient(135deg, #1a1f71, #2563eb)', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 900, color: 'white', fontStyle: 'italic' }}>VISA</span>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>•••• •••• •••• 4242</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Expires 12/28</div>
                </div>
              </div>
              <span style={{ fontSize: 11, padding: '3px 9px', borderRadius: 20, background: 'rgba(37,211,102,0.1)', color: 'var(--primary)', fontWeight: 700, alignSelf: 'flex-start' }}>Default</span>
            </div>
            <button style={{ width: '100%', padding: '9px', background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <CreditCard size={14} /> Change Card
            </button>
          </div>

          {/* Usage */}
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>Usage This Month</div>
            {[
              { label: 'Conversations', used: 7240, limit: 10000, color: '#25D366' },
              { label: 'Messages', used: 48920, limit: 100000, color: '#6366F1' },
              { label: 'Campaigns', used: 8, limit: 20, color: '#F59E0B' },
            ].map(u => (
              <div key={u.label} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{u.label}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{u.used.toLocaleString()} / {u.limit.toLocaleString()}</span>
                </div>
                <div style={{ height: 5, background: 'var(--muted)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${(u.used / u.limit) * 100}%`, background: u.color, borderRadius: 3 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Invoices */}
      <div>
        <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 16 }}>Invoice History</div>
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                {['Invoice', 'Date', 'Plan', 'Amount', 'Status', ''].map(h => (
                  <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoices.map(inv => (
                <tr key={inv.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'var(--muted)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent' }}>
                  <td style={{ padding: '14px 16px', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{inv.id}</td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>{inv.date}</td>
                  <td style={{ padding: '14px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>Growth Plan</td>
                  <td style={{ padding: '14px 16px', fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>${inv.amount}.00</td>
                  <td style={{ padding: '14px 16px' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, background: 'rgba(37,211,102,0.1)', color: 'var(--primary)' }}>Paid</span>
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <button style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: 'var(--primary)', fontWeight: 600 }}>
                      <Download size={14} /> PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
