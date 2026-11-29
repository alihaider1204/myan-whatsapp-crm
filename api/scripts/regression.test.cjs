require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { paginate, buildPaginatedResult } = require('../src/common/utils/pagination.util')
const { withAdvisoryLock } = require('../src/common/utils/lock.util')
const { ContactsImportProcessor } = require('../src/workers/contacts-import.processor')
const { ContactsService } = require('../src/modules/contacts/contacts.service')
const { ApiKeysService } = require('../src/modules/api-keys/api-keys.service')
const { CrmService } = require('../src/modules/crm/crm.service')
const { CampaignProcessor } = require('../src/workers/campaign.processor')
const { LabelsService } = require('../src/modules/labels/labels.service')
const { ChatbotService } = require('../src/modules/chatbot/chatbot.service')
const { ChatGateway } = require('../src/gateway/chat.gateway')

test('pagination accepts query strings and returns matching numeric metadata', () => {
  const query = { page: '2', limit: '15' }
  assert.deepEqual(paginate(query), { skip: 15, take: 15 })
  assert.deepEqual(buildPaginatedResult([], 31, query), {
    data: [], total: 31, page: 2, limit: 15, totalPages: 3,
  })
})

test('pagination always produces finite integral database offsets within range', () => {
  for (const page of ['abc', Infinity, -1, 1.5, '1e300', [], {}, null]) {
    for (const limit of ['abc', Infinity, -1, 1.5, '1000', [], {}, null]) {
      const result = paginate({ page, limit })
      assert.ok(Number.isInteger(result.skip) && result.skip >= 0 && result.skip <= 2147483647)
      assert.ok(Number.isInteger(result.take) && result.take >= 1 && result.take <= 100)
      const metadata = buildPaginatedResult([], 1, { page, limit })
      assert.equal(result.skip, (metadata.page - 1) * metadata.limit)
      assert.equal(result.take, metadata.limit)
    }
  }
})

test('scheduler acquires a transaction lock on its pinned connection', async () => {
  let ran = 0
  for (const locked of [true, false]) {
    let inTransaction = false
    const prisma = {
      $queryRaw: () => assert.fail('must not acquire a session lock through the pool'),
      $transaction: async callback => {
        inTransaction = true
        await callback({ $queryRaw: async sql => {
          assert.match(sql.join(''), /pg_try_advisory_xact_lock/)
          return [{ locked }]
        } })
        inTransaction = false
      },
    }
    await withAdvisoryLock(prisma, 'test', async () => {
      assert.equal(inTransaction, true)
      ran++
    })
  }
  assert.equal(ran, 1)
})

test('scheduler propagates failures to transaction rollback', async () => {
  const error = new Error('job failed')
  const prisma = { $transaction: callback => callback({ $queryRaw: async () => [{ locked: true }] }) }
  await assert.rejects(withAdvisoryLock(prisma, 'test', async () => { throw error }), error)
})

test('import progress remains within 0–100 for partial final batches', async () => {
  for (const length of [1, 499, 501, 2001]) {
    const progress = []
    const processor = new ContactsImportProcessor(
      { importRows: async (_, rows) => ({ created: rows.length, updated: 0, skipped: 0 }) },
      { membership: { findMany: async () => [] } },
      {},
    )
    const result = await processor.process({
      data: { orgId: 'org', rows: Array(length).fill({}) },
      updateProgress: async value => progress.push(value),
    })
    assert.equal(result.created, length)
    assert.equal(progress.at(-1), 100)
    assert.ok(progress.every(value => value >= 0 && value <= 100))
  }
})

test('import refuses to create a contact whose phone identity belongs elsewhere', async () => {
  let committed = false
  const prisma = {
    contact: { findUnique: async () => null },
    $transaction: async callback => {
      const result = await callback({
        contact: { create: async () => ({ id: 'new' }) },
        contactIdentity: { findUnique: async () => ({ contactId: 'existing' }) },
      })
      committed = true
      return result
    },
  }
  const result = await new ContactsService(prisma, {}).importRows('org', [{ phone: '15551234567', tags: [] }], false)
  assert.deepEqual(result, { created: 0, updated: 0, skipped: 1 })
  assert.equal(committed, false)
})

test('invalid API-key expiry cannot silently create a permanent key', async () => {
  const service = new ApiKeysService({ apiKey: { count: () => assert.fail('must reject before writing') } })
  await assert.rejects(service.create('org', 'key', 'not-a-date'), /Invalid expiry date/)
})

test('bulk tagging rejects malformed IDs before querying the database', async () => {
  const service = new ContactsService({}, {})
  await assert.rejects(service.bulkTag('org', 'oops'), /valid contact IDs/)
  await assert.rejects(service.bulkTag('org', [123]), /valid contact IDs/)
})

test('task pagination metadata uses the same default limit and page as the query', async () => {
  let options
  const service = new CrmService({ task: {
    findMany: async query => { options = query; return [] },
    count: async () => 201,
  } })
  const result = await service.listTasks('org', { page: '2' })
  assert.equal(options.skip, 100)
  assert.equal(options.take, 100)
  assert.equal(result.page, 2)
  assert.equal(result.limit, 100)
  assert.equal(result.totalPages, 3)
})

test('campaign stops sending when cancelled partway through a batch', async () => {
  let checks = 0
  let sent = 0
  const processor = new CampaignProcessor({
    campaign: {
      findFirst: async () => ({ status: 'RUNNING', template: { status: 'APPROVED' } }),
      findUnique: async () => ({ status: ++checks <= 2 ? 'RUNNING' : 'CANCELLED' }),
    },
    campaignContact: { findMany: async () => [{ id: 'one' }, { id: 'two' }] },
  }, {}, {}, {})
  processor.sendOne = async () => { sent++ }
  await processor.process({ data: { campaignId: 'campaign', orgId: 'org' }, updateProgress: async () => {} })
  assert.equal(sent, 1)
})

test('label renaming cannot bypass case-insensitive duplicate validation', async () => {
  let reads = 0
  const service = new LabelsService({ label: {
    findFirst: async () => ++reads === 1 ? { name: 'old', color: '#000000' } : { id: 'other' },
    update: () => assert.fail('must not write duplicate label'),
  } })
  await assert.rejects(service.update('org', 'id', { name: 'Existing' }), /already exists/)
})

test('malformed chatbot menu options are rejected before they can crash the runtime', async () => {
  const service = new ChatbotService({})
  for (const option of [null, {}, { label: 123 }, { label: 'ok', keywords: {} }]) {
    await assert.rejects(service.create('org', {
      name: 'Flow', triggerType: 'all', nodes: [{ id: 'menu', type: 'menu', data: { text: 'Choose', options: [option] } }],
    }), /menu option/)
  }
})

test('socket authentication refuses tokens missing identity before any database lookup', async () => {
  let disconnected = false
  const gateway = new ChatGateway({ verify: () => ({}) }, { get: () => 'secret' }, {
    membership: { findFirst: () => assert.fail('undefined filters must never reach Prisma') },
  })
  await gateway.handleConnection({
    handshake: { auth: { token: 'signed-but-invalid' } },
    emit() {}, disconnect: () => { disconnected = true },
  })
  assert.equal(disconnected, true)
})

test('standalone import retains fields, updates existing contacts, links identities, and reports totals', async () => {
  const fs = require('node:fs')
  const vm = require('node:vm')
  const ts = require('typescript')
  const path = require('node:path')
  let handler
  let created, updated, identity, notification
  const db = {
    contact: {
      findUnique: async ({ where }) => where.orgId_phone.phone === '15550000001' ? { id: 'existing', name: 'old', tags: ['old'] } : null,
      update: async ({ data }) => { updated = data },
      create: async ({ data }) => { created = data; return { id: 'new' } },
    },
    contactIdentity: {
      findUnique: async () => null,
      create: async ({ data }) => { identity = data },
    },
    membership: { findMany: async () => [{ userId: 'admin' }] },
    notification: { create: async ({ data }) => { notification = data } },
    $transaction: async callback => callback(db),
  }
  const source = fs.readFileSync(path.resolve(__dirname, '../../worker/src/main.ts'), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText
  vm.runInNewContext(compiled, {
    require: name => {
      if (name === 'dotenv/config') return {}
      if (name === '@prisma/client') return { PrismaClient: class { constructor() { return db } } }
      if (name === 'bullmq') return { Worker: class { constructor(_, callback) { handler = callback } on() {} } }
      throw new Error(`Unexpected import ${name}`)
    },
    exports: {}, console: { log() {}, error() {} }, process: { env: {}, on() {} },
  })
  const row = { phone: '15550000002', name: 'New', email: 'new@example.com', city: 'Karachi', country: 'Pakistan', tags: ['new'] }
  const progress = []
  const totals = await handler({ id: 'job', data: {
    orgId: 'org', rows: [{ ...row, phone: '15550000001' }, row], updateExisting: true,
  }, updateProgress: async value => progress.push(value) })
  assert.deepEqual(JSON.parse(JSON.stringify(totals)), { created: 1, updated: 1, skipped: 0 })
  assert.equal(created.email, row.email)
  assert.equal(created.city, row.city)
  assert.equal(updated.name, row.name)
  assert.deepEqual(Array.from(updated.tags), ['old', 'new'])
  assert.equal(identity.contactId, 'new')
  assert.match(notification.body, /1 created, 1 updated/)
  assert.deepEqual(progress, [100])
})
