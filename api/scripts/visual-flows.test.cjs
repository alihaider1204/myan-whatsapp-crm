require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./publishing-fixture.cjs')
const { advanceGuidedFlow } = require('../src/modules/chatbot/guided-flow')
const { explicitGraph, compileSubflows } = require('../src/modules/chatbot/subflows')
const { businessTemplates } = require('../src/modules/chatbot/business-templates')
const { normalizeFlowGraph, flowPorts, connectFlowPort, removeFlowNode } = require('../../chatflow-ai/src/lib/flow-graph')

const start = next => ({ id: 'start', type: 'start', data: { next } })
const text = (id, message, next = '__end') => ({ id, type: 'text', data: { text: message, next } })
const call = (versionId, extra = {}) => ({ id: 'call', type: 'subflow', data: { flowId: 'child', versionId, variablePrefix: 'person', next: 'done', ...extra } })
function addFlow(f, id, nodes, rest = {}) {
  f.state.chatbotFlow.push({ ...structuredClone(f.flow()), id, name: id, nodes, edges: [], draftRevision: 1, publishedVersionId: null, publishedVersion: 0, isPublished: false, triggerType: 'manual', ...rest })
  return f.state.chatbotFlow.at(-1)
}
async function childAndCaller(f) {
  addFlow(f, 'child', structuredClone(businessTemplates.find(t => t.id === 'contact-details').definition.nodes))
  await f.flows.publish('org', 'child', 1)
  const version = f.state.workflowVersion[0]
  await f.flows.update('org', 'flow', { expectedRevision: 1, nodes: [start('call'), call(version.id), text('done', 'Hello {{answers.person_name}} at {{answers.person_email}}')] })
  await f.flows.publish('org', 'flow', 2)
  return version
}

test('legacy edge and ordered graphs normalize identically in the canvas and API without changing runtime paths', () => {
  const nodes = [start(), { id: 'q', type: 'question', data: { text: 'Number?', answerType: 'number', variableName: 'number', maxAttempts: 1 } }, text('ok', 'Accepted'), text('bad', 'Invalid'), text('late', 'Timeout')]
  const fixtures = [[], [{ id: 's', source: 'start', target: 'q' }, { id: 'a', source: 'q', target: 'ok', sourceHandle: 'success' }, { id: 'b', source: 'q', target: 'bad', sourceHandle: 'failure' }, { id: 'c', source: 'q', target: 'late', sourceHandle: 'timeout' }]]
  for (const edges of fixtures) {
    const normalized = normalizeFlowGraph(nodes, edges)
    assert.deepEqual(normalized, explicitGraph(nodes, edges))
    for (const input of ['0', 'bad']) assert.deepEqual(advanceGuidedFlow(normalized, [], 'q', input, { resumed: true }), advanceGuidedFlow(nodes, edges, 'q', input, { resumed: true }))
    assert.deepEqual(advanceGuidedFlow(normalized, [], 'q', '', { resumed: true, timeout: true }), advanceGuidedFlow(nodes, edges, 'q', '', { resumed: true, timeout: true }))
  }
})

test('canvas handles preserve explicit precedence, option paths, conditional outcomes and failure END semantics', () => {
  const nodes = [start('menu'), { id: 'menu', type: 'menu', data: { text: 'Choose', options: [{ label: 'Go', next: 'condition' }], maxAttempts: 1 } }, { id: 'condition', type: 'condition', data: { keyword: 'Go', yesNodeId: 'yes', noNodeId: '__end' } }, text('yes', 'Yes')]
  const edges = [{ id: 's', source: 'start', target: 'yes' }, { id: 'fail', source: 'menu', target: '__end', sourceHandle: 'failure' }]
  const normalized = normalizeFlowGraph(nodes, edges)
  assert.deepEqual(normalized, explicitGraph(nodes, edges))
  assert.equal(flowPorts(normalized[0])[0].target, 'menu')
  assert.equal(flowPorts(normalized[1])[0].target, 'condition')
  assert.deepEqual(advanceGuidedFlow(normalized, [], 'menu', 'Go', { resumed: true }).responses, ['Yes'])
  const ended = advanceGuidedFlow(nodes, edges, 'menu', 'bad', { resumed: true })
  assert.equal(ended.handover, false)
  assert.deepEqual(ended.responses, [])
})

test('canvas branch edits and node deletion are explicit and list reordering cannot redirect a path', () => {
  let nodes = normalizeFlowGraph([start(), { id: 'menu', type: 'menu', data: { text: '?', options: [{ label: 'A' }, { label: 'B' }] } }, text('a', 'A'), text('b', 'B')], [])
  nodes = connectFlowPort(nodes, 'menu', 'option:1', 'b')
  nodes = connectFlowPort(nodes, 'menu', 'failureNodeId', '__end')
  assert.equal(advanceGuidedFlow(nodes, [], 'menu', '2', { resumed: true }).responses[0], 'B')
  const reordered = [nodes[0], nodes[3], nodes[2], nodes[1]]
  const clock = { now: new Date('2026-11-03T12:00:00Z') }
  assert.deepEqual(advanceGuidedFlow(nodes, [], 'start', 'hi', clock), advanceGuidedFlow(reordered, [], 'start', 'hi', clock))
  nodes = removeFlowNode(nodes, 'b')
  assert.equal(flowPorts(nodes.find(n => n.id === 'menu'))[1].target, '__end')
  assert.deepEqual(advanceGuidedFlow(nodes, [], 'menu', '2', { resumed: true }).responses, [])
})

test('canvas positions round-trip and malformed positions, reserved IDs and internal jump nodes are rejected', async () => {
  const f = fixture()
  const nodes = f.flow().nodes.map((n, i) => ({ ...n, position: { x: 25 + i * 300, y: 150 } }))
  await f.flows.update('org', 'flow', { expectedRevision: 1, nodes })
  assert.deepEqual(f.flow().nodes, nodes)
  for (const position of [{ x: -1, y: 0 }, { x: 0, y: Infinity }, { x: '10', y: 0 }, { x: 20001, y: 0 }]) await assert.rejects(f.flows.update('org', 'flow', { expectedRevision: 2, nodes: [{ ...nodes[0], position }] }), /positions/)
  await assert.rejects(f.flows.update('org', 'flow', { expectedRevision: 2, nodes: [{ id: '__sf_fake', type: 'start' }] }), /Step IDs/)
  await assert.rejects(f.flows.update('org', 'flow', { expectedRevision: 2, nodes: [{ id: 'jump', type: 'jump' }] }), /Unknown step/)
})

test('business templates instantiate independent unpublished drafts and every catalog graph publishes', async () => {
  const f = fixture()
  for (const template of businessTemplates) {
    const flow = await f.flows.createFromTemplate('org', template.id, {})
    assert.equal(flow.isPublished, false)
    assert.equal(flow.publishedVersionId, null)
    await f.flows.publish('org', flow.id, 1)
  }
  const one = f.flows.templates(); one[0].definition.nodes[0].id = 'edited'
  assert.equal(f.flows.templates()[0].definition.nodes[0].id, 'start')
  await assert.rejects(f.flows.createFromTemplate('org', 'unknown', {}), /not found/)
})

const scenarios = { 'lead-intake': [['Ayesha', 'Ayesha@example.com', 'A quote please']], 'support-triage': [['1', 'ORD-42'], ['2', 'Cannot sign in'], ['3']], 'appointment-request': [['2027-04-15', '2', 'guest@example.com']], 'contact-details': [['Ali', 'ali@example.com']] }
for (const template of businessTemplates) test(`${template.id} simulates its success branches, invalid attempts and each question timeout without writes`, async () => {
  const f = fixture()
  const flow = await f.flows.createFromTemplate('org', template.id, {})
  for (const answers of scenarios[template.id]) {
    let run = await f.flows.test('org', flow.id, 'start')
    const before = f.writes.length
    for (const answer of answers) {
      assert.ok(run.state)
      const timedOut = await f.flows.test('org', flow.id, '', run.state, true)
      assert.equal(timedOut.state, null)
      assert.ok(timedOut.trace.some(t => t.outcome === 'timeout'))
      let invalid = run
      for (let i = 0; i < 3; i++) invalid = await f.flows.test('org', flow.id, '', invalid.state)
      assert.equal(invalid.handover, true)
      run = await f.flows.test('org', flow.id, answer, run.state)
    }
    assert.equal(run.state, null)
    assert.equal(f.writes.length, before)
    if (template.id === 'appointment-request') assert.ok(run.responses.some(s => s.includes('not a confirmed booking')))
  }
})

test('subflows compile into pinned publications, namespace answers, resume after questions and update contacts once', async () => {
  const f = fixture(), child = await childAndCaller(f)
  const publication = f.state.workflowVersion.at(-1)
  assert.equal(publication.definition.schemaVersion, 2)
  assert.equal(publication.definition.sourceNodes[1].type, 'subflow')
  assert.equal(publication.definition.dependencies[0].versionId, child.id)
  assert.equal(publication.definition.nodes.some(n => n.type === 'subflow'), false)
  const run = await f.guided.evaluate('org', 'hello', 'conv', true, 'in-1')
  assert.deepEqual(run.responses, ['What is your name?'])
  const waiting = await f.orchestration.inspect('org', 'conv')
  assert.equal(waiting.session.subflow.name, 'child')
  f.state.chatbotTurn.forEach(t => t.status = 'DELIVERED')
  await f.guided.evaluate('org', 'Sara', 'conv', false, 'in-2')
  assert.equal(f.state.contact[0].name, 'Sara')
  f.state.chatbotTurn.forEach(t => t.status = 'DELIVERED')
  const response = await f.guided.evaluate('org', 'sara@example.com', 'conv', false, 'in-3')
  assert.deepEqual(response.responses, ['Hello Sara at sara@example.com'])
  await f.guided.evaluate('org', 'sara@example.com', 'conv', false, 'in-3')
  assert.equal(f.state.chatbotAnswer.length, 2)
  assert.equal(f.state.chatbotSession[0].variables.person_email, 'sara@example.com')
})

test('child publication, pause and deletion cannot change a waiting caller or its historical simulation and rollback', async () => {
  const f = fixture(); await childAndCaller(f)
  const parentVersion = structuredClone(f.state.workflowVersion.at(-1))
  let run = await f.flows.test('org', 'flow', 'start', null, false, parentVersion.id)
  await f.flows.update('org', 'child', { expectedRevision: 2, nodes: [start('done'), text('done', 'Changed')] })
  await f.flows.publish('org', 'child', 3)
  await f.flows.unpublish('org', 'child')
  await f.flows.delete('org', 'child')
  run = await f.flows.test('org', 'flow', 'Sara', run.state, false, parentVersion.id)
  run = await f.flows.test('org', 'flow', 'sara@example.com', run.state, false, parentVersion.id)
  assert.deepEqual(run.responses, ['Hello Sara at sara@example.com'])
  await f.flows.rollback('org', 'flow', parentVersion.id, 3)
  assert.deepEqual(f.state.workflowVersion.at(-1).definition, parentVersion.definition)
  assert.deepEqual((await f.flows.test('org', 'flow', 'start')).responses, ['What is your name?'])
})

test('subflow errors cannot leak tenant, kind or entity definitions and uncompiled calls fail closed', async () => {
  const f = fixture(); const child = await childAndCaller(f)
  for (const [key, value] of [['orgId', 'other'], ['kind', 'RULE'], ['entityId', 'wrong']]) {
    const saved = f.state.workflowVersion[0][key]; f.state.workflowVersion[0][key] = value
    await assert.rejects(f.flows.test('org', 'flow', 'hi'), /not found/)
    f.state.workflowVersion[0][key] = saved
  }
  assert.throws(() => advanceGuidedFlow([call(child.id)], [], 'call', 'hi'), /compiled/)
})

test('two calls isolate variables and return through their own continuations', async () => {
  const f = fixture(); const child = await childAndCaller(f)
  const nodes = [start('call'), call(child.id, { next: 'second' }), { ...call(child.id, { variablePrefix: 'other' }), id: 'second' }, text('done', '{{answers.person_name}} and {{answers.other_name}}')]
  await f.flows.update('org', 'flow', { expectedRevision: 3, nodes })
  let run = await f.flows.test('org', 'flow', 'hi')
  for (const answer of ['First', 'first@example.com', 'Second', 'second@example.com']) run = await f.flows.test('org', 'flow', answer, run.state)
  assert.deepEqual(run.responses, ['First and Second'])
  assert.equal(run.variables.person_email, 'first@example.com')
  assert.equal(run.variables.other_email, 'second@example.com')
})

test('subflow timeouts and failures hand over without executing the caller continuation', async () => {
  const f = fixture(); await childAndCaller(f)
  const start = await f.flows.test('org', 'flow', 'hi')
  const timeout = await f.flows.test('org', 'flow', '', start.state, true)
  assert.equal(timeout.handover, true)
  assert.equal(timeout.responses.some(s => s.startsWith('Hello')), false)
  let run = start
  for (let i = 0; i < 3; i++) run = await f.flows.test('org', 'flow', '', run.state)
  assert.equal(run.handover, true)
})

test('normal subflow endings return; missing answers on a returning timeout path reject publication', async () => {
  const f = fixture()
  addFlow(f, 'child', [start('q'), { id: 'q', type: 'question', data: { text: 'Email?', answerType: 'email', variableName: 'email', successNodeId: '__end', timeoutNodeId: '__end' } }])
  await f.flows.publish('org', 'child', 1)
  const id = f.state.workflowVersion[0].id
  await f.flows.update('org', 'flow', { expectedRevision: 1, nodes: [start('call'), call(id), text('done', '{{answers.person_email}}')] })
  await assert.rejects(f.flows.publish('org', 'flow', 2), /not collected on every path/)
  await f.flows.update('org', 'flow', { expectedRevision: 2, nodes: [start('call'), call(id), text('done', 'Returned')] })
  const waiting = await f.flows.test('org', 'flow', 'hi')
  assert.deepEqual((await f.flows.test('org', 'flow', '', waiting.state, true)).responses, ['Returned'])
})

test('subflow self references, answer collisions, duplicate prefixes and oversized expansions reject before publishing', async () => {
  const f = fixture(); const child = await childAndCaller(f)
  const base = { id: 'flow', nodes: [start('call'), call(child.id), text('done', 'Done')], edges: [] }
  const resolve = async () => child
  await assert.rejects(compileSubflows({ ...base, id: 'child' }, resolve), /cannot call itself/)
  await assert.rejects(compileSubflows(base, async () => ({ ...child, definition: { ...child.definition, dependencies: [{ flowId: 'flow' }] } })), /cannot call itself/)
  await assert.rejects(compileSubflows({ ...base, nodes: [...base.nodes, { ...call(child.id), id: 'again' }] }, resolve), /different answer prefix/)
  await assert.rejects(compileSubflows({ ...base, nodes: [...base.nodes, { id: 'collision', type: 'question', data: { variableName: 'person_name' } }] }, resolve), /conflicts/)
  await assert.rejects(compileSubflows({ ...base, nodes: [start('call'), call(child.id, { variablePrefix: 'long'.repeat(10) }), text('done', 'Done')] }, resolve), /40 characters/)
  await assert.rejects(compileSubflows(base, async () => ({ ...child, definition: { ...child.definition, nodes: Array.from({ length: 100 }, (_, i) => ({ id: `n${i}`, type: i ? 'text' : 'start' })) } })), /100 steps/)
  await assert.rejects(compileSubflows(base, async () => ({ ...child, definition: { ...child.definition, subflowDepth: 5 } })), /five nesting/)
})

test('reusable-only publications never start from a customer message', async () => {
  const f = fixture()
  await f.flows.update('org', 'flow', { expectedRevision: 1, triggerType: 'manual', triggerValue: null })
  await f.flows.publish('org', 'flow', 2)
  assert.equal(await f.guided.evaluate('org', 'hello', 'conv', true, 'manual'), null)
})

test('nested published subflows retain their answer namespaces and readable source traces', async () => {
  const f = fixture(); await childAndCaller(f)
  const middle = f.state.workflowVersion.at(-1)
  addFlow(f, 'outer', [start('call'), { ...call(middle.id, { flowId: 'flow', variablePrefix: 'outer' }), id: 'call' }, text('done', 'Complete')])
  await f.flows.publish('org', 'outer', 1)
  const compiled = f.state.workflowVersion.at(-1).definition
  assert.equal(compiled.subflowDepth, 2)
  assert.equal(compiled.dependencies.length, 2)
  let run = await f.flows.test('org', 'outer', 'hi')
  assert.ok(run.trace.some(t => t.label === 'child v1 · name' && t.callNodeId === 'call'))
  for (const answer of ['Sara', 'sara@example.com']) run = await f.flows.test('org', 'outer', answer, run.state)
  assert.deepEqual(run.responses, ['Hello Sara at sara@example.com', 'Complete'])
  assert.equal(run.variables.outer_person_email, 'sara@example.com')
})

test('a caller may loop across a subflow question boundary, but expanded automatic loops and overlong turns reject', async () => {
  const f = fixture(); const child = await childAndCaller(f)
  await f.flows.update('org', 'flow', { expectedRevision: 3, nodes: [start('call'), call(child.id, { next: 'call' })] })
  await f.flows.publish('org', 'flow', 4)
  let run = await f.flows.test('org', 'flow', 'hi')
  for (const answer of ['Sara', 'sara@example.com']) run = await f.flows.test('org', 'flow', answer, run.state)
  assert.deepEqual(run.responses, ['What is your name?'])
  const plain = addFlow(f, 'plain', [start('a'), text('a', 'Plain')])
  await f.flows.publish('org', 'plain', 1)
  const plainVersion = f.state.workflowVersion.at(-1)
  await f.flows.update('org', 'flow', { expectedRevision: 5, nodes: [start('call'), call(plainVersion.id, { flowId: plain.id, next: 'call' })] })
  await assert.rejects(f.flows.publish('org', 'flow', 6), /Automatic loop/)
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, type: 'subflow', data: { flowId: plain.id, versionId: plainVersion.id, variablePrefix: `v${i}`, next: i === 8 ? '__end' : `c${i + 1}` } }))
  await f.flows.update('org', 'flow', { expectedRevision: 6, nodes: [start('c0'), ...many] })
  await assert.rejects(f.flows.publish('org', 'flow', 7), /25 automatic steps/)
})
