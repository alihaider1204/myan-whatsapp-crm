import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff, ArrowRight, Check, Shield, Globe, Smartphone } from 'lucide-react'

type AuthMode = 'login' | 'register' | 'forgot' | 'reset' | 'verify' | '2fa'

export default function Auth() {
  const navigate = useNavigate()
  const location = useLocation()
  const initialMode: AuthMode = location.pathname === '/register' ? 'register' : location.pathname === '/forgot' ? 'forgot' : 'login'
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [otp, setOtp] = useState(['', '', '', '', '', ''])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setTimeout(() => {
      setLoading(false)
      if (mode === 'login') navigate('/onboarding')
      else if (mode === 'register') setMode('verify')
      else if (mode === 'verify') setMode('2fa')
      else if (mode === '2fa') navigate('/onboarding')
    }, 1200)
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', fontFamily: 'Inter, sans-serif' }}>
      {/* Left Panel */}
      <div style={{
        flex: 1, background: 'linear-gradient(145deg, #0F172A 0%, #1E293B 50%, #0F172A 100%)',
        display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
        padding: 48, position: 'relative', overflow: 'hidden'
      }}>
        {/* Decorative blobs */}
        <div style={{ position: 'absolute', top: -80, left: -80, width: 400, height: 400, background: 'radial-gradient(circle, rgba(37,211,102,0.12) 0%, transparent 70%)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: -60, right: -60, width: 300, height: 300, background: 'radial-gradient(circle, rgba(99,102,241,0.12) 0%, transparent 70%)', pointerEvents: 'none' }} />

        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 56 }}>
          <div style={{ width: 44, height: 44, borderRadius: 13, background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 20px rgba(37,211,102,0.35)' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="white">
              <path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.37 5.07L2 22l5.08-1.34A9.94 9.94 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2z"/>
            </svg>
          </div>
          <span style={{ fontSize: 22, fontWeight: 900, color: 'white' }}>ChatFlow AI</span>
        </div>

        <div style={{ maxWidth: 380, textAlign: 'center' }}>
          <h2 style={{ fontSize: 36, fontWeight: 900, color: 'white', marginBottom: 16, lineHeight: 1.2 }}>
            Transform your customer communication
          </h2>
          <p style={{ fontSize: 16, color: 'rgba(255,255,255,0.55)', lineHeight: 1.7, marginBottom: 40 }}>
            Join 50,000+ businesses using ChatFlow AI to send campaigns, automate support, and grow revenue.
          </p>

          {/* Features */}
          {[
            { icon: Shield, text: 'Meta Official WhatsApp Business API Partner' },
            { icon: Globe, text: '180+ countries, 99.9% uptime SLA' },
            { icon: Smartphone, text: 'Send 10M+ messages per day without limits' },
          ].map(({ icon: Icon, text }) => (
            <div key={text} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, textAlign: 'left' }}>
              <div style={{ width: 32, height: 32, borderRadius: 9, background: 'rgba(37,211,102,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon size={16} color="#25D366" />
              </div>
              <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)' }}>{text}</span>
            </div>
          ))}
        </div>

        {/* Stats */}
        <div style={{ display: 'flex', gap: 32, marginTop: 48 }}>
          {[{ v: '50K+', l: 'Businesses' }, { v: '2B+', l: 'Messages' }, { v: '4.9★', l: 'Rating' }].map(s => (
            <div key={s.l} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>{s.v}</div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>{s.l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Right Panel - Form */}
      <div style={{ width: 540, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '48px 64px', background: 'var(--background)' }}>
        {mode === 'login' && (
          <div className="fade-in">
            <h1 style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Welcome back</h1>
            <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 36 }}>Sign in to your ChatFlow AI account</p>

            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: 18 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6 }}>Email address</label>
                <input type="email" placeholder="you@company.com" style={inputStyle} />
              </div>
              <div style={{ marginBottom: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Password</label>
                  <button type="button" onClick={() => setMode('forgot')} style={{ fontSize: 13, color: 'var(--primary)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 500 }}>Forgot password?</button>
                </div>
                <div style={{ position: 'relative' }}>
                  <input type={showPass ? 'text' : 'password'} placeholder="••••••••" style={{ ...inputStyle, paddingRight: 44 }} />
                  <button type="button" onClick={() => setShowPass(!showPass)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}>
                    {showPass ? <EyeOff size={16} color="var(--icon-color)" /> : <Eye size={16} color="var(--icon-color)" />}
                  </button>
                </div>
              </div>
              <button type="submit" style={{ ...btnPrimary, width: '100%', justifyContent: 'center' }} disabled={loading}>
                {loading ? <LoadingSpinner /> : <><span>Sign in</span><ArrowRight size={18} /></>}
              </button>
            </form>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '24px 0' }}>
              <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>or continue with</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            </div>

            <button style={{ ...btnOutline, width: '100%', justifyContent: 'center', gap: 8 }}>
              <svg width="18" height="18" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
              Sign in with Google
            </button>

            <p style={{ textAlign: 'center', fontSize: 14, color: 'var(--text-secondary)', marginTop: 24 }}>
              Don't have an account?{' '}
              <button onClick={() => setMode('register')} style={{ color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>Sign up free</button>
            </p>
          </div>
        )}

        {mode === 'register' && (
          <div className="fade-in">
            <h1 style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Create your account</h1>
            <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 36 }}>Start your 14-day free trial — no credit card required</p>

            <form onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>First name</label>
                  <input placeholder="John" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Last name</label>
                  <input placeholder="Doe" style={inputStyle} />
                </div>
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Work email</label>
                <input type="email" placeholder="you@company.com" style={inputStyle} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Company name</label>
                <input placeholder="Acme Corp" style={inputStyle} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Phone number</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select style={{ ...inputStyle, width: 100 }}>
                    <option>+1 🇺🇸</option>
                    <option>+44 🇬🇧</option>
                    <option>+971 🇦🇪</option>
                    <option>+91 🇮🇳</option>
                  </select>
                  <input placeholder="555 000 0000" style={{ ...inputStyle, flex: 1 }} />
                </div>
              </div>
              <div style={{ marginBottom: 24 }}>
                <label style={labelStyle}>Password</label>
                <div style={{ position: 'relative' }}>
                  <input type={showPass ? 'text' : 'password'} placeholder="Min. 8 characters" style={{ ...inputStyle, paddingRight: 44 }} />
                  <button type="button" onClick={() => setShowPass(!showPass)} style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}>
                    {showPass ? <EyeOff size={16} color="var(--icon-color)" /> : <Eye size={16} color="var(--icon-color)" />}
                  </button>
                </div>
              </div>
              <button type="submit" style={{ ...btnPrimary, width: '100%', justifyContent: 'center' }} disabled={loading}>
                {loading ? <LoadingSpinner /> : <><span>Create account</span><ArrowRight size={18} /></>}
              </button>
            </form>

            <p style={{ textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)', marginTop: 16 }}>
              By signing up you agree to our{' '}
              <span style={{ color: 'var(--primary)', cursor: 'pointer' }}>Terms of Service</span> and{' '}
              <span style={{ color: 'var(--primary)', cursor: 'pointer' }}>Privacy Policy</span>
            </p>
            <p style={{ textAlign: 'center', fontSize: 14, color: 'var(--text-secondary)', marginTop: 12 }}>
              Already have an account?{' '}
              <button onClick={() => setMode('login')} style={{ color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>Sign in</button>
            </p>
          </div>
        )}

        {mode === 'verify' && (
          <div className="fade-in" style={{ textAlign: 'center' }}>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(37,211,102,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#25D366" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Check your email</h1>
            <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>We sent a verification code to <strong>you@company.com</strong></p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginBottom: 28 }}>
              {otp.map((v, i) => (
                <input key={i} maxLength={1} value={v}
                  onChange={e => { const n = [...otp]; n[i] = e.target.value; setOtp(n) }}
                  style={{ width: 52, height: 60, textAlign: 'center', fontSize: 24, fontWeight: 700, border: '2px solid var(--border)', borderRadius: 12, outline: 'none', color: 'var(--text-primary)', background: 'var(--card)', transition: 'border-color 0.15s' }}
                  onFocus={e => { e.currentTarget.style.borderColor = 'var(--primary)' }}
                  onBlur={e => { e.currentTarget.style.borderColor = 'var(--border)' }}
                />
              ))}
            </div>
            <button onClick={handleSubmit as any} style={{ ...btnPrimary, width: '100%', justifyContent: 'center' }}>
              Verify Email
            </button>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 16 }}>
              Didn't receive it? <span style={{ color: 'var(--primary)', cursor: 'pointer', fontWeight: 600 }}>Resend code</span>
            </p>
          </div>
        )}

        {mode === '2fa' && (
          <div className="fade-in" style={{ textAlign: 'center' }}>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(99,102,241,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Shield size={32} color="var(--accent)" />
            </div>
            <h1 style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Two-factor authentication</h1>
            <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 32 }}>Enter the 6-digit code from your authenticator app</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginBottom: 28 }}>
              {otp.map((v, i) => (
                <input key={i} maxLength={1} value={v}
                  onChange={e => { const n = [...otp]; n[i] = e.target.value; setOtp(n) }}
                  style={{ width: 52, height: 60, textAlign: 'center', fontSize: 24, fontWeight: 700, border: '2px solid var(--border)', borderRadius: 12, outline: 'none', color: 'var(--text-primary)', background: 'var(--card)', transition: 'border-color 0.15s' }}
                  onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent)' }}
                  onBlur={e => { e.currentTarget.style.borderColor = 'var(--border)' }}
                />
              ))}
            </div>
            <button onClick={handleSubmit as any} style={{ ...btnPrimary, width: '100%', justifyContent: 'center' }}>
              Verify & Continue
            </button>
          </div>
        )}

        {mode === 'forgot' && (
          <div className="fade-in">
            <h1 style={{ fontSize: 30, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>Reset password</h1>
            <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginBottom: 36 }}>Enter your email and we'll send you reset instructions</p>
            <form onSubmit={e => { e.preventDefault(); setMode('login') }}>
              <div style={{ marginBottom: 24 }}>
                <label style={labelStyle}>Email address</label>
                <input type="email" placeholder="you@company.com" style={inputStyle} />
              </div>
              <button type="submit" style={{ ...btnPrimary, width: '100%', justifyContent: 'center' }}>Send reset link</button>
            </form>
            <p style={{ textAlign: 'center', fontSize: 14, color: 'var(--text-secondary)', marginTop: 20 }}>
              <button onClick={() => setMode('login')} style={{ color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>← Back to sign in</button>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '11px 14px', border: '1.5px solid var(--border)',
  borderRadius: 12, fontSize: 14, color: 'var(--text-primary)', background: 'var(--card)',
  outline: 'none', fontFamily: 'Inter, sans-serif', transition: 'border-color 0.15s, box-shadow 0.15s'
}

const labelStyle: React.CSSProperties = {
  fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 6
}

const btnPrimary: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '13px 24px',
  background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer',
  fontSize: 15, fontWeight: 700, color: 'white', transition: 'all 0.15s',
  boxShadow: '0 4px 16px rgba(37,211,102,0.3)'
}

const btnOutline: React.CSSProperties = {
  display: 'flex', alignItems: 'center', padding: '12px 20px',
  background: 'var(--card)', border: '1.5px solid var(--border)', borderRadius: 12, cursor: 'pointer',
  fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', transition: 'all 0.15s'
}

function LoadingSpinner() {
  return (
    <div style={{ width: 20, height: 20, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', animation: 'spin 0.7s linear infinite' }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}
