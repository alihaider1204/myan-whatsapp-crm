import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { ConflictException } from '@nestjs/common'
import { assertDraftRevision, PublishingService } from '../publishing/publishing.service'
import { validatePublishedGraph } from './published-graph'
import { compileSubflows } from './subflows'
import { businessTemplates } from './business-templates'
import { parsePriority } from '../orchestration/orchestration.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { optionalString, requiredString } from '../../common/utils/pick.util'
import { advanceGuidedFlow, Answers, GuidedNode, validateQuestion } from './guided-flow'
import { GuidedSessionsService } from './guided-sessions.service'
export { matchesKeyword } from './guided-flow'

export type ChatbotResult = {
  responses: string[]
  handover: boolean
  turnId?: string
}

type FlowNode = GuidedNode

type BotState = { flowId: string; nodeId: string; at: string; retries?: number; variables?: Answers; expiresAt?: string; draftRevision?: number; versionId?: string }

const NODE_TYPES = ['start', 'text', 'menu', 'question', 'condition', 'handover', 'subflow']
const TRIGGER_TYPES = ['keyword', 'exact', 'all', 'manual']

@Injectable()
export class ChatbotService {
  constructor(private prisma: PrismaService, @Optional() private sessions?: GuidedSessionsService, @Optional() private publishing?: PublishingService) {}
  private publisher() { return this.publishing || new PublishingService(this.prisma) }

  async list(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const where = { orgId, ...(typeof query?.search === 'string' && query.search.trim() ? { name: { contains: query.search.trim().slice(0, 120), mode: 'insensitive' as const } } : {}), ...(query?.reusable === 'true' ? { publishedVersionId: { not: null } } : {}) }
    const [data, total] = await Promise.all([
      this.prisma.chatbotFlow.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip, take }),
      this.prisma.chatbotFlow.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async findOne(orgId: string, id: string) {
    const flow = await this.prisma.chatbotFlow.findFirst({ where: { id, orgId } })
    if (!flow) throw new NotFoundException('Flow not found')
    return flow
  }

  private parse(body: any, partial: boolean) {
    const data: Record<string, any> = {}
    if (!partial || body?.priority !== undefined) data.priority = parsePriority(body?.priority, 100)
    if (body?.name !== undefined || !partial) data.name = requiredString(body?.name, 'Flow name', 120)
    if (body?.description !== undefined) data.description = optionalString(body.description, 500)
    if (body?.triggerType !== undefined || !partial) {
      const t = String(body?.triggerType || 'keyword').toLowerCase()
      if (!TRIGGER_TYPES.includes(t)) throw new BadRequestException('Trigger must be keyword, exact, all or manual')
      data.triggerType = t
    }
    if (body?.triggerValue !== undefined) data.triggerValue = optionalString(body.triggerValue, 1000)
    if (data.triggerType && !['all', 'manual'].includes(data.triggerType) && !partial && !data.triggerValue) {
      throw new BadRequestException('Enter at least one trigger keyword')
    }
    if (body?.nodes !== undefined) data.nodes = this.validateNodes(body.nodes)
    if (body?.edges !== undefined) {
      if (!Array.isArray(body.edges) || body.edges.length > 300) throw new BadRequestException('Invalid connections')
      data.edges = body.edges
        .map((e: any) => {
          if (!e || typeof e.source !== 'string' || typeof e.target !== 'string' || (e.sourceHandle !== undefined && typeof e.sourceHandle !== 'string')) throw new BadRequestException('Invalid connection')
          return e
        })
        .map((e: any) => ({ id: String(e.id || `${e.source}-${e.target}`), source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined }))
    }
    return data
  }

  private validateNodes(nodes: any, publishing = false, compiled = false): FlowNode[] {
    if (!Array.isArray(nodes) || (publishing && !nodes.length)) throw new BadRequestException('A flow needs at least one step')
    if (nodes.length > 100) throw new BadRequestException('A flow can have at most 100 steps')
    const ids = new Set<string>()
    for (const n of nodes) {
      if (!n || typeof n.id !== 'string' || !n.id || ['__end', '__team'].includes(n.id)) throw new BadRequestException('Every step needs an id; __end and __team are reserved')
      if (n.id.length > 120 || (!compiled && n.id.startsWith('__sf_'))) throw new BadRequestException('Step IDs must be at most 120 characters and cannot start with __sf_')
      if (ids.has(n.id)) throw new BadRequestException(`Duplicate step id "${n.id}"`)
      ids.add(n.id)
      if (!NODE_TYPES.includes(n.type) && !(compiled && n.type === 'jump')) throw new BadRequestException(`Unknown step type "${n.type}"`)
      if (n.position !== undefined && (!n.position || !Number.isFinite(n.position.x) || !Number.isFinite(n.position.y) || n.position.x < 0 || n.position.y < 0 || n.position.x > 20000 || n.position.y > 20000)) throw new BadRequestException('Step positions must be numbers between 0 and 20000')
      if (n.data !== undefined && (!n.data || typeof n.data !== 'object' || Array.isArray(n.data))) throw new BadRequestException('Step settings must be an object')
      if (n.type === 'subflow') for (const key of ['flowId', 'versionId', 'variablePrefix']) {
        if ((publishing && !n.data?.[key]) || (n.data?.[key] !== undefined && (typeof n.data[key] !== 'string' || n.data[key].length > 100))) throw new BadRequestException('Subflows need a flow, published version and answer prefix')
      }
      for (const key of ['text', 'fallbackText', 'keyword']) if (n.data?.[key] !== undefined && typeof n.data[key] !== 'string') throw new BadRequestException(`${key} must be text`)
      if (publishing && ['text', 'menu', 'question'].includes(n.type) && (typeof n.data?.text !== 'string' || !n.data.text.trim())) {
        throw new BadRequestException('Message steps need text')
      }
      if (String(n.data?.text || '').length > 4000) throw new BadRequestException('A message can be at most 4000 characters')
      if (publishing && ['question', 'menu', 'condition'].includes(n.type)) validateQuestion(n)
      if (n.type === 'menu' && n.data?.options?.length > 10) throw new BadRequestException('Menus support at most 10 options')
      if (n.type === 'menu' && ((n.data?.options !== undefined && !Array.isArray(n.data.options)) || (publishing && !n.data?.options?.length))) {
        throw new BadRequestException('Menus need at least one option')
      }
      if (n.type === 'menu' && (n.data?.options || []).some((option: any) =>
        !option || typeof option.label !== 'string' || (publishing && !option.label.trim()) || option.label.length > 100 ||
        (option.keywords !== undefined && (typeof option.keywords !== 'string' || option.keywords.length > 500)) ||
        (option.next !== undefined && typeof option.next !== 'string')
      )) {
        throw new BadRequestException('Every menu option needs a text label and valid keywords and connection')
      }
    }
    return nodes
  }

  async create(orgId: string, body: any) {
    const data = this.parse(body, false)
    return this.prisma.chatbotFlow.create({
      data: {
        orgId,
        name: data.name,
        description: data.description ?? null,
        triggerType: data.triggerType,
        triggerValue: data.triggerValue ?? null,
        nodes: data.nodes ?? [{ id: 'start', type: 'start' }, { id: 'welcome', type: 'text', data: { text: 'Hello! How can I help you?' } }],
        edges: data.edges ?? [],
        isPublished: false,
        priority: data.priority,
      },
    })
  }

  async update(orgId: string, id: string, body: any) {
    const data = this.parse(body, true)
    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'FLOW', orgId, id)
      assertDraftRevision(current, body?.expectedRevision)
      await tx.chatbotFlow.update({ where: { id }, data: { ...data, hasDraft: true, draftRevision: { increment: 1 } } })
    })
    return this.findOne(orgId, id)
  }

  private publishedDefinition(flow: any, compiled = false) {
    this.validateNodes(flow.nodes, true, compiled)
    this.validateConnections(flow.nodes as any[], (flow.edges as any[]) || [])
    if (!TRIGGER_TYPES.includes(flow.triggerType) || (!['all', 'manual'].includes(flow.triggerType) && !flow.triggerValue?.trim())) throw new BadRequestException('Add valid trigger keywords before publishing')
    return { schemaVersion: flow.sourceNodes ? 2 : 1, name: flow.name, description: flow.description || null, priority: parsePriority(flow.priority, 100), triggerType: flow.triggerType, triggerValue: flow.triggerValue || null, nodes: flow.nodes, edges: flow.edges || [], ...(flow.sourceNodes ? { sourceNodes: flow.sourceNodes, sourceEdges: flow.sourceEdges, dependencies: flow.dependencies, subflowDepth: flow.subflowDepth } : {}) }
  }

  private async compile(orgId: string, flow: any, db: any = this.prisma) {
    this.validateNodes(flow.nodes, true)
    this.validateConnections(flow.nodes, flow.edges || [], false)
    return { ...flow, ...await compileSubflows(flow, (flowId, versionId) => this.publisher().get(orgId, 'FLOW', flowId, versionId, db)) }
  }

  async publish(orgId: string, id: string, expectedRevision?: number, actorId?: string) {
    this.publishedDefinition(await this.compile(orgId, await this.findOne(orgId, id)), true)
    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'FLOW', orgId, id)
      assertDraftRevision(current, expectedRevision)
      await this.publisher().append(tx, 'FLOW', current, this.publishedDefinition(await this.compile(orgId, current, tx), true), actorId)
    })
    return this.findOne(orgId, id)
  }

  async unpublish(orgId: string, id: string) {
    await this.prisma.$transaction(async tx => {
      await this.publisher().lock(tx, 'FLOW', orgId, id)
      await tx.chatbotFlow.update({ where: { id }, data: { isPublished: false } })
      await tx.chatbotSession.updateMany({ where: { orgId, flowId: id, status: 'WAITING' }, data: { status: 'CANCELLED' } })
      await tx.chatbotTurn.updateMany({ where: { orgId, status: 'PENDING', result: { path: ['flowId'], equals: id } }, data: { status: 'CANCELLED' } })
    })
    return this.findOne(orgId, id)
  }

  async versions(orgId: string, id: string, query: any) { await this.findOne(orgId, id); return this.publisher().list(orgId, 'FLOW', id, query) }
  async version(orgId: string, id: string, versionId: string) { await this.findOne(orgId, id); return this.publisher().get(orgId, 'FLOW', id, versionId) }
  async rollback(orgId: string, id: string, versionId: string, expectedRevision: number, actorId?: string) {
    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'FLOW', orgId, id)
      assertDraftRevision(current, expectedRevision)
      const version = await this.publisher().get(orgId, 'FLOW', id, versionId, tx)
      await this.publisher().append(tx, 'FLOW', current, this.publishedDefinition(version.definition, true), actorId, version.id)
    })
    return this.findOne(orgId, id)
  }

  private validateConnections(nodes: FlowNode[], edges: any[], variables = true) {
    const ids = new Set(nodes.map(node => node.id))
    if (nodes.filter(node => node.type === 'start').length !== 1) throw new BadRequestException('A published flow needs exactly one start step')
    const target = (id: unknown) => {
      if (id !== undefined && id !== null && id !== '' && id !== '__end' && (typeof id !== 'string' || !ids.has(id))) throw new BadRequestException(`Connection points to a missing step: ${String(id)}`)
    }
    for (const node of nodes) {
      target(node.next); target(node.data?.next)
      target(node.data?.yesNodeId); target(node.data?.noNodeId)
      target(node.data?.successNodeId); target(node.data?.failureNodeId); target(node.data?.timeoutNodeId)
      for (const option of node.data?.options || []) target(option.next)
    }
    for (const edge of edges) { target(edge?.source); target(edge?.target) }
    validatePublishedGraph(nodes, edges, { variables })
  }

  templates() { return structuredClone(businessTemplates) }

  async createFromTemplate(orgId: string, templateId: string, body: any) {
    const template = businessTemplates.find(t => t.id === templateId)
    if (!template) throw new NotFoundException('Business template not found')
    const definition = structuredClone(template.definition)
    this.publishedDefinition(definition)
    return this.create(orgId, { ...definition, ...(body?.name !== undefined ? { name: body.name } : {}) })
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.chatbotFlow.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Flow not found')
    return { message: 'Flow deleted' }
  }

  /** Simulates a flow for the builder's test panel without sending anything. */
  async test(orgId: string, id: string, message: string, state?: BotState | null, timeout = false, versionId?: string) {
    const parent = await this.findOne(orgId, id)
    const version = versionId ? await this.publisher().get(orgId, 'FLOW', id, versionId) : null
    const flow: any = version ? version.definition : await this.compile(orgId, parent)
    this.validateNodes(flow.nodes, true, true)
    this.validateConnections(flow.nodes, flow.edges || [])
    const nodes = (flow.nodes as any[]) || []
    const edges = (flow.edges as any[]) || []
    const resume = state?.flowId === id ? state : null
    if (resume && ((resume.versionId || undefined) !== versionId || (!versionId && resume.draftRevision !== undefined && resume.draftRevision !== parent.draftRevision))) throw new ConflictException('The simulated definition changed. Restart the test')
    if (resume && (typeof resume.nodeId !== 'string' || !nodes.some(node => node.id === resume.nodeId))) throw new BadRequestException('Invalid simulated flow step')
    if (resume?.expiresAt && (typeof resume.expiresAt !== 'string' || !Number.isFinite(Date.parse(resume.expiresAt)) || resume.expiresAt.length > 40)) throw new BadRequestException('Invalid simulated question deadline')
    if (timeout && !resume) throw new BadRequestException('Start a question before testing a timeout')
    const variables: Answers = {}
    for (const [key, value] of Object.entries(resume?.variables || {})) {
      if (Object.keys(variables).length >= 100 || key.length > 40 || (typeof value !== 'string' && typeof value !== 'number') || (typeof value === 'string' && value.length > 1000) || (typeof value === 'number' && !Number.isFinite(value))) throw new BadRequestException('Invalid simulated answer variables')
      if (!/^(?!constructor$|prototype$)[a-z][a-z0-9_]{0,39}$/.test(key)) throw new BadRequestException('Invalid simulated answer variable name')
      Object.defineProperty(variables, key, { value, enumerable: true, writable: true, configurable: true })
    }
    const run = advanceGuidedFlow(nodes, edges, resume?.nodeId || nodes.find(n => n.type === 'start')?.id || nodes[0]?.id, message.slice(0, 4096), { resumed: !!resume, retries: Math.min(5, Math.max(0, Number(resume?.retries) || 0)), variables, expiresAt: resume?.expiresAt, timeout })
    return {
      responses: run.responses,
      handover: run.handover,
      variables: run.variables, trace: run.trace,
      definition: version ? { source: 'version', id: version.id, number: version.number } : { source: 'draft', revision: parent.draftRevision },
      state: run.waitNodeId ? { flowId: id, nodeId: run.waitNodeId, at: new Date().toISOString(), expiresAt: run.expiresAt, variables: run.variables, retries: run.retries, versionId, draftRevision: parent.draftRevision } : null,
    }
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Runtime
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  async evaluate(orgId: string, message: string, conversationId: string, isNewSession = false, eventId?: string): Promise<ChatbotResult | null> {
    if (!this.sessions) return null
    return this.sessions.evaluate(orgId, message, conversationId, isNewSession, eventId)
  }

  async expireDue() { await this.sessions?.expireDue() }
  async cancel(orgId: string, conversationId: string) { return this.sessions?.cancel(orgId, conversationId) }
}
