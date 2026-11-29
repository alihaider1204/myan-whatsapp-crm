require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { of } = require('rxjs')
const { lastValueFrom } = require('rxjs')
const { agentScopeUserId } = require('../src/common/utils/agent-scope.util')
const { ROLES_KEY } = require('../src/common/decorators/roles.decorator')
const { ConversationsController } = require('../src/modules/conversations/conversations.controller')
const { ConversationsService } = require('../src/modules/conversations/conversations.service')
const { ContactsService } = require('../src/modules/contacts/contacts.service')
const { CrmController } = require('../src/modules/crm/crm.controller')
const { CrmService } = require('../src/modules/crm/crm.service')
const { ChatGateway } = require('../src/gateway/chat.gateway')
const { AuditInterceptor } = require('../src/common/interceptors/audit.interceptor')

test('agentScopeUserId scopes human AGENTs only and leaves managers and API keys unscoped', () => {
  assert.equal(agentScopeUserId({ id: 'agent-1', role: 'AGENT' }), 'agent-1')
  assert.equal(agentScopeUserId({ id: 'mgr-1', role: 'MANAGER' }), undefined)
  assert.equal(agentScopeUserId({ id: 'adm-1', role: 'ADMIN' }), undefined)
  assert.equal(agentScopeUserId({ id: 'ceo-1', role: 'OWNER' }), undefined)
  assert.equal(agentScopeUserId({ id: null, role: 'AGENT', isApiKey: true }), undefined)
  assert.equal(agentScopeUserId({ id: 'agent-1', role: 'AGENT', isApiKey: true }), undefined)
  assert.equal(agentScopeUserId(null), undefined)
})

test('ConversationsService.list forces assigneeId and unreadTotal scope for AGENT', async () => {
  const seenWheres = []
  const prisma = {
    conversation: {
      findMany: async ({ where }) => { seenWheres.push({ op: 'findMany', where }); return [] },
      count: async ({ where }) => { seenWheres.push({ op: 'count', where }); return 0 },
    },
  }
  const gateway = { emitToOrg: () => {}, emitToConversationMembers: () => {}, emitToUser: () => {} }
  const service = new ConversationsService(prisma, gateway)

  await service.list('org-1', { assigneeId: 'other-agent', status: 'ALL' }, 'agent-1', 'agent-1')

  const findMany = seenWheres.find(w => w.op === 'findMany')
  assert.equal(findMany.where.assigneeId, 'agent-1')
  const unreadCount = seenWheres.filter(w => w.op === 'count')[1]
  assert.equal(unreadCount.where.assigneeId, 'agent-1')
})

test('ConversationsService.findOne rejects another salesman conversation when scoped', async () => {
  let capturedWhere = null
  const prisma = {
    conversation: {
      findFirst: async ({ where }) => { capturedWhere = where; return null },
    },
  }
  const gateway = { emitToOrg: () => {}, emitToConversationMembers: () => {}, emitToUser: () => {} }
  const service = new ConversationsService(prisma, gateway)

  await assert.rejects(() => service.findOne('org-1', 'conv-2', 'agent-1'), /Conversation not found/)
  assert.equal(capturedWhere.assigneeId, 'agent-1')
})

test('ContactsService.list preserves search OR while applying AGENT scope in AND', async () => {
  let capturedWhere = null
  const prisma = {
    contact: {
      findMany: async ({ where }) => { capturedWhere = where; return [] },
      count: async () => 0,
    },
  }
  const service = new ContactsService(prisma, { add: async () => {} })

  await service.list('org-1', { search: 'acme' }, 'agent-1')

  assert.equal(capturedWhere.orgId, 'org-1')
  assert.equal(capturedWhere.AND.length, 2)
  assert.ok(Array.isArray(capturedWhere.AND[0].OR))
  assert.deepEqual(capturedWhere.AND[1], {
    OR: [
      { conversations: { some: { assigneeId: 'agent-1' } } },
      { leads: { some: { assigneeId: 'agent-1' } } },
    ],
  })
})

test('ContactsService.create by AGENT creates an assigned lead so the contact stays visible', async () => {
  let createdLead = null
  const prisma = {
    contact: { findUnique: async () => null },
    $transaction: async fn => fn({
      contact: { create: async ({ data }) => ({ id: 'c-1', ...data, tags: [] }) },
      contactIdentity: { findUnique: async () => null, create: async () => ({}) },
      lead: { create: async ({ data }) => { createdLead = data; return { id: 'l-1', ...data } } },
    }),
  }
  const service = new ContactsService(prisma, { add: async () => {} })

  await service.create('org-1', { phone: '+971501234567', name: 'MYAN Prospect' }, 'agent-1')
  assert.equal(createdLead.assigneeId, 'agent-1')
  assert.equal(createdLead.contactId, 'c-1')
})

test('CrmService enforces AGENT isolation across leads, deals, and tasks', async () => {
  const captured = {}
  const prisma = {
    lead: {
      findMany: async ({ where }) => { captured.leadsWhere = where; return [] },
      count: async () => 0,
      findFirst: async ({ where }) => { captured.leadFindFirst = where; return null },
      create: async ({ data }) => { captured.leadCreate = data; return { id: 'l-1', ...data } },
    },
    deal: {
      findMany: async ({ where }) => { captured.dealsWhere = where; return [] },
      count: async () => 0,
      groupBy: async ({ where }) => { captured.dealsGroupWhere = where; return [] },
    },
    task: {
      findMany: async ({ where }) => { captured.tasksWhere = where; return [] },
      count: async () => 0,
      create: async ({ data }) => { captured.taskCreate = data; return { id: 't-1', ...data } },
    },
  }
  const service = new CrmService(prisma)

  await service.listLeads('org-1', {}, 'agent-1')
  assert.equal(captured.leadsWhere.assigneeId, 'agent-1')

  await service.createLead('org-1', { title: 'Crane Inquiry', assigneeId: 'other-agent' }, 'agent-1')
  assert.equal(captured.leadCreate.assigneeId, 'agent-1')

  await service.listDeals('org-1', {}, 'agent-1')
  assert.deepEqual(captured.dealsWhere.lead, { assigneeId: 'agent-1' })
  assert.deepEqual(captured.dealsGroupWhere.lead, { assigneeId: 'agent-1' })

  await assert.rejects(() => service.createDeal('org-1', { title: 'Unlinked Deal' }, 'agent-1'), /assigned leads/)

  await service.listTasks('org-1', { assigneeId: 'other-agent' }, 'agent-1', 'agent-1')
  assert.equal(captured.tasksWhere.assigneeId, 'agent-1')

  await service.createTask('org-1', { title: 'Follow up', assigneeId: 'other-agent' }, 'agent-1', 'agent-1')
  assert.equal(captured.taskCreate.assigneeId, 'agent-1')
})

test('Controllers restrict conversation reassignment and CRM deletion to MANAGER+', () => {
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, ConversationsController.prototype.assign), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, CrmController.prototype.deleteLead), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, CrmController.prototype.deleteDeal), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, CrmController.prototype.deleteTask), ['MANAGER'])
})

test('ChatGateway isolates AGENT rooms and conversation joins', async () => {
  const joinedRooms = []
  const prisma = {
    membership: {
      findFirst: async ({ where }) => ({
        id: 'm-1',
        role: where.userId === 'mgr-1' ? 'MANAGER' : 'AGENT',
        presence: 'ONLINE',
        user: { firstName: 'Test', lastName: 'User' },
      }),
    },
    conversation: {
      findFirst: async ({ where }) => (where.assigneeId === 'agent-1' && where.id === 'conv-owned' ? { id: 'conv-owned' } : null),
    },
  }
  const jwt = { verify: token => ({ sub: token, orgId: 'org-1' }) }
  const config = { get: () => 'secret' }
  const gateway = new ChatGateway(jwt, config, prisma)

  const agentClient = {
    handshake: { auth: { token: 'agent-1' }, headers: {} },
    data: {},
    join: async rooms => { joinedRooms.push({ user: 'agent-1', rooms }) },
    emit: () => {},
    disconnect: () => {},
  }
  await gateway.handleConnection(agentClient)
  assert.deepEqual(joinedRooms[0].rooms, ['org:org-1', 'user:agent-1'])

  const mgrClient = {
    handshake: { auth: { token: 'mgr-1' }, headers: {} },
    data: {},
    join: async rooms => { joinedRooms.push({ user: 'mgr-1', rooms }) },
    emit: () => {},
    disconnect: () => {},
  }
  await gateway.handleConnection(mgrClient)
  assert.deepEqual(joinedRooms[1].rooms, ['org:org-1', 'user:mgr-1', 'org:org-1:managers'])

  const denied = await gateway.handleJoinConversation({ conversationId: 'conv-other' }, agentClient)
  assert.equal(denied.event, 'error')
  const allowed = await gateway.handleJoinConversation({ conversationId: 'conv-owned' }, agentClient)
  assert.equal(allowed.event, 'joined')

  const emittedRooms = []
  gateway.server = {
    to: room => {
      const chain = {
        rooms: [room],
        to(next) { this.rooms.push(next); return this },
        emit(event, payload) { emittedRooms.push({ rooms: this.rooms, event, payload }) },
      }
      return chain
    },
  }
  gateway.emitToConversationMembers('org-1', 'agent-1', 'message:inbound', { id: 'm-1' })
  assert.deepEqual(emittedRooms[0].rooms, ['org:org-1:managers', 'user:agent-1'])
})

test('AuditInterceptor records sensitive CSV export GET requests', async () => {
  const logs = []
  const interceptor = new AuditInterceptor({
    auditLog: { create: async ({ data }) => { logs.push(data) } },
  })
  const ctx = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'GET',
        originalUrl: '/api/v1/contacts/export/csv?tag=vip',
        route: { path: '/api/v1/contacts/export/csv' },
        params: {},
        headers: { 'user-agent': 'test' },
        ip: '127.0.0.1',
        user: { id: 'mgr-1', orgId: 'org-1', role: 'MANAGER' },
      }),
    }),
  }
  await lastValueFrom(interceptor.intercept(ctx, { handle: () => of('csv') }))
  assert.equal(logs.length, 1)
  assert.equal(logs[0].action, 'GET')
  assert.equal(logs[0].entity, '/api/v1/contacts/export/csv')
})
