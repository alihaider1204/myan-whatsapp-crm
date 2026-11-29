require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { fixture, nodes } = require('./publishing-fixture.cjs')
const { validatePublishedGraph } = require('../src/modules/chatbot/published-graph')
const { liveDefinition, executionDefinition } = require('../src/modules/publishing/definitions')
const { isReadOnlyWorkflowRequest } = require('../src/common/utils/workflow-preview.util')

test('publishing appends an attributed immutable snapshot and editing keeps the live version enabled', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1, 'agent')
  const first = structuredClone(f.state.workflowVersion[0])
  assert.equal(first.authorId, 'agent')
  assert.equal(first.checksum.length, 64)
  assert.equal(f.flow().publishedVersion, 1)
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: nodes('draft'), priority: 900 })
  assert.equal(f.flow().hasDraft, true)
  assert.equal(f.flow().isPublished, true)
  assert.equal(f.flow().publishedVersionId, first.id)
  assert.deepEqual(f.state.workflowVersion[0], first)
  const started = await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  assert.deepEqual(started.responses, ['Email v1?'])
  assert.equal(f.conv().automationPriority, 100)
})

test('waiting questions keep their original graph and authorization across draft edits and new publication', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  const owner = { kind: 'GUIDED', id: f.conv().automationOwnerId, generation: f.conv().automationGeneration }
  f.state.chatbotTurn[0].status = 'DELIVERED'
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: nodes('v2') })
  await f.flows.publish('org', 'flow', 3)
  await f.orchestration.authorize('org', 'conv', owner)
  const answered = await f.guided.evaluate('org', 'person@example.com', 'conv', false, 'answer')
  assert.deepEqual(answered.responses, ['v1: person@example.com'])
  assert.equal(f.state.chatbotSession[0].versionNumber, 1)
  f.state.conversation.push({ ...f.conv(), id: 'second', automationOwnerId: null, automationOwnerKind: null })
  const fresh = await f.guided.evaluate('org', 'hello', 'second', true, 'second')
  assert.deepEqual(fresh.responses, ['Email v2?'])
})

test('queued old-version replies remain deliverable after a newer version is published', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: nodes('v2') })
  await f.flows.publish('org', 'flow', 3)
  const sent = []
  f.messages.sendText = async (orgId, conversationId, text, _, options) => { await f.orchestration.authorize(orgId, conversationId, options.automation); sent.push(text) }
  await f.messages.deliverChatbotReplies('org', 'conv')
  assert.deepEqual(sent, ['Email v1?'])
  assert.equal(f.state.chatbotTurn[0].status, 'DELIVERED')
})

test('rollback appends a new publication and preserves both old snapshots and the saved draft', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  const v1 = structuredClone(f.state.workflowVersion[0])
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: nodes('v2') })
  await f.flows.publish('org', 'flow', 3)
  const v2 = structuredClone(f.state.workflowVersion[1])
  await f.flows.rollback('org', 'flow', v1.id, 4, 'agent')
  assert.equal(f.flow().publishedVersion, 3)
  assert.equal(f.flow().hasDraft, true)
  assert.equal(f.flow().nodes[1].data.text, 'Email v2?')
  assert.equal(f.state.workflowVersion[2].restoredFromId, v1.id)
  assert.deepEqual(f.state.workflowVersion[2].definition, v1.definition)
  assert.deepEqual(f.state.workflowVersion.slice(0, 2), [v1, v2])
  const fresh = await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  assert.deepEqual(fresh.responses, ['Email v1?'])
})

test('concurrent publish requests using the same revision create only one version', async () => {
  const f = fixture()
  const results = await Promise.allSettled([f.flows.publish('org', 'flow', 1), f.flows.publish('org', 'flow', 1)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(f.state.workflowVersion.length, 1)
  assert.equal(f.flow().draftRevision, 2)
})

test('stale draft revisions cannot overwrite a newer saved draft', async () => {
  const f = fixture()
  await f.flows.update('org', 'flow', { expectedRevision: 1, name: 'New name' })
  await assert.rejects(f.flows.update('org', 'flow', { expectedRevision: 1, name: 'Old tab' }), /draft changed/)
  await assert.rejects(f.flows.publish('org', 'flow', 1), /draft changed/)
  assert.equal(f.flow().name, 'New name')
  assert.equal(f.state.workflowVersion.length, 0)
})

test('publication and selected-version pointer roll back together when persistence fails', async () => {
  const f = fixture()
  const update = f.db.chatbotFlow.update
  f.db.chatbotFlow.update = async args => { if (args.data.publishedVersionId) throw new Error('database failed'); return update(args) }
  await assert.rejects(f.flows.publish('org', 'flow', 1), /database failed/)
  assert.equal(f.state.workflowVersion.length, 0)
  assert.equal(f.flow().publishedVersionId, null)
})

test('drafts may be incomplete but invalid graphs cannot replace an existing publication', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  const selected = f.flow().publishedVersionId
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: [{ id: 'start', type: 'start' }, { id: 'unfinished', type: 'question', data: { text: '' } }] })
  await assert.rejects(f.flows.publish('org', 'flow', 3), /text/)
  assert.equal(f.flow().publishedVersionId, selected)
  assert.equal(f.flow().isPublished, true)
})

test('version reads and rollback reject cross-tenant, wrong-kind and wrong-entity IDs', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  await f.rules.publish('org', 'rule', 1)
  const version = f.state.workflowVersion[0]
  await assert.rejects(f.flows.version('other', 'flow', version.id), /not found/)
  await assert.rejects(f.rules.rollback('org', 'rule', version.id, 2), /not found/)
  await assert.rejects(f.flows.version('org', 'flow', {}), /valid published version/)
  assert.equal(await executionDefinition(f.db, 'FLOW', { orgId: 'other', flowId: 'flow', publishedVersionId: version.id }, f.flow()), null)
  assert.equal(f.rule().publishedVersion, 1)
})

test('real unversioned rows fail closed instead of using their mutable draft', async () => {
  const f = fixture()
  f.flow().isPublished = true
  f.rule().isActive = true
  assert.equal(await liveDefinition(f.db, 'FLOW', f.flow()), null)
  assert.equal(await f.guided.evaluate('org', 'hello', 'conv', true, 'start'), null)
  await f.engine.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv' })
  assert.equal(f.state.automationRun.length, 0)
})

test('rule draft edits and new publications preserve old actions, conditions and priority', async () => {
  const f = fixture()
  f.rule().conditions = { mode: 'all', rules: [{ field: 'contact.country', operator: 'equals', value: 'Pakistan' }] }
  f.rule().recheckConditions = true
  await f.rules.publish('org', 'rule', 1)
  await f.engine.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv', contactId: 'contact', eventId: 'start' })
  const run = f.state.automationRun[0]
  await f.rules.update('org', 'rule', { expectedRevision: 2, conditions: { mode: 'all', rules: [{ field: 'contact.country', operator: 'equals', value: 'Canada' }] }, priority: 900, actions: [{ type: 'CREATE_TASK', config: { title: 'v2' }, delayMinutes: 0 }] })
  await f.rules.publish('org', 'rule', 3)
  const titles = []
  f.engine.runAction = async action => titles.push(action.config.title)
  await f.engine.processRun(run.id, 0)
  assert.deepEqual(titles, ['v1'])
  assert.equal(run.versionNumber, 1)
  assert.equal(f.state.automationRun[0].status, 'COMPLETED')
})

test('an old waiting rule survives publishing and resumes its own snapshotted path', async () => {
  const f = fixture()
  f.state.automationAction = [
    { automationId: 'rule', sortOrder: 0, type: 'WAIT', config: { kind: 'REPLY', timeoutMinutes: 10 }, delayMinutes: 0 },
    { automationId: 'rule', sortOrder: 1, type: 'CREATE_TASK', config: { title: 'v1' }, delayMinutes: 0 },
  ]
  await f.rules.publish('org', 'rule', 1)
  await f.engine.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv', contactId: 'contact' })
  const run = f.state.automationRun[0]
  await f.engine.processRun(run.id, 0)
  assert.equal(f.state.automationRun[0].status, 'WAITING')
  await f.rules.update('org', 'rule', { expectedRevision: 2, actions: [{ type: 'END', config: {}, delayMinutes: 0 }] })
  await f.rules.publish('org', 'rule', 3)
  assert.equal(f.state.automationWait[0].status, 'WAITING')
  await f.waits.record({ type: 'MESSAGE_INBOUND', orgId: 'org', conversationId: 'conv', contactId: 'contact', message: 'yes', eventId: 'reply' })
  assert.equal(f.state.automationWait[0].outcome, 'SUCCESS')
  assert.equal(f.state.automationRun[0].nextAction, 1)
  const sent = []
  f.engine.runAction = async action => sent.push(action.config.title)
  await f.engine.processRun(run.id, 1)
  assert.deepEqual(sent, ['v1'])
})

test('rule rollback is append-only and stale saves cannot delete draft triggers or actions', async () => {
  const f = fixture()
  await f.rules.publish('org', 'rule', 1)
  const v1 = structuredClone(f.state.workflowVersion[0])
  await f.rules.update('org', 'rule', { expectedRevision: 2, actions: [{ type: 'CREATE_TASK', config: { title: 'v2' } }] })
  await assert.rejects(f.rules.update('org', 'rule', { expectedRevision: 2, actions: [{ type: 'END' }] }), /draft changed/)
  await f.rules.publish('org', 'rule', 3)
  await f.rules.rollback('org', 'rule', v1.id, 4)
  assert.deepEqual(f.state.workflowVersion[0], v1)
  assert.equal(f.state.automationAction[0].config.title, 'v2')
  assert.equal(f.rule().publishedVersion, 3)
})

test('pause cancels pinned work and retains publication history', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  await f.flows.unpublish('org', 'flow')
  assert.equal(f.state.chatbotSession[0].status, 'CANCELLED')
  assert.equal(f.state.chatbotTurn[0].status, 'CANCELLED')
  assert.equal(f.state.workflowVersion.length, 1)
  await f.rules.publish('org', 'rule', 1)
  await f.engine.evaluate({ type: 'NEW_CONVERSATION', orgId: 'org', conversationId: 'conv' })
  await f.rules.toggle('org', 'rule', false)
  assert.equal(f.state.automationRun[0].status, 'CANCELLED')
})

test('historical simulation stays on its chosen version and rejects switching definitions mid-question', async () => {
  const f = fixture()
  await f.flows.publish('org', 'flow', 1)
  const version = f.state.workflowVersion[0]
  const initial = await f.flows.test('org', 'flow', 'hello', null, false, version.id)
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: nodes('v2') })
  const result = await f.flows.test('org', 'flow', 'person@example.com', initial.state, false, version.id)
  assert.deepEqual(result.responses, ['v1: person@example.com'])
  assert.equal(result.definition.number, 1)
  await assert.rejects(f.flows.test('org', 'flow', 'person@example.com', initial.state), /Restart the test/)
})

test('draft simulation rejects an old saved-revision state and does not write any records', async () => {
  const f = fixture()
  const initial = await f.flows.test('org', 'flow', 'hello')
  assert.equal(f.writes.length, 0)
  await f.flows.update('org', 'flow', { expectedRevision: 1, nodes: nodes('v2') })
  const before = f.writes.length
  await assert.rejects(f.flows.test('org', 'flow', 'person@example.com', initial.state), /Restart the test/)
  assert.equal(f.writes.length, before)
})

test('rule simulation traces waits, timeout branches and rendered content without running actions', async () => {
  const f = fixture()
  const definition = { triggers: [{ type: 'NEW_CONVERSATION' }], conditions: { mode: 'all', rules: [] }, actions: [
    { type: 'WAIT', delayMinutes: 2, config: { kind: 'REPLY', timeoutMinutes: 10, timeoutAction: 2 } },
    { type: 'END', delayMinutes: 0 }, { type: 'SEND_TEXT', delayMinutes: 3, config: { text: 'Hi {{contact.name}}' } },
  ] }
  f.engine.runAction = () => assert.fail('simulation must not execute actions')
  const event = { type: 'NEW_CONVERSATION', orgId: 'org', contactId: 'contact' }
  const waiting = await f.engine.simulate(event, definition)
  assert.equal(waiting.trace[0].outcome, 'waiting')
  const timedOut = await f.engine.simulate(event, definition, { 0: 'TIMEOUT' })
  assert.deepEqual(timedOut.trace.map(step => step.index), [0, 2])
  assert.equal(timedOut.trace[1].elapsedMinutes, 15)
  assert.equal(timedOut.trace[1].config.text, 'Hi Customer')
  await assert.rejects(f.engine.simulate(event, definition, { 0: ['SUCCESS'] }))
  assert.equal(f.writes.length, 0)
  assert.equal(f.jobs.length, 0)
})

test('graph publication rejects automatic loops, unreachable steps and overlong single turns', () => {
  assert.throws(() => validatePublishedGraph([{ id: 'start', type: 'start', next: 'loop' }, { id: 'loop', type: 'text', data: { text: 'loop', next: 'loop' } }], []), /loop/)
  assert.throws(() => validatePublishedGraph([{ id: 'start', type: 'start', next: '__end' }, { id: 'unreachable', type: 'text', data: { text: 'No' } }], []), /unreachable/)
  assert.throws(() => validatePublishedGraph([{ id: 'start', type: 'start' }, ...Array.from({ length: 26 }, (_, i) => ({ id: `text-${i}`, type: 'text', data: { text: 'Hi' } }))], []), /25 automatic/)
})

test('graph publication rejects answer references on failure paths and unknown variables', () => {
  const graph = nodes()
  graph[1].data.failureNodeId = 'done'
  assert.throws(() => validatePublishedGraph(graph, []), /not collected on every path/)
  const unknown = nodes()
  unknown[2].data.text = '{{contact.secret}}'
  assert.throws(() => validatePublishedGraph(unknown, []), /Unknown flow variable/)
})

test('graph validation allows question loops that return to a real wait boundary', () => {
  const graph = [{ id: 'start', type: 'start' }, { id: 'question', type: 'question', data: { text: 'Again?', answerType: 'text', variableName: 'answer', successNodeId: 'question', failureNodeId: '__end', timeoutNodeId: '__end' } }]
  validatePublishedGraph(graph, [])
})

test('new guided triggers use published priorities and triggers rather than draft changes', async () => {
  const f = fixture()
  f.state.chatbotFlow.push({ ...f.flow(), id: 'other', priority: 200 })
  await f.flows.publish('org', 'flow', 1)
  await f.flows.publish('org', 'other', 1)
  await f.flows.update('org', 'flow', { expectedRevision: 2, priority: 900, triggerType: 'keyword', triggerValue: 'hello' })
  await f.guided.evaluate('org', 'hello', 'conv', true, 'start')
  assert.equal(f.state.chatbotSession[0].flowId, 'other')
})

test('only exact simulation routes are exempt from audit and write-subscription checks', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  for (const base of ['automations', 'chatbot/flows']) {
    assert.equal(isReadOnlyWorkflowRequest('POST', `/api/v1/${base}/${id}/test/?sample=1`), true)
    for (const tail of ['test/extra', 'publish', `versions/${id}/rollback`]) assert.equal(isReadOnlyWorkflowRequest('POST', `/api/v1/${base}/${id}/${tail}`), false)
  }
})

test('publishing validates action settings before changing the live rule', async () => {
  const f = fixture()
  await f.rules.publish('org', 'rule', 1)
  await f.rules.update('org', 'rule', { expectedRevision: 2, actions: [{ type: 'ADD_TAG', config: {} }] })
  await assert.rejects(f.rules.publish('org', 'rule', 3), /valid settings/)
  assert.equal(f.rule().publishedVersion, 1)
})

test('graph publication rejects ambiguous branch handles instead of choosing an arbitrary edge', () => {
  const graph = nodes()
  assert.throws(() => validatePublishedGraph(graph, [{ id: 'a', source: 'start', target: 'email' }, { id: 'b', source: 'start', target: 'done' }]), /Ambiguous/)
})
