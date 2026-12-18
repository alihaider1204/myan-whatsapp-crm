import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { ModuleRef } from '@nestjs/core'
import { InjectQueue } from '@nestjs/bullmq'
import { Queue } from 'bullmq'
import { PrismaService } from '../../prisma/prisma.service'
import { AssignmentService } from '../assignment/assignment.service'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'
import { safeFetch } from '../../common/utils/safe-url.util'
import { matchesKeyword } from '../chatbot/chatbot.service'
import { paginate, buildPaginatedResult } from '../../common/utils/pagination.util'
import type { MessagesService } from '../messages/messages.service'
import { ConditionContext, evaluateConditions, parseConditions, renderActionConfig } from './conditions.util'
import { loadAutomationContext } from './automation-context'
import { AutomationWaitsService } from './automation-waits.service'
import { OrchestrationService, Owner } from '../orchestration/orchestration.service'
import { executionDefinition, liveDefinition } from '../publishing/definitions'
import { parseWaitConfig, waitDestination } from './wait-config'
import { NotificationsService } from '../notifications/notifications.service'
import { CRM_ACTION_TYPES, CRM_TRIGGER_TYPES, matchesCrmTrigger } from './automation-templates.util'

export type AutomationEvent = {
  type: string
  orgId: string
  conversationId?: string
  contactId?: string
  phone?: string
  message?: string
  leadId?: string
  dealId?: string
  leadStatus?: string
  dealStage?: string
  tag?: string
  orderType?: string
  depth?: number
  [key: string]: any
}

export const TRIGGER_TYPES = [
  'KEYWORD', 'NEW_CONVERSATION', 'LEAD_STATUS_CHANGED', 'DEAL_STAGE_CHANGED', 'TAG_ADDED',
  'OUTSIDE_BUSINESS_HOURS', 'ORDER_EVENT', 'CAMPAIGN_REPLIED',
  ...CRM_TRIGGER_TYPES,
]
export const ACTION_TYPES = [
  'SEND_TEXT', 'SEND_TEMPLATE', 'ASSIGN_AGENT', 'ADD_LABEL', 'ADD_TAG', 'CREATE_TASK',
  'UPDATE_LEAD', 'UPDATE_DEAL', 'STOP_CHATBOT', 'WEBHOOK', 'ENROLL_SEQUENCE', 'WAIT', 'END',
  ...CRM_ACTION_TYPES,
]
const LEAD_STATUSES = ['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST']
const MAX_DEPTH = 3

@Injectable()
export class AutomationEngineService {
  private readonly logger = new Logger(AutomationEngineService.name)
  private messagesService?: MessagesService

  constructor(
    private prisma: PrismaService,
    private moduleRef: ModuleRef,
    @InjectQueue('automation-actions') private actionQueue: Queue,
    @Optional() private assignment?: AssignmentService,
    @Optional() private outbound?: OutboundWebhookService,
    @Optional() private waits?: AutomationWaitsService,
    @Optional() private orchestration?: OrchestrationService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  /** Resolved lazily to avoid a circular module dependency with MessagesModule. */
  private async messages(): Promise<MessagesService> {
    if (!this.messagesService) {
      const { MessagesService } = await import('../messages/messages.service')
      this.messagesService = this.moduleRef.get(MessagesService, { strict: false })
    }
    return this.messagesService
  }

  async evaluate(event: AutomationEvent, enqueue = true) {
    const pending: any[] = []
    await this.waits?.record(event)
    if ((event.depth || 0) >= MAX_DEPTH) return pending
    const parents = await this.prisma.automation.findMany({
      where: { orgId: event.orgId, isActive: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } },
    })
    const automations = (await Promise.all(parents.map(async parent => {
      const definition = await liveDefinition(this.prisma, 'RULE', parent)
      return definition ? { ...parent, ...definition } : null
    }))).filter(Boolean).sort((a, b) => b.priority - a.priority || a.createdAt?.getTime() - b.createdAt?.getTime() || a.id.localeCompare(b.id))

    for (const auto of automations) {
      if (!auto.triggers.some(t => this.triggerMatches(t, event))) continue
      if (!auto.actions.length) continue
      const conditions = parseConditions(auto.conditions)
      if (conditions.rules.length && !evaluateConditions(conditions, await loadAutomationContext(this.prisma, event, conditions.rules.some(r => r.field === 'business.isOpen'))).matched) continue
      const contextKey = event.conversationId ? `conversation:${event.conversationId}` : event.contactId ? `contact:${event.contactId}` : event.leadId ? `lead:${event.leadId}` : event.dealId ? `deal:${event.dealId}` : 'workspace'
      const stableId = event.eventId || event.messageId
      const eventKey = typeof stableId === 'string' && stableId.length <= 200 ? stableId : null
      const customerFacing = auto.actions.some(action => ['SEND_TEXT', 'SEND_TEMPLATE'].includes(action.type))
      const conversationId = this.orchestration && customerFacing ? await this.resolveConversation(event) : event.conversationId
      const runEvent = { ...event, ...(conversationId && { conversationId }) }
      const run = await this.prisma.$transaction(async tx => {
        const conv = this.orchestration && customerFacing && conversationId ? await this.orchestration.lock(tx, event.orgId, conversationId) : null
        // Serialize entry checks for this rule, including duplicate events in different contexts.
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-entry:${auto.id}`}))`
        const current = await tx.automation.findFirst({ where: { id: auto.id, orgId: event.orgId, isActive: true } })
        if (!current || (auto.publishedVersionId !== undefined ? current.publishedVersionId !== auto.publishedVersionId : current.updatedAt.getTime() !== auto.updatedAt.getTime())) return null
        if (eventKey && await tx.automationRun.findFirst({ where: { orgId: event.orgId, automationId: auto.id, eventKey } })) return null
        if (auto.cooldownMinutes > 0 && await tx.automationRun.findFirst({ where: {
          orgId: event.orgId, automationId: auto.id, contextKey, createdAt: { gt: new Date(Date.now() - auto.cooldownMinutes * 60_000) },
        } })) return null
        const created = await tx.automationRun.create({ data: {
        orgId: event.orgId, automationId: auto.id, name: auto.name, version: auto.publishedAt || auto.updatedAt,
        publishedVersionId: auto.publishedVersionId, versionNumber: auto.versionNumber,
        conversationId: conversationId || null,
        eventKey, contextKey,
        event: JSON.parse(JSON.stringify(runEvent)), actions: JSON.parse(JSON.stringify(auto.actions)),
        nextRunAt: new Date(Date.now() + auto.actions[0].delayMinutes * 60_000),
        } })
        if (this.orchestration && customerFacing) {
          const owner = conv && await this.orchestration.claim(tx, conv, 'RULE', created.id, auto.priority)
          await tx.automationRun.updateMany({ where: { id: created.id }, data: owner ? { generation: owner.generation } : { status: 'CANCELLED', nextRunAt: null, error: 'Another flow or agent has priority' } })
          return owner ? created : null
        }
        return created
      })
      if (run) { pending.push(run); if (enqueue) await this.enqueueRun(run) }
    }
    return pending
  }

  async evaluateBatch(events: AutomationEvent[]) {
    const pending: any[] = []
    for (const event of events) pending.push(...await this.evaluate(event, false))
    for (const run of pending) await this.enqueueRun(run)
  }

  async persistWaitSignal(tx: any, event: AutomationEvent) {
    return this.waits?.persist(tx, event)
  }

  private async enqueueRun(run: { id: string; nextAction: number; nextRunAt: Date | null }) {
    const delay = Math.max(0, (run.nextRunAt?.getTime() || 0) - Date.now())
    try {
      await this.actionQueue.add('run-step', { runId: run.id, actionIndex: run.nextAction }, {
        jobId: `run-${run.id}-${run.nextAction}`, delay,
        attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: 1000,
      })
    } catch (err: any) {
      this.logger.warn(`Queue add failed for run ${run.id} (${err?.message || err}); falling back to inline execution`)
      if (delay <= 2000) {
        setImmediate(() => {
          this.processRun(run.id, run.nextAction).catch(e =>
            this.logger.warn(`Inline automation run ${run.id} failed: ${e?.message || e}`),
          )
        })
      }
    }
  }

  // Repairs the database-to-queue gap after a crash or a Redis outage.
  @Cron(CronExpression.EVERY_MINUTE)
  async recoverRuns() {
    await this.waits?.recover()
    const runs = await this.prisma.automationRun.findMany({ where: { status: 'PENDING', nextRunAt: { lte: new Date() } }, take: 50, orderBy: { nextRunAt: 'asc' } })
    for (const run of runs) await this.enqueueRun(run)
  }

  async processRun(runId: string, actionIndex: number) {
    const run = await this.prisma.automationRun.findUnique({ where: { id: runId } })
    if (!run || run.nextAction !== actionIndex || !['PENDING', 'FAILED'].includes(run.status)) return
    const parent = await this.prisma.automation.findFirst({ where: { id: run.automationId, orgId: run.orgId, isActive: true } })
    const definition = await executionDefinition(this.prisma, 'RULE', run, parent)
    if (!definition) {
      await this.prisma.automationRun.updateMany({ where: { id: run.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: 'Automation was paused/deleted or its pinned version is unavailable' } })
      return
    }
    const auto = { ...parent, ...definition }
    const actions = run.actions as any[]
    const action = actions[run.nextAction]
    if (!action) return
    try {
      let owner: Owner | undefined
      if (this.orchestration && actions.some(a => ['SEND_TEXT', 'SEND_TEMPLATE'].includes(a.type))) {
        const conversationId = run.conversationId || await this.resolveConversation(run.event as AutomationEvent)
        if (!conversationId) throw new Error('Customer-facing rule has no conversation')
        owner = await this.prisma.$transaction(async tx => {
          const conv = await this.orchestration.lock(tx, run.orgId, conversationId)
          const current = await tx.automationRun.findFirst({ where: { id: run.id, orgId: run.orgId, nextAction: actionIndex, status: { in: ['PENDING', 'FAILED'] } } })
          if (!current) return null
          const acquired = await this.orchestration.claim(tx, conv, 'RULE', run.id, auto.priority)
          await tx.automationRun.updateMany({ where: { id: run.id }, data: acquired ? { generation: acquired.generation, conversationId, status: 'PENDING', error: null } : { status: 'CANCELLED', nextRunAt: null, error: 'Another flow or agent has priority' } })
          return acquired
        })
        if (!owner) return
        run.conversationId = conversationId; run.generation = owner.generation
      }
      if (action.type === 'END') {
        await this.prisma.automationRun.updateMany({ where: { id: run.id, nextAction: run.nextAction, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'COMPLETED', nextAction: actions.length, nextRunAt: null, error: null, mustRecheck: false } })
        return
      }
      const conditions = parseConditions(auto.conditions)
      let context: ConditionContext = {}
      if (run.mustRecheck || (auto.recheckConditions && conditions.rules.length) || JSON.stringify(action.config).includes('{{')) {
        context = await loadAutomationContext(this.prisma, run.event as AutomationEvent, conditions.rules.some(r => r.field === 'business.isOpen'))
      }
      if (((auto.recheckConditions || run.mustRecheck) && !evaluateConditions(conditions, context).matched) ||
        (run.mustRecheck && (context['contact.subscribed'] === false || (context['conversation.status'] && !['OPEN', 'PENDING'].includes(String(context['conversation.status'])))))) {
        await this.prisma.automationRun.updateMany({ where: { id: run.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: 'Entry conditions no longer match' } })
        return
      }
      if (action.type === 'WAIT') {
        if (!this.waits) throw new Error('Durable wait service is unavailable')
        await this.waits.arm(run.id, run.orgId, run.nextAction)
        const current = await this.prisma.automationRun.findUnique({ where: { id: run.id } })
        if (current?.status === 'PENDING') await this.enqueueRun(current)
        return
      }
      await this.runAction({ type: action.type, config: renderActionConfig(action.config, context), event: run.event as AutomationEvent, owner })
      const next = run.nextAction + 1
      const result = await this.prisma.automationRun.updateMany({
        where: { id: run.id, nextAction: run.nextAction, status: { in: ['PENDING', 'FAILED'] } },
        data: { nextAction: next, status: next < actions.length ? 'PENDING' : 'COMPLETED', error: null, mustRecheck: false,
          nextRunAt: next < actions.length ? new Date(Date.now() + actions[next].delayMinutes * 60_000) : null },
      })
      if (result.count && next < actions.length) await this.enqueueRun(await this.prisma.automationRun.findUnique({ where: { id: run.id } }))
    } catch (err: any) {
      await this.prisma.automationRun.updateMany({ where: { id: run.id, nextAction: run.nextAction, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'FAILED', error: String(err?.message || err).slice(0, 500), nextRunAt: null } })
      throw err
    } finally {
      if (this.orchestration && run.conversationId && run.generation != null) {
        const current = await this.prisma.automationRun.findUnique({ where: { id: run.id } })
        if (!current || !['PENDING', 'WAITING'].includes(current.status)) await this.orchestration.release(run.orgId, run.conversationId, { kind: 'RULE', id: run.id, generation: run.generation })
      }
    }
  }

  async preview(event: AutomationEvent, triggers: Array<{ type: string; config: any }>, rawConditions: unknown) {
    const conditions = parseConditions(rawConditions)
    const context = await loadAutomationContext(this.prisma, event, conditions.rules.some(r => r.field === 'business.isOpen'))
    const result = evaluateConditions(conditions, context)
    const triggerMatched = triggers.some(trigger => this.triggerMatches(trigger, event))
    return { triggerMatched, conditionsMatched: result.matched, wouldRun: triggerMatched && result.matched, results: result.results, note: 'Preview only. Cooldown, event deduplication and action effects are not executed.' }
  }

  async listRuns(orgId: string, query: any) {
    const where = { orgId }
    const [data, total] = await Promise.all([
      this.prisma.automationRun.findMany({ where, ...paginate(query), orderBy: { createdAt: 'desc' }, select: { id: true, name: true, versionNumber: true, status: true, nextAction: true, nextRunAt: true, error: true, createdAt: true,
        waits: { orderBy: { actionIndex: 'desc' }, select: { actionIndex: true, kind: true, status: true, outcome: true, deadline: true, completedAt: true } } } }),
      this.prisma.automationRun.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async simulate(event: AutomationEvent, definition: any, outcomes: any = {}) {
    if (!outcomes || typeof outcomes !== 'object' || Array.isArray(outcomes) || Object.keys(outcomes).length > 20 ||
      Object.entries(outcomes).some(([key, value]) => !/^(?:[0-9]|1[0-9])$/.test(key) || typeof value !== 'string' || !['SUCCESS', 'TIMEOUT'].includes(value))) throw new BadRequestException('Simulated wait outcomes use action indexes 0–19 and SUCCESS or TIMEOUT')
    const preview = await this.preview(event, definition.triggers, definition.conditions)
    const trace: any[] = []
    const note = 'Simulation only. No messages, queue jobs, webhooks or record changes. Earlier action effects, cooldown and event deduplication are not simulated; wait results are chosen samples.'
    if (!preview.wouldRun) return { ...preview, trace, note }
    const context = await loadAutomationContext(this.prisma, event, definition.conditions.rules.some(r => r.field === 'business.isOpen'))
    let elapsedMinutes = 0
    for (let index = 0, steps = 0; index < definition.actions.length && steps < 20; steps++) {
      const action = definition.actions[index]
      elapsedMinutes += action.delayMinutes
      if (action.type === 'END') { trace.push({ index, type: 'END', outcome: 'end', elapsedMinutes }); break }
      if (action.type === 'WAIT') {
        const config = parseWaitConfig(action.config, index, definition.actions.length)
        const outcome = outcomes[index]
        if (!outcome) { trace.push({ index, type: 'WAIT', outcome: 'waiting', kind: config.kind, elapsedMinutes }); break }
        if (outcome === 'TIMEOUT') elapsedMinutes += config.timeoutMinutes
        trace.push({ index, type: 'WAIT', kind: config.kind, outcome, elapsedMinutes })
        index = waitDestination(config, index, definition.actions.length, outcome)
        if (index < 0) break
      } else {
        try { trace.push({ index, type: action.type, outcome: 'would_run', elapsedMinutes, config: renderActionConfig(action.config, context) }) }
        catch (error: any) { trace.push({ index, type: action.type, outcome: 'error', elapsedMinutes, error: error.message }); break }
        index++
      }
    }
    return { ...preview, trace, note }
  }

  async controlRun(orgId: string, id: string, retry: boolean) {
    const run = await this.prisma.automationRun.findFirst({ where: { id, orgId } })
    if (!run) throw new NotFoundException('Execution not found')
    if (retry) {
      if (run.status !== 'FAILED') throw new BadRequestException('Only failed executions can be retried')
      const job = await this.actionQueue.getJob(`run-${id}-${run.nextAction}`)
      if (job) {
        if (await job.isActive()) throw new BadRequestException('Execution is already retrying')
        await job.remove()
      }
      await this.prisma.automationRun.updateMany({ where: { id, orgId, status: 'FAILED' }, data: { status: 'PENDING', nextRunAt: new Date(), error: null } })
      await this.enqueueRun({ ...run, nextRunAt: new Date() })
    } else {
      await this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
        await tx.automationRun.updateMany({ where: { id, orgId, status: { in: ['PENDING', 'FAILED', 'WAITING'] } }, data: { status: 'CANCELLED', nextRunAt: null } })
        await tx.automationWait.updateMany({ where: { runId: id, orgId, status: 'WAITING' }, data: { status: 'CANCELLED', outcome: 'CANCELLED', completedAt: new Date() } })
      })
    }
    return { message: retry ? 'Execution queued for retry' : 'Execution cancelled' }
  }

  private triggerMatches(trigger: { type: string; config: any }, event: AutomationEvent): boolean {
    const cfg = (trigger.config as any) || {}
    switch (trigger.type) {
      case 'KEYWORD': {
        if (event.type !== 'MESSAGE_INBOUND') return false
        const keywords: string[] = String(cfg.keywords || cfg.keyword || '').split(',').map(k => k.trim()).filter(Boolean)
        return keywords.some(kw => matchesKeyword(event.message || '', kw))
      }
      case 'NEW_CONVERSATION':
        return event.type === 'NEW_CONVERSATION'
      case 'LEAD_STATUS_CHANGED':
        return event.type === 'LEAD_STATUS_CHANGED' && (!cfg.status || String(cfg.status).toUpperCase() === event.leadStatus)
      case 'DEAL_STAGE_CHANGED':
        return event.type === 'DEAL_STAGE_CHANGED' && (!cfg.stage || String(cfg.stage).toLowerCase() === event.dealStage)
      case 'TAG_ADDED':
        return event.type === 'TAG_ADDED' && (!cfg.tag || String(cfg.tag).toLowerCase() === String(event.tag).toLowerCase())
      case 'OUTSIDE_BUSINESS_HOURS':
        return event.type === 'OUTSIDE_BUSINESS_HOURS'
      case 'ORDER_EVENT':
        return event.type === 'ORDER_EVENT' && (!cfg.orderType || cfg.orderType === event.orderType)
      case 'CAMPAIGN_REPLIED':
        return event.type === 'CAMPAIGN_REPLIED' && (!cfg.campaignId || cfg.campaignId === event.campaignId)
      default:
        return matchesCrmTrigger(trigger, event)
    }
  }

  async runAction(data: { type: string; config: any; event: AutomationEvent; owner?: Owner }) {
    const { type, event } = data
    const cfg = data.config || {}
    const orgId = event.orgId

    switch (type) {
      case 'SEND_TEXT': {
        const convId = await this.resolveConversation(event)
        if (!convId || !cfg.text) return
        const messages = await this.messages()
        await messages.sendText(orgId, convId, String(cfg.text), null, { automated: true, automation: data.owner })
        return
      }
      case 'SEND_TEMPLATE': {
        const convId = await this.resolveConversation(event)
        const templateId = cfg.templateId || (await this.templateIdByName(orgId, cfg.templateName))
        if (!convId || !templateId) return
        const messages = await this.messages()
        await messages.sendTemplate(orgId, convId, templateId, cfg.variables || [], null, { automation: data.owner })
        return
      }
      case 'ASSIGN_AGENT': {
        if (!event.conversationId || !this.assignment) return
        if (cfg.userId) await this.assignment.assignTo(orgId, event.conversationId, String(cfg.userId))
        else await this.assignment.autoAssign(orgId, event.conversationId)
        return
      }
      case 'ADD_LABEL': {
        if (!event.conversationId || !cfg.labelId) return
        const [conv, label] = await Promise.all([
          this.prisma.conversation.findFirst({ where: { id: event.conversationId, orgId } }),
          this.prisma.label.findFirst({ where: { id: String(cfg.labelId), orgId } }),
        ])
        if (!conv || !label) return
        await this.prisma.conversationLabel.upsert({
          where: { conversationId_labelId: { conversationId: conv.id, labelId: label.id } },
          create: { conversationId: conv.id, labelId: label.id },
          update: {},
        })
        return
      }
      case 'ADD_TAG': {
        const contactId = await this.resolveContactId(event)
        const tag = String(cfg.tag || '').trim().slice(0, 50)
        if (!contactId || !tag) return
        const contact = await this.prisma.contact.findFirst({ where: { id: contactId, orgId } })
        if (!contact || contact.tags.includes(tag)) return
        await this.prisma.contact.update({ where: { id: contact.id }, data: { tags: [...contact.tags, tag] } })
        await this.evaluate({ type: 'TAG_ADDED', orgId, contactId, tag, conversationId: event.conversationId, depth: (event.depth || 0) + 1 })
        return
      }
      case 'CREATE_TASK': {
        let assigneeId: string | null = null
        if (cfg.assigneeId) {
          const m = await this.prisma.membership.findFirst({ where: { orgId, userId: String(cfg.assigneeId), status: 'ACTIVE' } })
          assigneeId = m ? m.userId : null
        }
        let leadId: string | null = null
        if (event.leadId) {
          const lead = await this.prisma.lead.findFirst({ where: { id: event.leadId, orgId } })
          leadId = lead?.id || null
        }
        const hours = Number(cfg.dueInHours) || 24
        await this.prisma.task.create({
          data: {
            orgId,
            title: String(cfg.title || 'Follow up').slice(0, 300),
            leadId,
            assigneeId,
            dueAt: new Date(Date.now() + hours * 3600_000),
          },
        })
        return
      }
      case 'UPDATE_LEAD': {
        const status = String(cfg.status || '').toUpperCase()
        if (!event.leadId || !LEAD_STATUSES.includes(status)) return
        await this.prisma.lead.updateMany({ where: { id: event.leadId, orgId }, data: { status: status as any } })
        return
      }
      case 'UPDATE_DEAL': {
        if (!event.dealId || !cfg.stage) return
        const stage = String(cfg.stage).toLowerCase()
        await this.prisma.$transaction(async tx => {
          const before = await tx.deal.findFirst({ where: { id: event.dealId, orgId } })
          if (!before || before.stage === stage) return
          await tx.deal.updateMany({ where: { id: event.dealId, orgId }, data: { stage } })
          await this.persistWaitSignal(tx, { ...event, type: 'DEAL_STAGE_CHANGED', dealStage: stage, eventId: undefined })
        })
        return
      }
      case 'STOP_CHATBOT': {
        if (!event.conversationId) return
        if (this.orchestration) { await this.orchestration.control(orgId, event.conversationId, 'STOPPED'); return }
        const conv = await this.prisma.conversation.findFirst({ where: { id: event.conversationId, orgId } })
        if (!conv) return
        const meta = { ...((conv.metadata as any) || {}), botState: null, botHandoverAt: new Date().toISOString() }
        await this.prisma.conversation.update({ where: { id: conv.id }, data: { metadata: meta } })
        return
      }
      case 'WEBHOOK': {
        const payload = { event: 'automation.action', orgId, data: { automationEvent: event, config: { ...cfg, url: undefined } } }
        if (cfg.url) {
          const res = await safeFetch(String(cfg.url), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-ChatFlow-Event': 'automation.action' },
            body: JSON.stringify(payload),
          })
          if (res.status >= 500) throw new Error(`Webhook returned ${res.status}`)
        } else {
          await this.outbound?.emit(orgId, 'automation.action', payload.data)
        }
        return
      }
      case 'ENROLL_SEQUENCE': {
        const contactId = await this.resolveContactId(event)
        if (!cfg.sequenceId || !contactId) return
        const [sequence, contact] = await Promise.all([
          this.prisma.sequence.findFirst({ where: { id: String(cfg.sequenceId), orgId, isActive: true }, include: { steps: { orderBy: { sortOrder: 'asc' }, take: 1 } } }),
          this.prisma.contact.findFirst({ where: { id: contactId, orgId, subscribed: true } }),
        ])
        if (!sequence?.steps.length || !contact?.phone) return
        const firstRun = new Date(Date.now() + sequence.steps[0].delayHours * 3600_000)
        await this.prisma.sequenceEnrollment.upsert({
          where: { sequenceId_contactId: { sequenceId: sequence.id, contactId: contact.id } },
          create: { orgId, sequenceId: sequence.id, contactId: contact.id, status: 'ACTIVE', currentStep: 0, nextRunAt: firstRun },
          update: { status: 'ACTIVE', currentStep: 0, nextRunAt: firstRun, lastSentAt: null, lastOutcome: null, lastError: null },
        })
        return
      }
      case 'NOTIFY_TEAM': {
        const audience = String(cfg.audience || 'MANAGERS').toUpperCase()
        const title = String(cfg.title || 'CRM Automation Alert').slice(0, 180)
        const body = String(cfg.text || cfg.body || 'An automated CRM rule was triggered.').slice(0, 500)
        const roleFilter =
          audience === 'OWNERS'
            ? ['OWNER']
            : audience === 'ALL_STAFF'
              ? ['OWNER', 'ADMIN', 'MANAGER', 'AGENT']
              : ['OWNER', 'ADMIN', 'MANAGER']
        const members = cfg.userId
          ? await this.prisma.membership.findMany({ where: { orgId, userId: String(cfg.userId), status: 'ACTIVE' }, select: { userId: true } })
          : await this.prisma.membership.findMany({ where: { orgId, status: 'ACTIVE', role: { in: roleFilter as any } }, select: { userId: true } })
        if (!members.length) return
        const link = typeof cfg.link === 'string' && cfg.link.startsWith('/') ? cfg.link : undefined
        const notifSvc = this.notifications || this.moduleRef.get(NotificationsService, { strict: false })
        if (notifSvc) {
          await Promise.all(
            members.map(m =>
              notifSvc.create(orgId, m.userId, 'SYSTEM', title, body, { ...(link ? { link } : {}), automationEvent: event.type, reference: event.reference }).catch(() => undefined),
            ),
          )
        }
        return
      }
      case 'CREATE_DEAL': {
        const title = String(cfg.title || event.entityTitle || `Deal ${event.reference || ''}`.trim() || 'Automated Deal').slice(0, 160)
        const stage = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].includes(String(cfg.stage || '').toLowerCase())
          ? String(cfg.stage).toLowerCase()
          : 'new'
        const valNum = cfg.value !== undefined && cfg.value !== '' ? Number(cfg.value) : Number(event.amount ?? 0)
        const value = Number.isFinite(valNum) && valNum >= 0 ? valNum : 0
        let leadId: string | null = event.leadId || null
        if (!leadId) {
          const contactId = await this.resolveContactId(event)
          if (contactId) {
            const existingLead = await this.prisma.lead.findFirst({ where: { orgId, contactId }, orderBy: { createdAt: 'desc' }, select: { id: true } })
            if (existingLead) leadId = existingLead.id
            else {
              const createdLead = await this.prisma.lead.create({
                data: { orgId, contactId, title: title.slice(0, 120), value, status: stage === 'won' ? 'WON' : 'QUALIFIED' },
                select: { id: true },
              })
              leadId = createdLead.id
            }
          }
        }
        if (!leadId) return
        await this.prisma.deal.create({ data: { orgId, leadId, title, stage, value } })
        return
      }
      case 'REMOVE_TAG': {
        const contactId = await this.resolveContactId(event)
        const tag = String(cfg.tag || '').trim().toLowerCase()
        if (!contactId || !tag) return
        const contact = await this.prisma.contact.findFirst({ where: { id: contactId, orgId } })
        if (!contact) return
        const nextTags = contact.tags.filter(t => t.toLowerCase() !== tag)
        if (nextTags.length === contact.tags.length) return
        await this.prisma.contact.update({ where: { id: contact.id }, data: { tags: nextTags } })
        return
      }
      case 'UPDATE_CONTACT': {
        const contactId = await this.resolveContactId(event)
        if (!contactId) return
        const data: Record<string, any> = {}
        if (typeof cfg.customerCategory === 'string' && cfg.customerCategory.trim()) data.customerCategory = cfg.customerCategory.trim().slice(0, 60)
        if (typeof cfg.city === 'string' && cfg.city.trim()) data.city = cfg.city.trim().slice(0, 80)
        if (typeof cfg.paymentTerms === 'string' && cfg.paymentTerms.trim()) data.paymentTerms = cfg.paymentTerms.trim().slice(0, 80)
        if (typeof cfg.subscribed === 'boolean') data.subscribed = cfg.subscribed
        if (!Object.keys(data).length) return
        await this.prisma.contact.updateMany({ where: { id: contactId, orgId }, data })
        return
      }
      case 'CREATE_SERVICE_TICKET': {
        const contactId = await this.resolveContactId(event)
        const ticketType = ['BREAKDOWN', 'PREVENTIVE_PM', 'INSTALLATION', 'COMMISSIONING', 'WARRANTY_CLAIM', 'SPARE_PARTS'].includes(String(cfg.ticketType || '').toUpperCase())
          ? String(cfg.ticketType).toUpperCase()
          : 'COMMISSIONING'
        const priority = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(String(cfg.priority || '').toUpperCase())
          ? String(cfg.priority).toUpperCase()
          : 'HIGH'
        const year = new Date().getUTCFullYear()
        const count = await this.prisma.serviceTicket.count({ where: { orgId } })
        const ticketNumber = `SRV-${year}-${String(count + 1).padStart(4, '0')}`
        await this.prisma.serviceTicket.create({
          data: {
            orgId,
            ticketNumber,
            contactId: contactId || null,
            issueType: ticketType,
            priority,
            status: 'OPEN',
            title: String(cfg.title || `Automated Service Ticket ${event.reference || ''}`.trim()).slice(0, 180),
            description: String(cfg.description || `Auto-generated by CRM automation (${event.type})`).slice(0, 1000),
          },
        })
        return
      }
      case 'ADD_INTERNAL_COMMENT': {
        const entityType = String(cfg.entityType || event.entityType || 'QUOTATION').toUpperCase()
        const entityId = String(cfg.entityId || event.entityId || event.quotationId || event.invoiceId || event.dealId || '')
        const body = String(cfg.text || cfg.body || '').trim().slice(0, 1000)
        if (!entityId || !body) return
        const owner = await this.prisma.membership.findFirst({ where: { orgId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, select: { userId: true } })
        if (!owner) return
        await this.prisma.recordComment.create({
          data: { orgId, entityType, entityId, authorId: owner.userId, body: `[Automation] ${body}` },
        })
        return
      }
      default:
        this.logger.warn(`Unknown automation action type: ${type}`)
    }
  }

  private async resolveContactId(event: AutomationEvent) {
    if (event.contactId) return event.contactId
    if (event.conversationId) {
      const conv = await this.prisma.conversation.findFirst({ where: { id: event.conversationId, orgId: event.orgId } })
      if (conv) return conv.contactId
    }
    if (event.leadId) {
      const lead = await this.prisma.lead.findFirst({ where: { id: event.leadId, orgId: event.orgId } })
      if (lead?.contactId) return lead.contactId
    }
    return null
  }

  /** Finds (or creates) the WhatsApp conversation an action should message. */
  private async resolveConversation(event: AutomationEvent) {
    if (event.conversationId) {
      const conv = await this.prisma.conversation.findFirst({ where: { id: event.conversationId, orgId: event.orgId } })
      if (conv) return conv.id
    }
    const contactId = await this.resolveContactId(event)
    if (!contactId) return null
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, orgId: event.orgId } })
    if (!contact?.phone || !contact.subscribed) return null
    const messages = await this.messages()
    const { conv } = await messages.findOrCreateConversation(event.orgId, { channel: 'whatsapp', externalId: contact.phone, inbound: false })
    return conv.id
  }

  private async templateIdByName(orgId: string, name?: string) {
    if (!name) return null
    const tpl = await this.prisma.template.findFirst({ where: { orgId, name: String(name), status: 'APPROVED' } })
    return tpl?.id || null
  }
}
