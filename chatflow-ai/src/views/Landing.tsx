'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import { COMPANY, SUPPORT_EMAIL } from '@/components/LegalPage'
import s from './Landing.module.css'

/** Line icon drawn from a path string, matching the design's 24px stroke icons. */
function Icon({ d, size = 18, color = 'currentColor', width = 2, children }: { d?: string; size?: number; color?: string; width?: number; children?: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d && <path d={d} />}
      {children}
    </svg>
  )
}

const ICON = {
  chat: 'M4 5h16v11H9l-5 4z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  sparkle: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z',
  code: 'M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  branch: 'M6 4v6a4 4 0 004 4h8M15 10l4 4-4 4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  plug: 'M9 3v5M15 3v5M7 8h10v3a5 5 0 01-10 0zM12 16v5',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 14l2 2 4-4',
  plus: 'M12 5v14M5 12h14',
}

function Person({ size = 16, color }: { size?: number; color: string }) {
  return (
    <Icon size={size} color={color} width={2.2}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
    </Icon>
  )
}

function Team({ color }: { color: string }) {
  return (
    <Icon size={22} color={color}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 010 7M18 14.5c2.3.7 3.5 2.6 3.5 5.5" />
    </Icon>
  )
}

function Avatar({ initials, bg, fg, size = 38 }: { initials: string; bg: string; fg: string; size?: number }) {
  return <span className={s.av} style={{ width: size, height: size, background: bg, color: fg, fontSize: size > 50 ? 17 : size < 36 ? 12 : 13 }}>{initials}</span>
}

function Checks({ items, dotBg, color }: { items: string[]; dotBg: string; color: string }) {
  return (
    <ul className={s.checks}>
      {items.map(item => (
        <li key={item}>
          <span className={s.checkDot} style={{ background: dotBg }}><Icon d={ICON.check} size={12} color={color} width={3} /></span>
          {item}
        </li>
      ))}
    </ul>
  )
}

const CONVERSATIONS = [
  { initials: 'SA', name: 'Sara Ahmed', time: '2m', text: 'Is the blue one still in stock?', bg: '#D2F3E3', fg: '#0A6B49', active: true },
  { initials: 'DR', name: 'Daniel Reyes', time: '14m', text: 'Thanks, that worked perfectly', bg: '#DCE8FF', fg: '#2748A8' },
  { initials: 'PN', name: 'Priya Nair', time: '1h', text: 'Can I change my delivery address?', bg: '#E8DEFF', fg: '#5A33B5' },
  { initials: 'TD', name: 'Tom Decker', time: '3h', text: 'Order #5042 arrived today', bg: '#FFE9C7', fg: '#8A5200' },
  { initials: 'LH', name: 'Lina Haddad', time: '5h', text: 'Do you ship to Dubai?', bg: '#FFDCE6', fg: '#A3234F' },
]

const CHANNELS = [
  ['WhatsApp', '#1ED08A'], ['Instagram', '#FF7AA8'], ['Messenger', '#5AA9FF'], ['Shopify', '#9BD35A'],
  ['HubSpot', '#FF9A5A'], ['Slack', '#C58BFF'], ['Zapier', '#FF8A5A'],
]

const FEATURES = [
  { title: 'Analytics', text: 'Conversation volume, first-response time, campaign results and agent activity, in your own time zone.', bg: '#DCE8FF', icon: <Icon d={ICON.chart} size={22} color="#2748A8" /> },
  { title: 'AI assistant', text: 'Suggested replies, rewriting, translation and summaries, available to agents right in the composer.', bg: '#EDE5FF', icon: <Icon d={ICON.sparkles} size={22} color="#5A33B5" /> },
  { title: 'Integrations', text: 'Shopify order events, HubSpot, Slack alerts and Zapier, plus signed webhooks for your own systems.', bg: '#FFE9C7', icon: <Icon d={ICON.plug} size={22} color="#8A5200" /> },
  { title: 'Template approval', text: 'Write WhatsApp templates in ChatFlow, submit them to Meta and track their review status.', bg: '#DDF4EA', icon: <Icon d={ICON.doc} size={22} color="#0A7B54" /> },
  { title: 'Roles & assignment', text: 'Owner, admin, manager and agent roles, with round-robin or least-busy auto-assignment.', bg: '#FFDCE6', icon: <Team color="#A3234F" /> },
  { title: 'REST API', text: 'API keys for sending messages, managing contacts and leads, and posting order events.', bg: '#D6F3F5', icon: <Icon d={ICON.code} size={22} color="#0B6F78" /> },
]

const STEPS = [
  { num: '01', color: '#1ED08A', title: 'Connect your channels', text: 'Add your WhatsApp Business Platform number, then sign in with Facebook to connect Instagram and Messenger.' },
  { num: '02', color: '#5ED7D7', title: 'Set up your workspace', text: 'Invite your team, create message templates and build a welcome chatbot to answer common questions.' },
  { num: '03', color: '#B9A2FF', title: 'Reply and grow', text: 'Answer from one shared inbox while campaigns, automations and the CRM keep every lead moving.' },
]

// Mirrors api/src/modules/billing/plans.ts
const PLANS = [
  { name: 'Starter', price: 49, desc: 'For small teams answering customers on WhatsApp.', features: ['3 team members', '2 WhatsApp numbers', 'Shared inbox', 'Chatbot builder', 'Campaigns', 'Email support'] },
  { name: 'Growth', price: 149, featured: true, desc: 'For growing teams that sell and support across channels.', features: ['10 team members', '5 WhatsApp numbers', 'Instagram & Messenger', 'Automations & sequences', 'CRM pipeline', 'AI reply suggestions', 'Priority support'] },
  { name: 'Enterprise', price: 499, desc: 'For large teams with high volumes and custom needs.', features: ['Unlimited team members', 'Unlimited numbers', 'API access & webhooks', 'Custom integrations', 'Dedicated success manager'] },
]

const FAQS = [
  { q: 'What do I need to connect WhatsApp?', a: 'You can either scan a QR code directly with your company WhatsApp app (no Meta Business approval needed) or connect an official WhatsApp Business Platform (Cloud API) number from Meta Business Suite. The guided setup walks you through both options.' },
  { q: 'Who pays the WhatsApp messaging fees?', a: 'WhatsApp conversation fees are billed by Meta separately from your ChatFlow plan.' },
  { q: 'Can I message customers after 24 hours?', a: 'Once the customer reply window has closed, you can reach out with a WhatsApp message template that Meta has approved. ChatFlow lets you write templates and track their review status.' },
  { q: 'Which plans include Instagram & Messenger?', a: 'Instagram and Messenger are included from the Growth plan. Starter covers WhatsApp only.' },
  { q: 'How does the free trial work?', a: 'Every plan starts with a 14-day free trial, and no credit card is required to begin.' },
]

const salesMail = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ChatFlow AI sales enquiry')}`

function Brand() {
  return (
    <a href="#top" className={s.brand}>
      <span className={s.brandMark}><Icon d={ICON.chat} color="#04130D" width={2.4} /></span>
      ChatFlow AI
    </a>
  )
}

function SectionHead({ chip, title, accent, lead, dark, small }: { chip: string; title: string; accent: string; lead: string; dark?: boolean; small?: boolean }) {
  return (
    <div className={`${s.sectionHead} ${s.reveal}`} style={{ maxWidth: small ? 760 : 820 }}>
      <span className={`${s.chip} ${dark ? s.chipDark : ''}`}>{chip}</span>
      <h2 className={`${s.h2} ${small ? s.h2Sm : ''}`} style={dark ? { color: '#fff' } : undefined}>
        {title} <span className={dark ? s.accentBright : s.accent}>{accent}</span>
      </h2>
      <p className={s.sectionLead} style={dark ? { color: 'var(--on-dark-muted)' } : undefined}>{lead}</p>
    </div>
  )
}

export default function Landing({ fontClassName = '' }: { fontClassName?: string }) {
  const year = new Date().getFullYear()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  return (
    <div className={`${s.page} ${fontClassName}`}>
      {/* ================= STICKY NAVBAR (FULL-PAGE) ================= */}
      <div className={s.headerWrap}>
        <header className={`${s.wrap} ${s.header}`}>
          <Brand />
          <nav className={`${s.nav} ${s.hideSm}`} aria-label="Main">
            <a href="#platform">Product</a>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className={s.headerCta}>
            <Link href="/login" className={`${s.login} ${s.hideSm}`}>Log in</Link>
            <Link href="/register" className={s.headerBtn}>Start free trial</Link>
            <button
              type="button"
              className={s.menuBtn}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(v => !v)}
            >
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </header>
        {mobileNavOpen && (
          <nav className={s.mobileNav} aria-label="Mobile navigation">
            <a href="#platform" onClick={() => setMobileNavOpen(false)}>Product</a>
            <a href="#how" onClick={() => setMobileNavOpen(false)}>How it works</a>
            <a href="#pricing" onClick={() => setMobileNavOpen(false)}>Pricing</a>
            <a href="#faq" onClick={() => setMobileNavOpen(false)}>FAQ</a>
            <div className={s.mobileNavActions}>
              <Link href="/login" className={s.mobileNavLogin} onClick={() => setMobileNavOpen(false)}>Log in</Link>
              <Link href="/register" className={s.headerBtn} onClick={() => setMobileNavOpen(false)}>Start free trial</Link>
            </div>
          </nav>
        )}
      </div>

      {/* ================= HERO ================= */}
      <div id="top" className={s.gridBg}>
        <section className={`${s.wrap} ${s.hero}`}>
          <div className={`${s.heroPill} ${s.rise}`}>
            <span className={s.heroPillChannels}>B2B SaaS Platform · WhatsApp · Email · CRM · HR</span>
            <span className={s.heroPillTag}>Built for sales &amp; multi-branch teams</span>
          </div>
          <h1 className={`${s.h1} ${s.rise} ${s.d1}`}>Turn customer chats into <span className={s.accentBright}>loyal customers</span></h1>
          <p className={`${s.heroLead} ${s.rise} ${s.d2}`}>
            ChatFlow AI is a multi-tenant SaaS CRM platform for sales, trading, and service businesses — uniting WhatsApp (QR &amp; Official Cloud API), company email, PDF quotations, lead pipelines, and team HR in one workspace.
          </p>
          <div className={`${s.heroCtas} ${s.rise} ${s.d3}`}>
            <Link href="/register" className={s.btnMint}>Start your free trial <Icon d={ICON.arrow} color="#04130D" width={2.4} /></Link>
            <a href="#platform" className={s.btnOutlineDark}>Explore the product</a>
          </div>
          <div className={`${s.heroNotes} ${s.rise} ${s.d3}`}>
            <span>14-day free trial</span><span>No credit card required</span><span>QR-Linked WhatsApp &amp; Official Cloud API</span>
          </div>

          {/* App preview (sample data) */}
          <div className={`${s.mockArea} ${s.rise} ${s.d4}`} aria-hidden>
            <div className={`${s.float} ${s.floatRight} ${s.hideSm}`}>
              <span className={s.floatIcon} style={{ background: 'rgba(30,208,138,.16)' }}><Icon d={ICON.sparkle} color="#1ED08A" /></span>
              <span><span className={s.floatTitle}>Lead marked Qualified</span><span className={s.floatText}>Sara Ahmed · $240 deal</span></span>
            </div>
            <div className={`${s.float} ${s.floatLeft} ${s.hideSm}`}>
              <span className={s.floatIcon} style={{ background: 'rgba(255,181,71,.16)' }}><Icon d={ICON.code} color="#FFB547" /></span>
              <span><span className={s.floatTitle}>Automation started</span><span className={s.floatText}>Tag “vip” added → sequence</span></span>
            </div>

            <div className={s.mockFrame}>
              <div className={s.mock}>
                <div className={s.mockBar}>
                  <span className={s.dot} style={{ background: '#FF6B5E' }} /><span className={s.dot} style={{ background: '#FFC34D' }} /><span className={s.dot} style={{ background: '#33D17A' }} />
                  <span className={s.mockBarTitle}>ChatFlow · Inbox</span>
                </div>
                <div className={s.mockBody}>
                  <div className={s.paneList}>
                    <div className={s.paneHead}><span className={s.paneTitle}>Inbox</span><span className={s.newBtn}>+ New</span></div>
                    <div className={s.fakeSearch}>Search conversations</div>
                    <div className={s.fakeTabs}><span>Open</span><span>Mine</span><span>Unassigned</span></div>
                    <div className={s.convs}>
                      {CONVERSATIONS.map(c => (
                        <div key={c.name} className={`${s.conv} ${c.active ? s.convActive : ''}`}>
                          <Avatar initials={c.initials} bg={c.bg} fg={c.fg} />
                          <span className={s.convMain}>
                            <span className={s.convTop}><span>{c.name}</span><span className={s.convTime}>{c.time}</span></span>
                            <span className={s.convText} style={c.active ? { color: '#3F5149' } : undefined}>{c.text}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className={s.paneChat}>
                    <div className={s.chatHead}>
                      <span className={s.chatWho}>
                        <Avatar initials="SA" bg="#D2F3E3" fg="#0A6B49" />
                        <span><span className={s.chatName}>Sara Ahmed</span><span className={s.chatSub}>WhatsApp · Assigned to you</span></span>
                      </span>
                      <span className={s.resolve}>Resolve</span>
                    </div>
                    <div className={s.chatMsgs}>
                      <span className={s.today}>Today</span>
                      <div className={s.bubbleIn}>Hi! Is the blue one still in stock?<span className={s.time}>10:41</span></div>
                      <div className={s.bubbleOut}>Hi Sara, yes, we have 3 left in blue. Would you like me to reserve one?<span className={s.time}>10:42</span></div>
                      <div className={s.note}><b>Internal note</b> · Offer free shipping, she is a returning customer</div>
                      <div className={s.bubbleIn}>Yes please! Can you reserve it?<span className={s.time}>10:43</span></div>
                    </div>
                    <div className={s.composer}>
                      <span className={s.composerInput}>Type a message…</span>
                      <span className={s.composerSend}><Icon d={ICON.arrow} color="#04130D" width={2.4} /></span>
                    </div>
                  </div>
                  <div className={`${s.paneContact} ${s.hideSm}`}>
                    <div style={{ textAlign: 'center' }}>
                      <span style={{ display: 'inline-flex' }}><Avatar initials="SA" bg="#D2F3E3" fg="#0A6B49" size={56} /></span>
                      <div style={{ fontSize: 16, fontWeight: 700, marginTop: 10 }}>Sara Ahmed</div>
                    </div>
                    <div className={s.kvList}>
                      <div className={s.kv}><span>Lead</span><span>Qualified</span></div>
                      <div className={s.kv}><span>Deal value</span><span>$240</span></div>
                      <div className={s.kv}><span>Marketing</span><span>Subscribed</span></div>
                    </div>
                    <div className={s.tags}>
                      <span className={s.tag} style={{ background: '#EAF8F1', color: '#0A7B54' }}>VIP</span>
                      <span className={s.tag} style={{ background: '#EEF1F0', color: '#3F5149' }}>returning</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className={s.channels}>
            <div className={s.channelsLabel}>Works with the channels and tools your team already uses</div>
            <div className={s.channelList}>
              {CHANNELS.map(([name, color]) => (
                <span key={name} className={s.channel}><span className={s.channelDot} style={{ background: color }} />{name}</span>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* ================= PLATFORM ================= */}
      <section id="platform" className={`${s.wrap} ${s.platform}`}>
        <SectionHead chip="The platform" title="Everything between the first message and" accent="the sale" lead="One workspace for support, marketing and sales conversations, so nothing gets lost between tools." />

        <div className={s.bento}>
          <article id="inbox" className={`${s.card} ${s.cardWide} ${s.cardInk} ${s.reveal}`}>
            <span className={s.cardChip} style={{ background: 'rgba(30,208,138,.14)', color: '#1ED08A' }}>Shared inbox</span>
            <h3 className={s.cardTitle} style={{ color: '#fff' }}>Your whole team, one inbox, zero missed messages</h3>
            <p className={s.cardText} style={{ color: '#9FB4AA' }}>WhatsApp, Instagram and Messenger conversations arrive in one place. Assign them automatically, collaborate with internal notes and see when your customer’s reply window closes.</p>
            <div style={{ color: '#DCE8E2' }}>
              <Checks dotBg="rgba(30,208,138,.18)" color="#1ED08A" items={['Round-robin or least-busy auto-assignment', 'Labels, internal notes and live typing indicators', 'AI-suggested replies when your team needs a head start']} />
            </div>
            <div className={s.cardVisual} aria-hidden>
              <div className={`${s.whiteCard} ${s.openConvs}`}>
                <div className={s.openHead}><span style={{ fontWeight: 700 }}>Open conversations</span><span style={{ color: '#6B7C75' }}>Auto-assign: round-robin</span></div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {CONVERSATIONS.slice(0, 3).map((c, i) => (
                    <div key={c.name} className={`${s.openRow} ${i === 0 ? s.openRowActive : ''}`}>
                      <Avatar initials={c.initials} bg={c.bg} fg={c.fg} size={34} />
                      <span style={{ flex: 1, minWidth: 0 }}><span className={s.rowName}>{c.name}</span><span className={s.rowText}>{c.text}</span></span>
                      <span className={s.pillSm} style={i === 0 ? { color: '#0A7B54', background: '#DDF4EA' } : { color: '#55665F', background: '#EEF1F0' }}>{i === 0 ? 'Mine' : 'Open'}</span>
                    </div>
                  ))}
                </div>
                <div className={s.suggested}><Icon d={ICON.sparkle} size={14} color="#04130D" width={2.4} />Suggested reply ready</div>
              </div>
            </div>
          </article>

          <article id="campaigns" className={`${s.card} ${s.cardNarrow} ${s.cardMint} ${s.reveal}`}>
            <span className={s.cardChip} style={{ background: '#fff', color: '#0A7B54' }}>Campaigns</span>
            <h3 className={s.cardTitle}>Broadcasts people actually read</h3>
            <p className={s.cardText} style={{ color: '#3F5149' }}>Send approved WhatsApp templates to the right audience, now or on a schedule, and follow every message from sent to replied.</p>
            <div style={{ color: '#1B2B25' }}>
              <Checks dotBg="#fff" color="#0A7B54" items={['Target by tag, lead status or hand-picked contacts', 'Personalise each message with the contact’s name', 'Delivery, read and reply tracking for every recipient']} />
            </div>
            <div className={s.cardVisual} aria-hidden>
              <div className={`${s.whiteCard} ${s.campaign}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 14, fontWeight: 700 }}>Spring collection launch</span>
                  <span className={s.pillSm} style={{ color: '#0A7B54', background: '#DDF4EA', padding: '4px 10px' }}>Sending</span>
                </div>
                <div className={s.stats}>
                  {[['2,400', 'Sent'], ['2,310', 'Delivered'], ['1,874', 'Read'], ['312', 'Replied']].map(([n, l]) => (
                    <div key={l} className={s.stat}><div className={s.statNum}>{n}</div><div className={s.statLabel}>{l}</div></div>
                  ))}
                </div>
                <div className={s.progressRow}>
                  <div className={s.progress}><span style={{ width: '72%' }} /></div>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0A7B54' }}>72%</span>
                </div>
                <div className={s.waMsg}>
                  Hi Sara, our spring collection is here. As a VIP you get early access until Friday.
                  <div className={s.waBtn}>Shop the collection</div>
                </div>
              </div>
            </div>
          </article>

          <article id="automation" className={`${s.card} ${s.cardNarrow} ${s.cardAmber} ${s.reveal}`}>
            <span className={s.cardChip} style={{ background: '#fff', color: '#8A5200' }}>ChatFlow Automation</span>
            <h3 className={s.cardTitle}>Automate conversations and lead routing, even when your team is offline</h3>
            <p className={s.cardText} style={{ color: '#5B4A2A' }}>Build menus, keyword branches and handovers without code, then let automations tag, assign and follow up based on what customers do.</p>
            <div style={{ color: '#2B2112' }}>
              <Checks dotBg="#fff" color="#8A5200" items={['Visual chatbot builder with a built-in test chat', 'Triggers for keywords, new chats, tags, orders and pipeline changes', 'Timed follow-up sequences that stop when the contact replies']} />
            </div>
            <div className={s.cardVisual} aria-hidden>
              <div className={s.flow}>
                <div className={s.flowTrigger}><Icon d={ICON.bolt} size={14} color="#1ED08A" width={2.4} />When tag “vip” is added → start sequence</div>
                <div className={s.flowLine} />
                <div className={s.flowStep}>
                  <span className={s.flowIcon} style={{ background: '#EDE5FF' }}><Icon d={ICON.chat} size={16} color="#5A33B5" width={2.2} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className={s.flowKind} style={{ color: '#5A33B5' }}>MENU</span>
                    <span className={s.flowText}>Hi! How can we help you today?</span>
                    <span className={s.flowOptions}><span>Pricing</span><span>Opening hours</span><span>Talk to a person</span></span>
                  </span>
                </div>
                <div className={s.flowLine} />
                <div className={s.flowStep}>
                  <span className={s.flowIcon} style={{ background: '#FFE9C7' }}><Icon d={ICON.branch} size={16} color="#8A5200" width={2.2} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className={s.flowKind} style={{ color: '#8A5200' }}>CONDITION</span>
                    <span className={s.flowText}>If the message contains “refund” or “urgent”</span>
                  </span>
                </div>
                <div className={s.flowLine} />
                <div className={s.flowStep}>
                  <span className={s.flowIcon} style={{ background: '#DDF4EA' }}><Person color="#0A7B54" /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className={s.flowKind} style={{ color: '#0A7B54' }}>HAND OVER TO AGENT</span>
                    <span className={s.flowText}>Thanks! A member of our team will reply shortly.</span>
                  </span>
                </div>
              </div>
            </div>
          </article>

          <article id="crm" className={`${s.card} ${s.cardWide} ${s.cardForest} ${s.reveal}`}>
            <span className={s.cardChip} style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }}>CRM</span>
            <h3 className={s.cardTitle} style={{ color: '#fff' }}>A pipeline that lives next to the conversation</h3>
            <p className={s.cardText} style={{ color: '#A9C7BA' }}>Leads, deals and tasks are linked to each contact, so your team sees the full picture without switching tabs.</p>
            <div style={{ color: '#E4F1EB' }}>
              <Checks dotBg="rgba(30,208,138,.2)" color="#1ED08A" items={['Kanban deal board with totals per stage', 'Follow-up tasks with reminders for the assignee', 'Contact profiles with conversations, leads and tags']} />
            </div>
            <div className={s.cardVisual} aria-hidden>
              <div className={s.board}>
                {[
                  { stage: 'Qualified', total: '$4,200', deals: [['Acme Retail', '$2,400'], ['Northwind', '$1,800']] },
                  { stage: 'Proposal', total: '$9,600', deals: [['Quizzer annual plan', '$7,200'], ['Initech', '$2,400']] },
                  { stage: 'Won', total: '$3,100', deals: [['Umbrella Co.', '$3,100']], won: true },
                ].map(col => (
                  <div key={col.stage} className={s.boardCol}>
                    <div className={s.boardHead}><span>{col.stage}</span><span>{col.total}</span></div>
                    <div className={s.boardCards}>
                      {col.deals.map(([name, value]) => (
                        <div key={name} className={`${s.deal} ${col.won ? s.dealWon : ''}`}><div className={s.dealName}>{name}</div><div className={s.dealValue}>{value}</div></div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* ================= MORE FEATURES ================= */}
      <section className={`${s.wrap} ${s.more}`}>
        <SectionHead small chip="And much more" title="Built for teams that" accent="run on messaging" lead="The details that make a messaging platform dependable day to day." />
        <div className={s.featureGrid}>
          {FEATURES.map(f => (
            <div key={f.title} className={`${s.feature} ${s.reveal}`}>
              <span className={s.featureIcon} style={{ background: f.bg }}>{f.icon}</span>
              <h3 className={s.featureTitle}>{f.title}</h3>
              <p className={s.featureText}>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ================= HOW IT WORKS ================= */}
      <section id="how" className={s.gridBg}>
        <div className={`${s.wrap} ${s.how}`}>
          <SectionHead dark chip="How it works" title="Live in an" accent="afternoon" lead="A guided setup takes you from sign-up to your first reply." />
          <div className={s.steps}>
            {STEPS.map(st => (
              <div key={st.num} className={`${s.step} ${s.reveal}`}>
                <div className={s.stepNum} style={{ color: st.color }}>{st.num}</div>
                <h3 className={s.stepTitle}>{st.title}</h3>
                <p className={s.stepText}>{st.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= PRICING ================= */}
      <section id="pricing" className={`${s.wrap} ${s.pricing}`}>
        <SectionHead chip="Pricing" title="Simple plans that" accent="grow with you" lead="Every plan starts with a 14-day free trial. Prices in USD per month." />
        <div className={s.plans}>
          {PLANS.map(p => (
            <div key={p.name} className={`${s.plan} ${p.featured ? s.planFeatured : ''} ${s.reveal}`}>
              <div className={s.planHead}>
                <span className={s.planName}>{p.name}</span>
                {p.featured && <span className={s.popular}>Most popular</span>}
              </div>
              <p className={s.planDesc}>{p.desc}</p>
              <div className={s.price}><span className={s.amount}>${p.price}</span><span className={s.per}>/ month</span></div>
              {p.name === 'Enterprise' ? (
                <a href={salesMail} className={s.planBtn}>Contact sales</a>
              ) : (
                <Link href="/register" className={`${s.planBtn} ${p.featured ? s.planBtnMint : ''}`}>Start free trial</Link>
              )}
              <ul className={s.planList}>
                {p.features.map(f => (
                  <li key={f}><Icon d={ICON.check} color={p.featured ? '#1ED08A' : '#12B87A'} width={3} />{f}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className={s.pricingNote}>WhatsApp conversation fees are billed by Meta separately. Need something custom? <a href={salesMail} className={s.textLink}>Talk to us.</a></p>
      </section>

      {/* ================= FAQ ================= */}
      <section id="faq" className={`${s.wrap} ${s.faq}`}>
        <div className={s.faqLayout}>
          <div className={`${s.faqIntro} ${s.reveal}`}>
            <span className={s.chip}>FAQ</span>
            <h2 className={s.h2} style={{ fontSize: 'clamp(36px,5vw,58px)' }}>Questions, <span className={s.accent}>answered</span></h2>
            <p className={s.sectionLead} style={{ margin: '20px 0 0', fontSize: 16.5 }}>Can’t find what you’re looking for? <a href={`mailto:${SUPPORT_EMAIL}`} className={s.textLink}>Email our team.</a></p>
          </div>
          <div className={s.faqList}>
            {FAQS.map((f, i) => (
              <details key={f.q} className={`${s.faqItem} ${s.reveal}`} open={i === 0}>
                <summary>
                  {f.q}
                  <span className={s.faqPlus}><Icon d={ICON.plus} size={14} color="#0A7B54" width={2.6} /></span>
                </summary>
                <p className={s.faqAnswer}>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ================= FINAL CTA ================= */}
      <section className={`${s.wrap} ${s.ctaWrap}`}>
        <div className={`${s.cta} ${s.reveal}`}>
          <h2 className={s.ctaTitle}>Give every customer a fast, personal reply</h2>
          <p className={s.ctaText}>Set up your workspace, connect WhatsApp and answer your first conversation today.</p>
          <div className={s.heroCtas} style={{ marginTop: 36 }}>
            <Link href="/register" className={s.btnMint}>Start free trial <Icon d={ICON.arrow} color="#04130D" width={2.4} /></Link>
            <a href={salesMail} className={s.ctaOutline}>Talk to sales</a>
          </div>
          <div className={s.ctaNotes}><span>No credit card required</span><span>14 days free</span></div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className={s.footer}>
        <div className={`${s.wrap} ${s.footerInner}`}>
          <div className={s.footerTop}>
            <div className={s.footerBrand}>
              <Brand />
              <p>Multi-tenant B2B SaaS platform for WhatsApp, company email, PDF quotations, CRM pipelines, and field HR attendance — built for growing businesses and multi-branch teams.</p>
            </div>
            <div className={s.footerCols}>
              <div className={s.footerCol}>
                <span>Product</span>
                <a href="#platform">Features</a><a href="#how">How it works</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a>
              </div>
              <div className={s.footerCol}>
                <span>Account</span>
                <Link href="/login">Log in</Link><Link href="/register">Start free trial</Link>
              </div>
              <div className={s.footerCol}>
                <span>Company</span>
                <a href={`mailto:${SUPPORT_EMAIL}`}>Contact</a><Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms of Service</Link>
              </div>
            </div>
          </div>
          <div className={s.footerBottom}>
            <span>© {year} {COMPANY}. All rights reserved.</span>
            <span>WhatsApp, Instagram and Messenger are trademarks of Meta Platforms, Inc.</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
