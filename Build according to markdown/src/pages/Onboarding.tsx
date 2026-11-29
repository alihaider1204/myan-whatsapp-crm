import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ArrowRight, ArrowLeft, Building2, Smartphone, Globe, Webhook, CheckCircle } from 'lucide-react'

const steps = [
  { id: 1, title: 'Create Workspace', icon: Building2, desc: 'Set up your organization' },
  { id: 2, title: 'Connect Meta', icon: Globe, desc: 'Link your Meta Business' },
  { id: 3, title: 'Verify Business', icon: CheckCircle, desc: 'Verify your business account' },
  { id: 4, title: 'Connect Number', icon: Smartphone, desc: 'Add your WhatsApp number' },
  { id: 5, title: 'Webhook Setup', icon: Webhook, desc: 'Configure webhooks' },
]

export default function Onboarding() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [workspaceName, setWorkspaceName] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  const handleNext = () => {
    if (step < 5) setStep(step + 1)
    else {
      setLoading(true)
      setTimeout(() => { setLoading(false); setDone(true) }, 1500)
    }
  }

  if (done) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--background)', fontFamily: 'Inter, sans-serif' }}>
        <div style={{ textAlign: 'center', maxWidth: 480 }}>
          <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', boxShadow: '0 16px 40px rgba(37,211,102,0.35)' }}>
            <Check size={40} color="white" strokeWidth={3} />
          </div>
          <h2 style={{ fontSize: 36, fontWeight: 900, color: 'var(--text-primary)', marginBottom: 12 }}>You're all set! 🎉</h2>
          <p style={{ fontSize: 16, color: 'var(--text-secondary)', marginBottom: 32, lineHeight: 1.6 }}>Your ChatFlow AI workspace is ready. Start sending messages and automating your customer communication.</p>
          <button onClick={() => navigate('/dashboard')} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '14px 28px', background: 'var(--primary)', border: 'none', borderRadius: 14, cursor: 'pointer', fontSize: 16, fontWeight: 700, color: 'white', boxShadow: '0 8px 24px rgba(37,211,102,0.3)' }}>
            Go to Dashboard <ArrowRight size={18} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)', fontFamily: 'Inter, sans-serif', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{ padding: '24px 48px', borderBottom: '1px solid var(--border)', background: 'var(--card)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.37 5.07L2 22l5.08-1.34A9.94 9.94 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2z"/></svg>
          </div>
          <span style={{ fontWeight: 800, fontSize: 18, color: 'var(--text-primary)' }}>ChatFlow AI</span>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Step {step} of {steps.length}</div>
      </div>

      <div style={{ flex: 1, display: 'flex', padding: 48, gap: 48, maxWidth: 1100, margin: '0 auto', width: '100%' }}>
        {/* Steps sidebar */}
        <div style={{ width: 280, flexShrink: 0 }}>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Setup Wizard</h2>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 32 }}>Complete these steps to get started</p>

          <div style={{ position: 'relative' }}>
            {steps.map((s, i) => {
              const isComplete = step > s.id
              const isCurrent = step === s.id
              return (
                <div key={s.id} style={{ display: 'flex', gap: 14, marginBottom: i < steps.length - 1 ? 0 : 0 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{
                      width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: isComplete ? 'var(--primary)' : isCurrent ? 'var(--secondary)' : 'var(--muted)',
                      border: isCurrent ? '2px solid var(--primary)' : 'none',
                      flexShrink: 0, transition: 'all 0.3s', zIndex: 1, position: 'relative'
                    }}>
                      {isComplete ? <Check size={18} color="white" /> : <s.icon size={18} color={isCurrent ? '#25D366' : 'var(--icon-color)'} />}
                    </div>
                    {i < steps.length - 1 && (
                      <div style={{ width: 2, flex: 1, minHeight: 32, background: isComplete ? 'var(--primary)' : 'var(--border)', margin: '4px 0', transition: 'background 0.3s' }} />
                    )}
                  </div>
                  <div style={{ paddingTop: 8, paddingBottom: i < steps.length - 1 ? 24 : 0 }}>
                    <div style={{ fontSize: 14, fontWeight: isCurrent ? 700 : 500, color: isCurrent ? 'var(--text-primary)' : isComplete ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{s.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{s.desc}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Step Content */}
        <div style={{ flex: 1 }}>
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 20, padding: 40, minHeight: 440 }} className="fade-in">
            {step === 1 && (
              <div>
                <h3 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Create your workspace</h3>
                <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>A workspace is your company's hub for all WhatsApp communications</p>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Workspace name</label>
                  <input value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} placeholder="Acme Corp" style={inputStyle} />
                </div>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Industry</label>
                  <select style={inputStyle}>
                    <option>E-commerce</option>
                    <option>Healthcare</option>
                    <option>Finance</option>
                    <option>Education</option>
                    <option>Real Estate</option>
                    <option>Other</option>
                  </select>
                </div>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Team size</label>
                  <select style={inputStyle}>
                    <option>1-10 employees</option>
                    <option>11-50 employees</option>
                    <option>51-200 employees</option>
                    <option>200+ employees</option>
                  </select>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <h3 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Connect your Meta account</h3>
                <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>Link your Meta Business account to access the WhatsApp Business API</p>
                <div style={{ background: 'rgba(37,211,102,0.06)', border: '1px solid rgba(37,211,102,0.2)', borderRadius: 16, padding: 24, marginBottom: 24 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>Prerequisites</div>
                  {['Active Meta Business account', 'Facebook Business Manager access', 'Valid business phone number'].map(item => (
                    <div key={item} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <Check size={14} color="var(--success)" />
                      <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{item}</span>
                    </div>
                  ))}
                </div>
                <button style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 24px', background: '#0866FF', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 15, fontWeight: 700, color: 'white', width: '100%', justifyContent: 'center' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
                  Connect with Meta
                </button>
              </div>
            )}

            {step === 3 && (
              <div>
                <h3 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Verify your business</h3>
                <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>Meta requires business verification to access the WhatsApp Business API</p>
                <div style={{ display: 'grid', gap: 14 }}>
                  {[
                    { label: 'Legal Business Name', placeholder: 'Acme Corporation Ltd.' },
                    { label: 'Business Registration Number', placeholder: 'REG-12345678' },
                    { label: 'Business Website', placeholder: 'https://acmecorp.com' },
                    { label: 'Business Address', placeholder: '123 Main St, City, Country' },
                  ].map(f => (
                    <div key={f.label}>
                      <label style={labelStyle}>{f.label}</label>
                      <input placeholder={f.placeholder} style={inputStyle} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step === 4 && (
              <div>
                <h3 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Connect your phone number</h3>
                <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>Add the phone number you'll use for WhatsApp Business messaging</p>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Country code</label>
                  <select style={inputStyle}>
                    <option>+1 (United States)</option>
                    <option>+44 (United Kingdom)</option>
                    <option>+971 (UAE)</option>
                    <option>+91 (India)</option>
                  </select>
                </div>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Phone number</label>
                  <input type="tel" placeholder="555 000 0000" style={inputStyle} />
                </div>
                <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 12, padding: 14 }}>
                  <span style={{ fontSize: 13, color: 'var(--warning)', fontWeight: 500 }}>⚠ This number must not be currently registered with WhatsApp</span>
                </div>
              </div>
            )}

            {step === 5 && (
              <div>
                <h3 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Configure webhooks</h3>
                <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>Set up webhooks to receive real-time updates from WhatsApp</p>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Your webhook URL</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input value="https://api.chatflowai.com/webhook/abc123" readOnly style={{ ...inputStyle, background: 'var(--muted)', flex: 1, fontFamily: 'monospace', fontSize: 12 }} />
                    <button style={{ padding: '11px 16px', background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Copy</button>
                  </div>
                </div>
                <div style={{ marginBottom: 20 }}>
                  <label style={labelStyle}>Verify token</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input value="chatflow_verify_abc123" readOnly style={{ ...inputStyle, background: 'var(--muted)', flex: 1, fontFamily: 'monospace', fontSize: 12 }} />
                    <button style={{ padding: '11px 16px', background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 12, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Copy</button>
                  </div>
                </div>
                <div style={{ background: 'rgba(37,211,102,0.06)', border: '1px solid rgba(37,211,102,0.2)', borderRadius: 14, padding: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary)', marginBottom: 8 }}>Subscribe to these webhook events:</div>
                  {['messages', 'message_deliveries', 'message_reads', 'messaging_referrals'].map(e => (
                    <div key={e} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <Check size={12} color="var(--primary)" />
                      <code style={{ fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{e}</code>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Navigation */}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
            <button
              onClick={() => step > 1 && setStep(step - 1)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 24px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, cursor: step > 1 ? 'pointer' : 'not-allowed', fontSize: 15, fontWeight: 600, color: 'var(--text-secondary)', opacity: step > 1 ? 1 : 0.4, transition: 'all 0.15s' }}
            >
              <ArrowLeft size={18} /> Back
            </button>
            <button
              onClick={handleNext}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 28px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 15, fontWeight: 700, color: 'white', boxShadow: '0 4px 16px rgba(37,211,102,0.3)', transition: 'all 0.15s' }}
            >
              {loading ? 'Setting up...' : step === 5 ? 'Complete Setup' : 'Continue'} {!loading && <ArrowRight size={18} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '11px 14px', border: '1.5px solid var(--border)',
  borderRadius: 12, fontSize: 14, color: 'var(--text-primary)', background: 'var(--card)',
  outline: 'none', fontFamily: 'Inter, sans-serif', transition: 'border-color 0.15s'
}

const labelStyle: React.CSSProperties = {
  fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6
}
