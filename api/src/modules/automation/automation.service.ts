import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { optionalString, requiredString } from '../../common/utils/pick.util'
import { ACTION_TYPES, TRIGGER_TYPES } from './automation-engine.service'
import { parseConditions, validateVariables } from './conditions.util'
import { parseWaitConfig } from './wait-config'
import { parsePriority } from '../orchestration/orchestration.service'
import { assertDraftRevision, PublishingService } from '../publishing/publishing.service'
import { AUTOMATION_PLAYBOOKS } from './automation-templates.util'

@Injectable()
export class AutomationService {
  constructor(private prisma: PrismaService, @Optional() private publishing?: PublishingService) {}
  private publisher() { return this.publishing || new PublishingService(this.prisma) }

  async list(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const [data, total] = await Promise.all([
      this.prisma.automation.findMany({
        where: { orgId },
        include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.automation.count({ where: { orgId } }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async findOne(orgId: string, id: string) {
    const a = await this.prisma.automation.findFirst({
      where: { id, orgId },
      include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } },
    })
    if (!a) throw new NotFoundException('Automation not found')
    return a
  }

  parseTriggers(raw: any) {
    if (!Array.isArray(raw) || !raw.length) throw new BadRequestException('Add at least one trigger')
    if (raw.length > 10) throw new BadRequestException('Use at most 10 triggers')
    return raw.map((t: any) => {
      const type = String(t?.type || '').toUpperCase()
      if (!TRIGGER_TYPES.includes(type)) throw new BadRequestException(`Unknown trigger "${t?.type}"`)
      const config = t?.config && typeof t.config === 'object' ? t.config : {}
      if (type === 'KEYWORD' && !String(config.keywords || config.keyword || '').trim()) {
        throw new BadRequestException('Keyword triggers need at least one keyword')
      }
      return { type, config }
    })
  }

  private parseActions(raw: any) {
    if (!Array.isArray(raw) || !raw.length) throw new BadRequestException('Add at least one action')
    if (raw.length > 20) throw new BadRequestException('Use at most 20 actions')
    return raw.map((a: any, i: number) => {
      const type = String(a?.type || '').toUpperCase()
      if (!ACTION_TYPES.includes(type)) throw new BadRequestException(`Unknown action "${a?.type}"`)
      const config = type === 'WAIT' ? parseWaitConfig(a.config, i, raw.length) : a?.config && typeof a.config === 'object' ? a.config : {}
      if (type === 'SEND_TEXT' && !String(config.text || '').trim()) throw new BadRequestException('Send text actions need a message')
      if (type === 'SEND_TEMPLATE' && !config.templateId && !config.templateName) throw new BadRequestException('Choose a template')
      for (const key of ['text', 'title', 'description', 'variables']) validateVariables((config as any)[key])
      const delay = Number(a?.delayMinutes ?? 0)
      if (!Number.isInteger(delay) || delay < 0 || delay > 43_200) throw new BadRequestException('Delay must be a whole number between 0 minutes and 30 days')
      return { type, config, delayMinutes: delay, sortOrder: i }
    })
  }

  async create(orgId: string, body: any) {
    const triggers = this.parseTriggers(body?.triggers)
    const actions = this.parseActions(body?.actions)
    return this.prisma.automation.create({
      data: {
        orgId,
        name: requiredString(body?.name, 'Name', 120),
        description: optionalString(body?.description, 500) ?? null,
        isActive: false,
        priority: parsePriority(body?.priority, 50),
        conditions: parseConditions(body?.conditions) as any,
        cooldownMinutes: this.parseCooldown(body?.cooldownMinutes),
        recheckConditions: this.parseRecheck(body?.recheckConditions),
        triggers: { create: triggers },
        actions: { create: actions },
      },
      include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } },
    })
  }

  async update(orgId: string, id: string, body: any) {
    if (body?.isActive !== undefined) throw new BadRequestException('Use publish or pause controls to change the live rule')
    const triggers = body?.triggers !== undefined ? this.parseTriggers(body.triggers) : null
    const actions = body?.actions !== undefined ? this.parseActions(body.actions) : null
    const conditions = body?.conditions !== undefined ? parseConditions(body.conditions) : undefined
    const cooldownMinutes = body?.cooldownMinutes !== undefined ? this.parseCooldown(body.cooldownMinutes) : undefined
    const recheckConditions = body?.recheckConditions !== undefined ? this.parseRecheck(body.recheckConditions) : undefined

    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'RULE', orgId, id)
      assertDraftRevision(current, body?.expectedRevision)
      if (triggers) {
        await tx.automationTrigger.deleteMany({ where: { automationId: id } })
        await tx.automationTrigger.createMany({ data: triggers.map(t => ({ ...t, automationId: id })) })
      }
      if (actions) {
        await tx.automationAction.deleteMany({ where: { automationId: id } })
        await tx.automationAction.createMany({ data: actions.map(a => ({ ...a, automationId: id })) })
      }
      await tx.automation.update({
        where: { id },
        data: {
          hasDraft: true, draftRevision: { increment: 1 },
          ...(conditions !== undefined && { conditions: conditions as any }),
          ...(cooldownMinutes !== undefined && { cooldownMinutes }),
          ...(recheckConditions !== undefined && { recheckConditions }),
          ...(body?.priority !== undefined && { priority: parsePriority(body.priority, 50) }),
          ...(body?.name !== undefined && { name: requiredString(body.name, 'Name', 120) }),
          ...(body?.description !== undefined && { description: optionalString(body.description, 500) }),
        },
      })
    })
    return this.findOne(orgId, id)
  }

  async delete(orgId: string, id: string) {
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
      const res = await tx.automation.deleteMany({ where: { id, orgId } })
      if (!res.count) throw new NotFoundException('Automation not found')
      await tx.automationRun.updateMany({ where: { automationId: id, orgId, status: { in: ['PENDING', 'FAILED', 'WAITING'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: 'Automation was deleted' } })
      await tx.automationWait.updateMany({ where: { orgId, run: { automationId: id }, status: 'WAITING' }, data: { status: 'CANCELLED', outcome: 'CANCELLED', completedAt: new Date() } })
    })
    return { message: 'Automation deleted' }
  }

  async toggle(orgId: string, id: string, isActive: boolean) {
    if (typeof isActive !== 'boolean') throw new BadRequestException('Choose whether the automation is active')
    return this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'RULE', orgId, id)
      if (isActive && !current.publishedVersionId) throw new BadRequestException('Publish a saved draft before activating this rule')
      const auto = await tx.automation.update({ where: { id }, data: { isActive } })
      if (!isActive) {
        await tx.automationRun.updateMany({ where: { automationId: id, orgId, status: { in: ['PENDING', 'FAILED', 'WAITING'] } }, data: { status: 'CANCELLED', nextRunAt: null, error: 'Automation was paused' } })
        await tx.automationWait.updateMany({ where: { orgId, run: { automationId: id }, status: 'WAITING' }, data: { status: 'CANCELLED', outcome: 'CANCELLED', completedAt: new Date() } })
      }
      return auto
    })
  }

  private publishedDefinition(row: any) {
    const actions = this.parseActions(row.actions)
    for (const [index, action] of actions.entries()) {
      const cfg: any = action.config
      const text = (value: any, max: number) => typeof value === 'string' && !!value.trim() && value.length <= max
      const invalid = () => { throw new BadRequestException(`Action ${index + 1} (${action.type}) needs valid settings before publishing`) }
      if (action.type === 'SEND_TEXT' && !text(cfg.text, 4096)) invalid()
      if ((action.type === 'ADD_TAG' || action.type === 'REMOVE_TAG') && !text(cfg.tag, 50)) invalid()
      if (action.type === 'NOTIFY_TEAM' && !text(cfg.title, 180)) invalid()
      if (action.type === 'ADD_INTERNAL_COMMENT' && !text(cfg.text || cfg.body, 1000)) invalid()
      if (action.type === 'ADD_LABEL' && !text(cfg.labelId, 100)) invalid()
      if (action.type === 'ENROLL_SEQUENCE' && !text(cfg.sequenceId, 100)) invalid()
      if (action.type === 'SEND_TEMPLATE' && !text(cfg.templateId, 100) && !text(cfg.templateName, 100)) invalid()
      for (const key of ['templateId', 'templateName', 'userId', 'assigneeId']) if (cfg[key] !== undefined && cfg[key] !== null && cfg[key] !== '' && !text(cfg[key], 100)) invalid()
      if (action.type === 'SEND_TEMPLATE' && cfg.variables !== undefined && (!Array.isArray(cfg.variables) || cfg.variables.length > 50 || cfg.variables.some(value => typeof value !== 'string'))) invalid()
      if (action.type === 'UPDATE_LEAD' && !['NEW', 'QUALIFIED', 'NURTURING', 'WON', 'LOST'].includes(cfg.status)) invalid()
      if (action.type === 'UPDATE_DEAL' && !['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].includes(cfg.stage)) invalid()
      if (action.type === 'CREATE_TASK' && ((cfg.title !== undefined && !text(cfg.title, 300)) || (cfg.dueInHours !== undefined && (typeof cfg.dueInHours !== 'number' || !Number.isFinite(cfg.dueInHours) || cfg.dueInHours <= 0 || cfg.dueInHours > 8760)))) invalid()
      if (action.type === 'WEBHOOK' && cfg.url) {
        try { const url = new URL(cfg.url); if (url.protocol !== 'https:' || url.username || url.password) invalid() } catch { invalid() }
      }
    }
    return {
      schemaVersion: 1, name: requiredString(row.name, 'Name', 120), description: row.description || null,
      priority: parsePriority(row.priority, 50), triggers: this.parseTriggers(row.triggers), actions,
      conditions: parseConditions(row.conditions), cooldownMinutes: this.parseCooldown(row.cooldownMinutes), recheckConditions: this.parseRecheck(row.recheckConditions),
    }
  }

  private async validateReferences(tx: any, orgId: string, actions: any[]) {
    for (const [index, action] of actions.entries()) {
      const cfg = action.config || {}
      let exists = true
      if (action.type === 'ADD_LABEL') exists = !!await tx.label.findFirst({ where: { id: cfg.labelId, orgId } })
      if (action.type === 'ENROLL_SEQUENCE') exists = !!await tx.sequence.findFirst({ where: { id: cfg.sequenceId, orgId } })
      if (action.type === 'SEND_TEMPLATE') exists = !!await tx.template.findFirst({ where: { orgId, status: 'APPROVED', ...(cfg.templateId ? { id: cfg.templateId } : { name: cfg.templateName }) } })
      const userId = action.type === 'ASSIGN_AGENT' ? cfg.userId : action.type === 'CREATE_TASK' ? cfg.assigneeId : undefined
      if (userId) exists = !!await tx.membership.findFirst({ where: { orgId, userId, status: 'ACTIVE' } })
      if (!exists) throw new BadRequestException(`Action ${index + 1} references an unavailable workspace resource`)
    }
  }

  async publish(orgId: string, id: string, expectedRevision: number, actorId?: string) {
    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'RULE', orgId, id)
      assertDraftRevision(current, expectedRevision)
      const definition = this.publishedDefinition(current)
      await this.validateReferences(tx, orgId, definition.actions)
      await this.publisher().append(tx, 'RULE', current, definition, actorId)
    })
    return this.findOne(orgId, id)
  }
  async versions(orgId: string, id: string, query: any) { await this.findOne(orgId, id); return this.publisher().list(orgId, 'RULE', id, query) }
  async version(orgId: string, id: string, versionId: string) { await this.findOne(orgId, id); return this.publisher().get(orgId, 'RULE', id, versionId) }
  async rollback(orgId: string, id: string, versionId: string, expectedRevision: number, actorId?: string) {
    await this.prisma.$transaction(async tx => {
      const current = await this.publisher().lock(tx, 'RULE', orgId, id)
      assertDraftRevision(current, expectedRevision)
      const version = await this.publisher().get(orgId, 'RULE', id, versionId, tx)
      const definition = this.publishedDefinition(version.definition)
      await this.validateReferences(tx, orgId, definition.actions)
      await this.publisher().append(tx, 'RULE', current, definition, actorId, version.id)
    })
    return this.findOne(orgId, id)
  }

  private parseCooldown(value: unknown) {
    const n = value === undefined ? 0 : typeof value === 'number' ? value : NaN
    if (!Number.isInteger(n) || n < 0 || n > 1440) throw new BadRequestException('Cooldown must be a whole number between 0 and 1440 minutes')
    return n
  }

  async simulationDefinition(orgId: string, id: string, versionId?: string) {
    const draft = await this.findOne(orgId, id)
    const version = versionId ? await this.publisher().get(orgId, 'RULE', id, versionId) : null
    return { definition: this.publishedDefinition(version ? version.definition : draft), source: version ? { source: 'version', id: version.id, number: version.number } : { source: 'draft', revision: draft.draftRevision } }
  }

  private parseRecheck(value: unknown) {
    if (value === undefined) return false
    if (typeof value !== 'boolean') throw new BadRequestException('Condition rechecking must be true or false')
    return value
  }

  listPlaybooks() {
    return { data: AUTOMATION_PLAYBOOKS }
  }

  async installPlaybook(orgId: string, playbookId: string, actorId?: string, autoActivate = true) {
    const pb = AUTOMATION_PLAYBOOKS.find(p => p.id === playbookId)
    if (!pb) throw new NotFoundException('Automation playbook not found')

    const existing = await this.prisma.automation.findFirst({
      where: { orgId, name: pb.name },
      include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } },
    })
    if (existing) {
      if (autoActivate && !existing.isActive) {
        if (!existing.publishedVersionId) await this.publish(orgId, existing.id, existing.draftRevision, actorId)
        await this.toggle(orgId, existing.id, true)
        return { installed: false, activated: true, automation: await this.findOne(orgId, existing.id) }
      }
      return { installed: false, activated: false, automation: existing }
    }

    const created = await this.create(orgId, {
      name: pb.name,
      description: pb.description,
      triggers: pb.triggers,
      conditions: pb.conditions,
      actions: pb.actions,
      cooldownMinutes: pb.cooldownMinutes,
      priority: pb.priority,
    })
    const published = await this.publish(orgId, created.id, created.draftRevision, actorId)
    if (autoActivate) {
      await this.toggle(orgId, published.id, true)
    }
    return { installed: true, activated: autoActivate, automation: await this.findOne(orgId, created.id) }
  }
}
