import { useState } from 'react'
import { Plus, Play, Settings, Trash2, MessageSquare, GitBranch, Clock, Webhook, Bot, Users, Zap, ArrowRight, X } from 'lucide-react'

const nodeTypes = [
  { type: 'message', label: 'Send Message', icon: MessageSquare, color: '#25D366' },
  { type: 'condition', label: 'Condition', icon: GitBranch, color: '#6366F1' },
  { type: 'delay', label: 'Delay', icon: Clock, color: '#F59E0B' },
  { type: 'webhook', label: 'Webhook', icon: Webhook, color: '#3B82F6' },
  { type: 'ai', label: 'AI Response', icon: Bot, color: '#8B5CF6' },
  { type: 'handover', label: 'Human Handover', icon: Users, color: '#EF4444' },
  { type: 'action', label: 'Action', icon: Zap, color: '#EC4899' },
]

const bots = [
  { id: 1, name: 'Customer Support Bot', status: 'active', conversations: 1247, handover: 8.2 },
  { id: 2, name: 'Order Tracking Bot', status: 'active', conversations: 892, handover: 3.1 },
  { id: 3, name: 'Lead Qualification Bot', status: 'draft', conversations: 0, handover: 0 },
  { id: 4, name: 'FAQ Bot', status: 'paused', conversations: 456, handover: 12.4 },
]

const sampleFlow = [
  { id: 'start', type: 'trigger', label: 'User Sends Message', x: 40, y: 120, color: '#25D366' },
  { id: 'greeting', type: 'message', label: 'Welcome Message', x: 220, y: 80, color: '#25D366' },
  { id: 'menu', type: 'message', label: 'Show Menu Options', x: 220, y: 180, color: '#25D366' },
  { id: 'condition', type: 'condition', label: 'Check Response', x: 420, y: 130, color: '#6366F1' },
  { id: 'support', type: 'message', label: 'Support Flow', x: 600, y: 80, color: '#25D366' },
  { id: 'handover', type: 'handover', label: 'Human Agent', x: 600, y: 200, color: '#EF4444' },
]

export default function ChatbotBuilder() {
  const [activeBot, setActiveBot] = useState<number | null>(null)
  const [selectedNode, setSelectedNode] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  if (activeBot !== null) {
    return (
      <div style={{ height: 'calc(100vh - 64px)', display: 'flex', flexDirection: 'column', fontFamily: 'Inter, sans-serif' }}>
        {/* Builder Header */}
        <div style={{ padding: '12px 20px', background: 'var(--card)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 14 }}>
          <button onClick={() => setActiveBot(null)} style={{ background: 'var(--muted)', border: 'none', borderRadius: 9, padding: '7px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>← Back</button>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{bots[activeBot].name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Visual Flow Builder</div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
            <button style={{ padding: '8px 16px', background: 'var(--muted)', border: 'none', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Test Bot</button>
            <button style={{ padding: '8px 16px', background: 'var(--primary)', border: 'none', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Play size={13} /> Publish
            </button>
          </div>
        </div>

        <div style={{ flex: 1, display: 'flex' }}>
          {/* Node Palette */}
          <div style={{ width: 220, borderRight: '1px solid var(--border)', background: 'var(--card)', padding: 16, overflowY: 'auto' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 12 }}>Add Node</div>
            {nodeTypes.map(node => (
              <div key={node.type} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
                background: 'var(--muted)', borderRadius: 10, marginBottom: 6, cursor: 'grab',
                border: '1px solid var(--border)', transition: 'all 0.15s'
              }}
                onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-sm)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateX(2px)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateX(0)' }}>
                <div style={{ width: 30, height: 30, borderRadius: 8, background: node.color + '18', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <node.icon size={14} color={node.color} />
                </div>
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{node.label}</span>
              </div>
            ))}
          </div>

          {/* Canvas */}
          <div style={{ flex: 1, position: 'relative', background: 'var(--background)', overflow: 'hidden' }}
            style={{ flex: 1, position: 'relative', overflow: 'hidden', background: 'radial-gradient(circle at center, rgba(37,211,102,0.03) 0%, transparent 70%)', backgroundImage: 'radial-gradient(circle, rgba(100,116,139,0.2) 1px, transparent 1px)', backgroundSize: '24px 24px' }}>

            {/* SVG Connections */}
            <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 0 }}>
              <path d="M 156 148 C 190 148, 190 108, 220 108" stroke="var(--border)" strokeWidth="2" fill="none" strokeDasharray="none" markerEnd="url(#arrow)" />
              <path d="M 156 148 C 190 148, 190 208, 220 208" stroke="var(--border)" strokeWidth="2" fill="none" />
              <path d="M 340 108 C 380 108, 380 158, 420 158" stroke="var(--border)" strokeWidth="2" fill="none" />
              <path d="M 340 208 C 380 208, 380 158, 420 158" stroke="var(--border)" strokeWidth="2" fill="none" />
              <path d="M 540 158 C 570 158, 570 108, 600 108" stroke="var(--border)" strokeWidth="2" fill="none" />
              <path d="M 540 158 C 570 158, 570 228, 600 228" stroke="var(--border)" strokeWidth="2" fill="none" />
              <defs>
                <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                  <path d="M 0 0 L 6 3 L 0 6 Z" fill="var(--border)" />
                </marker>
              </defs>
            </svg>

            {/* Nodes */}
            {sampleFlow.map(node => (
              <div key={node.id}
                onClick={() => setSelectedNode(selectedNode === node.id ? null : node.id)}
                style={{
                  position: 'absolute', left: node.x, top: node.y,
                  background: 'var(--card)', border: selectedNode === node.id ? `2px solid ${node.color}` : '1.5px solid var(--border)',
                  borderRadius: 14, padding: '12px 16px', cursor: 'pointer',
                  boxShadow: selectedNode === node.id ? `0 4px 20px ${node.color}30` : 'var(--shadow-sm)',
                  minWidth: 140, transition: 'all 0.15s', zIndex: 1,
                  userSelect: 'none'
                }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 24, height: 24, borderRadius: 7, background: node.color + '18', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {node.type === 'trigger' ? <Zap size={13} color={node.color} /> :
                     node.type === 'message' ? <MessageSquare size={13} color={node.color} /> :
                     node.type === 'condition' ? <GitBranch size={13} color={node.color} /> :
                     node.type === 'handover' ? <Users size={13} color={node.color} /> :
                     <Bot size={13} color={node.color} />}
                  </div>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{node.type}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{node.label}</div>
                  </div>
                </div>
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: node.color, border: '2px solid white', boxShadow: `0 0 0 2px ${node.color}40` }} />
                </div>
              </div>
            ))}

            {/* Add node button */}
            <button style={{ position: 'absolute', right: 20, bottom: 20, width: 44, height: 44, borderRadius: '50%', background: 'var(--primary)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(37,211,102,0.35)' }}>
              <Plus size={20} color="white" />
            </button>
          </div>

          {/* Node Properties */}
          {selectedNode && (
            <div style={{ width: 280, borderLeft: '1px solid var(--border)', background: 'var(--card)', overflowY: 'auto' }}>
              <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Node Settings</div>
                <button onClick={() => setSelectedNode(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                  <X size={16} color="var(--icon-color)" />
                </button>
              </div>
              <div style={{ padding: 18 }}>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Node Label</label>
                  <input defaultValue={sampleFlow.find(n => n.id === selectedNode)?.label} style={inputStyle} />
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Message</label>
                  <textarea placeholder="Enter your message..." style={{ ...inputStyle, minHeight: 100, resize: 'vertical' }} defaultValue={selectedNode === 'greeting' ? "Hello! Welcome to our support bot. How can I help you today?" : ''} />
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>Quick Replies</label>
                  {['Track my order', 'Get support', 'See offers'].map(r => (
                    <div key={r} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                      <input value={r} style={{ ...inputStyle, flex: 1 }} />
                      <button style={{ background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 8, padding: '0 10px', cursor: 'pointer' }}>
                        <X size={12} color="var(--icon-color)" />
                      </button>
                    </div>
                  ))}
                  <button style={{ fontSize: 13, color: 'var(--primary)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer' }}>+ Add reply</button>
                </div>
                <button style={{ width: '100%', padding: '11px', background: 'var(--danger)', border: 'none', borderRadius: 11, cursor: 'pointer', fontSize: 13, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 }}>
                  <Trash2 size={14} /> Delete Node
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div style={{ padding: 28, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Chatbot Builder</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>Build and manage your WhatsApp chatbots</p>
        </div>
        <button style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px', background: 'var(--primary)', border: 'none', borderRadius: 12, cursor: 'pointer', fontSize: 14, fontWeight: 600, color: 'white' }}>
          <Plus size={15} /> Create Bot
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
        {bots.map((bot, i) => (
          <div key={bot.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24, cursor: 'pointer', transition: 'all 0.2s' }}
            onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-md)'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'none'; (e.currentTarget as HTMLDivElement).style.transform = 'translateY(0)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(37,211,102,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Bot size={22} color="var(--primary)" />
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{bot.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>WhatsApp Chatbot</div>
                </div>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, alignSelf: 'flex-start',
                background: bot.status === 'active' ? 'rgba(37,211,102,0.1)' : bot.status === 'paused' ? 'rgba(245,158,11,0.1)' : 'rgba(100,116,139,0.1)',
                color: bot.status === 'active' ? 'var(--primary)' : bot.status === 'paused' ? 'var(--warning)' : 'var(--icon-color)'
              }}>
                {bot.status}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <div style={{ background: 'var(--muted)', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>{bot.conversations.toLocaleString()}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Conversations</div>
              </div>
              <div style={{ background: 'var(--muted)', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>{bot.handover}%</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Human Handover</div>
              </div>
            </div>
            <button onClick={() => setActiveBot(i)} style={{ width: '100%', padding: '10px', background: 'var(--muted)', border: '1px solid var(--border)', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, transition: 'all 0.15s' }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--primary)'; (e.currentTarget as HTMLButtonElement).style.color = 'white'; (e.currentTarget as HTMLButtonElement).style.border = 'none' }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--muted)'; (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-primary)'; (e.currentTarget as HTMLButtonElement).style.border = '1px solid var(--border)' }}>
              Open Builder <ArrowRight size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

const inputStyle: React.CSSProperties = { width: '100%', padding: '9px 12px', border: '1.5px solid var(--border)', borderRadius: 10, fontSize: 13, color: 'var(--text-primary)', background: 'var(--card)', outline: 'none', fontFamily: 'Inter, sans-serif' }
const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 5 }
