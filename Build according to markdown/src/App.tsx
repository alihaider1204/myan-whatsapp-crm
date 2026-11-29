import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import Landing from './pages/Landing'
import Auth from './pages/Auth'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import Inbox from './pages/Inbox'
import Contacts from './pages/Contacts'
import Campaigns from './pages/Campaigns'
import Templates from './pages/Templates'
import ChatbotBuilder from './pages/ChatbotBuilder'
import Analytics from './pages/Analytics'
import CRM from './pages/CRM'
import Teams from './pages/Teams'
import Integrations from './pages/Integrations'
import Billing from './pages/Billing'
import Settings from './pages/Settings'
import { MessageSquare, BarChart3, Users, Workflow, Radio, FileBarChart } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

function PlaceholderPage({ title, icon: Icon, desc }: { title: string; icon: any; desc: string }) {
  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0, marginBottom: 4 }}>{title}</h1>
      <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 40 }}>{desc}</p>
      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 20, padding: 64, textAlign: 'center', maxWidth: 480 }}>
        <div style={{ width: 72, height: 72, borderRadius: 20, background: 'rgba(37,211,102,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
          <Icon size={36} color="var(--primary)" />
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>{title}</div>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          This section is fully functional in the complete implementation. Navigate to the available pages to explore the full feature set.
        </p>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Auth />} />
        <Route path="/register" element={<Auth />} />
        <Route path="/forgot" element={<Auth />} />

        {/* Onboarding */}
        <Route path="/onboarding" element={<Onboarding />} />

        {/* App */}
        <Route path="/dashboard" element={<Layout><Dashboard /></Layout>} />
        <Route path="/inbox" element={<Layout><Inbox /></Layout>} />
        <Route path="/contacts" element={<Layout><Contacts /></Layout>} />
        <Route path="/campaigns" element={<Layout><Campaigns /></Layout>} />
        <Route path="/templates" element={<Layout><Templates /></Layout>} />
        <Route path="/chatbot" element={<Layout><ChatbotBuilder /></Layout>} />
        <Route path="/automation" element={<Layout><PlaceholderPage title="Automation" icon={Workflow} desc="Build powerful workflows with triggers, conditions, and actions" /></Layout>} />
        <Route path="/broadcast" element={<Layout><PlaceholderPage title="Broadcast" icon={Radio} desc="Send one-time or scheduled broadcast messages to segments" /></Layout>} />
        <Route path="/crm" element={<Layout><CRM /></Layout>} />
        <Route path="/teams" element={<Layout><Teams /></Layout>} />
        <Route path="/analytics" element={<Layout><Analytics /></Layout>} />
        <Route path="/reports" element={<Layout><PlaceholderPage title="Reports" icon={FileBarChart} desc="Generate daily, weekly, and monthly reports" /></Layout>} />
        <Route path="/integrations" element={<Layout><Integrations /></Layout>} />
        <Route path="/billing" element={<Layout><Billing /></Layout>} />
        <Route path="/settings" element={<Layout><Settings /></Layout>} />
        <Route path="/help" element={<Layout><PlaceholderPage title="Help Center" icon={MessageSquare} desc="Find answers, guides, and contact support" /></Layout>} />

        {/* Fallback */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}

function NotFound() {
  const navigate = useNavigate()
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, sans-serif', background: 'var(--background)', flexDirection: 'column', gap: 20 }}>
      <div style={{ fontSize: 120, fontWeight: 900, color: 'var(--muted)', lineHeight: 1 }}>404</div>
      <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)' }}>Page not found</div>
      <p style={{ fontSize: 16, color: 'var(--text-secondary)' }}>The page you're looking for doesn't exist.</p>
      <button onClick={() => navigate('/')} style={{ padding: '12px 24px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 15, fontWeight: 700, color: 'white' }}>
        Go Home
      </button>
    </div>
  )
}
