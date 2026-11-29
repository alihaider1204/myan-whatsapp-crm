import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { advanceGuidedFlow, Answers, GuidedNode, matchesKeyword } from './guided-flow'
import { OrchestrationService } from '../orchestration/orchestration.service'
import { executionDefinition, liveDefinition } from '../publishing/definitions'

@Injectable()
export class GuidedSessionsService {
  private logger = new Logger(GuidedSessionsService.name)
  constructor(private prisma: PrismaService, @Optional() private orchestration?: OrchestrationService) {}

  async evaluate(orgId: string, message: string, conversationId: string, isNew = false, eventId?: string, timeout = false) {
    return this.prisma.$transaction(async tx => {
      if (this.orchestration) await this.orchestration.lock(tx, orgId, conversationId)
      // Replies, timeouts and duplicate deliveries advance under the same row lock.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM conversations WHERE id = ${conversationId} AND "orgId" = ${orgId} FOR UPDATE`
      if (!locked.length) return null
      const eventKey = timeout ? null : `message:${eventId || randomUUID()}`
      if (eventKey && await tx.chatbotTurn.findUnique({ where: { orgId_eventKey: { orgId, eventKey } } })) return null
      const conv = await tx.conversation.findFirst({ where: { id: conversationId, orgId }, include: { contact: { select: { orgId: true, subscribed: true } } } })
      if (!conv) return null
      if (conv.contact.orgId !== orgId) throw new BadRequestException('Conversation contact is not in this workspace')
      const meta = (conv.metadata as any) || {}
      let session = await tx.chatbotSession.findUnique({ where: { conversationId } })
      if ((conv.automationMode && conv.automationMode !== 'AUTO') || meta.botEnabled === false || meta.botHandoverAt || meta.botPausedAt || !conv.contact.subscribed || !['OPEN', 'PENDING'].includes(conv.status)) {
        if (session?.status === 'WAITING') await tx.chatbotSession.update({ where: { id: session.id }, data: { status: 'CANCELLED' } })
        return null
      }
      const now = new Date()
      const parents = await tx.chatbotFlow.findMany({ where: { orgId, isPublished: true }, orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }] })
      const flows = (await Promise.all(parents.map(async parent => {
        const definition = await liveDefinition(tx, 'FLOW', parent)
        return definition ? { ...parent, ...definition } : null
      }))).filter(Boolean).sort((a, b) => b.priority - a.priority || a.createdAt?.getTime() - b.createdAt?.getTime() || a.id.localeCompare(b.id))
      // Preserve unexpired menus from the earlier metadata-based runtime.
      if (!session && meta.botState) {
        const old = meta.botState
        const legacyFlow = flows.find(flow => flow.id === old.flowId)
        const legacyNode = (legacyFlow?.nodes as unknown as GuidedNode[] | undefined)?.find(node => node.id === old.nodeId)
        const deadline = Date.parse(old.at) + 30 * 60_000
        if (legacyFlow && legacyNode && ['menu', 'condition'].includes(legacyNode.type) && Number.isFinite(deadline) && deadline > now.getTime()) {
          session = await tx.chatbotSession.create({ data: { orgId, conversationId, flowId: legacyFlow.id, version: legacyFlow.publishedAt || legacyFlow.updatedAt, publishedVersionId: legacyFlow.publishedVersionId, versionNumber: legacyFlow.versionNumber, nodeId: legacyNode.id, waitToken: randomUUID(), retries: Math.min(2, Math.max(0, Number(old.retries) || 0)), variables: {}, expiresAt: new Date(deadline), deadlineReady: true } })
        }
      }
      const original = session?.status === 'WAITING' ? parents.find(f => f.id === session.flowId) : null
      const pinned = original && await executionDefinition(tx, 'FLOW', session, original)
      let flow: any = pinned ? { ...original, ...pinned } : undefined
      if (session?.status === 'WAITING' && !flow) {
        await tx.chatbotSession.update({ where: { id: session.id }, data: { status: 'CANCELLED' } })
        return null // Pausing/deleting never redirects a pending answer into another flow.
      }
      const resumed = !!flow
      const timeoutKey = session ? `timeout:${session.id}:${session.waitToken}` : null
      if (timeout && (!resumed || !session.deadlineReady || session.expiresAt > now)) return null
      if (!flow) {
        if (timeout) return null
        const values = (value: string | null) => String(value || '').split(',').map(v => v.trim()).filter(Boolean)
        const rank = { exact: 0, keyword: 1, all: 2 }
        flow = flows.filter(f => f.triggerType === 'exact' ? values(f.triggerValue).some(v => v.toLowerCase() === message.trim().toLowerCase()) :
          f.triggerType === 'keyword' ? values(f.triggerValue).some(v => matchesKeyword(message, v)) : isNew && f.triggerType === 'all')
          .sort((a, b) => (b.priority || 0) - (a.priority || 0) || rank[a.triggerType] - rank[b.triggerType])[0]
      }
      if (!flow) return null
      const ownerId = session?.id || randomUUID()
      if (this.orchestration && !resumed && conv.automationOwnerKind === 'GUIDED' &&
        await tx.chatbotTurn.findFirst({ where: { orgId, conversationId, status: 'PENDING' } })) return null
      const owner = this.orchestration ? await this.orchestration.claim(tx, conv, 'GUIDED', ownerId, flow.priority) : null
      if (this.orchestration && !owner) return null
      const nodes = flow.nodes as unknown as GuidedNode[]
      const startId = resumed ? session.nodeId : nodes.find(n => n.type === 'start')?.id || nodes[0]?.id
      if (!startId || !nodes.some(n => n.id === startId)) throw new BadRequestException('The active flow step no longer exists')
      const result = advanceGuidedFlow(nodes, (flow.edges as any[]) || [], startId, message, {
        resumed, retries: resumed ? session.retries : 0, variables: resumed ? session.variables as Answers : {},
        expiresAt: resumed && session.deadlineReady ? session.expiresAt.toISOString() : null, timeout, now,
      })
      if (result.accepted && resumed) {
        await tx.chatbotAnswer.create({ data: { orgId, sessionId: session.id, waitToken: session.waitToken, nodeId: result.accepted.nodeId, variableName: result.accepted.variableName, value: result.accepted.value } })
        if (result.accepted.contactField) {
          const limits = { name: 120, email: 254, city: 100, country: 100 }
          const value = String(result.accepted.value)
          if (value.length > limits[result.accepted.contactField]) throw new BadRequestException('This answer is too long for the selected contact field')
          const changed = await tx.contact.updateMany({ where: { id: conv.contactId, orgId }, data: { [result.accepted.contactField]: value } })
          if (!changed.count) throw new BadRequestException('Contact is no longer in this workspace')
        }
      }
      const waitingSameStep = resumed && result.retries > 0 && result.waitNodeId === session.nodeId
      const data = {
        orgId, flowId: flow.id, version: resumed ? session.version : flow.publishedAt || flow.updatedAt, publishedVersionId: flow.publishedVersionId, versionNumber: flow.versionNumber,
        generation: owner?.generation ?? null, nodeId: result.waitNodeId || startId,
        waitToken: waitingSameStep ? session.waitToken : randomUUID(), retries: result.retries, variables: result.variables,
        sequence: (session?.sequence || 0) + 1, deadlineReady: waitingSameStep ? session.deadlineReady : false,
        expiresAt: result.expiresAt ? new Date(result.expiresAt) : now, status: result.waitNodeId ? 'WAITING' : result.handover ? 'HANDOVER' : 'COMPLETED',
      }
      session = await tx.chatbotSession.upsert({ where: { conversationId }, create: { id: ownerId, conversationId, ...data }, update: data })
      if (result.handover) await tx.conversation.update({ where: { id: conversationId }, data: { ...(this.orchestration && { automationMode: 'HUMAN' }), metadata: { ...meta, botState: null, botHandoverAt: now.toISOString() } } })
      else if (meta.botState) await tx.conversation.update({ where: { id: conversationId }, data: { metadata: { ...meta, botState: null } } })
      const turn = await tx.chatbotTurn.create({ data: {
        orgId, conversationId, eventKey: eventKey || timeoutKey, sequence: data.sequence,
        result: JSON.parse(JSON.stringify({ responses: result.responses, trace: result.trace, handover: result.handover, flowId: flow.id, ownerId: session.id, generation: owner?.generation, version: data.version.toISOString(), publishedVersionId: flow.publishedVersionId, versionNumber: flow.versionNumber, waitToken: result.waitNodeId && !waitingSameStep ? session.waitToken : null, timeoutMinutes: nodes.find(node => node.id === result.waitNodeId)?.data?.timeoutMinutes || 30 })),
        status: result.responses.length || result.handover ? 'PENDING' : 'DELIVERED',
      } })
      return { responses: result.responses, handover: result.handover, turnId: turn.id }
    })
  }

  async expireDue() {
    const due = await this.prisma.chatbotSession.findMany({ where: { status: 'WAITING', deadlineReady: true, expiresAt: { lte: new Date() } }, select: { orgId: true, conversationId: true }, orderBy: { expiresAt: 'asc' }, take: 100 })
    for (const session of due) {
      // One invalid flow must not block other customers' deadline handling.
      await this.evaluate(session.orgId, '', session.conversationId, false, undefined, true).catch(async error => {
        await this.prisma.chatbotSession.updateMany({ where: { conversationId: session.conversationId, orgId: session.orgId, status: 'WAITING', expiresAt: { lte: new Date() } }, data: { status: 'FAILED' } })
        this.logger.warn(`Question timeout failed: ${error?.message}`)
      })
    }
  }

  async cancel(orgId: string, conversationId: string, scopedAgentId?: string) {
    if (this.orchestration) return this.orchestration.control(orgId, conversationId, 'STOPPED', scopedAgentId, false, scopedAgentId)
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${conversationId} AND "orgId" = ${orgId} FOR UPDATE`
      const conv = await tx.conversation.findFirst({ where: { id: conversationId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) } })
      if (!conv) throw new NotFoundException('Conversation not found')
      await tx.conversation.update({ where: { id: conversationId }, data: { metadata: { ...((conv.metadata as any) || {}), botState: null, botPausedAt: new Date().toISOString() } } })
      const session = await tx.chatbotSession.updateMany({ where: { conversationId, orgId, status: 'WAITING' }, data: { status: 'CANCELLED' } })
      await tx.chatbotTurn.updateMany({ where: { conversationId, orgId, status: 'PENDING' }, data: { status: 'CANCELLED' } })
      return { cancelled: session.count > 0 }
    })
  }

  async inspect(orgId: string, conversationId: string, scopedAgentId?: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, orgId, ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
      select: { id: true },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    const [session, turns] = await Promise.all([
      this.prisma.chatbotSession.findFirst({ where: { conversationId, orgId } }),
      this.prisma.chatbotTurn.findMany({ where: { conversationId, orgId }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, nextResponse: true, attempts: true, error: true, createdAt: true } }),
    ])
    return { session, turns }
  }
}
