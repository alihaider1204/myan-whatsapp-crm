require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomUUID } = require('node:crypto')
const { Reflector } = require('@nestjs/core')
const { HealthController } = require('../src/health/health.controller')
const { probe } = require('../src/health/probe')
const { WebhooksController } = require('../src/modules/webhooks/webhooks.controller')
const { ChatbotController } = require('../src/modules/chatbot/chatbot.controller')
const { RolesGuard } = require('../src/common/guards/roles.guard')
const { JwtAuthGuard } = require('../src/common/guards/jwt-auth.guard')

test('Meta provider contract sends authenticated normalized messages and surfaces provider rejection', async () => {
  const axios = require('axios')
  const { MetaCloudApiProvider } = require('../src/modules/whatsapp/providers/meta.provider')
  const previous = axios.defaults.adapter, requests = []
  try {
    axios.defaults.adapter = async config => { requests.push(config); return { data: { messages: [{ id: 'sandbox-contract-id' }] }, status: 200, statusText: 'OK', headers: {}, config } }
    const provider = new MetaCloudApiProvider()
    const base = { to: '+92 300 000 0001', phoneNumberId: 'test-number', accessToken: 'test-token' }
    assert.equal((await provider.sendText({ ...base, body: 'Acceptance contract' })).waMessageId, 'sandbox-contract-id')
    await provider.sendTemplate({ ...base, templateName: 'hello_world', language: 'en_US' })
    assert.equal(JSON.parse(requests[0].data).to, '923000000001')
    assert.equal(requests[0].headers.Authorization, 'Bearer test-token')
    assert.equal(JSON.parse(requests[1].data).template.name, 'hello_world')
    axios.defaults.adapter = async () => { throw { response: { data: { error: { message: 'Token expired', code: 190 } } } } }
    await assert.rejects(provider.sendText({ ...base, body: 'Acceptance' }), /Token expired/)
  } finally { axios.defaults.adapter = previous }
})

test('readiness probes bound hangs and report both dependency failures while liveness stays available', async () => {
  assert.equal(await probe(() => new Promise(() => {}), 15), 'down')
  assert.equal(await probe(() => { throw new Error('down') }), 'down')
  const controller = new HealthController({ $queryRaw: async () => { throw new Error('db') } }, { client: Promise.resolve({ ping: async () => { throw new Error('redis') } }) })
  await assert.rejects(controller.check(), error => { assert.deepEqual(error.getResponse().checks, { database: 'down', redis: 'down' }); return error.getStatus() === 503 })
  let status
  const http = await controller.check({ status: code => { status = code } })
  assert.equal(status, 503)
  assert.deepEqual(http.checks, { database: 'down', redis: 'down' })
  assert.deepEqual(controller.live(), { status: 'ok' })
})

test('automation diagnostics scope every query to the authenticated workspace and expose counts only', async () => {
  const queries = []
  const model = { count: async args => { queries.push(args); return queries.length === 2 ? 1 : 0 } }
  const controller = new HealthController({ automationRun: model, automationWait: model, chatbotTurn: model, webhookEvent: model }, {})
  const result = await controller.automation('workspace')
  assert.equal(queries.length, 8)
  assert.ok(queries.every(q => q.where.orgId === 'workspace'))
  assert.equal(result.status, 'attention')
  assert.equal(result.counts.overdueRuns, 1)
  assert.equal(JSON.stringify(result).includes('payload'), false)
  await assert.rejects(controller.automation(undefined), e => e.getStatus() === 403)
})

test('production webhook ingress verifies raw signatures and fails delivery when persistence or queueing fails', async () => {
  const config = { get: key => ({ NODE_ENV: 'production', META_APP_SECRET: 'acceptance-only-secret' })[key] }
  let calls = 0
  const controller = new WebhooksController({ ingestWhatsApp: async () => { calls++; throw new Error('database unavailable') }, ingestMetaMessaging: async () => { calls++; throw new Error('queue unavailable') } }, config)
  const rawBody = Buffer.from('{"entry":[]}'), body = JSON.parse(rawBody)
  const signature = `sha256=${createHmac('sha256', 'acceptance-only-secret').update(rawBody).digest('hex')}`
  await assert.rejects(controller.receiveWhatsApp({ rawBody }, body, 'sha256=invalid'), e => e.getStatus() === 403)
  assert.equal(calls, 0)
  for (const receive of ['receiveWhatsApp', 'receiveMeta']) await assert.rejects(controller[receive]({ rawBody }, body, signature), e => e.getStatus() === 503)
  assert.equal(calls, 2)
  controller.webhooks.ingestWhatsApp = async () => { calls++ }
  assert.equal(await controller.receiveWhatsApp({ rawBody }, body, signature), 'OK')
  await assert.rejects(controller.receiveWhatsApp({ rawBody: Buffer.from('{}') }, {}, signature), e => e.getStatus() === 403)
})

test('publishing, templates and monitoring reject agents and API keys cannot access management endpoints', async () => {
  const reflector = new Reflector(), roles = new RolesGuard(reflector)
  for (const [klass, method] of [[ChatbotController, 'publish'], [ChatbotController, 'rollback'], [ChatbotController, 'createFromTemplate'], [HealthController, 'automation']]) {
    const request = { user: { role: 'AGENT' }, headers: {} }
    const context = { getType: () => 'http', getHandler: () => klass.prototype[method], getClass: () => klass, switchToHttp: () => ({ getRequest: () => request }) }
    assert.throws(() => roles.canActivate(context), e => e.getStatus() === 403)
    request.user.role = 'MANAGER'; assert.equal(roles.canActivate(context), true)
    delete request.user; request.headers['x-api-key'] = 'test-only'
    await assert.rejects(new JwtAuthGuard(reflector, {}).canActivate(context), e => e.getStatus() === 401)
  }
})

test('Redis executes a retried durable run once, recovers the database-to-queue gap and bounds failed retries', { skip: !process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL, timeout: 60000 }, async () => {
  const { PrismaClient } = require('@prisma/client')
  const { Queue, Worker, QueueEvents } = require('bullmq')
  const Redis = require('ioredis')
  const { AutomationService } = require('../src/modules/automation/automation.service')
  const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  const connection = new Redis(process.env.TEST_REDIS_URL, { maxRetriesPerRequest: null, connectTimeout: 2000, retryStrategy: attempt => attempt <= 3 ? 200 : null })
  const name = `acceptance-${randomUUID()}`, queue = new Queue(name, { connection }), events = new QueueEvents(name, { connection })
  let worker, org
  try {
    await events.waitUntilReady()
    org = await prisma.organization.create({ data: { name, slug: name } })
    const service = new AutomationService(prisma)
    const rule = await service.create(org.id, { name, triggers: [{ type: 'NEW_CONVERSATION', config: {} }], actions: [{ type: 'CREATE_TASK', config: { title: name }, delayMinutes: 0 }] })
    await service.publish(org.id, rule.id, rule.draftRevision)
    const engine = new AutomationEngineService(prisma, {}, queue)
    const duplicate = { type: 'NEW_CONVERSATION', orgId: org.id, eventId: 'same-event' }
    // Persist work while queue dispatch is deliberately absent, simulating an outage/crash.
    await Promise.all(Array.from({ length: 50 }, () => engine.evaluate(duplicate, false)))
    const runs = await prisma.automationRun.findMany({ where: { orgId: org.id } })
    assert.equal(runs.length, 1)
    await engine.recoverRuns()
    let attempts = 0
    worker = new Worker(name, async job => {
      if (job.name === 'permanent') throw new Error('injected provider outage')
      if (++attempts === 1) throw new Error('injected transient outage before action')
      return engine.processRun(job.data.runId, job.data.actionIndex)
    }, { connection, concurrency: 4 })
    const recovered = await queue.getJob(`run-${runs[0].id}-0`)
    await recovered.waitUntilFinished(events, 20000)
    assert.equal(attempts, 2)
    assert.equal(await prisma.task.count({ where: { orgId: org.id, title: name } }), 1)
    assert.equal((await prisma.automationRun.findUnique({ where: { id: runs[0].id } })).status, 'COMPLETED')
    const replay = await queue.add('replay', { runId: runs[0].id, actionIndex: 0 })
    await replay.waitUntilFinished(events, 10000)
    assert.equal(await prisma.task.count({ where: { orgId: org.id } }), 1)
    const started = Date.now()
    for (let batch = 0; batch < 10; batch++) await Promise.all(Array.from({ length: 10 }, (_, i) => engine.evaluate({ ...duplicate, eventId: `load-${batch}-${i}` })))
    const deadline = Date.now() + 20000
    while (await prisma.task.count({ where: { orgId: org.id } }) < 101 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(await prisma.task.count({ where: { orgId: org.id } }), 101)
    assert.equal(await prisma.automationRun.count({ where: { orgId: org.id, status: 'COMPLETED' } }), 101)
    console.log(JSON.stringify({ acceptance: 'queue-load', distinctEvents: 100, entryConcurrency: 10, workerConcurrency: 4, elapsedMs: Date.now() - started }))
    const failed = await queue.add('permanent', {}, { attempts: 3, backoff: { type: 'fixed', delay: 20 } })
    await assert.rejects(failed.waitUntilFinished(events, 10000), /injected provider outage/)
    assert.equal((await queue.getJob(failed.id)).attemptsMade, 3)
  } finally {
    await worker?.close()
    await events.close()
    await queue.obliterate({ force: true }) // Only the random, test-owned queue.
    await queue.close(); connection.disconnect()
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL bounded load deduplicates 50 simultaneous entries and completes 100 distinct executions', { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 }, async () => {
  const { PrismaClient } = require('@prisma/client')
  const { AutomationService } = require('../src/modules/automation/automation.service')
  const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    const name = `load-${randomUUID()}`, started = Date.now()
    org = await prisma.organization.create({ data: { name, slug: name } })
    const service = new AutomationService(prisma)
    const rule = await service.create(org.id, { name, triggers: [{ type: 'NEW_CONVERSATION', config: {} }], actions: [{ type: 'CREATE_TASK', config: { title: name } }] })
    await service.publish(org.id, rule.id, 1)
    const engine = new AutomationEngineService(prisma, {}, { add: async () => {} })
    const event = { type: 'NEW_CONVERSATION', orgId: org.id, eventId: 'duplicate' }
    await Promise.all(Array.from({ length: 50 }, () => engine.evaluate(event, false)))
    assert.equal(await prisma.automationRun.count({ where: { orgId: org.id } }), 1)
    for (let batch = 0; batch < 10; batch++) await Promise.all(Array.from({ length: 10 }, (_, i) => engine.evaluate({ ...event, eventId: `distinct-${batch}-${i}` }, false)))
    const runs = await prisma.automationRun.findMany({ where: { orgId: org.id } })
    assert.equal(runs.length, 101)
    for (let i = 0; i < runs.length; i += 4) await Promise.all(runs.slice(i, i + 4).map(r => engine.processRun(r.id, 0)))
    assert.equal(await prisma.task.count({ where: { orgId: org.id, title: name } }), 101)
    assert.equal(await prisma.automationRun.count({ where: { orgId: org.id, status: 'COMPLETED' } }), 101)
    console.log(JSON.stringify({ acceptance: 'database-load', duplicateConcurrency: 50, distinctEvents: 100, actionConcurrency: 4, elapsedMs: Date.now() - started }))
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})
