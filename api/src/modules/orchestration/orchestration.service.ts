import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { executionDefinition } from '../publishing/definitions'

export type Owner = { kind: 'GUIDED' | 'RULE' | 'SEQUENCE'; id: string; generation: number; handover?: boolean }
export class AutomationSuppressed extends ConflictException {
  constructor() { super('Conversation automation is paused or another flow has priority') }
}
export function parsePriority(value: unknown, fallback: number) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1000) throw new BadRequestException('Priority must be a whole number from 0 to 1000')
  return value
}

@Injectable()
export class OrchestrationService {
  constructor(private prisma: PrismaService, @Optional() private gateway?: ChatGateway) {}

  async lock(tx: Prisma.TransactionClient, orgId: string, id: string) {
    // Keep the same order as durable waits and source message transactions.
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
    await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${id} AND "orgId" = ${orgId} FOR UPDATE`
    const conv = await tx.conversation.findFirst({ where: { id, orgId }, include: { contact: true } })
    if (!conv || conv.contact.orgId !== orgId) throw new NotFoundException('Conversation not found')
    return conv
  }

  private enabled(conv: any) {
    const meta = conv.metadata || {}
    return (conv.automationMode || 'AUTO') === 'AUTO' && meta.botEnabled !== false && !meta.botPausedAt && !meta.botHandoverAt &&
      conv.contact.subscribed && ['OPEN', 'PENDING'].includes(conv.status)
  }

  private async cancelOwner(tx: Prisma.TransactionClient, conv: any, reason: string) {
    if (conv.automationOwnerKind === 'GUIDED') {
      await tx.chatbotSession.updateMany({ where: { orgId: conv.orgId, conversationId: conv.id, status: 'WAITING' }, data: { status: 'CANCELLED' } })
      await tx.chatbotTurn.updateMany({ where: { orgId: conv.orgId, conversationId: conv.id, status: 'PENDING' }, data: { status: 'CANCELLED' } })
    } else if (conv.automationOwnerKind === 'RULE') {
      await tx.automationRun.updateMany({ where: { id: conv.automationOwnerId, orgId: conv.orgId, status: { in: ['PENDING', 'FAILED', 'WAITING'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: reason } })
      await tx.automationWait.updateMany({ where: { runId: conv.automationOwnerId, orgId: conv.orgId, status: 'WAITING' }, data: { status: 'CANCELLED', outcome: 'CANCELLED', completedAt: new Date() } })
    }
    // A sequence holds the conversation for one send only. Preemption defers that step.
  }

  private async active(tx: Prisma.TransactionClient, conv: any) {
    if (!conv.contact.subscribed || !['OPEN', 'PENDING'].includes(conv.status)) return false
    if (!conv.automationOwnerId) return false
    if (conv.automationOwnerExpiresAt && conv.automationOwnerExpiresAt <= new Date()) return false
    if (conv.automationOwnerKind === 'RULE') {
      const run = await tx.automationRun.findFirst({ where: { id: conv.automationOwnerId, orgId: conv.orgId, status: { in: ['PENDING', 'WAITING'] } } })
      const rule = run && await tx.automation.findFirst({ where: { id: run.automationId, orgId: conv.orgId, isActive: true } })
      return !!run && !!await executionDefinition(tx, 'RULE', run, rule)
    }
    if (conv.automationOwnerKind === 'GUIDED') {
      const session = await tx.chatbotSession.findFirst({ where: { id: conv.automationOwnerId, orgId: conv.orgId } })
      const flow = session && await tx.chatbotFlow.findFirst({ where: { id: session.flowId, orgId: conv.orgId, isPublished: true } })
      if (!session || !await executionDefinition(tx, 'FLOW', session, flow)) return false
      return session.status === 'WAITING' || !!await tx.chatbotTurn.findFirst({ where: { orgId: conv.orgId, conversationId: conv.id, status: 'PENDING' } })
    }
    if (conv.automationOwnerKind === 'SEQUENCE') {
      const enrollment = await tx.sequenceEnrollment.findFirst({ where: { id: conv.automationOwnerId, orgId: conv.orgId, status: 'ACTIVE' }, include: { sequence: { select: { isActive: true } } } })
      return !!enrollment?.sequence.isActive
    }
    return false
  }

  /** Called with the conversation lock held. A strictly higher priority can cancel its owner. */
  async claim(tx: Prisma.TransactionClient, conv: any, kind: Owner['kind'], id: string, priority: number): Promise<Owner | null> {
    if (!this.enabled(conv)) return null
    const active = await this.active(tx, conv)
    if (active && conv.automationOwnerKind === kind && conv.automationOwnerId === id) return { kind, id, generation: conv.automationGeneration }
    if (active && priority <= conv.automationPriority) return null
    if (conv.automationOwnerId) await this.cancelOwner(tx, conv, 'Replaced by another customer-facing flow')
    const generation = (conv.automationGeneration || 0) + 1
    await tx.conversation.update({ where: { id: conv.id }, data: {
      automationOwnerKind: kind, automationOwnerId: id, automationPriority: priority, automationGeneration: generation,
      automationOwnerExpiresAt: kind === 'SEQUENCE' ? new Date(Date.now() + 120000) : null, automationChangedAt: new Date(),
    } })
    return { kind, id, generation }
  }

  async acquire(orgId: string, conversationId: string, kind: Owner['kind'], id: string, priority: number) {
    return this.prisma.$transaction(async tx => this.claim(tx, await this.lock(tx, orgId, conversationId), kind, id, priority))
  }

  async authorize(orgId: string, id: string, owner?: Owner) {
    return this.prisma.$transaction(async tx => {
      const conv = await this.lock(tx, orgId, id)
      const handover = owner?.handover && conv.automationMode === 'HUMAN' && !((conv.metadata as any)?.botPausedAt)
      if (!this.enabled(conv) && !handover) throw new AutomationSuppressed()
      if (!conv.contact.subscribed || !['OPEN', 'PENDING'].includes(conv.status)) throw new AutomationSuppressed()
      if (owner) {
        if (conv.automationOwnerKind !== owner.kind || conv.automationOwnerId !== owner.id || conv.automationGeneration !== owner.generation ||
          (conv.automationOwnerExpiresAt && conv.automationOwnerExpiresAt <= new Date())) throw new AutomationSuppressed()
        if (!await this.active(tx, conv)) throw new AutomationSuppressed()
      } else if (await this.active(tx, conv)) throw new AutomationSuppressed()
    })
  }

  async release(orgId: string, id: string, owner: Owner) {
    await this.prisma.conversation.updateMany({ where: { id, orgId, automationOwnerKind: owner.kind, automationOwnerId: owner.id, automationGeneration: owner.generation }, data: {
      automationOwnerKind: null, automationOwnerId: null, automationPriority: 0, automationOwnerExpiresAt: null,
    } })
  }

  async prepareAwayReply(orgId: string, id: string, date: string) {
    return this.prisma.$transaction(async tx => {
      const conv = await this.lock(tx, orgId, id)
      const meta = (conv.metadata as any) || {}
      if (!this.enabled(conv) || await this.active(tx, conv) || meta.oooSentDate === date) return false
      await tx.conversation.update({ where: { id }, data: { metadata: { ...meta, oooSentDate: date } } })
      return true
    })
  }

  async control(orgId: string, id: string, mode: 'AUTO' | 'HUMAN' | 'STOPPED', actorId?: string, assign = false, scopedAgentId?: string) {
    let assigneeId: string | null | undefined
    await this.prisma.$transaction(async tx => {
      const conv = await this.lock(tx, orgId, id)
      if (scopedAgentId && conv.assigneeId !== scopedAgentId) throw new NotFoundException('Conversation not found')
      assigneeId = assign ? actorId : conv.assigneeId
      if (mode === 'AUTO' && (!conv.contact.subscribed || !['OPEN', 'PENDING'].includes(conv.status))) throw new BadRequestException('Reopen the conversation and confirm the customer is subscribed before resuming')
      if (assign && (!actorId || !await tx.membership.findFirst({ where: { orgId, userId: actorId, status: 'ACTIVE' } }))) throw new BadRequestException('Agent is not an active workspace member')
      const meta = { ...((conv.metadata as any) || {}), botState: null, botEnabled: mode !== 'STOPPED' }
      delete meta.botPausedAt; delete meta.botHandoverAt
      if (mode === 'HUMAN') meta.botPausedAt = new Date().toISOString()
      await tx.conversation.update({ where: { id }, data: {
        metadata: meta, automationMode: mode, automationOwnerKind: null, automationOwnerId: null, automationPriority: 0,
        automationOwnerExpiresAt: null, automationGeneration: { increment: 1 }, automationChangedAt: new Date(), automationUpdatedBy: actorId || null,
        ...(assign && { assigneeId: actorId }),
      } })
      await Promise.all([
        tx.chatbotSession.updateMany({ where: { conversationId: id, orgId, status: 'WAITING' }, data: { status: 'CANCELLED' } }),
        tx.chatbotTurn.updateMany({ where: { conversationId: id, orgId, status: 'PENDING' }, data: { status: 'CANCELLED' } }),
        tx.automationRun.updateMany({ where: { orgId, conversationId: id, status: { in: ['PENDING', 'FAILED', 'WAITING'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: mode === 'AUTO' ? 'Resumed for future triggers; old work cancelled' : 'Agent stopped conversation automation' } }),
        tx.automationWait.updateMany({ where: { orgId, run: { conversationId: id }, status: 'WAITING' }, data: { status: 'CANCELLED', outcome: 'CANCELLED', completedAt: new Date() } }),
        ...(conv.channel === 'whatsapp'
          ? [tx.sequenceEnrollment.updateMany({ where: { orgId, contactId: conv.contactId, status: 'ACTIVE' }, data: { status: 'STOPPED', nextRunAt: null, lastOutcome: 'STOPPED_BY_AGENT' } })]
          : []),
      ])
    }, { maxWait: 10_000, timeout: 20_000 })
    if (this.gateway?.emitToConversationMembers) this.gateway.emitToConversationMembers(orgId, assigneeId, 'conversation:updated', { id })
    else this.gateway?.emitToOrg(orgId, 'conversation:updated', { id })
    return { mode }
  }

  async inspect(orgId: string, id: string, scopedAgentId?: string) {
    return this.prisma.$transaction(async tx => {
      const conv = await this.lock(tx, orgId, id)
      if (scopedAgentId && conv.assigneeId !== scopedAgentId) throw new NotFoundException('Conversation not found')
      const session = await tx.chatbotSession.findFirst({ where: { orgId, conversationId: id } })
      const parent = session && await tx.chatbotFlow.findFirst({ where: { id: session.flowId, orgId } })
      const flow = parent && await executionDefinition(tx, 'FLOW', session, parent)
      const runs = await tx.automationRun.findMany({ where: { orgId, conversationId: id, status: { in: ['PENDING', 'WAITING', 'FAILED'] } }, select: { id: true, name: true, status: true, nextAction: true, error: true,
        waits: { where: { status: 'WAITING' }, select: { kind: true, deadline: true } } }, take: 20, orderBy: { createdAt: 'desc' } })
      const node = (Array.isArray(flow?.nodes) ? flow.nodes as any[] : []).find(n => n.id === session?.nodeId)
      return {
        mode: conv.automationMode, owner: await this.active(tx, conv) ? { kind: conv.automationOwnerKind, id: conv.automationOwnerId, priority: conv.automationPriority } : null,
        changedAt: conv.automationChangedAt, updatedBy: conv.automationUpdatedBy,
          session: session ? { status: session.status, flowName: flow?.name || 'Unavailable version', versionNumber: session.versionNumber, nodeId: session.nodeId, nodeType: node?.type, prompt: node?.data?.text, subflow: node?.origin ? { name: node.origin.name, versionNumber: node.origin.versionNumber, nodeId: node.origin.nodeId } : null,
          variables: session.variables, deadlineReady: session.deadlineReady, expiresAt: session.expiresAt, retries: session.retries } : null,
        turns: await tx.chatbotTurn.findMany({ where: { orgId, conversationId: id }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, status: true, error: true } }), runs,
      }
    })
  }
}
