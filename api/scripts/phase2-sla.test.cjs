require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { AssignmentService } = require('../src/modules/assignment/assignment.service')
const { MessagesService } = require('../src/modules/messages/messages.service')

test('ROUND_ROBIN alternates strictly between AGENT salesmen and skips CEO/Manager', async () => {
  const assignedTimes = new Map()
  const memberships = [
    { userId: 'ceo-1', role: 'OWNER', createdAt: new Date('2026-01-01') },
    { userId: 'mgr-1', role: 'MANAGER', createdAt: new Date('2026-01-02') },
    { userId: 'sales-1', role: 'AGENT', createdAt: new Date('2026-01-03') },
    { userId: 'sales-2', role: 'AGENT', createdAt: new Date('2026-01-04') },
  ]
  const prisma = {
    assignmentRule: {
      findFirst: async () => ({ id: 'r1', strategy: 'ROUND_ROBIN', onlineOnly: false, slaMinutes: 15, enabled: true }),
    },
    membership: {
      findMany: async ({ where }) => memberships.filter(m => !where.userId?.not || m.userId !== where.userId.not),
    },
    conversation: {
      findFirst: async ({ where }) => {
        const at = assignedTimes.get(where.assigneeId)
        return at ? { assignedAt: at, createdAt: at } : null
      },
    },
  }
  const service = new AssignmentService(prisma)

  const picks = []
  for (let i = 0; i < 4; i++) {
    const picked = await service.pickAssignee('org-1')
    picks.push(picked)
    assignedTimes.set(picked, new Date(1_700_000_000_000 + i * 1000))
  }
  assert.deepEqual(picks, ['sales-1', 'sales-2', 'sales-1', 'sales-2'])
})

test('armSla sets 15-minute deadline once and does not extend an already-armed deadline', async () => {
  let storedDueAt = null
  const prisma = {
    assignmentRule: { findFirst: async () => ({ slaMinutes: 15 }) },
    conversation: {
      updateMany: async ({ where, data }) => {
        if (where.slaDueAt === null && storedDueAt === null) {
          storedDueAt = data.slaDueAt
          return { count: 1 }
        }
        return { count: 0 }
      },
    },
  }
  const service = new AssignmentService(prisma)
  const t0 = new Date('2026-11-29T10:00:00Z')
  const first = await service.armSla('org-1', 'conv-1', t0)
  assert.equal(first.toISOString(), '2026-11-29T10:15:00.000Z')

  // Second customer message 5 minutes later must NOT push back the 10:15 deadline
  const second = await service.armSla('org-1', 'conv-1', new Date('2026-11-29T10:05:00Z'))
  assert.equal(second, null)
  assert.equal(storedDueAt.toISOString(), '2026-11-29T10:15:00.000Z')
})

test('escalateConversation auto-transfers overdue lead to other salesman and notifies Manager + CEO', async () => {
  const notifications = []
  const emails = []
  const socketEvents = []
  const logs = []
  let conv = {
    id: 'conv-1',
    orgId: 'org-1',
    status: 'OPEN',
    assigneeId: 'sales-1',
    slaDueAt: new Date('2026-11-29T10:15:00Z'),
    slaBreachCount: 0,
    contact: { name: 'Al Futtaim Crane Buyer', phone: '+971501112233' },
    org: { name: 'MYQ Equipment Machinery Trading LLC' },
  }
  const memberships = [
    { userId: 'ceo-1', role: 'OWNER', createdAt: new Date('2026-01-01'), user: { id: 'ceo-1', email: 'ceo@myangroup.com' } },
    { userId: 'mgr-1', role: 'MANAGER', createdAt: new Date('2026-01-02'), user: { id: 'mgr-1', email: 'manager.myq@myangroup.com' } },
    { userId: 'sales-1', role: 'AGENT', createdAt: new Date('2026-01-03'), user: { id: 'sales-1', email: 's1@myangroup.com' } },
    { userId: 'sales-2', role: 'AGENT', createdAt: new Date('2026-01-04'), user: { id: 'sales-2', email: 's2@myangroup.com' } },
  ]
  const prisma = {
    conversation: {
      findFirst: async ({ where }) => {
        if (where.id === 'conv-1') return conv
        return null
      },
    },
    assignmentRule: {
      findFirst: async () => ({ id: 'r1', strategy: 'ROUND_ROBIN', onlineOnly: false, slaMinutes: 15, enabled: true }),
    },
    membership: {
      findMany: async ({ where }) => memberships.filter(m => {
        if (where.userId?.not && m.userId === where.userId.not) return false
        if (where.role?.in && !where.role.in.includes(m.role)) return false
        return true
      }),
    },
    user: {
      findMany: async ({ where }) => [
        { id: 'sales-1', firstName: 'MYQ', lastName: 'Salesman 1' },
        { id: 'sales-2', firstName: 'MYQ', lastName: 'Salesman 2' },
      ].filter(u => where.id.in.includes(u.id)),
    },
    $transaction: async fn => fn({
      conversation: {
        updateMany: async ({ data }) => {
          conv = { ...conv, assigneeId: data.assigneeId, slaDueAt: data.slaDueAt, slaBreachCount: conv.slaBreachCount + 1 }
          return { count: 1 }
        },
      },
      slaTransferLog: {
        create: async ({ data }) => { logs.push(data); return data },
      },
    }),
  }
  const gateway = {
    emitToConversationMembers: (orgId, assigneeId, event, data) => socketEvents.push({ target: 'members', assigneeId, event, data }),
    emitToUser: (userId, event, data) => socketEvents.push({ target: 'user', userId, event, data }),
  }
  const notifSvc = { create: async (orgId, userId, type, title, body) => notifications.push({ userId, type, title, body }) }
  const emailSvc = { isConfigured: true, send: async (to, subject) => emails.push({ to, subject }) }

  const service = new AssignmentService(prisma, gateway, notifSvc, emailSvc)
  const now = new Date('2026-11-29T10:15:05Z')
  const ok = await service.escalateConversation('org-1', 'conv-1', now)

  assert.equal(ok, true)
  assert.equal(conv.assigneeId, 'sales-2')
  assert.equal(conv.slaBreachCount, 1)
  assert.equal(conv.slaDueAt.toISOString(), '2026-11-29T10:30:05.000Z')
  assert.equal(logs.length, 1)
  assert.equal(logs[0].fromAssigneeId, 'sales-1')
  assert.equal(logs[0].toAssigneeId, 'sales-2')

  // Notified new salesman + Branch Manager + CEO
  assert.ok(notifications.some(n => n.userId === 'sales-2' && n.type === 'ASSIGNED'))
  assert.ok(notifications.some(n => n.userId === 'mgr-1' && n.type === 'SYSTEM' && n.body.includes('MYQ Salesman 1')))
  assert.ok(notifications.some(n => n.userId === 'ceo-1' && n.type === 'SYSTEM' && n.body.includes('MYQ Salesman 2')))
  assert.equal(emails.length, 2)
  // Old salesman receives socket removal update
  assert.ok(socketEvents.some(e => e.target === 'user' && e.userId === 'sales-1' && e.data.assigneeId === 'sales-2'))
})

test('automatic welcome message does NOT clear slaDueAt, while human reply DOES clear it', async () => {
  const updates = []
  const prisma = {
    conversation: {
      findFirst: async () => ({
        id: 'conv-1',
        orgId: 'org-1',
        channel: 'whatsapp',
        assigneeId: 'sales-1',
        lastInboundAt: new Date(),
        contact: { id: 'c-1', phone: '+971501112233', subscribed: true, identities: [] },
        wabaAccount: { phoneNumberId: 'p1' },
      }),
      update: async ({ data }) => { updates.push(data); return {} },
    },
    message: {
      create: async ({ data }) => ({ id: 'm-1', ...data }),
    },
    subscription: { findUnique: async () => null },
  }
  const gateway = { emitToOrg: () => {}, emitToConversationMembers: () => {}, emitToConversation: () => {} }
  const whatsapp = {
    getProviderAndCredentials: async () => ({
      provider: { sendText: async () => ({ waMessageId: 'wamid-1' }) },
      account: { phoneNumberId: 'p1', accessToken: 'tok' },
    }),
  }
  const service = new MessagesService(prisma, gateway, whatsapp, {}, {})

  // 1. Automated welcome message (senderId = null, automated = true)
  await service.sendText('org-1', 'conv-1', 'Welcome to MYAN Group!', null, { automated: true })
  assert.equal(updates.length, 1)
  assert.equal('slaDueAt' in updates[0], false)
  assert.equal('lastHumanReplyAt' in updates[0], false)

  // 2. Human salesman reply (senderId = 'sales-1')
  await service.sendText('org-1', 'conv-1', 'Hello, I can send you the quote right now.', 'sales-1')
  const humanDispatchUpdate = updates.find(u => 'slaDueAt' in u)
  assert.ok(humanDispatchUpdate, 'expected human reply to clear slaDueAt')
  assert.equal(humanDispatchUpdate.slaDueAt, null)
  assert.ok(humanDispatchUpdate.lastHumanReplyAt instanceof Date)
})
