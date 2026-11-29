const { PublishingService } = require('../src/modules/publishing/publishing.service')
const { ChatbotService } = require('../src/modules/chatbot/chatbot.service')
const { AutomationService } = require('../src/modules/automation/automation.service')
const { GuidedSessionsService } = require('../src/modules/chatbot/guided-sessions.service')
const { AutomationEngineService } = require('../src/modules/automation/automation-engine.service')
const { AutomationWaitsService } = require('../src/modules/automation/automation-waits.service')
const { OrchestrationService } = require('../src/modules/orchestration/orchestration.service')
const { MessagesService } = require('../src/modules/messages/messages.service')

const nodes = (name = 'v1') => [{ id: 'start', type: 'start' }, { id: 'email', type: 'question', data: { text: `Email ${name}?`, variableName: 'email', answerType: 'email', successNodeId: 'done' } }, { id: 'done', type: 'text', data: { text: `${name}: {{answers.email}}`, next: '__end' } }]

function fixture() {
  let serial = 0, signalId = 0n
  const state = {
    chatbotFlow: [{ id: 'flow', orgId: 'org', name: 'Flow', priority: 100, draftRevision: 1, publishedVersionId: null, publishedVersion: 0, hasDraft: true, isPublished: false, triggerType: 'all', triggerValue: null, nodes: nodes(), edges: [], createdAt: new Date(), updatedAt: new Date() }],
    automation: [{ id: 'rule', orgId: 'org', name: 'Rule', priority: 50, draftRevision: 1, publishedVersionId: null, publishedVersion: 0, hasDraft: true, isActive: false, conditions: { mode: 'all', rules: [] }, cooldownMinutes: 0, recheckConditions: false, createdAt: new Date(), updatedAt: new Date() }],
    automationTrigger: [{ id: 'trigger', automationId: 'rule', type: 'NEW_CONVERSATION', config: {} }],
    automationAction: [{ id: 'action', automationId: 'rule', type: 'CREATE_TASK', sortOrder: 0, delayMinutes: 0, config: { title: 'v1' } }],
    workflowVersion: [], automationRun: [], automationWait: [], automationSignal: [], chatbotSession: [], chatbotTurn: [], chatbotAnswer: [], message: [], sequenceEnrollment: [],
    conversation: [{ id: 'conv', orgId: 'org', contactId: 'contact', channel: 'whatsapp', status: 'OPEN', metadata: {}, automationMode: 'AUTO', automationGeneration: 0, automationOwnerKind: null, automationOwnerId: null }],
    contact: [{ id: 'contact', orgId: 'org', name: 'Customer', country: 'Pakistan', subscribed: true }],
    organization: [{ id: 'org', timezone: 'Asia/Karachi', businessHours: null }], membership: [{ orgId: 'org', userId: 'agent', status: 'ACTIVE' }],
  }
  const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true
    if (key === 'orgId_eventKey' || key === 'runId_actionIndex') return matches(row, value)
    if (key === 'run') return state.automationRun.some(run => run.id === row.runId && matches(run, value))
    if (key === 'org') return !state.automationWait.some(wait => wait.orgId === row.orgId && wait.status === 'WAITING')
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if (value.path) return value.path.reduce((v, part) => v?.[part], row[key]) === value.equals
      return Object.entries(value).every(([op, expected]) => op === 'in' ? expected.includes(row[key]) : op === 'not' ? row[key] !== expected : op === 'gt' ? row[key] > expected : op === 'lt' ? row[key] < expected : op === 'lte' ? row[key] <= expected : false)
    }
    return row[key] === value
  })
  const hydrate = (model, row) => model === 'conversation' ? { ...row, contact: state.contact.find(c => c.id === row.contactId) } : model === 'automation' ? { ...row, triggers: state.automationTrigger.filter(t => t.automationId === row.id), actions: state.automationAction.filter(a => a.automationId === row.id).sort((a, b) => a.sortOrder - b.sortOrder) } : row
  const patch = (row, data) => { for (const [key, value] of Object.entries(data)) row[key] = value && typeof value === 'object' && 'increment' in value ? row[key] + value.increment : structuredClone(value); row.updatedAt = new Date() }
  const writes = [], jobs = []
  const db = { $queryRaw: async sql => String(sql).includes('clock_timestamp') ? [{ now: new Date() }] : [{ id: 'conv' }] }
  for (const model of Object.keys(state)) {
    const findMany = async ({ where, orderBy, skip = 0, take } = {}) => {
      const rows = state[model].filter(row => matches(row, where))
      if (orderBy) rows.sort((a, b) => {
        for (const sort of Array.isArray(orderBy) ? orderBy : [orderBy]) {
          const [key, direction] = Object.entries(sort)[0]
          if (a[key] < b[key]) return direction === 'desc' ? 1 : -1
          if (a[key] > b[key]) return direction === 'desc' ? -1 : 1
        }
        return 0
      })
      return rows.slice(skip, take === undefined ? undefined : skip + take).map(row => structuredClone(hydrate(model, row)))
    }
    db[model] = {
      findMany, findFirst: async args => (await findMany(args))[0] || null, findUnique: async args => (await findMany(args))[0] || null,
      count: async ({ where } = {}) => state[model].filter(row => matches(row, where)).length,
      create: async ({ data }) => {
        const row = { id: model === 'automationSignal' ? ++signalId : `${model}-${++serial}`, createdAt: new Date(), updatedAt: new Date(), status: model === 'automationWait' ? 'WAITING' : 'PENDING', nextAction: 0, nextResponse: 0, attempts: 0, nextAttemptAt: new Date(0), ...(model === 'chatbotFlow' ? { draftRevision: 1, hasDraft: true, publishedVersion: 0, publishedVersionId: null } : {}), ...structuredClone(data) }
        state[model].push(row); writes.push(model); return structuredClone(hydrate(model, row))
      },
      update: async ({ where, data }) => { if (model === 'workflowVersion') throw new Error('Published versions cannot be updated'); const row = state[model].find(row => matches(row, where)); if (!row) throw new Error(`Missing ${model}`); patch(row, data); writes.push(model); return structuredClone(hydrate(model, row)) },
      updateMany: async ({ where, data }) => { if (model === 'workflowVersion') throw new Error('Published versions cannot be updated'); const rows = state[model].filter(row => matches(row, where)); rows.forEach(row => patch(row, data)); if (rows.length) writes.push(model); return { count: rows.length } },
      deleteMany: async ({ where }) => { const previous = state[model]; state[model] = previous.filter(row => !matches(row, where)); writes.push(model); return { count: previous.length - state[model].length } },
      createMany: async ({ data }) => { for (const row of data) await db[model].create({ data: row }); return { count: data.length } },
      upsert: async ({ where, create, update }) => state[model].some(row => matches(row, where)) ? db[model].update({ where, data: update }) : db[model].create({ data: create }),
    }
  }
  let previous = Promise.resolve()
  db.$transaction = callback => {
    const result = previous.then(async () => {
      const before = structuredClone(state)
      try { return await callback(db) } catch (error) { Object.assign(state, before); throw error }
    })
    previous = result.catch(() => {})
    return result
  }
  const publisher = new PublishingService(db), orchestration = new OrchestrationService(db)
  const guided = new GuidedSessionsService(db, orchestration)
  const flows = new ChatbotService(db, guided, publisher), rules = new AutomationService(db, publisher)
  const waits = new AutomationWaitsService(db)
  const engine = new AutomationEngineService(db, {}, { add: async (...args) => jobs.push(args) }, undefined, undefined, waits, orchestration)
  const messages = new MessagesService(db, { emitToOrg: () => {}, emitToConversation: () => {} }, {}, {}, {}, undefined, undefined, undefined, undefined, undefined, undefined, undefined, orchestration)
  return { db, state, writes, jobs, publisher, orchestration, guided, flows, rules, waits, engine, messages, flow: () => state.chatbotFlow[0], rule: () => state.automation[0], conv: () => state.conversation[0] }
}
module.exports = { fixture, nodes }
