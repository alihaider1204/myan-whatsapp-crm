import { useState, useRef, useEffect } from 'react'
import {
  Search, Send, Paperclip, Smile, MoreVertical, Phone, Video,
  Star, Tag, UserCheck, Clock, ChevronDown, Mic, Image as ImageIcon,
  FileText, MessageSquare, Check, CheckCheck, Bot, X, Plus, Filter
} from 'lucide-react'

const conversations = [
  { id: 1, name: 'Sarah Johnson', number: '+1 555 234 5678', lastMsg: "Thank you! I'll check the order status.", time: '2m', unread: 3, avatar: 'SJ', online: true, label: 'customer', assignee: 'Mike R.' },
  { id: 2, name: 'Ahmed Al-Rashid', number: '+971 50 123 4567', lastMsg: 'Can you help with the delivery?', time: '15m', unread: 1, avatar: 'AA', online: false, label: 'vip', assignee: 'Sarah K.' },
  { id: 3, name: 'Emma Watson', number: '+44 20 1234 5678', lastMsg: 'The product looks amazing!', time: '1h', unread: 0, avatar: 'EW', online: true, label: null, assignee: null },
  { id: 4, name: 'Carlos Mendez', number: '+52 55 1234 5678', lastMsg: '¿Cuándo llega mi pedido?', time: '2h', unread: 0, avatar: 'CM', online: false, label: 'support', assignee: 'Anna L.' },
  { id: 5, name: 'Priya Sharma', number: '+91 98765 43210', lastMsg: 'I need a refund please', time: '3h', unread: 2, avatar: 'PS', online: false, label: 'refund', assignee: null },
  { id: 6, name: 'James Miller', number: '+1 555 987 6543', lastMsg: 'Great service as always!', time: '4h', unread: 0, avatar: 'JM', online: false, label: null, assignee: 'David P.' },
]

const initialMessages = [
  { id: 1, from: 'them', text: "Hi! I placed an order yesterday (Order #ORD-2847) but haven't received a tracking number yet.", time: '09:14', status: 'read' },
  { id: 2, from: 'me', text: "Hello Sarah! Let me check your order right away. 😊", time: '09:15', status: 'read' },
  { id: 3, from: 'them', text: 'I ordered the Blue Ocean Sneakers in size 8. Urgent delivery was selected.', time: '09:15', status: 'read' },
  { id: 4, from: 'me', text: "I found your order! It's currently being prepared for shipment. You should receive the tracking number within the next 2 hours. Your order is scheduled for delivery by tomorrow.", time: '09:17', status: 'read' },
  { id: 5, from: 'them', text: "That's great, thank you for the quick update!", time: '09:18', status: 'read' },
  { id: 6, from: 'them', text: "Thank you! I'll check the order status.", time: '09:20', status: 'delivered' },
]

const aiSuggestions = [
  'Your order is being processed and will ship within 24 hours.',
  'I\'d be happy to help track your delivery. Could you share your order number?',
  'Thank you for reaching out! Let me look into this for you.',
]

const labelColors: Record<string, { bg: string; color: string }> = {
  customer: { bg: 'rgba(99,102,241,0.1)', color: '#6366F1' },
  vip: { bg: 'rgba(245,158,11,0.1)', color: '#F59E0B' },
  support: { bg: 'rgba(59,130,246,0.1)', color: '#3B82F6' },
  refund: { bg: 'rgba(239,68,68,0.1)', color: '#EF4444' },
}

export default function Inbox() {
  const [activeId, setActiveId] = useState(1)
  const [messages, setMessages] = useState(initialMessages)
  const [input, setInput] = useState('')
  const [typing, setTyping] = useState(false)
  const [showAI, setShowAI] = useState(true)
  const [showInfo, setShowInfo] = useState(false)
  const [filter, setFilter] = useState('all')
  const endRef = useRef<HTMLDivElement>(null)
  const active = conversations.find(c => c.id === activeId)!

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages])

  useEffect(() => {
    setTyping(true)
    const t = setTimeout(() => setTyping(false), 2500)
    return () => clearTimeout(t)
  }, [activeId])

  const sendMessage = () => {
    if (!input.trim()) return
    setMessages(prev => [...prev, { id: Date.now(), from: 'me', text: input, time: new Date().toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }), status: 'sent' }])
    setInput('')
    setTimeout(() => {
      setMessages(prev => [...prev, {
        id: Date.now() + 1, from: 'them',
        text: 'Thanks for the quick response! That\'s very helpful.',
        time: new Date().toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }), status: 'read'
      }])
    }, 2000)
  }

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 64px)', fontFamily: 'Inter, sans-serif' }}>
      {/* Conversation List */}
      <div style={{ width: 320, borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column', background: 'var(--card)' }}>
        {/* Header */}
        <div style={{ padding: '16px 16px 12px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Inbox</h2>
            <div style={{ display: 'flex', gap: 6 }}>
              <button style={iconBtn}><Filter size={15} color="var(--icon-color)" /></button>
              <button style={iconBtn}><Plus size={15} color="var(--icon-color)" /></button>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--muted)', borderRadius: 10, padding: '8px 12px' }}>
            <Search size={14} color="var(--icon-color)" />
            <input placeholder="Search conversations..." style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 13, flex: 1, color: 'var(--text-primary)' }} />
          </div>
        </div>

        {/* Filter Tabs */}
        <div style={{ display: 'flex', padding: '8px 12px', gap: 4, borderBottom: '1px solid var(--border)' }}>
          {['all', 'mine', 'unread', 'resolved'].map(f => (
            <button key={f} onClick={() => setFilter(f)} style={{
              padding: '5px 11px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600,
              background: filter === f ? 'var(--primary)' : 'transparent',
              color: filter === f ? 'white' : 'var(--text-secondary)', transition: 'all 0.15s', textTransform: 'capitalize'
            }}>{f}</button>
          ))}
        </div>

        {/* Conversations */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {conversations.map(conv => (
            <div key={conv.id} onClick={() => setActiveId(conv.id)} style={{
              padding: '14px 16px', cursor: 'pointer', borderBottom: '1px solid var(--border)',
              background: activeId === conv.id ? 'rgba(37,211,102,0.06)' : 'transparent',
              borderLeft: activeId === conv.id ? '3px solid var(--primary)' : '3px solid transparent',
              transition: 'all 0.12s'
            }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <div style={{ position: 'relative', flexShrink: 0 }}>
                  <div style={{ width: 42, height: 42, borderRadius: '50%', background: `linear-gradient(135deg, #25D366, #128C7E)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'white' }}>{conv.avatar}</span>
                  </div>
                  {conv.online && <div style={{ position: 'absolute', bottom: 1, right: 1, width: 10, height: 10, background: '#22C55E', borderRadius: '50%', border: '2px solid white' }} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span style={{ fontSize: 14, fontWeight: conv.unread ? 700 : 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{conv.name}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', flexShrink: 0 }}>{conv.time}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{conv.lastMsg}</span>
                    {conv.unread > 0 && (
                      <span style={{ background: 'var(--primary)', color: 'white', fontSize: 10, fontWeight: 700, borderRadius: 20, padding: '1px 7px', flexShrink: 0 }}>{conv.unread}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 5 }}>
                    {conv.label && (
                      <span style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 20, ...labelColors[conv.label] }}>{conv.label}</span>
                    )}
                    {conv.assignee && (
                      <span style={{ fontSize: 10, color: 'var(--text-secondary)', background: 'var(--muted)', padding: '2px 7px', borderRadius: 20 }}>{conv.assignee}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Chat Window */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#f0f2f5' }}>
        {/* Chat Header */}
        <div style={{ padding: '14px 20px', background: 'var(--card)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ position: 'relative' }}>
            <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'white' }}>{active.avatar}</span>
            </div>
            {active.online && <div style={{ position: 'absolute', bottom: 1, right: 1, width: 9, height: 9, background: '#22C55E', borderRadius: '50%', border: '2px solid white' }} />}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{active.name}</div>
            <div style={{ fontSize: 12, color: active.online ? 'var(--success)' : 'var(--text-secondary)' }}>
              {active.online ? 'Online' : active.number}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button style={iconBtn} title="Voice call"><Phone size={16} color="var(--icon-color)" /></button>
            <button style={iconBtn} title="Video call"><Video size={16} color="var(--icon-color)" /></button>
            <button style={iconBtn} title="Assign"><UserCheck size={16} color="var(--icon-color)" /></button>
            <button style={iconBtn} title="Label"><Tag size={16} color="var(--icon-color)" /></button>
            <button style={iconBtn} title="Star"><Star size={16} color="var(--icon-color)" /></button>
            <button onClick={() => setShowInfo(!showInfo)} style={{ ...iconBtn, background: showInfo ? 'var(--muted)' : 'transparent' }}>
              <MoreVertical size={16} color="var(--icon-color)" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 40px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {/* Date divider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0 16px' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', background: '#e0e0e0', padding: '3px 10px', borderRadius: 20, fontWeight: 600 }}>Today</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          {messages.map(msg => (
            <div key={msg.id} style={{ display: 'flex', justifyContent: msg.from === 'me' ? 'flex-end' : 'flex-start', marginBottom: 2 }}>
              <div style={{
                maxWidth: '65%', padding: '10px 14px',
                background: msg.from === 'me' ? '#DCF8C6' : 'white',
                borderRadius: msg.from === 'me' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                boxShadow: '0 1px 2px rgba(0,0,0,0.08)'
              }}>
                <div style={{ fontSize: 14, color: '#111827', lineHeight: 1.5 }}>{msg.text}</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 4 }}>
                  <span style={{ fontSize: 11, color: '#8B949E' }}>{msg.time}</span>
                  {msg.from === 'me' && (
                    msg.status === 'read' ? <CheckCheck size={14} color="#53C0F0" /> :
                    msg.status === 'delivered' ? <CheckCheck size={14} color="#8B949E" /> :
                    <Check size={14} color="#8B949E" />
                  )}
                </div>
              </div>
            </div>
          ))}

          {/* Typing indicator */}
          {typing && (
            <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
              <div style={{ background: 'white', borderRadius: '16px 16px 16px 4px', padding: '12px 16px', display: 'flex', gap: 4, alignItems: 'center', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
                {[0,1,2].map(i => (
                  <div key={i} className="typing-dot" style={{ width: 7, height: 7, borderRadius: '50%', background: '#999', animationDelay: `${i * 0.2}s` }} />
                ))}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* AI Suggestions */}
        {showAI && (
          <div style={{ padding: '10px 20px', background: 'var(--card)', borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <Bot size={14} color="var(--accent)" />
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}>AI Suggestions</span>
              <button onClick={() => setShowAI(false)} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
                <X size={13} color="var(--icon-color)" />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {aiSuggestions.map((s, i) => (
                <button key={i} onClick={() => setInput(s)} style={{
                  padding: '7px 12px', background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.2)',
                  borderRadius: 20, cursor: 'pointer', fontSize: 12, color: 'var(--accent)', fontWeight: 500,
                  transition: 'all 0.15s', textAlign: 'left', maxWidth: 280
                }}>
                  {s.length > 60 ? s.slice(0, 60) + '...' : s}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Input Area */}
        <div style={{ padding: '12px 20px', background: 'var(--card)', borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, background: 'var(--muted)', borderRadius: 16, padding: '8px 12px' }}>
            <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, flexShrink: 0 }}>
              <Smile size={20} color="var(--icon-color)" />
            </button>
            <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, flexShrink: 0 }}>
              <Paperclip size={20} color="var(--icon-color)" />
            </button>
            <textarea
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }}
              placeholder="Type a message..."
              rows={1}
              style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', resize: 'none', fontSize: 14, color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif', lineHeight: 1.5, maxHeight: 100, overflowY: 'auto' }}
            />
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                <ImageIcon size={20} color="var(--icon-color)" />
              </button>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                <Mic size={20} color="var(--icon-color)" />
              </button>
              <button
                onClick={sendMessage}
                style={{ width: 36, height: 36, borderRadius: '50%', background: input.trim() ? 'var(--primary)' : 'var(--border)', border: 'none', cursor: input.trim() ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s' }}
              >
                <Send size={16} color={input.trim() ? 'white' : 'var(--icon-color)'} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Info Panel */}
      {showInfo && (
        <div style={{ width: 300, borderLeft: '1px solid var(--border)', background: 'var(--card)', overflowY: 'auto' }}>
          <div style={{ padding: '20px 20px 16px', textAlign: 'center', borderBottom: '1px solid var(--border)' }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'linear-gradient(135deg, #25D366, #128C7E)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 10px' }}>
              <span style={{ fontSize: 20, fontWeight: 700, color: 'white' }}>{active.avatar}</span>
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>{active.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{active.number}</div>
          </div>

          <div style={{ padding: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 12 }}>Contact Details</div>
            {[
              { label: 'Email', value: 'sarah@example.com' },
              { label: 'Country', value: 'United States' },
              { label: 'Language', value: 'English' },
              { label: 'Customer Since', value: 'Jan 2024' },
              { label: 'Total Orders', value: '12' },
              { label: 'Total Spent', value: '$1,284' },
            ].map(f => (
              <div key={f.label} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{f.label}</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{f.value}</span>
              </div>
            ))}

            <div style={{ marginTop: 20, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>Labels</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['customer', 'premium'].map(l => (
                  <span key={l} style={{ fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20, ...(labelColors[l] || { bg: 'var(--muted)', color: 'var(--text-secondary)' }) }}>
                    {l}
                  </span>
                ))}
                <button style={{ fontSize: 11, padding: '3px 10px', borderRadius: 20, background: 'var(--muted)', border: '1px dashed var(--border)', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                  + Add
                </button>
              </div>
            </div>

            <div style={{ marginTop: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>Timeline</div>
              {[
                { event: 'Opened conversation', time: '09:14', icon: '💬' },
                { event: 'Viewed tracking page', time: 'Yesterday', icon: '👁' },
                { event: 'Order placed', time: 'Nov 18', icon: '🛍' },
              ].map((e, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                  <span style={{ fontSize: 14 }}>{e.icon}</span>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>{e.event}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{e.time}</div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>Assign to</div>
              <select style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none' }}>
                <option>Mike Roberts</option>
                <option>Sarah Kim</option>
                <option>Anna Lee</option>
                <option>Unassigned</option>
              </select>
            </div>

            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>Notes</div>
              <textarea placeholder="Add a note..." style={{ width: '100%', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', resize: 'none', fontFamily: 'Inter, sans-serif', minHeight: 80 }} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const iconBtn: React.CSSProperties = {
  width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: '1px solid var(--border)', borderRadius: 9, cursor: 'pointer', transition: 'all 0.15s'
}
