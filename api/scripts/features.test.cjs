require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { BillingService } = require('../src/modules/billing/billing.service')
const { SubscriptionGuard } = require('../src/common/guards/subscription.guard')
const { OutboundWebhookService } = require('../src/modules/webhooks/outbound-webhook.service')
const { AnalyticsService } = require('../src/modules/analytics/analytics.service')
const { ChatbotService } = require('../src/modules/chatbot/chatbot.service')
const { SequencesService } = require('../src/modules/sequences/sequences.service')
const { AiService } = require('../src/modules/ai/ai.service')
const { startOfLocalDay } = require('../src/common/utils/business-hours.util')
const { MessagesService } = require('../src/modules/messages/messages.service')

function workflow(active = true) {
  const version = new Date('2026-01-01')
  const auto = { id: 'auto', name: 'Rule', orgId: 'org', updatedAt: version, isActive: active, triggers: [{ type: 'NEW_CONVERSATION', config: {} }], actions: [{ type: 'ADD_TAG', config: { tag: 'one' }, delayMinutes: 0 }, { type: 'ADD_TAG', config: { tag: 'two' }, delayMinutes: 2 }] }
  let run
  const jobs = []
  const db = {
    $queryRaw: async () => [],
    automation: { findMany: async () => [auto], findFirst: async () => auto.isActive ? auto : null },
    automationRun: {
      findFirst: async () => null,
      create: async ({ data }) => (run = { id: 'run', nextAction: 0, status: 'PENDING', ...data }),
      findUnique: async () => ({ ...run }),
      updateMany: async ({ where, data }) => {
        if ((where.nextAction !== undefined && run.nextAction !== where.nextAction) || (where.status?.in && !where.status.in.includes(run.status))) return { count: 0 }
        Object.assign(run, data); return { count: 1 }
      },
    },
  }
  db.$transaction = callback => callback(db)
  const service = new AutomationEngineService(db, {}, { add: async (...args) => jobs.push(args) })
  return { service, auto, jobs, run: () => run }
}

test('workflow queues only the first action and advances after completion with its own delay', async () => {
  const f = workflow()
  await f.service.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org' })
  assert.equal(f.jobs.length, 1)
  const actions = []
  f.service.runAction = async data => actions.push(data.config.tag)
  await f.service.processRun('run', 0)
  assert.deepEqual(actions, ['one'])
  assert.equal(f.jobs.length, 2)
  assert.equal(f.jobs[1][1].actionIndex, 1)
  assert.ok(f.jobs[1][2].delay >= 119000)
  // A retry of an already completed job must not execute the next action early.
  await f.service.processRun('run', 0)
  assert.deepEqual(actions, ['one'])
})

test('paused and edited rules cancel pending workflow actions', async () => {
  for (const change of ['paused', 'edited']) {
    const f = workflow()
    await f.service.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org' })
    if (change === 'paused') f.auto.isActive = false
    else f.auto.updatedAt = new Date('2026-01-02')
    f.service.runAction = () => assert.fail('cancelled rules must not run')
    await f.service.processRun('run', 0)
    assert.equal(f.run().status, 'CANCELLED')
  }
})

test('failed workflow step retains its position and does not enqueue successors', async () => {
  const f = workflow()
  await f.service.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org' })
  f.service.runAction = async () => { throw new Error('provider unavailable') }
  await assert.rejects(f.service.processRun('run', 0), /unavailable/)
  assert.equal(f.run().nextAction, 0)
  assert.equal(f.run().status, 'FAILED')
  assert.equal(f.jobs.length, 1)
})

test('automation sequence enrollment honours first delay and clears previous results', async () => {
  let saved
  const service = new AutomationEngineService({
    sequence: { findFirst: async () => ({ id: 'sequence', steps: [{ delayHours: 4 }] }) },
    contact: { findFirst: async () => ({ id: 'contact', phone: '15550000001' }) },
    sequenceEnrollment: { upsert: async data => { saved = data } },
  }, {}, {})
  const before = Date.now()
  await service.runAction({ type: 'ENROLL_SEQUENCE', config: { sequenceId: 'sequence' }, event: { orgId: 'org', contactId: 'contact', type: 'TAG_ADDED' } })
  assert.ok(saved.create.nextRunAt.getTime() >= before + 4 * 3600000)
  assert.equal(saved.update.lastSentAt, null)
})

test('billing redirects accept only the exact configured origin', () => {
  const service = new BillingService({}, { get: key => key === 'FRONTEND_URL' ? 'https://app.example.com' : undefined })
  for (const url of ['https://app.example.com.attacker.test', 'https://app.example.com@attacker.test', 'javascript:alert(1)', 'https://user:pass@app.example.com/']) {
    assert.equal(service.safeRedirect(url, '/billing'), 'https://app.example.com/billing')
  }
  assert.equal(service.safeRedirect('https://app.example.com/billing?success=1', '/billing'), 'https://app.example.com/billing?success=1')
})

test('subscription access expires at the grace deadline and missing trial deadlines fail closed', () => {
  const guard = new SubscriptionGuard({})
  assert.equal(guard.isActive({ status: 'PAST_DUE', graceEndsAt: new Date(Date.now() - 1) }), false)
  assert.equal(guard.isActive({ status: 'PAST_DUE', graceEndsAt: null }), false)
  assert.equal(guard.isActive({ status: 'PAST_DUE', graceEndsAt: new Date(Date.now() + 60000) }), true)
  assert.equal(guard.isActive({ status: 'INCOMPLETE' }), false)
  assert.equal(guard.isActive({ status: 'TRIALING', trialEndsAt: null }), false)
})

test('billing webhook deduplicates events and uses authoritative current subscription state', async () => {
  let synced = 0
  const seen = new Set()
  const tx = { $queryRaw: async () => [], billingEvent: {
    findUnique: async ({ where }) => seen.has(where.id) ? { id: where.id } : null,
    create: async ({ data }) => seen.add(data.id),
  } }
  const service = new BillingService({ $transaction: callback => callback(tx) }, { get: () => 'configured' })
  service.stripe = {
    webhooks: { constructEvent: () => ({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active' } } }) },
    subscriptions: { retrieve: async () => ({ id: 'sub_1', status: 'unpaid' }) },
  }
  service.syncSubscription = async sub => { assert.equal(sub.status, 'unpaid'); synced++ }
  await service.handleWebhook(Buffer.from('payload'), 'signature')
  await service.handleWebhook(Buffer.from('payload'), 'signature')
  assert.equal(synced, 1)
})

test('webhooks persist before delivery, encrypt signing secrets, and hide private URLs', async () => {
  let stored
  const service = new OutboundWebhookService({
    webhookDelivery: { create: async ({ data }) => { stored = data }, findMany: async () => [{ ...stored, id: 'delivery' }], count: async () => 1 },
  })
  await service.post('org', 'https://example.com/hook?token=secret', '{}', 'test', 'signing-secret')
  assert.notEqual(stored.secretEnc, 'signing-secret')
  const result = await service.list('org', {})
  assert.equal(result.data[0].destination, 'example.com')
  assert.equal(result.data[0].url, undefined)
})

test('webhook transport failures schedule a durable backoff', async () => {
  let data
  const service = new OutboundWebhookService({ webhookDelivery: { update: async value => { data = value.data } } })
  // Malformed ciphertext fails before performing any network request.
  await service.deliver({ id: 'delivery', url: 'https://example.com', event: 'test', body: '{}', secretEnc: 'invalid', attempts: 0 })
  assert.equal(data.status, 'PENDING')
  assert.equal(data.attempts, 1)
  assert.ok(data.nextAttemptAt > new Date())
  await service.deliver({ id: 'delivery', url: 'https://example.com', event: 'test', body: '{}', secretEnc: 'invalid', attempts: 5 })
  assert.equal(data.status, 'FAILED')
})

test('custom reports reject invalid, reversed and excessive date ranges before querying', async () => {
  const service = new AnalyticsService({ $queryRaw: () => assert.fail('must not query invalid range') })
  for (const [from, to] of [['2026-02-30', '2026-03-01'], ['2026-04-01', '2026-03-01'], ['2020-01-01', '2026-01-01']]) {
    await assert.rejects(service.report('org', from, to))
  }
})

test('custom reports include empty days and convert database bigint counts', async () => {
  const service = new AnalyticsService({ $queryRaw: async () => [{ day: new Date('2026-01-01'), sent: 2n, received: 3n, resolved: 1n }] })
  const result = await service.report('org', '2026-01-01', '2026-01-02')
  assert.deepEqual(result.data, [{ date: '2026-01-01', sent: 2, received: 3, resolved: 1 }, { date: '2026-01-02', sent: 0, received: 0, resolved: 0 }])
})

test('publishing rejects dangling chatbot connections', async () => {
  const service = new ChatbotService({ chatbotFlow: { findFirst: async () => ({ id: 'flow', nodes: [{ id: 'start', type: 'start', next: 'missing' }], edges: [], triggerType: 'all' }), update: () => assert.fail('must not publish invalid graph') } })
  await assert.rejects(service.publish('org', 'flow'), /missing step/)
})

test('chatbot graph validation preserves the editor end-of-flow sentinel', () => {
  const service = new ChatbotService({})
  service.validateConnections([{ id: 'start', type: 'start' }, { id: 'text', type: 'text', data: { text: 'Bye', next: '__end' } }], [])
})

test('closed-window sequence steps are recorded as skipped without inventing send timestamps', async () => {
  let saved
  const service = new SequencesService({ sequenceEnrollment: {
    findUnique: async () => ({ status: 'ACTIVE', currentStep: 0 }),
    updateMany: async value => { saved = value.data },
  } }, {})
  service.messagesService = { findOrCreateConversation: async () => ({ conv: { id: 'conv', lastInboundAt: null } }) }
  await service.runStep({ id: 'enrollment', orgId: 'org', currentStep: 0, contact: { phone: '15550000001', subscribed: true }, sequence: { isActive: true, steps: [{ bodyText: 'Hi' }] } })
  assert.equal(saved.lastOutcome, 'SKIPPED_WINDOW_CLOSED')
  assert.equal(saved.lastSentAt, undefined)
})

test('local-day boundaries remain correct across daylight saving and fractional offsets', () => {
  assert.equal(startOfLocalDay('2026-03-09', 'America/New_York').toISOString(), '2026-03-09T04:00:00.000Z')
  assert.equal(startOfLocalDay('2026-11-02', 'America/New_York').toISOString(), '2026-11-02T05:00:00.000Z')
  assert.equal(startOfLocalDay('2026-11-02', 'Asia/Kathmandu').toISOString(), '2026-11-01T18:15:00.000Z')
})

test('AI quota rejects requests before calling the provider', async () => {
  const service = new AiService({ get: () => undefined }, { aiUsage: {
    upsert: async () => {}, updateMany: async () => ({ count: 0 }),
  } })
  await assert.rejects(service.complete('org', { chat: { completions: { create: () => assert.fail('quota must prevent provider spend') } } }, []), /Daily AI request limit/)
})

test('AI usage records provider token counts against the requesting workspace', async () => {
  let saved
  const service = new AiService({ get: () => undefined }, { aiUsage: {
    upsert: async () => {}, updateMany: async () => ({ count: 1 }), update: async data => { saved = data },
  } })
  const text = await service.complete('org-one', { chat: { completions: { create: async () => ({ choices: [{ message: { content: ' Reply ' } }], usage: { prompt_tokens: 123, completion_tokens: 12 } }) } } }, [])
  assert.equal(text, 'Reply')
  assert.equal(saved.where.orgId_day.orgId, 'org-one')
  assert.equal(saved.data.inputTokens.increment, 123)
  assert.equal(saved.data.outputTokens.increment, 12)
})

test('webhook delivery signs each attempt, keeps a stable ID and distinguishes permanent failures', async () => {
  const transport = require('../src/common/utils/safe-url.util')
  const { encrypt } = require('../src/common/utils/crypto.util')
  const original = transport.safeFetch
  let request, saved
  const service = new OutboundWebhookService({ webhookDelivery: { update: async value => { saved = value.data } } })
  try {
    for (const status of [429, 400, 200]) {
      transport.safeFetch = async (_, options) => { request = options; return { status, ok: status === 200, body: { cancel: async () => {} } } }
      await service.deliver({ id: 'stable-id', url: 'https://example.com', event: 'test', body: '{}', secretEnc: encrypt('test-secret'), attempts: 0 })
      assert.equal(request.headers['X-ChatFlow-Delivery'], 'stable-id')
      assert.match(request.headers['X-ChatFlow-Signature'], /^[a-f0-9]{64}$/)
      assert.equal(saved.status, status === 429 ? 'PENDING' : status === 400 ? 'FAILED' : 'DELIVERED')
    }
  } finally { transport.safeFetch = original }
})

test('background message dispatch cannot bypass expired subscription access', async () => {
  const previous = process.env.STRIPE_SECRET_KEY
  process.env.STRIPE_SECRET_KEY = 'billing-enabled-for-test'
  try {
    const service = Object.create(MessagesService.prototype)
    service.prisma = { subscription: { findUnique: async () => ({ status: 'PAST_DUE', graceEndsAt: new Date(0) }) } }
    await assert.rejects(service.dispatch('org', { channel: 'whatsapp' }, {}, () => assert.fail('must not send after grace expires')), /active subscription/)
  } finally {
    if (previous === undefined) delete process.env.STRIPE_SECRET_KEY
    else process.env.STRIPE_SECRET_KEY = previous
  }
})
