require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { PrismaClient } = require('@prisma/client')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { GuidedSessionsService } = require('../src/modules/chatbot/guided-sessions.service')
const { AutomationWaitsService } = require('../src/modules/automation/automation-waits.service')
const { OrchestrationService, AutomationSuppressed } = require('../src/modules/orchestration/orchestration.service')
const { AutomationService } = require('../src/modules/automation/automation.service')
const { ChatbotService } = require('../src/modules/chatbot/chatbot.service')
const { businessTemplates } = require('../src/modules/chatbot/business-templates')

test('PostgreSQL persists expanded subflows and resumes the caller after child deletion and duplicate answers', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Subflow integration test', slug: `subflow-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000006' } })
    const conv = await prisma.conversation.create({ data: { orgId: org.id, contactId: contact.id } })
    const service = new ChatbotService(prisma)
    const child = await service.createFromTemplate(org.id, 'contact-details', {})
    const published = await service.publish(org.id, child.id, child.draftRevision)
    const parent = await service.create(org.id, { name: 'Caller', triggerType: 'all', nodes: [
      { id: 'start', type: 'start', data: { next: 'call' } },
      { id: 'call', type: 'subflow', data: { flowId: child.id, versionId: published.publishedVersionId, variablePrefix: 'person', next: 'done' } },
      { id: 'done', type: 'text', data: { text: 'Hello {{answers.person_name}}', next: '__end' } },
    ] })
    const live = await service.publish(org.id, parent.id, 1)
    const version = await prisma.workflowVersion.findUnique({ where: { id: live.publishedVersionId } })
    assert.equal(version.definition.sourceNodes[1].type, 'subflow')
    const sessions = new GuidedSessionsService(prisma, new OrchestrationService(prisma))
    await sessions.evaluate(org.id, 'hello', conv.id, true, 'start')
    await service.delete(org.id, child.id)
    await Promise.all([sessions.evaluate(org.id, 'Sara', conv.id, false, 'name'), sessions.evaluate(org.id, 'Sara', conv.id, false, 'name')])
    const done = await sessions.evaluate(org.id, 'sara@example.com', conv.id, false, 'email')
    assert.deepEqual(done.responses, ['Hello Sara'])
    assert.equal(await prisma.chatbotAnswer.count({ where: { orgId: org.id } }), 2)
    assert.equal((await prisma.contact.findUnique({ where: { id: contact.id } })).email, 'sara@example.com')
    await service.rollback(org.id, parent.id, live.publishedVersionId, 2)
    assert.equal(businessTemplates.find(t => t.id === 'contact-details').definition.triggerType, 'manual')
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL serializes concurrent workflow entry and preserves deduplication', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Automation integration test', slug: `automation-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000001', subscribed: true } })
    const rule = await prisma.automation.create({ data: {
      orgId: org.id, name: 'Concurrent entry', cooldownMinutes: 10,
      triggers: { create: { type: 'NEW_CONVERSATION' } },
      actions: { create: { type: 'CREATE_TASK', config: { title: 'Follow up' } } },
    } })
    const rules = new AutomationService(prisma)
    await rules.publish(org.id, rule.id, rule.draftRevision)
    const jobs = []
    const engine = new AutomationEngineService(prisma, {}, { add: async (...args) => jobs.push(args) })
    const event = { orgId: org.id, type: 'NEW_CONVERSATION', eventId: 'stable-event', contactId: contact.id }
    await Promise.all([engine.evaluate(event), engine.evaluate(event)])
    assert.equal(await prisma.automationRun.count({ where: { automationId: rule.id, orgId: org.id } }), 1)
    assert.equal(jobs.length, 1)
    // A new event is still blocked by the contact cooldown.
    await engine.evaluate({ ...event, eventId: 'different-event' })
    assert.equal(await prisma.automationRun.count({ where: { automationId: rule.id, orgId: org.id } }), 1)
    // Disabling the cooldown cannot bypass the permanent event-key deduplication.
    const draft = await rules.findOne(org.id, rule.id)
    await rules.update(org.id, rule.id, { expectedRevision: draft.draftRevision, cooldownMinutes: 0 })
    await rules.publish(org.id, rule.id, draft.draftRevision + 1)
    await engine.evaluate(event)
    assert.equal(await prisma.automationRun.count({ where: { automationId: rule.id, orgId: org.id } }), 1)
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL commits wait signals atomically and resumes one branch under event/timer races', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Durable wait integration test', slug: `wait-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000003' } })
    const conversation = await prisma.conversation.create({ data: { orgId: org.id, contactId: contact.id } })
    const rule = await prisma.automation.create({ data: {
      orgId: org.id, name: 'Reply wait', triggers: { create: { type: 'NEW_CONVERSATION' } },
      actions: { create: [
        { type: 'WAIT', sortOrder: 0, config: { kind: 'REPLY', timeoutMinutes: 1, timeoutAction: 2 } },
        { type: 'CREATE_TASK', sortOrder: 1, config: { title: 'Received' } },
        { type: 'END', sortOrder: 2 },
      ] },
    } })
    await new AutomationService(prisma).publish(org.id, rule.id, rule.draftRevision)
    const waits = new AutomationWaitsService(prisma)
    const engine = new AutomationEngineService(prisma, {}, { add: async () => {} }, undefined, undefined, waits)
    await engine.evaluate({ type: 'NEW_CONVERSATION', orgId: org.id, conversationId: conversation.id, contactId: contact.id })
    const run = await prisma.automationRun.findFirst({ where: { automationId: rule.id } })
    await Promise.all([engine.processRun(run.id, 0), engine.processRun(run.id, 0)])
    const wait = await prisma.automationWait.findUnique({ where: { runId_actionIndex: { runId: run.id, actionIndex: 0 } } })
    assert.equal(await prisma.automationWait.count({ where: { runId: run.id } }), 1)
    const reply = { type: 'MESSAGE_INBOUND', orgId: org.id, conversationId: conversation.id, contactId: contact.id, eventId: 'reply', message: 'yes' }
    await assert.rejects(prisma.$transaction(async tx => {
      await waits.persist(tx, { ...reply, eventId: 'rolled-back' })
      throw new Error('source transaction failed')
    }), /source transaction failed/)
    assert.equal(await prisma.automationSignal.count({ where: { orgId: org.id } }), 0)
    await prisma.$transaction(tx => waits.persist(tx, reply))
    const signal = await prisma.automationSignal.findFirst({ where: { orgId: org.id } })
    await prisma.automationWait.update({ where: { id: wait.id }, data: { deadline: new Date(signal.createdAt.getTime() + 1) } })
    await Promise.all([waits.record(reply), waits.check(wait.id, org.id), waits.recover()])
    const result = await prisma.automationRun.findUnique({ where: { id: run.id } })
    assert.equal(result.nextAction, 1)
    assert.equal(result.status, 'PENDING')
    assert.equal(result.mustRecheck, true)
    assert.equal((await prisma.automationWait.findUnique({ where: { id: wait.id } })).outcome, 'SUCCESS')
    assert.equal(await prisma.automationSignal.count({ where: { orgId: org.id } }), 1)
    // A separate worker can discover the same persistent pending action after restart.
    assert.equal(await prisma.automationRun.count({ where: { id: run.id, status: 'PENDING' } }), 1)
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL commits one answer and contact update for concurrent duplicate replies', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Guided question integration test', slug: `guided-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000002' } })
    const conv = await prisma.conversation.create({ data: { orgId: org.id, contactId: contact.id } })
    const flow = await prisma.chatbotFlow.create({ data: {
      orgId: org.id, name: 'Capture email', isPublished: true, triggerType: 'all',
      nodes: [{ id: 'start', type: 'start' }, { id: 'question', type: 'question', data: { text: 'Email?', answerType: 'email', variableName: 'email', contactField: 'email' } }], edges: [],
    } })
    await new ChatbotService(prisma).publish(org.id, flow.id, flow.draftRevision)
    const sessions = new GuidedSessionsService(prisma, new OrchestrationService(prisma))
    await sessions.evaluate(org.id, 'hello', conv.id, true, 'hello')
    await prisma.chatbotSession.update({ where: { conversationId: conv.id }, data: { deadlineReady: true, expiresAt: new Date(Date.now() + 60000) } })
    await Promise.all([
      sessions.evaluate(org.id, 'Person@Example.com', conv.id, false, 'reply'),
      sessions.evaluate(org.id, 'Person@Example.com', conv.id, false, 'reply'),
    ])
    assert.equal(await prisma.chatbotAnswer.count({ where: { orgId: org.id } }), 1)
    assert.equal((await prisma.contact.findUnique({ where: { id: contact.id } })).email, 'person@example.com')
    assert.equal(await prisma.chatbotTurn.count({ where: { orgId: org.id } }), 2)
    assert.equal((await prisma.chatbotSession.findUnique({ where: { conversationId: conv.id } })).status, 'COMPLETED')
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL serializes conversation ownership and revokes old generations through stop/resume', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Orchestration integration test', slug: `orchestration-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000004' } })
    const conv = await prisma.conversation.create({ data: { orgId: org.id, contactId: contact.id } })
    const draft = await prisma.automation.create({ data: { orgId: org.id, name: 'Priority rule', triggers: { create: { type: 'NEW_CONVERSATION' } }, actions: { create: { type: 'CREATE_TASK', config: { title: 'Task' } } } } })
    const rule = await new AutomationService(prisma).publish(org.id, draft.id, draft.draftRevision)
    const runs = await Promise.all([0, 1].map(() => prisma.automationRun.create({ data: {
      orgId: org.id, automationId: rule.id, conversationId: conv.id, name: 'Priority rule', version: rule.updatedAt, publishedVersionId: rule.publishedVersionId, versionNumber: rule.publishedVersion, event: {}, actions: [],
    } })))
    const service = new OrchestrationService(prisma)
    const owners = await Promise.all(runs.map(run => service.acquire(org.id, conv.id, 'RULE', run.id, 50)))
    assert.equal(owners.filter(Boolean).length, 1)
    const owner = owners.find(Boolean)
    await service.authorize(org.id, conv.id, owner)
    await service.control(org.id, conv.id, 'HUMAN')
    await assert.rejects(service.authorize(org.id, conv.id, owner), AutomationSuppressed)
    assert.equal(await prisma.automationRun.count({ where: { orgId: org.id, status: 'CANCELLED' } }), 2)
    await service.control(org.id, conv.id, 'AUTO')
    await assert.rejects(service.authorize(org.id, conv.id, owner), AutomationSuppressed)
    assert.equal((await prisma.conversation.findUnique({ where: { id: conv.id } })).automationMode, 'AUTO')
    await assert.rejects(service.control(randomUUID(), conv.id, 'STOPPED'), /not found/)
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})

test('PostgreSQL publishes once, protects immutable versions and pins running questions through rollback', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } })
  let org
  try {
    org = await prisma.organization.create({ data: { name: 'Publication integration test', slug: `publication-test-${randomUUID()}` } })
    const contact = await prisma.contact.create({ data: { orgId: org.id, phone: '923000000005' } })
    const conv = await prisma.conversation.create({ data: { orgId: org.id, contactId: contact.id } })
    const nodes = version => [{ id: 'start', type: 'start' }, { id: 'question', type: 'question', data: { text: `Email ${version}?`, variableName: 'email', answerType: 'email', successNodeId: 'done' } }, { id: 'done', type: 'text', data: { text: `${version}: {{answers.email}}`, next: '__end' } }]
    const flow = await prisma.chatbotFlow.create({ data: { orgId: org.id, name: 'Pinned flow', triggerType: 'all', nodes: nodes('v1') } })
    const service = new ChatbotService(prisma)
    const results = await Promise.allSettled([service.publish(org.id, flow.id, 1), service.publish(org.id, flow.id, 1)])
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
    const v1 = await prisma.workflowVersion.findFirst({ where: { orgId: org.id, entityId: flow.id } })
    await assert.rejects(prisma.workflowVersion.update({ where: { id: v1.id }, data: { name: 'Mutation is forbidden' } }), /immutable/)
    const sessions = new GuidedSessionsService(prisma, new OrchestrationService(prisma))
    await sessions.evaluate(org.id, 'hello', conv.id, true, 'start')
    await service.update(org.id, flow.id, { expectedRevision: 2, nodes: nodes('v2') })
    await service.publish(org.id, flow.id, 3)
    const answer = await sessions.evaluate(org.id, 'person@example.com', conv.id, false, 'answer')
    assert.deepEqual(answer.responses, ['v1: person@example.com'])
    await service.rollback(org.id, flow.id, v1.id, 4)
    assert.equal(await prisma.workflowVersion.count({ where: { orgId: org.id, entityId: flow.id } }), 3)
    assert.deepEqual((await prisma.workflowVersion.findUnique({ where: { id: v1.id } })).definition, v1.definition)
  } finally {
    if (org) await prisma.organization.delete({ where: { id: org.id } })
    await prisma.$disconnect()
  }
})
