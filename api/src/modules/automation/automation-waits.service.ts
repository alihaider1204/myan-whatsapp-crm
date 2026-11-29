import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { isWithinBusinessHours, BusinessHoursConfig } from '../../common/utils/business-hours.util'
import { matchesKeyword } from '../chatbot/guided-flow'
import { loadAutomationContext } from './automation-context'
import { parseWaitConfig, waitDestination, WaitConfig } from './wait-config'
import type { AutomationEvent } from './automation-engine.service'
import { executionDefinition } from '../publishing/definitions'

type Tx = Prisma.TransactionClient

@Injectable()
export class AutomationWaitsService {
  private readonly logger = new Logger(AutomationWaitsService.name)
  constructor(private prisma: PrismaService) {}

  private async lock(tx: Tx, orgId: string) {
    // Registration, signal ingestion and deadline processing share this short DB lock.
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
  }

  private async now(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`
    return rows[0].now
  }

  /** Persist before attempting any queue work. Duplicate source IDs keep their first receipt time. */
  async record(event: AutomationEvent) {
    const signal = await this.prisma.$transaction(tx => this.persist(tx, event))
    if (!signal) return
    const waits = await this.prisma.automationWait.findMany({ where: { orgId: event.orgId, subjectKey: signal.subjectKey, status: 'WAITING' }, take: 100, orderBy: { nextCheckAt: 'asc' } })
    for (const wait of waits) await this.check(wait.id, wait.orgId)
  }

  /** Also used inside the source message/CRM transaction, closing the commit-to-handler gap. */
  async persist(tx: Tx, event: AutomationEvent) {
    let kind: string, subjectKey: string
    if (event.type === 'MESSAGE_INBOUND' && event.conversationId) {
      kind = 'REPLY'; subjectKey = `conversation:${event.conversationId}`
    } else if (event.type === 'ORDER_EVENT' && event.orderType === 'payment.confirmed' && event.contactId && event.orderId) {
      kind = 'PAYMENT'; subjectKey = `payment:${event.contactId}:${event.orderId}`
    } else if (event.type === 'DEAL_STAGE_CHANGED' && event.dealId) {
      kind = 'DEAL_STAGE'; subjectKey = `deal:${event.dealId}`
    } else return

    await this.lock(tx, event.orgId)
    await loadAutomationContext(tx as any, event)
    const eventKey = `${kind}:${event.eventId || event.messageId || randomUUID()}`
    const existing = await tx.automationSignal.findUnique({ where: { orgId_eventKey: { orgId: event.orgId, eventKey } } })
    if (existing) {
      if (existing.subjectKey !== subjectKey) throw new BadRequestException('Event ID was already used for another customer or order')
      return existing
    }
    return tx.automationSignal.create({ data: {
      orgId: event.orgId, eventKey, kind, subjectKey,
      createdAt: await this.now(tx),
      payload: { message: String(event.message || '').slice(0, 4096), stage: String(event.dealStage || ''), orderId: String(event.orderId || '') },
    } })
  }

  async arm(runId: string, orgId: string, actionIndex: number) {
    return this.prisma.$transaction(async tx => {
      await this.lock(tx, orgId)
      const run = await tx.automationRun.findFirst({ where: { id: runId, orgId } })
      if (!run || run.nextAction !== actionIndex || !['PENDING', 'FAILED'].includes(run.status)) return
      const auto = await tx.automation.findFirst({ where: { id: run.automationId, orgId, isActive: true } })
      if (!await executionDefinition(tx, 'RULE', run, auto)) {
        await tx.automationRun.updateMany({ where: { id: runId, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: 'Automation was paused, edited or deleted' } })
        return
      }
      const actions = run.actions as any[]
      const config = parseWaitConfig(actions[actionIndex]?.config, actionIndex, actions.length)
      const event = run.event as AutomationEvent
      const context = await loadAutomationContext(tx as any, event)
      if (context['contact.subscribed'] === false || (context['conversation.status'] && !['OPEN', 'PENDING'].includes(String(context['conversation.status'])))) throw new BadRequestException('Customer opted out or conversation is closed')
      let subjectKey = 'business'
      if (config.kind === 'REPLY') {
        if (!event.conversationId) throw new BadRequestException('Reply waits require a conversation in the triggering event')
        subjectKey = `conversation:${event.conversationId}`
      } else if (config.kind === 'PAYMENT') {
        const orderId = config.orderId || event.orderId
        const conversation = event.conversationId ? await tx.conversation.findFirst({ where: { id: event.conversationId, orgId }, select: { contactId: true } }) : null
        const contactId = event.contactId || conversation?.contactId
        if (!contactId || typeof orderId !== 'string' || !orderId.trim() || orderId.length > 100) throw new BadRequestException('Payment waits require a contact and an order ID')
        subjectKey = `payment:${contactId}:${orderId}`
      } else if (config.kind === 'DEAL_STAGE') {
        const dealId = config.dealId || event.dealId
        if (!dealId) throw new BadRequestException('Deal waits require a deal ID')
        await loadAutomationContext(tx as any, { ...event, dealId })
        subjectKey = `deal:${dealId}`
      }
      const now = await this.now(tx)
      const last = await tx.automationSignal.findFirst({ where: { orgId }, orderBy: { id: 'desc' }, select: { id: true } })
      await tx.automationWait.upsert({
        where: { runId_actionIndex: { runId, actionIndex } },
        create: { orgId, runId, actionIndex, kind: config.kind, subjectKey, config: config as any, cursor: last?.id || 0n,
          startedAt: now, deadline: new Date(now.getTime() + config.timeoutMinutes * 60000), nextCheckAt: now },
        // A retry must preserve the original event cursor and deadline.
        update: { status: 'WAITING', outcome: null, completedAt: null },
      })
      await tx.automationRun.updateMany({ where: { id: runId, nextAction: actionIndex, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'WAITING', nextRunAt: null, error: null } })
      return tx.automationWait.findUnique({ where: { runId_actionIndex: { runId, actionIndex } } })
    }).then(async wait => { if (wait) await this.check(wait.id, orgId) })
  }

  /** Both event handlers and the recovery timer use this same atomic transition. */
  async check(id: string, orgId: string) {
    return this.prisma.$transaction(async tx => {
      await this.lock(tx, orgId)
      const wait = await tx.automationWait.findFirst({ where: { id, orgId, status: 'WAITING' } })
      if (!wait) return
      const run = await tx.automationRun.findFirst({ where: { id: wait.runId, orgId } })
      const auto = run && await tx.automation.findFirst({ where: { id: run.automationId, orgId, isActive: true } })
      const now = await this.now(tx)
      const cancel = async (reason: string) => {
        await tx.automationWait.updateMany({ where: { id, status: 'WAITING' }, data: { status: 'CANCELLED', completedAt: now, outcome: 'CANCELLED' } })
        if (run) await tx.automationRun.updateMany({ where: { id: run.id, status: 'WAITING', nextAction: wait.actionIndex }, data: { status: 'CANCELLED', nextRunAt: null, error: reason } })
      }
      if (!run || run.status !== 'WAITING' || run.nextAction !== wait.actionIndex || !await executionDefinition(tx, 'RULE', run, auto)) return cancel('Automation was stopped or its pinned version is unavailable')
      try {
        const context = await loadAutomationContext(tx as any, run.event as AutomationEvent)
        if (context['contact.subscribed'] === false || (context['conversation.status'] && !['OPEN', 'PENDING'].includes(String(context['conversation.status'])))) return cancel('Customer opted out or conversation is closed')
        if (wait.kind === 'DEAL_STAGE') await loadAutomationContext(tx as any, { ...(run.event as AutomationEvent), dealId: wait.subjectKey.slice(5) })
      } catch (err) {
        if (err instanceof BadRequestException) return cancel(err.message)
        throw err
      }
      const config = wait.config as WaitConfig
      let success = false
      let cursor = wait.cursor
      const signals = wait.kind === 'BUSINESS_HOURS' ? [] : await tx.automationSignal.findMany({ where: {
        orgId, subjectKey: wait.subjectKey, kind: wait.kind,
        // Confirmations already received for this exact contact/order are authoritative.
        ...(wait.kind !== 'PAYMENT' && { id: { gt: wait.cursor } }), createdAt: { lt: wait.deadline },
      }, orderBy: { id: 'asc' }, take: 100 })
      for (const signal of signals) {
        cursor = signal.id > cursor ? signal.id : cursor
        const payload = signal.payload as any
        if (wait.kind === 'PAYMENT' || (wait.kind === 'REPLY' && (!config.keyword || matchesKeyword(payload.message || '', config.keyword))) || (wait.kind === 'DEAL_STAGE' && payload.stage === config.stage)) { success = true; break }
      }
      if (!success && now < wait.deadline) {
        if (wait.kind === 'DEAL_STAGE') {
          const deal = await tx.deal.findFirst({ where: { id: wait.subjectKey.slice(5), orgId }, select: { stage: true } })
          success = deal?.stage === config.stage
        } else if (wait.kind === 'BUSINESS_HOURS') {
          const org = await tx.organization.findUnique({ where: { id: orgId }, select: { timezone: true, businessHours: true } })
          if (!org) return cancel('Workspace not found')
          const hours = org.businessHours as BusinessHoursConfig | null
          success = isWithinBusinessHours(hours ? { ...hours, timezone: hours.timezone || org.timezone } : null, now)
        }
      }
      // Drain every pre-deadline inbox page before choosing timeout.
      if (!success && (now < wait.deadline || signals.length === 100)) {
        await tx.automationWait.updateMany({ where: { id, status: 'WAITING' }, data: { cursor, nextCheckAt: new Date(Math.min(wait.deadline.getTime(), now.getTime() + 10000)) } })
        return
      }
      const outcome = success ? 'SUCCESS' : 'TIMEOUT'
      const actions = run.actions as any[]
      const next = waitDestination(config, wait.actionIndex, actions.length, outcome)
      const changed = await tx.automationRun.updateMany({ where: { id: run.id, status: 'WAITING', nextAction: wait.actionIndex }, data: {
        nextAction: next < 0 ? actions.length : next, status: next < 0 ? 'COMPLETED' : 'PENDING', mustRecheck: true,
        nextRunAt: next < 0 ? null : new Date(now.getTime() + actions[next].delayMinutes * 60000), error: null,
      } })
      await tx.automationWait.updateMany({ where: { id, status: 'WAITING' }, data: { status: changed.count ? 'RESUMED' : 'CANCELLED', outcome: changed.count ? outcome : 'CANCELLED', completedAt: now, cursor } })
    })
  }

  async recover() {
    const waits = await this.prisma.automationWait.findMany({ where: { status: 'WAITING', nextCheckAt: { lte: new Date() } }, orderBy: { nextCheckAt: 'asc' }, take: 100 })
    for (const wait of waits) {
      try { await this.check(wait.id, wait.orgId) }
      catch (err: any) { this.logger.warn(`Wait ${wait.id} recovery failed: ${err?.message}`) }
    }
    // Preserve proof during long outages until every waiting execution in that workspace is reconciled.
    // Payment confirmations stay until workspace deletion, so an already-paid order remains known.
    await this.prisma.automationSignal.deleteMany({ where: {
      kind: { in: ['REPLY', 'DEAL_STAGE'] }, createdAt: { lt: new Date(Date.now() - 31 * 86400000) },
      org: { automationWaits: { none: { status: 'WAITING' } } },
    } })
  }
}
