require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { AutomationWaitsService } = require('../src/modules/automation/automation-waits.service')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { AutomationService } = require('../src/modules/automation/automation.service')
const { EventsService } = require('../src/modules/events/events.service')
const { MessagesService } = require('../src/modules/messages/messages.service')
const { parseWaitConfig, waitDestination } = require('../src/modules/automation/wait-config')

// Serialized, rollback-capable unit fixture; actual PostgreSQL locks have separate CI tests.
function fixture(kind = 'REPLY', config = {}, event = {}) {
  let now = new Date('2026-11-03T04:00:00Z')
  const version = new Date('2026-11-01')
  const state = {
    automation: [{ id: 'auto', orgId: 'org', isActive: true, updatedAt: version, conditions: { mode: 'all', rules: [] }, recheckConditions: false }],
    automationRun: [{ id: 'run', orgId: 'org', automationId: 'auto', version, status: 'PENDING', nextAction: 0,
      event: { type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv', contactId: 'contact', ...event },
      actions: [{ type: 'WAIT', config: { kind, timeoutMinutes: 1, ...config }, delayMinutes: 0 }, { type: 'CREATE_TASK', config: { title: 'Success' }, delayMinutes: 2 }, { type: 'END', config: {}, delayMinutes: 0 }] }],
    automationWait: [], automationSignal: [],
    conversation: [{ id: 'conv', orgId: 'org', contactId: 'contact', status: 'OPEN' }],
    contact: [{ id: 'contact', orgId: 'org', subscribed: true, country: 'Pakistan', phone: '923000000001' }],
    deal: [{ id: 'deal', orgId: 'org', leadId: 'lead', stage: 'new' }],
    lead: [{ id: 'lead', orgId: 'org', contactId: 'contact', status: 'NEW' }],
    organization: [{ id: 'org', timezone: 'Asia/Karachi', businessHours: null }],
  }
  const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true
    if (key === 'runId_actionIndex' || key === 'orgId_eventKey') return matches(row, value)
    if (key === 'org') return !state.automationWait.some(wait => wait.orgId === row.orgId && wait.status === 'WAITING')
    // Recovery's wall clock follows the fixture clock, independent of the CI machine's date.
    if (key === 'nextCheckAt' && value?.lte) return row.nextCheckAt <= now
    const actual = row[key]
    if (value && typeof value === 'object' && !(value instanceof Date)) return Object.entries(value).every(([op, expected]) => {
      if (op === 'in') return expected.includes(actual)
      if (op === 'gt') return actual > expected
      if (op === 'lt') return actual < expected
      if (op === 'lte') return actual <= expected
      throw new Error(`Unsupported fixture filter ${op}`)
    })
    return actual === value
  })
  let serial = 0, signalId = 0n, resumes = 0
  const db = { $queryRaw: async strings => String(strings).includes('clock_timestamp') ? [{ now: new Date(now) }] : [] }
  for (const model of Object.keys(state)) {
    const findMany = async ({ where, orderBy, take } = {}) => {
      const rows = state[model].filter(row => matches(row, where))
      if (orderBy) {
        const [key, direction] = Object.entries(orderBy)[0]
        rows.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (direction === 'desc' ? -1 : 1))
      }
      return rows.slice(0, take ?? rows.length).map(row => structuredClone(row))
    }
    db[model] = {
      findMany,
      findFirst: async args => (await findMany({ ...args, take: 1 }))[0] || null,
      findUnique: async args => (await findMany({ ...args, take: 1 }))[0] || null,
      create: async ({ data }) => { const row = { id: model === 'automationSignal' ? ++signalId : `id-${++serial}`, createdAt: new Date(now), status: 'WAITING', ...structuredClone(data) }; state[model].push(row); return structuredClone(row) },
      updateMany: async ({ where, data }) => {
        const rows = state[model].filter(row => matches(row, where))
        if (model === 'automationRun' && data.mustRecheck) resumes += rows.length
        rows.forEach(row => Object.assign(row, structuredClone(data)))
        return { count: rows.length }
      },
      upsert: async ({ where, create, update }) => {
        const row = state[model].find(row => matches(row, where))
        if (row) { Object.assign(row, structuredClone(update)); return structuredClone(row) }
        return db[model].create({ data: create })
      },
      deleteMany: async ({ where }) => {
        if (model === 'automationSignal' && where.createdAt?.lt) where = { ...where, createdAt: { lt: new Date(now.getTime() - 31 * 86400000) } }
        state[model] = state[model].filter(row => !matches(row, where))
      },
    }
  }
  let previous = Promise.resolve()
  db.$transaction = callback => {
    const result = previous.then(async () => {
      const before = structuredClone(state)
      try { return await callback(db) }
      catch (error) { Object.assign(state, before); throw error }
    })
    previous = result.catch(() => {})
    return result
  }
  const service = new AutomationWaitsService(db)
  return { db, state, service, run: () => state.automationRun[0], wait: () => state.automationWait[0], resumes: () => resumes,
    setNow: value => { now = new Date(value) }, now: () => new Date(now),
    reply: (id = 'reply', overrides = {}) => ({ type: 'MESSAGE_INBOUND', orgId: 'org', conversationId: 'conv', contactId: 'contact', eventId: id, message: 'yes', ...overrides }),
  }
}

test('wait configuration bounds timeouts and rejects loops, missing stages and dynamic identifiers', () => {
  for (const patch of [{ timeoutMinutes: 0 }, { timeoutMinutes: 43201 }, { timeoutMinutes: 1.5 }, { successAction: 0 }, { timeoutAction: 3 }, { orderId: '{{contact.phone}}' }, { kind: 'DEAL_STAGE' }]) {
    assert.throws(() => parseWaitConfig({ kind: 'REPLY', timeoutMinutes: 1, ...patch }, 0, 3))
  }
  const cfg = parseWaitConfig({ kind: 'REPLY', timeoutMinutes: 1, timeoutAction: 2 }, 0, 3)
  assert.equal(waitDestination(cfg, 0, 3, 'SUCCESS'), 1)
  assert.equal(waitDestination(cfg, 0, 3, 'TIMEOUT'), 2)
  assert.equal(waitDestination({ ...cfg, successAction: -1 }, 0, 3, 'SUCCESS'), -1)
})

test('a wait ignores its triggering reply and recovers a newer persisted reply after restart', async () => {
  const f = fixture()
  await f.service.record(f.reply('trigger'))
  await f.service.arm('run', 'org', 0)
  assert.equal(f.run().status, 'WAITING')
  assert.equal(f.wait().cursor, 1n)
  await f.db.$transaction(tx => f.service.persist(tx, f.reply('next')))
  f.setNow('2026-11-03T04:00:10Z')
  const restarted = new AutomationWaitsService(f.db)
  await restarted.recover()
  assert.equal(f.run().status, 'PENDING')
  assert.equal(f.run().nextAction, 1)
  assert.equal(f.run().mustRecheck, true)
  assert.equal(f.wait().outcome, 'SUCCESS')
  assert.equal(f.run().nextRunAt.getTime(), f.now().getTime() + 120000)
  assert.equal(f.run().event.type, 'NEW_CONVERSATION')
})

test('an on-time inbox event beats a racing deadline exactly once even after handler failure', async () => {
  const f = fixture()
  await f.service.arm('run', 'org', 0)
  f.setNow('2026-11-03T04:00:59Z')
  await f.db.$transaction(tx => f.service.persist(tx, f.reply()))
  f.setNow('2026-11-03T04:01:01Z')
  await Promise.all([f.service.recover(), f.service.record(f.reply()), f.service.check(f.wait().id, 'org')])
  assert.equal(f.wait().outcome, 'SUCCESS')
  assert.equal(f.resumes(), 1)
  assert.equal(f.state.automationSignal.length, 1)
})

test('a reply at the deadline takes the timeout branch and cannot revive it', async () => {
  const f = fixture('REPLY', { timeoutAction: 2 })
  await f.service.arm('run', 'org', 0)
  f.setNow('2026-11-03T04:01:00Z')
  await f.service.record(f.reply())
  assert.equal(f.wait().outcome, 'TIMEOUT')
  assert.equal(f.run().nextAction, 2)
  await f.service.record(f.reply('second'))
  assert.equal(f.resumes(), 1)
})

test('keyword waits drain all on-time inbox pages before selecting timeout', async () => {
  const f = fixture('REPLY', { keyword: 'yes' })
  await f.service.arm('run', 'org', 0)
  for (let i = 0; i < 102; i++) await f.db.$transaction(tx => f.service.persist(tx, f.reply(`reply-${i}`, { message: i === 101 ? 'YES!' : 'no' })))
  f.setNow('2026-11-03T04:02:00Z')
  await f.service.recover()
  assert.equal(f.run().status, 'WAITING')
  await f.service.recover()
  assert.equal(f.wait().outcome, 'SUCCESS')
})

test('payment confirmation correlates customer and order and can precede registration', async () => {
  const f = fixture('PAYMENT', {}, { orderId: 'order-1' })
  const event = { type: 'ORDER_EVENT', orgId: 'org', contactId: 'contact', orderId: 'order-1', eventId: 'payment-1', orderType: 'payment.confirmed' }
  await f.service.record({ ...event, orderType: 'payment.reminder' })
  await f.service.record({ ...event, eventId: 'other', orderId: 'order-2' })
  await f.service.arm('run', 'org', 0)
  assert.equal(f.run().status, 'WAITING')
  await f.service.record(event)
  assert.equal(f.wait().outcome, 'SUCCESS')
  const alreadyPaid = fixture('PAYMENT', {}, { orderId: 'order-1' })
  await alreadyPaid.service.record(event)
  await alreadyPaid.service.arm('run', 'org', 0)
  assert.equal(alreadyPaid.wait().outcome, 'SUCCESS')
})

test('reply and payment waits reject missing context and cross-workspace or mixed entity references', async () => {
  for (const [kind, event] of [['REPLY', { conversationId: undefined }], ['PAYMENT', { orderId: undefined }], ['REPLY', { contactId: 'foreign' }], ['DEAL_STAGE', { dealId: 'foreign' }]]) {
    const f = fixture(kind, kind === 'DEAL_STAGE' ? { stage: 'won' } : {}, event)
    await assert.rejects(f.service.arm('run', 'org', 0))
    assert.equal(f.state.automationWait.length, 0)
  }
  const f = fixture()
  await f.service.arm('run', 'org', 0)
  await f.service.check(f.wait().id, 'different-org')
  assert.equal(f.run().status, 'WAITING')
  await assert.rejects(f.service.record(f.reply('foreign', { orgId: 'different-org' })))
})

test('deal waits recognize current state and retain on-time transitions across downtime', async () => {
  const f = fixture('DEAL_STAGE', { stage: 'won' }, { dealId: 'deal' })
  await f.service.arm('run', 'org', 0)
  await f.db.$transaction(tx => f.service.persist(tx, { type: 'DEAL_STAGE_CHANGED', orgId: 'org', dealId: 'deal', dealStage: 'won', eventId: 'stage-1' }))
  // Current state has since changed; the durable transition is still proof it reached won.
  f.state.deal[0].stage = 'lost'
  f.setNow('2026-11-03T04:02:00Z')
  await f.service.recover()
  assert.equal(f.wait().outcome, 'SUCCESS')
  const current = fixture('DEAL_STAGE', { stage: 'won' }, { dealId: 'deal' })
  current.state.deal[0].stage = 'won'
  await current.service.arm('run', 'org', 0)
  assert.equal(current.wait().outcome, 'SUCCESS')
})

test('business hours use the workspace timezone and still respect a closed-hours deadline', async () => {
  const f = fixture('BUSINESS_HOURS')
  f.state.organization[0].businessHours = { enabled: true, days: { tue: [{ start: '09:00', end: '17:00' }] } }
  await f.service.arm('run', 'org', 0) // 09:00 Karachi on Tuesday
  assert.equal(f.wait().outcome, 'SUCCESS')
  const closed = fixture('BUSINESS_HOURS')
  closed.state.organization[0].businessHours = { enabled: true, days: { mon: [{ start: '09:00', end: '17:00' }] } }
  await closed.service.arm('run', 'org', 0)
  assert.equal(closed.run().status, 'WAITING')
  closed.setNow('2026-11-03T04:01:00Z')
  await closed.service.recover()
  assert.equal(closed.wait().outcome, 'TIMEOUT')
  assert.equal(closed.run().status, 'COMPLETED')
})

test('paused, edited, stopped and opted-out executions cannot resume', async () => {
  for (const change of ['paused', 'edited', 'stopped', 'optout', 'deleted', 'closed', 'resolved', 'archived']) {
    const f = fixture()
    await f.service.arm('run', 'org', 0)
    if (change === 'paused') f.state.automation[0].isActive = false
    if (change === 'edited') f.state.automation[0].updatedAt = new Date()
    if (change === 'stopped') f.run().status = 'CANCELLED'
    if (change === 'optout') f.state.contact[0].subscribed = false
    if (change === 'deleted') f.state.contact = []
    if (change === 'closed') f.state.conversation[0].status = 'CLOSED'
    if (change === 'resolved') f.state.conversation[0].status = 'RESOLVED'
    if (change === 'archived') f.state.conversation[0].status = 'ARCHIVED'
    await f.service.check(f.wait().id, 'org')
    assert.equal(f.wait().status, 'CANCELLED', change)
    assert.equal(f.run().status, 'CANCELLED', change)
    assert.equal(f.resumes(), 0)
  }
})

test('retrying registration preserves its original cursor and deadline', async () => {
  const f = fixture()
  await f.service.arm('run', 'org', 0)
  const deadline = f.wait().deadline.getTime()
  const cursor = f.wait().cursor
  f.run().status = 'FAILED'
  f.setNow('2026-11-03T04:00:30Z')
  await f.service.arm('run', 'org', 0)
  assert.equal(f.wait().deadline.getTime(), deadline)
  assert.equal(f.wait().cursor, cursor)
  assert.equal(f.state.automationWait.length, 1)
})

test('wait and run advancement roll back together on a database failure', async () => {
  const f = fixture()
  await f.service.arm('run', 'org', 0)
  await f.db.$transaction(tx => f.service.persist(tx, f.reply()))
  const original = f.db.automationWait.updateMany
  f.db.automationWait.updateMany = async args => {
    if (args.data.status === 'RESUMED') throw new Error('database disconnected')
    return original(args)
  }
  await assert.rejects(f.service.check(f.wait().id, 'org'), /disconnected/)
  assert.equal(f.run().status, 'WAITING')
  assert.equal(f.wait().status, 'WAITING')
  f.db.automationWait.updateMany = original
  await f.service.check(f.wait().id, 'org')
  assert.equal(f.wait().outcome, 'SUCCESS')
})

test('the first action after a wait rechecks conditions despite entry-only configuration', async () => {
  const f = fixture()
  await f.service.arm('run', 'org', 0)
  await f.service.record(f.reply())
  f.state.automation[0].conditions = { mode: 'all', rules: [{ field: 'contact.country', operator: 'equals', value: 'Pakistan' }] }
  f.state.contact[0].country = 'Canada'
  const engine = new AutomationEngineService(f.db, {}, {})
  engine.runAction = () => assert.fail('stale conditions must prevent side effects')
  await engine.processRun('run', 1)
  assert.equal(f.run().status, 'CANCELLED')
})

test('an explicit End action completes without executing later branch actions', async () => {
  const f = fixture()
  f.run().nextAction = 2
  const engine = new AutomationEngineService(f.db, {}, {})
  engine.runAction = () => assert.fail('End must not perform effects')
  await engine.processRun('run', 2)
  assert.equal(f.run().status, 'COMPLETED')
  assert.equal(f.run().nextAction, 3)
})

test('payment input requires stable IDs and forwards a confirmation with exact correlation', async () => {
  const events = []
  const service = new EventsService({ contact: { findUnique: async () => ({ id: 'contact', subscribed: true }) } }, {}, { evaluate: async event => events.push(event) })
  for (const patch of [{ orderId: undefined }, { eventId: undefined }, { orderId: 123 }, { eventId: ' ' }]) await assert.rejects(service.handleOrderEvent('org', { type: 'payment.confirmed', phone: '923000000001', orderId: 'order-1', eventId: 'payment-1', ...patch }))
  await service.handleOrderEvent('org', { type: 'payment.confirmed', phone: '923000000001', orderId: 'order-1', eventId: 'payment-1' })
  assert.equal(events[0].eventId, 'payment-1')
  assert.equal(events[0].orderId, 'order-1')
})

test('save-time validation rejects invalid wait paths before writing a rule', async () => {
  const service = new AutomationService({ automation: { create: () => assert.fail('invalid rule must not be written') } })
  await assert.rejects(service.create('org', { name: 'Wait', triggers: [{ type: 'NEW_CONVERSATION' }], actions: [{ type: 'WAIT', config: { kind: 'REPLY', timeoutMinutes: 1, successAction: 0 } }] }), /later action/)
})

test('reusing a payment source ID for another order is rejected', async () => {
  const f = fixture('PAYMENT', {}, { orderId: 'one' })
  const event = { type: 'ORDER_EVENT', orgId: 'org', contactId: 'contact', orderType: 'payment.confirmed', orderId: 'one', eventId: 'receipt' }
  await f.service.record(event)
  await assert.rejects(f.service.record({ ...event, orderId: 'two' }), /already used/)
  assert.equal(f.state.automationSignal.length, 1)
})

test('an inbound STOP commits subscription status before the same transaction records its reply signal', async () => {
  const operations = []
  const tx = {
    message: { create: async () => { operations.push('message'); return { id: 'message' } } },
    contact: { updateMany: async () => { operations.push('unsubscribe'); return { count: 1 } } },
  }
  const db = { $transaction: async callback => { const result = await callback(tx); operations.push('commit'); return result } }
  const automation = { persistWaitSignal: async (transaction, event) => { assert.equal(transaction, tx); assert.equal(event.eventId, 'message'); operations.push('signal') } }
  const messages = new MessagesService(db, {}, {}, {}, {}, undefined, undefined, undefined, undefined, automation)
  messages.findExistingMessage = async () => null
  messages.findOrCreateConversation = async () => ({ conv: { id: 'conv' }, contact: { id: 'contact' }, isNew: false })
  messages.afterInbound = async () => operations.push('handler')
  await messages.handleInbound('org', { from: '923000000001', id: 'provider-id', type: 'text', text: { body: 'STOP' }, timestamp: '1793678400' })
  assert.deepEqual(operations, ['message', 'unsubscribe', 'signal', 'commit', 'handler'])
})

test('inbox cleanup preserves unresolved waits after a prolonged outage and keeps payment proof', async () => {
  const f = fixture('REPLY', { keyword: 'yes' })
  await f.service.arm('run', 'org', 0)
  for (let i = 0; i < 102; i++) await f.db.$transaction(tx => f.service.persist(tx, f.reply(`backlog-${i}`, { message: i === 101 ? 'yes' : 'no' })))
  await f.service.record({ type: 'ORDER_EVENT', orderType: 'payment.confirmed', orgId: 'org', contactId: 'contact', orderId: 'paid', eventId: 'paid' })
  f.setNow('2027-01-01T00:00:00Z')
  await f.service.recover()
  assert.equal(f.run().status, 'WAITING')
  assert.equal(f.state.automationSignal.length, 103)
  await f.service.recover()
  assert.equal(f.wait().outcome, 'SUCCESS')
  assert.equal(f.state.automationSignal.length, 1)
  assert.equal(f.state.automationSignal[0].kind, 'PAYMENT')
})
