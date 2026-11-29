require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { OrchestrationService, AutomationSuppressed, parsePriority } = require('../src/modules/orchestration/orchestration.service')
const { GuidedSessionsService } = require('../src/modules/chatbot/guided-sessions.service')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { MessagesService } = require('../src/modules/messages/messages.service')
const { SequencesService } = require('../src/modules/sequences/sequences.service')

// Transaction serialization and rollback are modeled here; real locks are tested in PostgreSQL CI.
function fixture() {
  const version = new Date('2026-11-01')
  const state = {
    conversation: [{ id: 'conv', orgId: 'org', contactId: 'contact', channel: 'whatsapp', status: 'OPEN', metadata: {}, automationMode: 'AUTO', automationGeneration: 0, automationOwnerKind: null, automationOwnerId: null }],
    contact: [{ id: 'contact', orgId: 'org', subscribed: true, phone: '923000000001' }],
    membership: [{ userId: 'agent', orgId: 'org', status: 'ACTIVE' }],
    chatbotFlow: [{ id: 'flow', orgId: 'org', name: 'Capture email', priority: 100, updatedAt: version, createdAt: version, isPublished: true, triggerType: 'all',
      nodes: [{ id: 'start', type: 'start' }, { id: 'email', type: 'question', data: { text: 'Email?', variableName: 'email', answerType: 'email' } }], edges: [] }],
    chatbotSession: [], chatbotTurn: [], chatbotAnswer: [],
    automation: [{ id: 'rule', orgId: 'org', name: 'Reply', priority: 50, isActive: true, updatedAt: version, createdAt: version, conditions: { mode: 'all', rules: [] }, cooldownMinutes: 0,
      triggers: [{ type: 'NEW_CONVERSATION', config: {} }], actions: [{ type: 'SEND_TEXT', config: { text: 'Rule reply' }, delayMinutes: 0 }] }],
    automationRun: [{ id: 'run', orgId: 'org', automationId: 'rule', name: 'Reply', version, conversationId: 'conv', status: 'PENDING', nextAction: 0, createdAt: version,
      event: { type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv', contactId: 'contact' }, actions: [{ type: 'SEND_TEXT', config: { text: 'Rule reply' }, delayMinutes: 0 }] }],
    automationWait: [{ id: 'wait', orgId: 'org', runId: 'run', status: 'WAITING' }],
    sequenceEnrollment: [{ id: 'enrollment', orgId: 'org', contactId: 'contact', status: 'ACTIVE', currentStep: 0, sequence: { isActive: true } }],
    message: [],
  }
  const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true
    if (key === 'run') return state.automationRun.some(run => run.id === row.runId && matches(run, value))
    if (key === 'orgId_eventKey') return matches(row, value)
    if (value && typeof value === 'object' && !(value instanceof Date)) return Object.entries(value).every(([op, expected]) => {
      if (op === 'in') return expected.includes(row[key])
      if (op === 'not') return row[key] !== expected
      if (op === 'gt') return row[key] > expected
      if (op === 'lte') return row[key] <= expected
      throw new Error(`Unsupported fixture filter ${op}`)
    })
    return row[key] === value
  })
  let serial = 0
  const writes = [], events = [], jobs = []
  const db = { $queryRaw: async () => [{ id: 'conv' }] }
  const patch = (row, data) => Object.entries(data).forEach(([key, value]) => {
    row[key] = value && typeof value === 'object' && 'increment' in value ? (row[key] || 0) + value.increment : structuredClone(value)
  })
  for (const model of Object.keys(state)) {
    const findMany = async ({ where, orderBy, take } = {}) => {
      const rows = state[model].filter(row => matches(row, where))
      if (orderBy) rows.sort((a, b) => {
        for (const sort of Array.isArray(orderBy) ? orderBy : [orderBy]) {
          const [key, direction] = Object.entries(sort)[0]
          if (a[key] < b[key]) return direction === 'desc' ? 1 : -1
          if (a[key] > b[key]) return direction === 'desc' ? -1 : 1
        }
        return 0
      })
      return rows.slice(0, take || rows.length).map(row => structuredClone(model === 'conversation' ? { ...row, contact: state.contact.find(c => c.id === row.contactId) } : row))
    }
    db[model] = {
      findMany, findFirst: async args => (await findMany(args))[0] || null, findUnique: async args => (await findMany(args))[0] || null,
      create: async ({ data }) => { const row = { id: `${model}-${++serial}`, createdAt: new Date(), nextResponse: 0, attempts: 0, nextAttemptAt: new Date(0), status: model === 'automationRun' ? 'PENDING' : 'WAITING', nextAction: 0, ...structuredClone(data) }; state[model].push(row); writes.push(model); return structuredClone(row) },
      update: async ({ where, data }) => { const row = state[model].find(row => matches(row, where)); assert.ok(row, `${model} row must exist`); patch(row, data); writes.push(model); return structuredClone(row) },
      updateMany: async ({ where, data }) => { const rows = state[model].filter(row => matches(row, where)); rows.forEach(row => patch(row, data)); if (rows.length) writes.push(model); return { count: rows.length } },
      upsert: async ({ where, create, update }) => state[model].some(row => matches(row, where)) ? db[model].update({ where, data: update }) : db[model].create({ data: create }),
    }
  }
  let previous = Promise.resolve()
  db.$transaction = callback => {
    const result = previous.then(async () => {
      const snapshot = structuredClone(state)
      try { return await callback(db) } catch (error) { Object.assign(state, snapshot); throw error }
    })
    previous = result.catch(() => {})
    return result
  }
  const gateway = { emitToOrg: (...args) => events.push(args), emitToConversation: (...args) => events.push(args) }
  const orchestration = new OrchestrationService(db, gateway)
  const guided = new GuidedSessionsService(db, orchestration)
  const engine = new AutomationEngineService(db, {}, { add: async (...args) => jobs.push(args) }, undefined, undefined, undefined, orchestration)
  const messages = new MessagesService(db, gateway, {}, {}, {}, undefined, undefined, undefined, undefined, undefined, undefined, undefined, orchestration)
  return { db, state, writes, events, jobs, orchestration, guided, engine, messages, conv: () => state.conversation[0], run: () => state.automationRun[0] }
}

test('priority rejects coercion and bounds values while preserving zero', () => {
  assert.equal(parsePriority(0, 100), 0)
  assert.equal(parsePriority(undefined, 100), 100)
  for (const value of ['100', -1, 1001, 0.5, null, Infinity]) assert.throws(() => parsePriority(value, 100))
})

test('concurrent equal-priority contenders preserve one owner; lower priority cannot replace it', async () => {
  const f = fixture()
  f.state.automationRun.push({ ...f.run(), id: 'other' })
  const [first, second] = await Promise.all([f.orchestration.acquire('org', 'conv', 'RULE', 'run', 50), f.orchestration.acquire('org', 'conv', 'RULE', 'other', 50)])
  assert.ok(first)
  assert.equal(second, null)
  assert.equal(await f.orchestration.acquire('org', 'conv', 'RULE', 'other', 49), null)
  await f.orchestration.authorize('org', 'conv', first)
  assert.equal(f.conv().automationOwnerId, 'run')
})

test('a guided flow preempts a lower-priority rule and cancels its durable waits', async () => {
  const f = fixture()
  const rule = await f.orchestration.acquire('org', 'conv', 'RULE', 'run', 50)
  await f.guided.evaluate('org', 'hello', 'conv', true, 'inbound')
  assert.equal(f.conv().automationOwnerKind, 'GUIDED')
  assert.equal(f.run().status, 'CANCELLED')
  assert.equal(f.state.automationWait[0].status, 'CANCELLED')
  assert.equal(f.state.chatbotSession[0].generation, f.conv().automationGeneration)
  await assert.rejects(f.orchestration.authorize('org', 'conv', rule), AutomationSuppressed)
})

test('a higher-priority rule preempts guided output before it can send', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'inbound')
  const previous = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration }
  f.state.automation[0].priority = 150
  const owner = await f.orchestration.acquire('org', 'conv', 'RULE', 'run', 150)
  assert.ok(owner)
  assert.equal(f.state.chatbotSession[0].status, 'CANCELLED')
  assert.equal(f.state.chatbotTurn[0].status, 'CANCELLED')
  await assert.rejects(f.orchestration.authorize('org', 'conv', previous), AutomationSuppressed)
})

test('agent takeover atomically cancels pending work, assigns the agent and retains answers', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'inbound')
  f.state.chatbotSession[0].variables = { email: 'customer@example.com', amount: 0 }
  const old = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration }
  await f.orchestration.control('org', 'conv', 'HUMAN', 'agent', true)
  assert.equal(f.conv().assigneeId, 'agent')
  assert.equal(f.conv().automationMode, 'HUMAN')
  assert.equal(f.conv().automationUpdatedBy, 'agent')
  assert.equal(f.run().status, 'CANCELLED')
  assert.equal(f.state.chatbotTurn[0].status, 'CANCELLED')
  assert.equal(f.state.sequenceEnrollment[0].status, 'STOPPED')
  await assert.rejects(f.orchestration.authorize('org', 'conv', old), AutomationSuppressed)
  const view = await f.orchestration.inspect('org', 'conv')
  assert.deepEqual(view.session.variables, { email: 'customer@example.com', amount: 0 })
  assert.equal(view.session.flowName, 'Capture email')
})

test('resuming enables new triggers and never revives an old job or generation', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'inbound')
  const old = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration }
  await f.orchestration.control('org', 'conv', 'STOPPED', 'agent')
  assert.equal(await f.guided.evaluate('org', 'reply', 'conv', true, 'blocked'), null)
  await f.orchestration.control('org', 'conv', 'AUTO', 'agent')
  assert.equal(f.state.chatbotSession[0].status, 'CANCELLED')
  await f.guided.evaluate('org', 'new request', 'conv', true, 'new')
  assert.equal(f.state.chatbotSession[0].status, 'WAITING')
  await assert.rejects(f.orchestration.authorize('org', 'conv', old), AutomationSuppressed)
  await f.engine.processRun('run', 0)
  assert.equal(f.run().status, 'CANCELLED')
})

test('cross-workspace controls and nonmember takeover fail without mutation', async () => {
  const f = fixture()
  const original = structuredClone(f.conv())
  await assert.rejects(f.orchestration.control('other', 'conv', 'HUMAN', 'agent', true), /not found/)
  await assert.rejects(f.orchestration.inspect('other', 'conv'), /not found/)
  await assert.rejects(f.orchestration.control('org', 'conv', 'HUMAN', 'outsider', true), /active workspace member/)
  assert.deepEqual(f.conv(), original)
})

test('closed and opted-out conversations cannot be resumed or claimed', async () => {
  for (const closed of [true, false]) {
    const f = fixture()
    if (closed) f.conv().status = 'RESOLVED'
    else f.state.contact[0].subscribed = false
    await assert.rejects(f.orchestration.control('org', 'conv', 'AUTO', 'agent'), /before resuming/)
    assert.equal(await f.orchestration.acquire('org', 'conv', 'RULE', 'run', 1000), null)
  }
})

test('control rolls back the mode and all cancellations when a write fails', async () => {
  const f = fixture()
  f.db.automationWait.updateMany = async () => { throw new Error('database lost') }
  await assert.rejects(f.orchestration.control('org', 'conv', 'STOPPED'), /database lost/)
  assert.equal(f.conv().automationMode, 'AUTO')
  assert.equal(f.run().status, 'PENDING')
  assert.equal(f.state.sequenceEnrollment[0].status, 'ACTIVE')
})

test('stale releases cannot clear a newer owner and expired sequence leases do not block flows', async () => {
  const f = fixture()
  const sequence = await f.orchestration.acquire('org', 'conv', 'SEQUENCE', 'enrollment', 10)
  f.conv().automationOwnerExpiresAt = new Date(0)
  const rule = await f.orchestration.acquire('org', 'conv', 'RULE', 'run', 0)
  assert.ok(rule)
  await f.orchestration.release('org', 'conv', sequence)
  assert.equal(f.conv().automationOwnerId, 'run')
})

test('publishing edits and paused rules invalidate previously issued send authorization', async () => {
  const f = fixture()
  const rule = await f.orchestration.acquire('org', 'conv', 'RULE', 'run', 50)
  f.state.automation[0].isActive = false
  await assert.rejects(f.orchestration.authorize('org', 'conv', rule), AutomationSuppressed)
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  const guided = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration }
  f.state.chatbotFlow[0].updatedAt = new Date('2026-11-02')
  await assert.rejects(f.orchestration.authorize('org', 'conv', guided), AutomationSuppressed)
})

test('automatic handover permits its final response but manual takeover revokes it', async () => {
  const f = fixture()
  f.state.chatbotFlow[0].nodes = [{ id: 'start', type: 'start' }, { id: 'handover', type: 'handover', data: { text: 'Connecting you' } }]
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  const owner = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration, handover: true }
  assert.equal(f.conv().automationMode, 'HUMAN')
  await f.orchestration.authorize('org', 'conv', owner)
  await assert.rejects(f.orchestration.authorize('org', 'conv'), AutomationSuppressed)
  await f.orchestration.control('org', 'conv', 'HUMAN', 'agent', true)
  await assert.rejects(f.orchestration.authorize('org', 'conv', owner), AutomationSuppressed)
})

test('new guided triggers choose configured priority before trigger specificity', async () => {
  const f = fixture()
  f.state.chatbotFlow.push({ ...f.state.chatbotFlow[0], id: 'exact', priority: 99, triggerType: 'exact', triggerValue: 'hello' })
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  assert.equal(f.state.chatbotSession[0].flowId, 'flow')
})

test('a second new trigger cannot replace an undelivered terminal guided turn', async () => {
  const f = fixture()
  f.state.chatbotFlow[0].nodes = [{ id: 'start', type: 'start' }, { id: 'text', type: 'text', data: { text: 'Hello' } }]
  await f.guided.evaluate('org', 'hello', 'conv', true, 'one')
  assert.equal(f.state.chatbotSession[0].status, 'COMPLETED')
  assert.equal(await f.guided.evaluate('org', 'hello', 'conv', true, 'two'), null)
  assert.equal(f.state.chatbotTurn.length, 1)
})

test('human dispatch takes over before contacting the provider even when delivery fails', async () => {
  const f = fixture()
  const previous = process.env.STRIPE_SECRET_KEY
  delete process.env.STRIPE_SECRET_KEY
  try {
    await assert.rejects(f.messages.dispatch('org', { ...f.conv(), contact: f.state.contact[0] }, { type: 'TEMPLATE', body: 'Hello', senderId: 'agent' }, async () => {
      assert.equal(f.conv().automationMode, 'HUMAN')
      assert.equal(f.run().status, 'CANCELLED')
      throw new Error('provider offline')
    }), /provider offline/)
    assert.equal(f.conv().automationMode, 'HUMAN')
  } finally { if (previous !== undefined) process.env.STRIPE_SECRET_KEY = previous }
})

test('the provider is never contacted for a suppressed automated send', async () => {
  const f = fixture()
  const previous = process.env.STRIPE_SECRET_KEY
  delete process.env.STRIPE_SECRET_KEY
  try {
    await f.orchestration.control('org', 'conv', 'STOPPED')
    await assert.rejects(f.messages.dispatch('org', f.conv(), { type: 'TEXT', senderId: null }, () => assert.fail('provider must not be called')), AutomationSuppressed)
    assert.equal(f.state.message.length, 0)
  } finally { if (previous !== undefined) process.env.STRIPE_SECRET_KEY = previous }
})

test('sequence steps defer behind a guided owner without advancing or being marked failed', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  const sequence = new SequencesService(f.db, {}, f.orchestration)
  sequence.messagesService = { findOrCreateConversation: async () => ({ conv: f.conv() }), sendTemplate: () => assert.fail('guided flow has priority') }
  await sequence.runStep({ ...f.state.sequenceEnrollment[0], contact: f.state.contact[0], sequence: { isActive: true, steps: [{ templateId: 'template', delayHours: 0 }] } })
  assert.equal(f.state.sequenceEnrollment[0].lastOutcome, 'DEFERRED_PRIORITY')
  assert.equal(f.state.sequenceEnrollment[0].currentStep, 0)
  assert.equal(f.conv().automationOwnerKind, 'GUIDED')
})

test('away replies cannot compete with flows and are recorded once per workspace day', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  assert.equal(await f.orchestration.prepareAwayReply('org', 'conv', '2026-11-03'), false)
  await f.orchestration.control('org', 'conv', 'AUTO')
  assert.equal(await f.orchestration.prepareAwayReply('org', 'conv', '2026-11-03'), true)
  assert.equal(await f.orchestration.prepareAwayReply('org', 'conv', '2026-11-03'), false)
  await f.orchestration.control('org', 'conv', 'HUMAN')
  assert.equal(await f.orchestration.prepareAwayReply('org', 'conv', '2026-11-04'), false)
})

test('rule execution carries its owner to sending and releases it after completion', async () => {
  const f = fixture()
  f.engine.messagesService = { sendText: async (_org, _id, _text, _sender, options) => {
    assert.equal(options.automation.kind, 'RULE')
    await f.orchestration.authorize('org', 'conv', options.automation)
  } }
  await f.engine.processRun('run', 0)
  assert.equal(f.run().status, 'COMPLETED')
  assert.equal(f.conv().automationOwnerId, null)
})

test('guided delivery stops after takeover between two responses', async () => {
  const f = fixture()
  f.state.chatbotFlow[0].nodes = [{ id: 'start', type: 'start' }, { id: 'one', type: 'text', data: { text: 'First' } }, { id: 'two', type: 'text', data: { text: 'Second' } }]
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  const sent = []
  f.messages.sendText = async (_org, _conv, text, _sender, options) => {
    await f.orchestration.authorize('org', 'conv', options.automation)
    sent.push(text)
    await f.orchestration.control('org', 'conv', 'HUMAN', 'agent', true)
  }
  await f.messages.deliverChatbotReplies('org', 'conv')
  assert.deepEqual(sent, ['First'])
  assert.equal(f.state.chatbotTurn[0].status, 'CANCELLED')
})

test('completed guided output releases ownership only after all replies are recorded', async () => {
  const f = fixture()
  f.state.chatbotFlow[0].nodes = [{ id: 'start', type: 'start' }, { id: 'text', type: 'text', data: { text: 'Hello' } }]
  await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
  f.messages.sendText = async (_org, _conv, _text, _sender, options) => f.orchestration.authorize('org', 'conv', options.automation)
  await f.messages.deliverChatbotReplies('org', 'conv')
  assert.equal(f.state.chatbotTurn[0].status, 'DELIVERED')
  assert.equal(f.conv().automationOwnerId, null)
})

test('all trigger reasons select their priority owner before any batch job is enqueued', async () => {
  const f = fixture()
  f.state.automation[0].priority = 150
  f.state.automation.push({ ...f.state.automation[0], id: 'keyword', priority: 50, triggers: [{ type: 'KEYWORD', config: { keywords: 'hello' } }] })
  await f.engine.evaluateBatch([
    { type: 'MESSAGE_INBOUND', orgId: 'org', conversationId: 'conv', message: 'hello', eventId: 'message' },
    { type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv', message: 'hello', eventId: 'message' },
  ])
  const lower = f.state.automationRun.find(run => run.automationId === 'keyword')
  assert.equal(lower.status, 'CANCELLED')
  assert.notEqual(f.conv().automationOwnerId, lower.id)
  f.engine.runAction = () => assert.fail('cancelled lower-priority job must not run')
  await f.engine.processRun(lower.id, 0)
})

test('source inbound transactions take the coordination lock before the message foreign-key lock', async () => {
  const order = []
  const tx = { $queryRaw: async () => { order.push('lock') }, message: { create: async () => { order.push('message'); return { id: 'inbound' } } } }
  const messages = new MessagesService({ $transaction: fn => fn(tx) }, {}, {}, {}, {}, undefined, undefined, undefined, undefined,
    { persistWaitSignal: async () => { order.push('signal') } }, undefined, undefined, {})
  messages.findExistingMessage = async () => null
  messages.findOrCreateConversation = async () => ({ conv: { id: 'conv' }, contact: { id: 'contact' }, isNew: false })
  messages.afterInbound = async () => {}
  await messages.handleInbound('org', { from: '923000000001', id: 'provider', type: 'text', text: { body: 'hello' } })
  assert.deepEqual(order, ['lock', 'message', 'signal'])
})

test('an old invalid-flow worker cannot cancel a newer flow queued after resume', async () => {
  const f = fixture()
  await f.guided.evaluate('org', 'hello', 'conv', true, 'old')
  const original = f.db.chatbotTurn.findMany
  let once = false
  f.db.chatbotTurn.findMany = async args => {
    const snapshot = await original(args)
    if (!once) {
      once = true
      await f.orchestration.control('org', 'conv', 'AUTO')
      const old = f.state.chatbotFlow[0]
      old.isPublished = false
      f.state.chatbotFlow.push({ ...old, id: 'replacement', isPublished: true })
      await f.guided.evaluate('org', 'hello', 'conv', true, 'new')
    }
    return snapshot
  }
  await f.messages.deliverChatbotReplies('org', 'conv')
  const newer = f.state.chatbotTurn.find(turn => turn.eventKey === 'message:new')
  assert.equal(newer.status, 'PENDING')
  assert.equal(f.state.chatbotSession[0].status, 'WAITING')
})
