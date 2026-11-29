require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseConditions, evaluateConditions, renderActionConfig, validateVariables } = require('../src/modules/automation/conditions.util')
const { loadAutomationContext, parsePreviewEvent } = require('../src/modules/automation/automation-context')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { AutomationService } = require('../src/modules/automation/automation.service')
const { AuditInterceptor } = require('../src/common/interceptors/audit.interceptor')
const { SubscriptionGuard } = require('../src/common/guards/subscription.guard')
const { of, lastValueFrom } = require('rxjs')

test('conditions support ALL and ANY without coercing numbers or booleans', () => {
  const rules = [
    { field: 'contact.country', operator: 'equals', value: ' Pakistan ' },
    { field: 'lead.value', operator: 'greaterThan', value: 100 },
    { field: 'contact.subscribed', operator: 'equals', value: false },
  ]
  const context = { 'contact.country': 'PAKISTAN', 'lead.value': 101, 'contact.subscribed': false }
  assert.equal(evaluateConditions(parseConditions({ mode: 'all', rules }), context).matched, true)
  assert.equal(evaluateConditions(parseConditions({ mode: 'all', rules }), { ...context, 'lead.value': '101' }).matched, false)
  assert.equal(evaluateConditions(parseConditions({ mode: 'any', rules }), { 'contact.country': 'Pakistan' }).matched, true)
})

test('missing fields fail negative comparisons and zero/false remain set values', () => {
  for (const operator of ['notEquals', 'notContains']) {
    assert.equal(evaluateConditions(parseConditions({ mode: 'all', rules: [{ field: 'contact.name', operator, value: 'VIP' }] }), {}).matched, false)
  }
  for (const [field, value] of [['lead.value', 0], ['contact.subscribed', false]]) {
    assert.equal(evaluateConditions(parseConditions({ mode: 'all', rules: [{ field, operator: 'isSet' }] }), { [field]: value }).matched, true)
  }
  assert.equal(evaluateConditions(parseConditions({ mode: 'all', rules: [{ field: 'contact.name', operator: 'isNotSet' }] }), {}).matched, true)
})

test('tag comparisons use whole tags rather than substrings', () => {
  const group = parseConditions({ mode: 'all', rules: [{ field: 'contact.tags', operator: 'contains', value: 'vip' }] })
  assert.equal(evaluateConditions(group, { 'contact.tags': ['VIP'] }).matched, true)
  assert.equal(evaluateConditions(group, { 'contact.tags': ['not-vip'] }).matched, false)
  const withoutTag = parseConditions({ mode: 'all', rules: [{ field: 'contact.tags', operator: 'notContains', value: 'vip' }] })
  assert.equal(evaluateConditions(withoutTag, { 'contact.tags': [] }).matched, true)
  assert.equal(evaluateConditions(withoutTag, {}).matched, false)
})

test('condition validation rejects unsafe paths, invalid operators and wrong value types', () => {
  for (const rule of [
    { field: '__proto__.name', operator: 'equals', value: 'x' },
    { field: 'contact.name', operator: 'eval', value: 'x' },
    { field: 'lead.value', operator: 'equals', value: '100' },
    { field: 'lead.value', operator: 'equals', value: Infinity },
    { field: 'contact.subscribed', operator: 'equals', value: 'false' },
    { field: 'contact.tags', operator: 'contains', value: ['VIP'] },
    null,
  ]) assert.throws(() => parseConditions({ mode: 'all', rules: [rule] }))
  assert.throws(() => parseConditions({ mode: 'all', rules: Array(21).fill({ field: 'contact.name', operator: 'isSet' }) }))
})

test('content variables preserve literal IDs and URLs and reject unknown or missing values', () => {
  const config = { text: 'Hello {{contact.name}}', title: 'Call {{contact.phone}}', templateId: '{{contact.name}}', url: 'https://example.com/{{contact.name}}', variables: { body: ['{{event.orderId}}'] } }
  validateVariables(config.text)
  const rendered = renderActionConfig(config, { 'contact.name': 'Ali', 'contact.phone': '923000000000', 'event.orderId': '123' })
  assert.equal(rendered.text, 'Hello Ali')
  assert.equal(rendered.templateId, '{{contact.name}}')
  assert.equal(rendered.url, config.url)
  assert.deepEqual(rendered.variables, { body: ['123'] })
  assert.throws(() => validateVariables('{{ process.env.SECRET }}'), /Unknown/)
  assert.throws(() => renderActionConfig({ text: '{{contact.name}}' }, {}), /has no value/)
  assert.throws(() => validateVariables([[[[['deep']]]]]), /nested/)
})

test('preview pins the workspace and strips injected entity snapshots', () => {
  assert.deepEqual(parsePreviewEvent('trusted-org', { orgId: 'other-org', type: 'MESSAGE_INBOUND', message: 'Hi', contact: { country: 'Pakistan' }, context: { 'contact.subscribed': true } }), { orgId: 'trusted-org', type: 'MESSAGE_INBOUND', message: 'Hi' })
  assert.throws(() => parsePreviewEvent('org', { type: 'MESSAGE_INBOUND', contactId: {} }), /Invalid/)
})

test('context lookup cannot read a foreign-tenant record or mix unrelated customers', async () => {
  const prisma = { contact: { findFirst: async query => { assert.equal(query.where.orgId, 'org'); return null } } }
  await assert.rejects(loadAutomationContext(prisma, { orgId: 'org', contactId: 'foreign-contact' }), /workspace/)
  await assert.rejects(loadAutomationContext({ conversation: { findFirst: async () => ({ contactId: 'customer-a' }) } }, { orgId: 'org', conversationId: 'conv', contactId: 'customer-b' }), /do not match/)
})

test('preview explains matches without enqueueing actions or writing records', async () => {
  const service = new AutomationEngineService({}, {}, { add: () => assert.fail('preview must not enqueue') })
  const result = await service.preview({ orgId: 'org', type: 'MESSAGE_INBOUND', message: 'Price please' }, [{ type: 'KEYWORD', config: { keywords: 'price' } }], { mode: 'all', rules: [{ field: 'event.message', operator: 'contains', value: 'please' }] })
  assert.equal(result.wouldRun, true)
  assert.deepEqual(result.results[0], { field: 'event.message', operator: 'contains', matched: true, missing: false })
})

test('HTTP preview remains read-only while nearby write routes remain audited and subscription-gated', async () => {
  let writes = 0
  const interceptor = new AuditInterceptor({ auditLog: { create: async () => { writes++ } } })
  const context = path => ({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ method: 'POST', originalUrl: path, user: { id: 'user', orgId: 'org' }, headers: {} }) }) })
  await lastValueFrom(interceptor.intercept(context('/api/v1/automations/preview/?sample=1'), { handle: () => of({}) }))
  assert.equal(writes, 0)
  await lastValueFrom(interceptor.intercept(context('/api/v1/automations'), { handle: () => of({}) }))
  assert.equal(writes, 1)
  const previous = process.env.STRIPE_SECRET_KEY
  process.env.STRIPE_SECRET_KEY = 'enabled-for-test'
  try {
    const guard = new SubscriptionGuard({ subscription: { findUnique: async () => null } })
    assert.equal(await guard.canActivate(context('/api/v1/automations/preview')), true)
    await assert.rejects(guard.canActivate(context('/api/v1/automations/preview/extra')), /subscription is inactive/)
  } finally {
    if (previous === undefined) delete process.env.STRIPE_SECRET_KEY
    else process.env.STRIPE_SECRET_KEY = previous
  }
})

function fixture() {
  const auto = { id: 'rule', orgId: 'org', name: 'Rule', updatedAt: new Date(), isActive: true, cooldownMinutes: 5, conditions: { mode: 'all', rules: [] }, triggers: [{ type: 'NEW_CONVERSATION', config: {} }], actions: [{ type: 'CREATE_TASK', config: { title: 'Follow up' }, delayMinutes: 0 }] }
  const runs = [], jobs = []
  const db = { $queryRaw: async () => [], automation: { findMany: async () => [auto], findFirst: async () => auto }, automationRun: {
    findFirst: async ({ where }) => runs.find(run => run.automationId === where.automationId && (where.eventKey ? run.eventKey === where.eventKey : run.contextKey === where.contextKey && run.createdAt > where.createdAt.gt)),
    create: async ({ data }) => { const run = { id: `run-${runs.length}`, nextAction: 0, status: 'PENDING', createdAt: new Date(), ...data }; runs.push(run); return run },
    findUnique: async ({ where }) => runs.find(run => run.id === where.id),
    updateMany: async ({ data }) => { Object.assign(runs[0], data); return { count: 1 } },
  } }
  // Unit fixture models serialized transactions; real PostgreSQL concurrency is tested separately.
  let previous = Promise.resolve()
  db.$transaction = callback => { const next = previous.then(() => callback(db)); previous = next.catch(() => {}); return next }
  const service = new AutomationEngineService(db, {}, { add: async (...args) => jobs.push(args) })
  return { auto, db, service, runs, jobs }
}

test('stable event IDs deduplicate different trigger reasons and survive rule edits', async () => {
  const f = fixture()
  f.auto.cooldownMinutes = 0
  f.auto.triggers.push({ type: 'KEYWORD', config: { keyword: 'price' } })
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', eventId: 'message-1' })
  await f.service.evaluate({ orgId: 'org', type: 'MESSAGE_INBOUND', message: 'price', eventId: 'message-1' })
  assert.equal(f.runs.length, 1)
  assert.equal(f.jobs.length, 1)
})

test('cooldown blocks repeated enrollment per context but allows different contexts', async () => {
  const f = fixture()
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'a', eventId: '1' })
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'a', eventId: '2' })
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'b', eventId: '3' })
  assert.equal(f.runs.length, 2)
})

test('delayed actions refresh conditions and cancel after the customer stops matching', async () => {
  const f = fixture()
  f.auto.recheckConditions = true
  f.auto.conditions = { mode: 'all', rules: [{ field: 'contact.subscribed', operator: 'equals', value: true }] }
  let subscribed = true
  f.db.contact = { findFirst: async () => ({ subscribed }) }
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'a' })
  subscribed = false
  f.service.runAction = () => assert.fail('must not execute after conditions change')
  await f.service.processRun(f.runs[0].id, 0)
  assert.equal(f.runs[0].status, 'CANCELLED')
})

test('entry-only conditions allow actions to intentionally change their own filters', async () => {
  const f = fixture()
  f.auto.conditions = { mode: 'all', rules: [{ field: 'contact.tags', operator: 'notContains', value: 'interested' }] }
  f.db.contact = { findFirst: async () => ({ tags: [] }) }
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'a' })
  f.db.contact.findFirst = () => assert.fail('entry-only conditions must not query filters again')
  let executed = false
  f.service.runAction = async () => { executed = true }
  await f.service.processRun(f.runs[0].id, 0)
  assert.equal(executed, true)
  assert.equal(f.runs[0].status, 'COMPLETED')
})

test('a missing required variable fails the run visibly before performing an action', async () => {
  const f = fixture()
  f.auto.actions[0].config.title = 'Call {{contact.phone}}'
  f.db.contact = { findFirst: async () => ({ phone: null }) }
  await f.service.evaluate({ orgId: 'org', type: 'NEW_CONVERSATION', contactId: 'a' })
  f.service.runAction = () => assert.fail('missing content cannot be sent')
  await assert.rejects(f.service.processRun(f.runs[0].id, 0), /has no value/)
  assert.equal(f.runs[0].status, 'FAILED')
})

test('new rules persist typed conditions and reject invalid cooldowns or action variables', async () => {
  let saved
  const service = new AutomationService({ automation: { create: async data => { saved = data; return data } } })
  const body = { name: 'Rule', triggers: [{ type: 'NEW_CONVERSATION' }], actions: [{ type: 'SEND_TEXT', config: { text: 'Hello {{contact.name}}' } }], conditions: { mode: 'all', rules: [{ field: 'contact.subscribed', operator: 'equals', value: true }] }, cooldownMinutes: 10 }
  await service.create('org', body)
  assert.equal(saved.data.conditions.rules[0].value, true)
  assert.equal(saved.data.cooldownMinutes, 10)
  await assert.rejects(service.create('org', { ...body, cooldownMinutes: -1 }), /Cooldown/)
  await assert.rejects(service.create('org', { ...body, actions: [{ type: 'SEND_TEXT', config: { text: '{{unknown}}' } }] }), /Unknown/)
})
