'use client'

import { useState, useRef, useEffect, useMemo, useCallback, Fragment } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Send, Paperclip, PanelRight, Star, Tag, UserCheck, Check, CheckCheck, Bot, X, Plus,
  AlertCircle, Clock, FileText, StickyNote, ArrowLeft, Sparkles, MessageSquare, Lock, ExternalLink, RotateCcw,
} from 'lucide-react'
import {
  useConversations, useConversation, useMessages, useNotes, useSendMessage, useSendNote, useUploadMedia,
  useSendTemplateMessage, useStartConversation, useMarkConversationRead, useAssignConversation,
  useResolveConversation, useReopenConversation, usePinConversation, useAddConversationLabel, useRemoveConversationLabel,
} from '@/hooks/useConversations'
import { useMembers, useLabels, useCreateLabel } from '@/hooks/useOrg'
import { useContacts } from '@/hooks/useContacts'
import { useAiStatus, useSuggestReply } from '@/hooks/useAi'
import MessageMedia, { isMediaMessage } from '@/components/MessageMedia'
import TemplateSender from '@/components/TemplateSender'
import ConversationAutomation from '@/components/ConversationAutomation'
import { Avatar, Badge, Button, Field, Modal, SearchInput, Spinner, Tabs, promptDialog, formatPhone, timeAgo, formatDateTime, Select } from '@/components/ui'
import { useAuthStore, useHasRole } from '@/store/auth.store'
import { useSocketStore } from '@/store/socket.store'
import { toast } from '@/store/toast.store'
import api from '@/lib/api'
import type { Contact, Conversation, Message, Note } from '@/types/api'

const WINDOW_MS = 24 * 60 * 60 * 1000

type Filter = 'open' | 'mine' | 'unassigned' | 'unread' | 'snoozed' | 'resolved' | 'all'
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'mine', label: 'Mine' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'unread', label: 'Unread' },
  { id: 'snoozed', label: 'Snoozed' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'all', label: 'All' },
]

function channelMeta(channel?: string) {
  const c = (channel || 'whatsapp').toLowerCase()
  if (c === 'instagram') return { label: 'Instagram', color: '#E1306C' }
  if (c === 'messenger') return { label: 'Messenger', color: '#0084FF' }
  if (c === 'email') return { label: 'Email', color: '#EA580C' }
  return { label: 'WhatsApp', color: '#25D366' }
}

function contactName(conv: Conversation | undefined) {
  const c = conv?.contact
  if (!c) return 'Unknown'
  if (c.name) return c.name
  if (c.phone) return formatPhone(c.phone)
  const identity = (c.identities || [])[0]
  return identity?.username ? `@${identity.username}` : identity?.displayName || 'Customer'
}

function contactSubtitle(conv: Conversation | undefined) {
  const channel = (conv?.channel || 'whatsapp').toLowerCase()
  const identity = (conv?.contact?.identities || []).find(i => String(i.channel).toLowerCase() === channel)
  if (channel === 'instagram') return identity?.username ? `@${identity.username}` : 'Instagram'
  if (channel === 'messenger') return identity?.displayName || 'Messenger'
  if (channel === 'email') return conv?.contact?.email || identity?.externalId || 'Email'
  return formatPhone(conv?.contact?.phone)
}

function dayLabel(d: Date) {
  const today = new Date()
  const yesterday = new Date(Date.now() - 86400000)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function useIsMobile() {
  const [m, setM] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)')
    const u = () => setM(mq.matches)
    u()
    mq.addEventListener('change', u)
    return () => mq.removeEventListener('change', u)
  }, [])
  return m
}

export default function Inbox() {
  const router = useRouter()
  const params = useSearchParams()
  const qc = useQueryClient()
  const isMobile = useIsMobile()
  const userId = useAuthStore(s => s.user?.id)
  const isManager = useHasRole('MANAGER')
  const socket = useSocketStore(s => s.socket)

  const activeId = params.get('c')
  const setActiveId = useCallback(
    (id: string | null) => {
      const sp = new URLSearchParams(Array.from(params.entries()))
      if (id) sp.set('c', id)
      else sp.delete('c')
      sp.delete('new')
      router.replace(`/inbox${sp.toString() ? `?${sp}` : ''}`, { scroll: false })
    },
    [params, router],
  )

  const [filter, setFilter] = useState<Filter>('open')
  const [channel, setChannel] = useState('all')
  const [lifecycle, setLifecycle] = useState('all')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search.trim())
  const [showInfo, setShowInfo] = useState(false)
  const [newOpen, setNewOpen] = useState(params.get('new') === '1')

  const listParams = useMemo(() => {
    const p: Record<string, string> = {}
    if (debouncedSearch) p.search = debouncedSearch
    if (channel !== 'all') p.channel = channel
    if (lifecycle !== 'all') p.lifecycleStage = lifecycle
    if (filter === 'resolved') p.status = 'RESOLVED'
    else if (filter === 'snoozed') p.status = 'SNOOZED'
    else if (filter === 'all') p.status = 'ALL'
    if (filter === 'mine') p.assigneeId = 'me'
    if (filter === 'unassigned') p.assigneeId = 'unassigned'
    if (filter === 'unread') p.unread = 'true'
    return p
  }, [debouncedSearch, channel, lifecycle, filter])

  const convQuery = useConversations(listParams)
  const conversations = useMemo(() => convQuery.data?.pages.flatMap(p => p.data) ?? [], [convQuery.data])

  // Real-time updates
  useEffect(() => {
    if (!socket) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const refreshList = () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        qc.invalidateQueries({ queryKey: ['conversations'], refetchType: 'active' })
      }, 800)
    }
    const onNew = (data: { conversationId?: string; message?: Message }) => {
      refreshList()
      if (data?.conversationId && data?.message) {
        // Optimistically insert the live socket message directly into cache (0ms render, 0 extra GET calls)
        qc.setQueryData<{ pages: { data: Message[]; hasMore: boolean }[]; pageParams: unknown[] }>(
          ['messages', data.conversationId],
          old => {
            if (!old?.pages?.length) return old
            const already = old.pages.some(p => p.data.some(m => m.id === data.message!.id))
            if (already) return old
            const pages = old.pages.map((p, idx) => (idx === 0 ? { ...p, data: [...p.data, data.message!] } : p))
            return { ...old, pages }
          },
        )
      } else if (data?.conversationId) {
        qc.invalidateQueries({ queryKey: ['messages', data.conversationId], refetchType: 'active' })
      }
    }
    const onStatus = (data: { conversationId?: string; messageId?: string; status?: Message['status']; errorMessage?: string }) => {
      if (!data?.conversationId) return
      if (data.messageId && data.status) {
        qc.setQueryData<{ pages: { data: Message[]; hasMore: boolean }[]; pageParams: unknown[] }>(
          ['messages', data.conversationId],
          old => {
            if (!old?.pages?.length) return old
            const pages = old.pages.map(p => ({
              ...p,
              data: p.data.map(m =>
                m.id === data.messageId
                  ? { ...m, status: data.status!, ...(data.errorMessage ? { errorMessage: data.errorMessage } : {}) }
                  : m,
              ),
            }))
            return { ...old, pages }
          },
        )
      } else {
        qc.invalidateQueries({ queryKey: ['messages', data.conversationId], refetchType: 'active' })
      }
    }
    const onNote = (note: Pick<Note, 'conversationId'>) => note?.conversationId && qc.invalidateQueries({ queryKey: ['notes', note.conversationId], refetchType: 'active' })
    const onConvUpdated = () => {
      refreshList()
    }
    socket.on('message:inbound', onNew)
    socket.on('message:new', onNew)
    socket.on('message:status', onStatus)
    socket.on('note:new', onNote)
    socket.on('conversation:updated', onConvUpdated)
    socket.on('conversation:read', refreshList)
    return () => {
      if (timer) clearTimeout(timer)
      socket.off('message:inbound', onNew)
      socket.off('message:new', onNew)
      socket.off('message:status', onStatus)
      socket.off('note:new', onNote)
      socket.off('conversation:updated', onConvUpdated)
      socket.off('conversation:read', refreshList)
    }
  }, [socket, qc])

  const showList = !isMobile || !activeId
  const showChat = !isMobile || !!activeId
  const filtered = !!debouncedSearch || filter !== 'open' || channel !== 'all'

  return (
    <div className="inbox">
      {showList && (
        <div className="inbox-list">
          <div className="inbox-list-head">
            <div className="inbox-list-title">
              <h2>Inbox</h2>
              <Button size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                <Plus size={14} /> New
              </Button>
            </div>
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone or message…" aria-label="Search conversations" className="search-sm" />
            <div className="inbox-filters">
              <Tabs value={filter} onChange={setFilter} items={isManager ? FILTERS : FILTERS.filter(f => f.id !== 'unassigned')} ariaLabel="Conversation filter" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <Select className="input input-sm" value={channel} onChange={e => setChannel(e.target.value)} aria-label="Channel">
                <option value="all">All channels</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="instagram">Instagram</option>
                <option value="messenger">Messenger</option>
              </Select>
              <Select className="input input-sm" value={lifecycle} onChange={e => setLifecycle(e.target.value)} aria-label="Lifecycle stage">
                <option value="all">All lifecycle stages</option>
                <option value="NEW_LEAD">New Lead</option>
                <option value="HOT_LEAD">Hot Lead</option>
                <option value="PAYMENT">Payment</option>
                <option value="CUSTOMER">Customer</option>
              </Select>
            </div>
          </div>

          <div className="inbox-scroll">
            {convQuery.isLoading && <ConversationSkeleton />}
            {!convQuery.isLoading && conversations.length === 0 && (
              <div className="empty" style={{ padding: '40px 20px' }}>
                <div className="empty-icon"><MessageSquare size={20} /></div>
                <div className="empty-title">{filtered ? 'No matching conversations' : 'No open conversations'}</div>
                <div className="empty-desc">
                  {filtered ? 'Try another filter or search term.' : <><Link href="/integrations" className="link">Connect a channel</Link> or start a new conversation.</>}
                </div>
              </div>
            )}
            {conversations.map(conv => {
              const ch = channelMeta(conv.channel)
              const name = contactName(conv)
              const active = conv.id === activeId
              const unread = active ? 0 : conv.unreadCount
              return (
                <button key={conv.id} type="button" className="conv-row" aria-current={active} data-unread={unread > 0} onClick={() => setActiveId(conv.id)}>
                  <Avatar name={name} seed={conv.contactId} size={38} status={ch.color} />
                  <div className="conv-main">
                    <div className="conv-line">
                      <span className="conv-name">
                        {conv.isPinned && <Star size={11} color="var(--warning)" fill="var(--warning)" aria-label="Pinned" />}
                        <span className="truncate">{name}</span>
                      </span>
                      <span className="conv-time">{timeAgo(conv.lastMessageAt || conv.createdAt)}</span>
                    </div>
                    <div className="conv-line">
                      <span className="conv-preview truncate">{conv.lastMessageText || 'No messages yet'}</span>
                      {unread > 0 && <span className="unread-pill">{unread > 99 ? '99+' : unread}</span>}
                    </div>
                    {(conv.status === 'RESOLVED' || Boolean(conv.snoozedUntil) || !!conv.labels?.length || conv.assignee) && (
                      <div className="conv-tags">
                        {conv.status === 'RESOLVED' && <Badge color="#64748B">Resolved</Badge>}
                        {conv.snoozedUntil && (
                          <Badge color="#D97706"><Clock size={10} /> Snoozed</Badge>
                        )}
                        {(conv.labels || []).slice(0, 2).map(cl => (
                          <Badge key={cl.labelId} color={cl.label?.color || '#6366F1'}>{cl.label?.name}</Badge>
                        ))}
                        {conv.assignee && <Badge color="#64748B">{conv.assignee.firstName}</Badge>}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
            {convQuery.hasNextPage && (
              <div style={{ padding: 12, textAlign: 'center' }}>
                <Button size="sm" loading={convQuery.isFetchingNextPage} onClick={() => convQuery.fetchNextPage()}>
                  Load more
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {showChat && (
        <div style={{ flex: 1, display: 'flex', minWidth: 0 }}>
          {activeId ? (
            <ChatWindow
              key={activeId}
              conversationId={activeId}
              userId={userId}
              isMobile={isMobile}
              onBack={() => setActiveId(null)}
              showInfo={showInfo}
              onToggleInfo={() => setShowInfo(v => !v)}
            />
          ) : (
            <div className="chat-empty">
              <div className="empty-icon"><MessageSquare size={20} /></div>
              <div className="empty-title">No conversation selected</div>
              <div>Choose a conversation from the list to read and reply.</div>
            </div>
          )}
        </div>
      )}

      {newOpen && (
        <NewConversationModal
          onClose={() => setNewOpen(false)}
          onStarted={id => {
            setNewOpen(false)
            setFilter('all')
            setActiveId(id)
          }}
        />
      )}
    </div>
  )
}

function ConversationSkeleton() {
  return (
    <div aria-label="Loading conversations">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="conv-row" style={{ cursor: 'default' }}>
          <span className="shimmer" style={{ width: 38, height: 38, borderRadius: '50%', flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'grid', gap: 8, paddingTop: 4 }}>
            <span className="shimmer" style={{ height: 10, width: '55%', borderRadius: 4 }} />
            <span className="shimmer" style={{ height: 10, width: '85%', borderRadius: 4 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────
// Chat window
// ─────────────────────────────────────────────

function ChatWindow({
  conversationId,
  userId,
  isMobile,
  onBack,
  showInfo,
  onToggleInfo,
}: {
  conversationId: string
  userId?: string
  isMobile: boolean
  onBack: () => void
  showInfo: boolean
  onToggleInfo: () => void
}) {
  const socket = useSocketStore(s => s.socket)
  const { data: conv, isLoading: convLoading, isError } = useConversation(conversationId)
  const messagesQuery = useMessages(conversationId)
  const { data: notes = [] } = useNotes(conversationId)
  const { data: members } = useMembers()
  const { data: labelsData } = useLabels()
  const { data: aiStatus } = useAiStatus()

  const sendMessage = useSendMessage()
  const sendNote = useSendNote()
  const uploadMedia = useUploadMedia()
  const sendTemplate = useSendTemplateMessage()
  const { mutate: markRead } = useMarkConversationRead()
  const assign = useAssignConversation()
  const isManager = useHasRole('MANAGER')
  const resolve = useResolveConversation()
  const reopen = useReopenConversation()
  const pin = usePinConversation()
  const addLabel = useAddConversationLabel()
  const removeLabel = useRemoveConversationLabel()
  const createLabel = useCreateLabel()
  const suggest = useSuggestReply()

  const [input, setInput] = useState('')
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [menu, setMenu] = useState<'assign' | 'labels' | 'snooze' | null>(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [typing, setTyping] = useState<string | null>(null)
  const [summaryCard, setSummaryCard] = useState<{
    conversationId: string
    intent: string
    summary: string
    keyPoints: string[]
    recommendedAction: string
    messageCount: number
  } | null>(null)
  const qc = useQueryClient()
  const activeSummary = summaryCard?.conversationId === conversationId ? summaryCard : null
  const isSnoozed = Boolean(conv?.snoozedUntil)

  const snoozeMut = useMutation({
    mutationFn: (preset: string) => api.patch(`/conversations/${conversationId}/snooze`, { preset }).then(r => r.data),
    onSuccess: (_d, preset) => {
      toast.success(preset === 'clear' ? 'Conversation unsnoozed' : 'Conversation snoozed')
      setMenu(null)
      qc.invalidateQueries({ queryKey: ['conversations'] })
      qc.invalidateQueries({ queryKey: ['conversation', conversationId] })
    },
    onError: e => toast.error(e),
  })

  const summarizeMut = useMutation({
    mutationFn: () => api.post(`/conversations/${conversationId}/summarize`).then(r => r.data),
    onSuccess: data => setSummaryCard({ ...data, conversationId }),
    onError: e => toast.error(e, 'Could not summarize conversation'),
  })
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottom = useRef(true)
  const lastTypingSent = useRef(0)

  const messages = useMemo(() => {
    const pages = messagesQuery.data?.pages ?? []
    return [...pages].reverse().flatMap(p => p.data)
  }, [messagesQuery.data])

  const timeline = useMemo(() => {
    const items = [
      ...messages.map(m => ({ kind: 'message' as const, at: new Date(m.createdAt), data: m })),
      ...notes.map(n => ({ kind: 'note' as const, at: new Date(n.createdAt), data: n })),
    ]
    return items.sort((a, b) => a.at.getTime() - b.at.getTime())
  }, [messages, notes])

  const isOwner = useHasRole('OWNER')
  const channel = (conv?.channel || 'whatsapp').toLowerCase()
  const ch = channelMeta(channel)
  const now = useNow(30_000)
  const lastInbound = conv?.lastInboundAt ? new Date(conv.lastInboundAt).getTime() : 0
  const windowOpen = channel === 'email' || isOwner || (!!lastInbound && now - lastInbound < WINDOW_MS)
  const windowEndsIn = windowOpen ? Math.max(0, lastInbound + WINDOW_MS - now) : 0
  const teamMembers = (members || []).filter(m => m.status === 'ACTIVE').map(m => m.user)
  const allLabels = labelsData || []
  const activeLabelIds = new Set((conv?.labels || []).map(l => l.labelId))
  const name = contactName(conv)

  // Join the conversation room for live updates and typing
  useEffect(() => {
    if (!socket) return
    const join = () => socket.emit('join:conversation', { conversationId })
    join()
    socket.on('connect', join)
    const onTyping = (d: { conversationId?: string; userId?: string; isTyping?: boolean; name?: string }) => {
      if (d?.conversationId !== conversationId || d.userId === userId) return
      setTyping(d.isTyping ? d.name || 'Someone' : null)
    }
    socket.on('typing', onTyping)
    return () => {
      socket.emit('leave:conversation', { conversationId })
      socket.off('connect', join)
      socket.off('typing', onTyping)
    }
  }, [socket, conversationId, userId])

  // Mark as read when opened (only while the tab is visible)
  const unreadCount = conv?.unreadCount ?? 0
  useEffect(() => {
    if (unreadCount > 0 && document.visibilityState === 'visible') markRead(conversationId)
  }, [unreadCount, conversationId, markRead])

  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && unreadCount > 0 && markRead(conversationId)
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [unreadCount, conversationId, markRead])

  // Keep scrolled to the newest message unless the agent scrolled up to read history
  useEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [timeline.length])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(null)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`
  }, [input])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const loadOlder = async () => {
    const el = scrollRef.current
    const prevHeight = el?.scrollHeight || 0
    await messagesQuery.fetchNextPage()
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - prevHeight
    })
  }

  const emitTyping = (isTyping: boolean) => {
    if (!socket || mode === 'note') return
    const now = Date.now()
    if (isTyping && now - lastTypingSent.current < 2500) return
    lastTypingSent.current = now
    socket.emit('typing', { conversationId, isTyping })
  }

  const handleSend = async () => {
    if (sending) return
    const body = input.trim()
    if (!body) return
    stickToBottom.current = true
    setInput('')
    setSuggestions([])
    emitTyping(false)
    try {
      if (mode === 'note') await sendNote.mutateAsync({ conversationId, body })
      else await sendMessage.mutateAsync({ conversationId, body })
    } catch {
      setInput(body)
    }
  }

  const handleFile = async (file: File) => {
    if (file.size > 25 * 1024 * 1024) {
      toast.error('Files can be at most 25 MB')
      return
    }
    stickToBottom.current = true
    try {
      await uploadMedia.mutateAsync({ conversationId, file, caption: input.trim() || undefined })
      setInput('')
    } catch {
      /* toast shown by the mutation */
    }
  }

  const handleSuggest = () =>
    suggest.mutate(conversationId, {
      onSuccess: list => {
        setSuggestions(list || [])
        if (!list?.length) toast.info('No suggestions for this conversation yet')
      },
    })

  if (isError) {
    return (
      <div className="chat-empty">
        <div className="empty-title">Conversation not found</div>
        <div>It may have been deleted, or you no longer have access to it.</div>
        <Button onClick={onBack}>Back to inbox</Button>
      </div>
    )
  }

  const canReply = mode === 'note' || windowOpen
  const sending = sendMessage.isPending || sendNote.isPending || uploadMedia.isPending
  const resolved = conv?.status === 'RESOLVED' || conv?.status === 'ARCHIVED'

  return (
    <>
      <div className="chat">
        {/* Header */}
        <div className="chat-header">
          {isMobile && (
            <button type="button" aria-label="Back to conversations" onClick={onBack} className="icon-btn"><ArrowLeft size={18} /></button>
          )}
          <Avatar name={name} seed={conv?.contactId} size={36} status={ch.color} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="chat-title">
              <span className="truncate">{convLoading ? '…' : name}</span>
              <Badge color={ch.color}>{ch.label}</Badge>
              {conv?.contactId && (
                <Link
                  href={`/quotations?contactId=${conv.contactId}`}
                  className="btn btn-secondary btn-sm"
                  style={{ marginLeft: 4, padding: '2px 8px', height: 24, fontSize: 11.5 }}
                  title="Make a Quotation for this client"
                >
                  <FileText size={12} /> <span className="hide-mobile">Quotation</span>
                </Link>
              )}
            </div>
            <div className="chat-subtitle truncate">
              {typing ? <em>{typing} is typing…</em> : `${contactSubtitle(conv)}${conv?.assignee ? ` · Assigned to ${conv.assignee.firstName}` : ' · Unassigned'}`}
            </div>
          </div>
          <div ref={menuRef} className="chat-actions">
            {resolved ? (
              <Button size="sm" onClick={() => reopen.mutate(conversationId)} loading={reopen.isPending}>
                <RotateCcw size={13} /> {!isMobile && 'Reopen'}
              </Button>
            ) : (
              <Button size="sm" variant="primary" onClick={() => resolve.mutate(conversationId, { onSuccess: () => toast.success('Conversation resolved') })} loading={resolve.isPending}>
                <Check size={14} /> {!isMobile && 'Resolve'}
              </Button>
            )}
            {isManager && (
              <button type="button" className="icon-btn" title="Assign" aria-label="Assign" aria-expanded={menu === 'assign'} onClick={() => setMenu(menu === 'assign' ? null : 'assign')}>
                <UserCheck size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              title="Summarise conversation"
              aria-label="Summarise conversation"
              onClick={() => summarizeMut.mutate()}
              disabled={summarizeMut.isPending}
            >
              <Sparkles size={16} color={activeSummary ? 'var(--primary)' : undefined} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={isSnoozed && conv?.snoozedUntil ? `Snoozed until ${formatDateTime(conv.snoozedUntil)}` : 'Snooze conversation'}
              aria-label="Snooze conversation"
              aria-expanded={menu === 'snooze'}
              onClick={() => setMenu(menu === 'snooze' ? null : 'snooze')}
            >
              <Clock size={16} color={isSnoozed ? '#D97706' : undefined} />
            </button>
            <button type="button" className="icon-btn hide-mobile" title="Labels" aria-label="Labels" aria-expanded={menu === 'labels'} onClick={() => setMenu(menu === 'labels' ? null : 'labels')}>
              <Tag size={16} />
            </button>
            <button
              type="button"
              className="icon-btn hide-mobile"
              title={conv?.isPinned ? 'Unpin' : 'Pin to top'}
              aria-label={conv?.isPinned ? 'Unpin conversation' : 'Pin conversation'}
              aria-pressed={!!conv?.isPinned}
              onClick={() => pin.mutate({ id: conversationId, pin: !conv?.isPinned })}
            >
              <Star size={16} color={conv?.isPinned ? 'var(--warning)' : undefined} fill={conv?.isPinned ? 'var(--warning)' : 'none'} />
            </button>
            <button type="button" className="icon-btn" title="Contact details" aria-label="Contact details" aria-pressed={showInfo} onClick={onToggleInfo}>
              <PanelRight size={16} />
            </button>

            {isManager && menu === 'assign' && (
              <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: 0, width: 240, maxHeight: 320, overflowY: 'auto' }}>
                <div className="dropdown-label">Assign to</div>
                <button type="button" className="dropdown-item" onClick={() => { assign.mutate({ id: conversationId, assigneeId: null }); setMenu(null) }}>
                  <span style={{ flex: 1 }}>Unassigned</span>
                  {!conv?.assigneeId && <Check size={14} color="var(--primary)" />}
                </button>
                {userId && (
                  <button type="button" className="dropdown-item" onClick={() => { assign.mutate({ id: conversationId, assigneeId: userId }); setMenu(null) }}>
                    <span style={{ flex: 1, fontWeight: 500 }}>Assign to me</span>
                    {conv?.assigneeId === userId && <Check size={14} color="var(--primary)" />}
                  </button>
                )}
                {teamMembers.some(m => m.id !== userId) && <div className="dropdown-sep" />}
                {teamMembers.filter(m => m.id !== userId).map(m => (
                  <button key={m.id} type="button" className="dropdown-item" onClick={() => { assign.mutate({ id: conversationId, assigneeId: m.id }); setMenu(null) }}>
                    <Avatar name={`${m.firstName} ${m.lastName}`} seed={m.id} size={22} />
                    <span className="truncate" style={{ flex: 1 }}>{m.firstName} {m.lastName}</span>
                    {conv?.assigneeId === m.id && <Check size={14} color="var(--primary)" />}
                  </button>
                ))}
              </div>
            )}
            {menu === 'labels' && (
              <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: 0, width: 240, maxHeight: 320, overflowY: 'auto' }}>
                <div className="dropdown-label">Labels</div>
                {!allLabels.length && <div className="text-xs text-secondary" style={{ padding: '6px 10px' }}>No labels yet</div>}
                {allLabels.map(label => {
                  const on = activeLabelIds.has(label.id)
                  return (
                    <button key={label.id} type="button" className="dropdown-item" onClick={() => (on ? removeLabel : addLabel).mutate({ id: conversationId, labelId: label.id })}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: label.color, flexShrink: 0 }} />
                      <span className="truncate" style={{ flex: 1 }}>{label.name}</span>
                      {on && <Check size={14} color="var(--primary)" />}
                    </button>
                  )
                })}
                <div className="dropdown-sep" />
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={async () => {
                    setMenu(null)
                    const labelName = await promptDialog({ title: 'New label', label: 'Label name', placeholder: 'e.g. VIP', confirmLabel: 'Create' })
                    if (labelName) createLabel.mutate({ name: labelName }, { onSuccess: l => addLabel.mutate({ id: conversationId, labelId: l.id }) })
                  }}
                >
                  <Plus size={14} /> Create label
                </button>
              </div>
            )}
            {menu === 'snooze' && (
              <div className="dropdown" style={{ top: 'calc(100% + 6px)', right: 0, width: 210 }}>
                <div className="dropdown-label">Snooze chat until</div>
                <button type="button" className="dropdown-item" onClick={() => snoozeMut.mutate('1h')}><Clock size={13} /> In 1 hour</button>
                <button type="button" className="dropdown-item" onClick={() => snoozeMut.mutate('3h')}><Clock size={13} /> In 3 hours</button>
                <button type="button" className="dropdown-item" onClick={() => snoozeMut.mutate('tomorrow')}><Clock size={13} /> Tomorrow 9:00 AM</button>
                <button type="button" className="dropdown-item" onClick={() => snoozeMut.mutate('next_week')}><Clock size={13} /> Next week</button>
                {isSnoozed && (
                  <>
                    <div className="dropdown-sep" />
                    <button type="button" className="dropdown-item" onClick={() => snoozeMut.mutate('clear')}>
                      <RotateCcw size={13} /> Unsnooze now
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {activeSummary && (
          <div style={{ padding: '10px 16px', background: 'var(--bg-subtle)', borderBottom: '1px solid var(--border)', display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                <Sparkles size={14} color="var(--primary)" /> Chat Summary
                <Badge color="#2563EB">{activeSummary.intent}</Badge>
              </span>
              <button type="button" className="icon-btn" aria-label="Close summary" onClick={() => setSummaryCard(null)}>
                <X size={14} />
              </button>
            </div>
            <div className="text-xs" style={{ lineHeight: 1.5, color: 'var(--text-primary)' }}>{activeSummary.summary}</div>
            {activeSummary.keyPoints?.length > 0 && (
              <ul className="text-xs text-secondary" style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 2 }}>
                {activeSummary.keyPoints.map((kp, i) => <li key={i}>{kp}</li>)}
              </ul>
            )}
            {activeSummary.recommendedAction && (
              <div className="text-xs" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                Next step: {activeSummary.recommendedAction}
              </div>
            )}
          </div>
        )}

        <ConversationAutomation key={conversationId} conversationId={conversationId} />
        {/* Messages */}
        <div ref={scrollRef} onScroll={onScroll} className="chat-scroll">
          {messagesQuery.hasNextPage && (
            <div style={{ textAlign: 'center', margin: '4px 0 12px' }}>
              <Button size="sm" onClick={loadOlder} loading={messagesQuery.isFetchingNextPage}>Load earlier messages</Button>
            </div>
          )}
          {messagesQuery.isLoading && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
              <Spinner />
            </div>
          )}
          {!messagesQuery.isLoading && timeline.length === 0 && (
            <div className="text-sm text-secondary" style={{ textAlign: 'center', padding: 24 }}>No messages in this conversation yet.</div>
          )}
          {timeline.map((item, idx) => {
            const prev = timeline[idx - 1]
            const showDay = !prev || prev.at.toDateString() !== item.at.toDateString()
            return (
              <Fragment key={`${item.kind}-${item.data.id}`}>
                {showDay && (
                  <div className="day-sep"><span>{dayLabel(item.at)}</span></div>
                )}
                {item.kind === 'note' ? <NoteBubble note={item.data} /> : <MessageBubble msg={item.data} />}
              </Fragment>
            )
          })}
        </div>

        {/* Reply window */}
        {mode === 'reply' && !windowOpen && !convLoading && (
          <div className="chat-alert" role="status">
            <Lock size={15} color="var(--warning)" />
            <span style={{ flex: 1, minWidth: 200 }}>
              {channel === 'whatsapp'
                ? 'The 24-hour reply window is closed. Send an approved template to restart the conversation.'
                : `${ch.label} only allows replies within 24 hours of the customer's last message.`}
            </span>
            {channel === 'whatsapp' && (
              <Button size="sm" variant="primary" onClick={() => setTemplateOpen(true)}>
                <FileText size={14} /> Send template
              </Button>
            )}
          </div>
        )}

        {/* AI suggestions */}
        {suggestions.length > 0 && mode === 'reply' && (
          <div className="suggestions">
            <Sparkles size={14} color="var(--accent)" />
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                className="suggestion"
                onClick={() => {
                  setInput(s)
                  setSuggestions([])
                  textareaRef.current?.focus()
                }}
              >
                {s}
              </button>
            ))}
            <button type="button" aria-label="Dismiss suggestions" onClick={() => setSuggestions([])} className="icon-btn" style={{ width: 26, height: 26 }}><X size={13} /></button>
          </div>
        )}

        {/* Composer */}
        <div className="composer">
          <div className="composer-top">
            <div role="tablist" className="tabs" aria-label="Message type">
              <button type="button" role="tab" className="tab" aria-selected={mode === 'reply'} onClick={() => setMode('reply')}>Reply</button>
              <button type="button" role="tab" className="tab" aria-selected={mode === 'note'} onClick={() => setMode('note')}>
                <StickyNote size={12} /> Internal note
              </button>
            </div>
            {windowOpen && mode === 'reply' && (
              <span className="text-xs text-secondary tabular" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Clock size={12} /> Window closes in {Math.floor(windowEndsIn / 3600000)}h {Math.floor((windowEndsIn % 3600000) / 60000)}m
              </span>
            )}
          </div>
          <div className="composer-box" data-mode={mode} aria-disabled={!canReply}>
            {mode === 'reply' && (
              <>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }} />
                <button type="button" className="icon-btn" title="Attach file" aria-label="Attach file" disabled={!canReply || uploadMedia.isPending} onClick={() => fileRef.current?.click()}>
                  {uploadMedia.isPending ? <Spinner size={16} /> : <Paperclip size={17} />}
                </button>
                {channel === 'whatsapp' && (
                  <button type="button" className="icon-btn" title="Send template" aria-label="Send template" onClick={() => setTemplateOpen(true)}>
                    <FileText size={17} />
                  </button>
                )}
                {aiStatus?.enabled && (
                  <button type="button" className="icon-btn" title="Suggest replies with AI" aria-label="Suggest replies" disabled={suggest.isPending || !canReply} onClick={handleSuggest}>
                    {suggest.isPending ? <Spinner size={16} /> : <Bot size={17} />}
                  </button>
                )}
              </>
            )}
            <textarea
              ref={textareaRef}
              value={input}
              onChange={e => {
                setInput(e.target.value)
                emitTyping(true)
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (canReply && !sending) handleSend()
                }
              }}
              onBlur={() => emitTyping(false)}
              placeholder={mode === 'note' ? (isMobile ? 'Internal note…' : 'Write an internal note — only your team can see it') : canReply ? (isMobile ? 'Type a message…' : 'Type a message… (Shift+Enter for a new line)') : 'Reply window closed'}
              rows={1}
              disabled={!canReply || sending}
              maxLength={4096}
              aria-label="Message"
            />
            <button type="button" className="send-btn" data-mode={mode} onClick={handleSend} disabled={!input.trim() || sending || !canReply} aria-label={mode === 'note' ? 'Add note' : 'Send'}>
              {sending ? <Spinner size={15} /> : mode === 'note' ? <StickyNote size={15} /> : <Send size={15} />}
            </button>
          </div>
        </div>
      </div>

      {showInfo && conv && <ContactPanel conv={conv} onClose={onToggleInfo} />}

      <TemplateSender
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        contactName={conv?.contact?.name}
        sending={sendTemplate.isPending}
        onSend={(templateId, variables) =>
          sendTemplate.mutate(
            { conversationId, templateId, variables },
            {
              onSuccess: () => {
                setTemplateOpen(false)
                stickToBottom.current = true
                toast.success('Template sent')
              },
            },
          )
        }
      />
    </>
  )
}

function StatusIcon({ status }: { status: string }) {
  if (status === 'READ') return <CheckCheck size={14} color="#2563EB" aria-label="Read" />
  if (status === 'DELIVERED') return <CheckCheck size={14} color="#64748B" aria-label="Delivered" />
  if (status === 'FAILED') return <AlertCircle size={13} color="var(--danger)" aria-label="Failed" />
  if (status === 'SENDING') return <Clock size={12} aria-label="Sending" />
  return <Check size={14} color="#64748B" aria-label="Sent" />
}

const metaText = (v: unknown) => (typeof v === 'string' ? v : null)

function MessageBubble({ msg }: { msg: Message }) {
  const out = msg.direction === 'OUTBOUND'
  const failed = msg.status === 'FAILED'
  const meta = msg.metadata || {}
  const senderLabel = out
    ? msg.sender
      ? msg.sender.firstName
      : meta.campaignId
        ? 'Campaign'
        : meta.source === 'whatsapp_mobile'
          ? 'WhatsApp Phone'
          : 'Automated'
    : null
  return (
    <div className={`msg ${out ? 'msg-out' : 'msg-in'}`}>
      <div className={`bubble ${failed ? 'bubble-failed' : ''}`}>
        {senderLabel && <div className={`bubble-sender ${msg.sender ? '' : 'bubble-sender-auto'}`}>{senderLabel}</div>}
        {msg.type === 'TEMPLATE' && <div className="bubble-label">Template · {metaText(meta.templateName)}</div>}
        {isMediaMessage(msg.type) ? (
          <MessageMedia messageId={msg.id} type={msg.type} caption={msg.mediaCaption || msg.body || null} fileName={metaText(meta.fileName)} />
        ) : (
          <div className="bubble-text">{msg.body || <em style={{ opacity: 0.6 }}>Unsupported message</em>}</div>
        )}
        <div className="bubble-meta">
          <span title={formatDateTime(msg.createdAt)}>{new Date(msg.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
          {out && <StatusIcon status={msg.status} />}
        </div>
        {failed && (
          <div className="bubble-error">
            <AlertCircle size={12} style={{ flexShrink: 0, marginTop: 2 }} /> {msg.errorMessage || 'Not delivered'}
          </div>
        )}
      </div>
    </div>
  )
}

function NoteBubble({ note }: { note: Note }) {
  return (
    <div className="note-card">
      <div className="note-head">
        <StickyNote size={11} /> Internal note · {note.author?.firstName || 'teammate'} · {new Date(note.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </div>
      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{note.body}</div>
    </div>
  )
}

function ContactPanel({ conv, onClose }: { conv: Conversation; onClose: () => void }) {
  const c = conv.contact
  const ch = channelMeta(conv.channel)
  const rows = [
    { label: 'Phone', value: c?.phone ? formatPhone(c.phone) : '—' },
    { label: 'Email', value: c?.email || '—' },
    { label: 'Location', value: [c?.city, c?.country].filter(Boolean).join(', ') || '—' },
    { label: 'Marketing', value: c?.subscribed === false ? 'Opted out' : 'Subscribed' },
    { label: 'Channel', value: ch.label },
    { label: 'Via', value: conv.wabaAccount?.displayName || (conv.wabaAccount?.phoneNumber ? formatPhone(conv.wabaAccount.phoneNumber) : conv.metaPageAccount?.pageName || '—') },
    { label: 'Started', value: formatDateTime(conv.createdAt) },
  ]
  return (
    <aside className="contact-panel" aria-label="Contact details">
      <div className="drawer-header" style={{ padding: '10px 12px 10px 20px' }}>
        <span className="card-title">Details</span>
        <button type="button" aria-label="Close details" onClick={onClose} className="icon-btn"><X size={16} /></button>
      </div>
      <div className="contact-panel-head">
        <Avatar name={contactName(conv)} seed={conv.contactId} size={56} />
        <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6 }}>{contactName(conv)}</div>
        <div className="text-xs text-secondary">{contactSubtitle(conv)}</div>
        {c && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 }}>
            <Link href={`/contacts?open=${c.id}`} className="btn btn-secondary btn-sm">
              <ExternalLink size={13} /> Open contact
            </Link>
            <Link href={`/quotations?contactId=${c.id}`} className="btn btn-primary btn-sm">
              Make a Quotation
            </Link>
          </div>
        )}
      </div>
      <div style={{ padding: '8px 20px 20px' }}>
        {c && (
          <div style={{ marginBottom: 12 }}>
            <div className="eyebrow" style={{ marginBottom: 6 }}>Lifecycle Stage</div>
            <Select
              className="input input-sm"
              aria-label="Contact lifecycle stage"
              value={c.lifecycleStage || 'NEW_LEAD'}
              onChange={async e => {
                const next = e.target.value
                try {
                  await api.patch(`/contacts/${c.id}`, { lifecycleStage: next })
                  toast.success(`Lifecycle updated to ${next.replace('_', ' ')}`)
                  window.dispatchEvent(new CustomEvent('chatflow:refresh-conversations'))
                } catch (err) {
                  toast.error(err)
                }
              }}
            >
              <option value="NEW_LEAD">New Lead</option>
              <option value="HOT_LEAD">Hot Lead</option>
              <option value="PAYMENT">Payment</option>
              <option value="CUSTOMER">Customer (Won)</option>
            </Select>
          </div>
        )}
        {rows.map(r => (
          <div key={r.label} className="kv">
            <span className="kv-k">{r.label}</span>
            <span className="kv-v">{r.value}</span>
          </div>
        ))}
        {!!c?.tags?.length && (
          <div style={{ marginTop: 16 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Tags</div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {c.tags.map(t => <Badge key={t} color="#6366F1">{t}</Badge>)}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}

// ─────────────────────────────────────────────
// New conversation
// ─────────────────────────────────────────────

// Mounted only while open, so it starts empty every time
function NewConversationModal({ onClose, onStarted }: { onClose: () => void; onStarted: (conversationId: string) => void }) {
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search.trim())
  const [contact, setContact] = useState<Contact | null>(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const { data, isFetching } = useContacts({ search: debounced || undefined, limit: 8 })
  const start = useStartConversation()

  const results = (data?.data || []).filter(c => c.phone)

  return (
    <>
      <Modal open={!templateOpen} onClose={onClose} title="New WhatsApp conversation" description="WhatsApp requires an approved template for the first message." width={480}>
        <Field label="Find a contact">
          <input className="input" autoFocus placeholder="Search by name or phone…" value={search} onChange={e => setSearch(e.target.value)} />
        </Field>
        <div className="option-list">
          {isFetching && !results.length && <div style={{ padding: 14 }}><Spinner /></div>}
          {!isFetching && !results.length && (
            <div className="text-sm text-secondary" style={{ padding: 16 }}>
              No contacts found. <Link href="/contacts?new=1" className="link">Add a contact</Link>
            </div>
          )}
          {results.map(c => (
            <button
              key={c.id}
              type="button"
              disabled={!c.subscribed}
              onClick={() => {
                setContact(c)
                setTemplateOpen(true)
              }}
              className="option-row"
            >
              <Avatar name={c.name || c.phone} seed={c.id} size={28} />
              <span className="truncate" style={{ flex: 1, fontWeight: 500 }}>{c.name || formatPhone(c.phone)}</span>
              <span className="text-xs text-secondary">{c.subscribed ? formatPhone(c.phone) : 'Opted out'}</span>
            </button>
          ))}
        </div>
      </Modal>
      <TemplateSender
        open={templateOpen}
        title={`Message ${contact?.name || formatPhone(contact?.phone)}`}
        contactName={contact?.name}
        onClose={() => setTemplateOpen(false)}
        sending={start.isPending}
        onSend={(templateId, variables) =>
          contact &&
          start.mutate(
            { contactId: contact.id, templateId, variables },
            {
              onSuccess: res => {
                toast.success('Conversation started')
                onStarted(res.conversationId)
              },
            },
          )
        }
      />
    </>
  )
}

/** Current time, refreshed on an interval so time-based UI (like the 24h reply window) updates on its own. */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
