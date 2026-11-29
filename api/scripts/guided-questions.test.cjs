require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { advanceGuidedFlow, parseAnswer, validateQuestion } = require('../src/modules/chatbot/guided-flow')
const { GuidedSessionsService } = require('../src/modules/chatbot/guided-sessions.service')
const { ChatbotService } = require('../src/modules/chatbot/chatbot.service')
const { MessagesService } = require('../src/modules/messages/messages.service')

const question = (answerType = 'email', extra = {}) => ({ id: 'question', type: 'question', data: { text: 'Your answer?', answerType, variableName: 'answer', maxAttempts: 2, timeoutMinutes: 5, successNodeId: 'success', failureNodeId: 'failure', timeoutNodeId: 'timeout', ...extra } })
const graph = q => [{ id: 'start', type: 'start' }, q, { id: 'success', type: 'text', data: { text: 'Saved {{answers.answer}}', next: '__end' } }, { id: 'failure', type: 'text', data: { text: 'Invalid answer', next: '__end' } }, { id: 'timeout', type: 'text', data: { text: 'Time is up', next: '__end' } }]

test('typed answer validation normalizes valid values and rejects malformed values', () => {
  assert.equal(parseAnswer(question('email'), ' Person@Example.com '), 'person@example.com')
  assert.equal(parseAnswer(question('email'), 'not email'), null)
  assert.equal(parseAnswer(question('email'), 'a..b@example.com'), null)
  assert.equal(parseAnswer(question('phone'), '+92 (300) 123-4567'), '923001234567')
  assert.equal(parseAnswer(question('phone'), 'abc923001234567'), null)
  assert.equal(parseAnswer(question('phone'), '0000000'), null)
  assert.equal(parseAnswer(question('number', { min: 0, max: 10 }), '0'), 0)
  assert.equal(parseAnswer(question('number', { min: 0, max: 10 }), '11'), null)
  assert.equal(parseAnswer(question('number'), '1e9'), null)
  assert.equal(parseAnswer(question('number'), 'Infinity'), null)
  assert.equal(parseAnswer(question('date'), '2028-02-29'), '2028-02-29')
  assert.equal(parseAnswer(question('date'), '2026-02-29'), null)
  assert.equal(parseAnswer(question('text', { maxLength: 3 }), 'four'), null)
  assert.equal(parseAnswer(question('text', { contactField: 'name' }), 'x'.repeat(121)), null)
})

test('question configuration rejects unsafe fields, variables, bounds and deadlines', () => {
  for (const config of [{ variableName: '__proto__' }, { variableName: 'constructor' }, { contactField: 'subscribed' }, { answerType: 'text', contactField: 'email' }, { maxAttempts: 0 }, { timeoutMinutes: 0 }, { timeoutMinutes: 10081 }, { min: 5, max: 1 }, { min: NaN }]) assert.throws(() => validateQuestion(question('email', config)))
  assert.throws(() => validateQuestion({ id: 'menu', type: 'menu', data: { contactField: 'email' } }), /Menus save choices/)
})

test('questions wait without consuming the trigger and collect answers on the next message', () => {
  const nodes = graph(question())
  const started = advanceGuidedFlow(nodes, [], 'start', 'hello')
  assert.equal(started.accepted, null)
  assert.equal(started.waitNodeId, 'question')
  assert.deepEqual(started.responses, ['Your answer?'])
  const reply = advanceGuidedFlow(nodes, [], 'question', 'ALI@EXAMPLE.COM', { resumed: true, expiresAt: started.expiresAt })
  assert.equal(reply.variables.answer, 'ali@example.com')
  assert.deepEqual(reply.responses, ['Saved ali@example.com'])
  assert.equal(reply.waitNodeId, null)
})

test('invalid attempts preserve the original deadline and use the failure branch at the limit', () => {
  const nodes = graph(question())
  const expiresAt = new Date(Date.now() + 60000).toISOString()
  const invalid = advanceGuidedFlow(nodes, [], 'question', 'wrong', { resumed: true, expiresAt })
  assert.equal(invalid.retries, 1)
  assert.equal(invalid.expiresAt, expiresAt)
  assert.equal(invalid.accepted, null)
  const failed = advanceGuidedFlow(nodes, [], 'question', 'wrong', { resumed: true, retries: 1, expiresAt })
  assert.deepEqual(failed.responses, ['Invalid answer'])
  assert.equal(failed.waitNodeId, null)
})

test('late answers take timeout paths without saving, including explicit end destinations', () => {
  const nodes = graph(question())
  const result = advanceGuidedFlow(nodes, [], 'question', 'valid@example.com', { resumed: true, expiresAt: new Date(0).toISOString() })
  assert.equal(result.accepted, null)
  assert.deepEqual(result.responses, ['Time is up'])
  nodes[1].data.timeoutNodeId = '__end'
  const ended = advanceGuidedFlow(nodes, [{ source: 'question', target: 'timeout', sourceHandle: 'timeout' }], 'question', '', { resumed: true, timeout: true })
  assert.deepEqual(ended.responses, [])
})

test('one input cannot answer two questions and numeric zero renders correctly', () => {
  const nodes = [{ id: 'question', type: 'question', data: { text: 'Number?', answerType: 'number', variableName: 'number' } }, { id: 'other', type: 'question', data: { text: 'You said {{answers.number}}. Email?', answerType: 'email', variableName: 'email' } }]
  const result = advanceGuidedFlow(nodes, [], 'question', '0', { resumed: true })
  assert.equal(result.waitNodeId, 'other')
  assert.deepEqual(result.variables, { number: 0 })
  assert.deepEqual(result.responses, ['You said 0. Email?'])
})

test('menus support saved choices, failure defaults and timeouts', () => {
  const menu = { id: 'menu', type: 'menu', data: { text: 'Choose', options: [{ label: 'Sales' }, { label: 'Support' }], variableName: 'department' } }
  const result = advanceGuidedFlow([menu], [], 'menu', '2', { resumed: true })
  assert.equal(result.variables.department, 'Support')
  const failed = advanceGuidedFlow([menu], [], 'menu', 'wrong', { resumed: true, retries: 2 })
  assert.equal(failed.handover, true)
  assert.equal(advanceGuidedFlow([menu], [], 'menu', '', { resumed: true, timeout: true }).waitNodeId, null)
})

test('simulation shares validation and answers without writing contacts or sessions', async () => {
  const service = new ChatbotService({ chatbotFlow: { findFirst: async () => ({ id: 'flow', nodes: graph(question()), edges: [] }) } })
  const start = await service.test('org', 'flow', 'hello')
  const reply = await service.test('org', 'flow', 'a@example.com', start.state)
  assert.equal(reply.variables.answer, 'a@example.com')
  const timedOut = await service.test('org', 'flow', '', start.state, true)
  assert.deepEqual(timedOut.responses, ['Time is up'])
})

function fixture() {
  const flow = { id: 'flow', updatedAt: new Date('2026-01-01'), isPublished: true, triggerType: 'all', triggerValue: null, nodes: graph(question('email', { contactField: 'email' })), edges: [] }
  const data = { conversation: { id: 'conv', orgId: 'org', contactId: 'contact', status: 'OPEN', metadata: {}, contact: { orgId: 'org', subscribed: true } }, session: null, answers: [], turns: [], writes: [] }
  const db = {
    $queryRaw: async (_, id, orgId) => id === 'conv' && orgId === 'org' ? [{ id }] : [],
    conversation: { findFirst: async ({ where }) => where.orgId === 'org' ? structuredClone(data.conversation) : null, update: async ({ data: patch }) => Object.assign(data.conversation, patch) },
    chatbotFlow: { findMany: async () => flow.isPublished ? [flow] : [] },
    chatbotSession: {
      findUnique: async () => data.session ? structuredClone(data.session) : null,
      upsert: async ({ create, update }) => { data.session = data.session ? { ...data.session, ...update } : { id: 'session', ...create }; return structuredClone(data.session) },
      update: async ({ data: patch }) => Object.assign(data.session, patch),
      updateMany: async ({ data: patch }) => { if (!data.session) return { count: 0 }; Object.assign(data.session, patch); return { count: 1 } },
    },
    chatbotAnswer: { create: async ({ data: answer }) => { assert.ok(!data.answers.some(a => a.waitToken === answer.waitToken)); data.answers.push(answer) } },
    chatbotTurn: {
      findUnique: async ({ where }) => data.turns.find(turn => turn.eventKey === where.orgId_eventKey.eventKey) || null,
      create: async ({ data: turn }) => { const created = { id: `turn-${data.turns.length}`, ...turn }; data.turns.push(created); return created },
      updateMany: async ({ data: patch }) => { for (const turn of data.turns) if (turn.status === 'PENDING') Object.assign(turn, patch) },
    },
    contact: { updateMany: async value => { assert.equal(value.where.orgId, 'org'); data.writes.push(value.data); return { count: 1 } } },
  }
  let previous = Promise.resolve()
  db.$transaction = callback => {
    const run = previous.then(async () => {
      const snapshot = structuredClone(data)
      try { return await callback(db) } catch (error) { Object.assign(data, snapshot); throw error }
    })
    previous = run.catch(() => {})
    return run
  }
  return { service: new GuidedSessionsService(db), data, db, flow }
}

test('persisted answers and contact updates are saved once under duplicate concurrent replies', async () => {
  const f = fixture()
  await f.service.evaluate('org', 'hello', 'conv', true, 'start')
  f.data.session.deadlineReady = true
  await Promise.all([f.service.evaluate('org', 'Person@Example.com', 'conv', false, 'reply'), f.service.evaluate('org', 'Person@Example.com', 'conv', false, 'reply')])
  assert.equal(f.data.answers.length, 1)
  assert.deepEqual(f.data.writes, [{ email: 'person@example.com' }])
  assert.equal(f.data.session.status, 'COMPLETED')
  assert.equal(f.data.turns.length, 2)
  assert.equal(f.data.turns[1].sequence, 2)
})

test('timeouts cannot fire before question delivery or save a late reply', async () => {
  const f = fixture()
  await f.service.evaluate('org', 'hello', 'conv', true, 'start')
  f.data.session.expiresAt = new Date(0)
  assert.equal(await f.service.evaluate('org', '', 'conv', false, undefined, true), null)
  f.data.session.deadlineReady = true
  const result = await f.service.evaluate('org', 'late@example.com', 'conv', false, 'late')
  assert.deepEqual(result.responses, ['Time is up'])
  assert.equal(f.data.answers.length, 0)
  assert.equal(f.data.writes.length, 0)
})

test('competing timeout and late-message events take the timeout path once', async () => {
  for (const reverse of [false, true]) {
    const f = fixture()
    await f.service.evaluate('org', 'hello', 'conv', true, 'start')
    f.data.session.deadlineReady = true
    f.data.session.expiresAt = new Date(0)
    const timer = () => f.service.evaluate('org', '', 'conv', false, undefined, true)
    const reply = () => f.service.evaluate('org', 'late@example.com', 'conv', false, 'late')
    await Promise.all(reverse ? [reply(), timer()] : [timer(), reply()])
    assert.equal(f.data.answers.length, 0)
    assert.equal(f.data.turns.length, 2)
    assert.equal(f.data.turns.filter(turn => turn.result.responses.includes('Time is up')).length, 1)
  }
})

test('answer, contact and session changes roll back together when saving fails', async () => {
  const f = fixture()
  await f.service.evaluate('org', 'hello', 'conv', true, 'start')
  const token = f.data.session.waitToken
  f.db.contact.updateMany = async () => { throw new Error('database failure') }
  await assert.rejects(f.service.evaluate('org', 'a@example.com', 'conv', false, 'reply'), /database failure/)
  assert.equal(f.data.answers.length, 0)
  assert.equal(f.data.session.waitToken, token)
  assert.equal(f.data.session.status, 'WAITING')
  assert.equal(f.data.turns.length, 1)
})

test('agent cancellation and flow changes suppress waiting answers', async () => {
  const f = fixture()
  await f.service.evaluate('org', 'hello', 'conv', true, 'start')
  await assert.rejects(f.service.cancel('other-org', 'conv'), /not found/)
  await f.service.cancel('org', 'conv')
  assert.equal(f.data.session.status, 'CANCELLED')
  assert.equal(f.data.turns[0].status, 'CANCELLED')
  assert.equal(await f.service.evaluate('org', 'a@example.com', 'conv', false, 'reply'), null)
  const changed = fixture()
  await changed.service.evaluate('org', 'hello', 'conv', true, 'start')
  changed.flow.updatedAt = new Date('2026-02-01')
  assert.equal(await changed.service.evaluate('org', 'a@example.com', 'conv', false, 'reply'), null)
  assert.equal(changed.data.session.status, 'CANCELLED')
})

test('cross-tenant contacts cannot receive saved guided answers', async () => {
  const f = fixture()
  f.data.conversation.contact.orgId = 'foreign-org'
  await assert.rejects(f.service.evaluate('org', 'hello', 'conv', true, 'start'), /not in this workspace/)
  assert.equal(f.data.writes.length, 0)
})

test('reply outbox resumes after the last successful message and activates the response deadline', async () => {
  const service = Object.create(MessagesService.prototype)
  const flow = { updatedAt: new Date('2026-01-01') }
  const turn = { id: 'turn', sequence: 1, nextResponse: 0, attempts: 0, status: 'PENDING', nextAttemptAt: new Date(0), result: { flowId: 'flow', version: flow.updatedAt.toISOString(), responses: ['first', 'question'], handover: false, waitToken: 'wait', timeoutMinutes: 5 } }
  let failed = false, deadline
  const sent = []
  service.prisma = {
    chatbotTurn: { findMany: async () => [turn], update: async ({ data }) => Object.assign(turn, data) },
    chatbotSession: { updateMany: async value => { deadline = value.data } },
    conversation: { findFirst: async () => ({ orgId: 'org', status: 'OPEN', contact: { orgId: 'org', subscribed: true }, metadata: {} }) },
    chatbotFlow: { findFirst: async () => flow },
  }
  service.sendText = async (_, __, text) => { if (text === 'question' && !failed) { failed = true; throw new Error('network'); } sent.push(text) }
  await service.deliverChatbotReplies('org', 'conv')
  assert.equal(turn.nextResponse, 1)
  assert.equal(deadline, undefined)
  turn.nextAttemptAt = new Date(0)
  await service.deliverChatbotReplies('org', 'conv')
  assert.deepEqual(sent, ['first', 'question'])
  assert.equal(turn.status, 'DELIVERED')
  assert.equal(deadline.deadlineReady, true)
  assert.ok(deadline.expiresAt.getTime() > Date.now() + 299000)
})

test('human takeover cancels the remaining queued replies', async () => {
  const service = Object.create(MessagesService.prototype)
  const flow = { updatedAt: new Date('2026-01-01') }
  const turn = { id: 'turn', nextResponse: 0, attempts: 0, status: 'PENDING', nextAttemptAt: new Date(0), result: { flowId: 'flow', version: flow.updatedAt.toISOString(), responses: ['first', 'second'], handover: false } }
  let paused = false
  const sent = []
  service.prisma = {
    chatbotTurn: { findMany: async () => [turn], update: async ({ data }) => Object.assign(turn, data), updateMany: async ({ data }) => Object.assign(turn, data) },
    conversation: { findFirst: async () => ({ status: 'OPEN', contact: { orgId: 'org', subscribed: true }, metadata: paused ? { botPausedAt: 'now' } : {} }) },
    chatbotFlow: { findFirst: async () => flow },
  }
  service.sendText = async (_, __, text) => { sent.push(text); paused = true }
  await service.deliverChatbotReplies('org', 'conv')
  assert.deepEqual(sent, ['first'])
  assert.equal(turn.status, 'CANCELLED')
})

test('handover reaches the team even when its customer message fails and does not repeat on retry', async () => {
  const service = Object.create(MessagesService.prototype)
  const flow = { updatedAt: new Date('2026-01-01') }
  const turn = { id: 'turn', nextResponse: 0, attempts: 0, status: 'PENDING', nextAttemptAt: new Date(0), result: { flowId: 'flow', version: flow.updatedAt.toISOString(), responses: ['Connecting you'], handover: true } }
  let escalated = 0
  service.prisma = {
    chatbotTurn: { findMany: async () => [turn], update: async ({ data }) => Object.assign(turn, data) },
    conversation: { findFirst: async () => ({ status: 'OPEN', contact: { orgId: 'org', subscribed: true }, metadata: { botHandoverAt: 'now' } }) },
    chatbotFlow: { findFirst: async () => flow },
  }
  service.handoverChatbot = async () => { escalated++ }
  service.sendText = async () => { throw new Error('Reply window closed') }
  await service.deliverChatbotReplies('org', 'conv')
  turn.nextAttemptAt = new Date(0)
  await service.deliverChatbotReplies('org', 'conv')
  assert.equal(escalated, 1)
  assert.equal(turn.result.handoverDone, true)
})
