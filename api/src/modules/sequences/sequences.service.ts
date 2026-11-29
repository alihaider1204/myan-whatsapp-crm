import { Injectable, NotFoundException, BadRequestException, Logger, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { Cron, CronExpression } from '@nestjs/schedule'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { optionalString, requiredString, stringArray } from '../../common/utils/pick.util'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import type { MessagesService } from '../messages/messages.service'
import { AutomationSuppressed, OrchestrationService, Owner } from '../orchestration/orchestration.service'

const RETRY_DELAY_MS = 60 * 60 * 1000

@Injectable()
export class SequencesService {
  private readonly logger = new Logger(SequencesService.name)
  private messagesService?: MessagesService

  constructor(private prisma: PrismaService, private moduleRef: ModuleRef, @Optional() private orchestration?: OrchestrationService) {}

  private async messages(): Promise<MessagesService> {
    if (!this.messagesService) {
      const { MessagesService } = await import('../messages/messages.service')
      this.messagesService = this.moduleRef.get(MessagesService, { strict: false })
    }
    return this.messagesService
  }

  async list(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const [data, total] = await Promise.all([
      this.prisma.sequence.findMany({
        where: { orgId },
        include: {
          steps: { orderBy: { sortOrder: 'asc' }, include: { template: { select: { id: true, name: true, status: true } } } },
          _count: { select: { enrollments: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.sequence.count({ where: { orgId } }),
    ])
    const counts = await this.prisma.sequenceEnrollment.groupBy({
      by: ['sequenceId', 'status'],
      where: { orgId, sequenceId: { in: data.map(s => s.id) } },
      _count: { _all: true },
    })
    return {
      ...buildPaginatedResult(
        data.map(s => ({
          ...s,
          enrollmentStats: Object.fromEntries(counts.filter(c => c.sequenceId === s.id).map(c => [c.status, c._count._all])),
        })),
        total,
        query,
      ),
    }
  }

  async findOne(orgId: string, id: string) {
    const s = await this.prisma.sequence.findFirst({
      where: { id, orgId },
      include: { steps: { orderBy: { sortOrder: 'asc' } }, _count: { select: { enrollments: true } } },
    })
    if (!s) throw new NotFoundException('Sequence not found')
    return s
  }

  private async parseSteps(orgId: string, raw: any) {
    if (!Array.isArray(raw) || !raw.length) throw new BadRequestException('Add at least one step')
    if (raw.length > 30) throw new BadRequestException('A sequence can have at most 30 steps')
    const steps: Array<{ sortOrder: number; delayHours: number; templateId: string | null; bodyText: string | null }> = []
    for (let i = 0; i < raw.length; i++) {
      const s = raw[i] || {}
      const delayHours = Number(s.delayHours ?? 0)
      if (!Number.isFinite(delayHours) || delayHours < 0 || delayHours > 24 * 90) throw new BadRequestException('Step delay must be between 0 hours and 90 days')
      let templateId: string | null = null
      if (s.templateId) {
        const tpl = await this.prisma.template.findFirst({ where: { id: String(s.templateId), orgId } })
        if (!tpl) throw new BadRequestException(`Step ${i + 1}: template not found`)
        templateId = tpl.id
      }
      const bodyText = optionalString(s.bodyText, 4096) ?? null
      if (!templateId && !bodyText) throw new BadRequestException(`Step ${i + 1} needs a template or a message`)
      steps.push({ sortOrder: i, delayHours, templateId, bodyText: templateId ? null : bodyText })
    }
    return steps
  }

  async create(orgId: string, body: any) {
    const steps = await this.parseSteps(orgId, body?.steps)
    return this.prisma.sequence.create({
      data: {
        orgId,
        name: requiredString(body?.name, 'Name', 120),
        description: optionalString(body?.description, 500) ?? null,
        stopOnReply: body?.stopOnReply !== false,
        isActive: body?.isActive !== false,
        steps: { create: steps },
      },
      include: { steps: { orderBy: { sortOrder: 'asc' } } },
    })
  }

  async update(orgId: string, id: string, body: any) {
    await this.findOne(orgId, id)
    const steps = body?.steps !== undefined ? await this.parseSteps(orgId, body.steps) : null
    await this.prisma.$transaction(async tx => {
      if (steps) {
        await tx.sequenceStep.deleteMany({ where: { sequenceId: id } })
        await tx.sequenceStep.createMany({ data: steps.map(s => ({ ...s, sequenceId: id })) })
      }
      await tx.sequence.update({
        where: { id },
        data: {
          ...(body?.name !== undefined && { name: requiredString(body.name, 'Name', 120) }),
          ...(body?.description !== undefined && { description: optionalString(body.description, 500) }),
          ...(body?.stopOnReply !== undefined && { stopOnReply: !!body.stopOnReply }),
          ...(body?.isActive !== undefined && { isActive: !!body.isActive }),
        },
      })
      if (body?.isActive === true) {
        await tx.sequenceEnrollment.updateMany({ where: { sequenceId: id, status: 'PAUSED' }, data: { status: 'ACTIVE', nextRunAt: new Date() } })
      }
    })
    return this.findOne(orgId, id)
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.sequence.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Sequence not found')
    return { message: 'Sequence deleted' }
  }

  async enroll(orgId: string, sequenceId: string, body: { contactIds?: string[]; tags?: string[] }) {
    const seq = await this.findOne(orgId, sequenceId)
    if (!seq.isActive) throw new BadRequestException('Activate the sequence before enrolling contacts')
    if (!seq.steps.length) throw new BadRequestException('This sequence has no steps')

    const or: Prisma.ContactWhereInput[] = []
    const ids = Array.isArray(body?.contactIds) ? body.contactIds.slice(0, 10_000).map(String) : []
    if (ids.length) or.push({ id: { in: ids } })
    const tags = stringArray(body?.tags) || []
    if (tags.length) or.push({ tags: { hasSome: tags } })
    if (!or.length) throw new BadRequestException('Choose contacts or tags to enroll')

    const contacts = await this.prisma.contact.findMany({
      where: { orgId, subscribed: true, phone: { not: null }, OR: or },
      select: { id: true },
      take: 10_000,
    })
    const firstRun = new Date(Date.now() + (seq.steps[0].delayHours || 0) * 3600_000)
    let count = 0
    for (const c of contacts) {
      await this.prisma.sequenceEnrollment.upsert({
        where: { sequenceId_contactId: { sequenceId, contactId: c.id } },
        create: { orgId, sequenceId, contactId: c.id, status: 'ACTIVE', currentStep: 0, nextRunAt: firstRun },
        update: { status: 'ACTIVE', currentStep: 0, nextRunAt: firstRun, lastSentAt: null, lastOutcome: null, lastError: null },
      })
      count++
    }
    return { message: `${count} contact${count === 1 ? '' : 's'} enrolled`, count }
  }

  async enrollments(orgId: string, sequenceId: string, query: any) {
    await this.findOne(orgId, sequenceId)
    const { skip, take } = paginate(query)
    const where: Prisma.SequenceEnrollmentWhereInput = { orgId, sequenceId }
    if (query.status) {
      const status = String(query.status).toUpperCase()
      if (!['ACTIVE', 'COMPLETED', 'STOPPED', 'PAUSED'].includes(status)) throw new BadRequestException('Invalid enrollment status')
      where.status = status as any
    }
    const [data, total] = await Promise.all([
      this.prisma.sequenceEnrollment.findMany({
        where,
        include: { contact: { select: { id: true, name: true, phone: true } } },
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.sequenceEnrollment.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async unenroll(orgId: string, sequenceId: string, contactId: string) {
    await this.prisma.sequenceEnrollment.updateMany({ where: { orgId, sequenceId, contactId, status: 'ACTIVE' }, data: { status: 'STOPPED' } })
    return { message: 'Contact removed from sequence' }
  }

  /** Called on every inbound message: stops sequences configured to stop when the contact replies. */
  async handleReply(orgId: string, contactId: string) {
    await this.prisma.sequenceEnrollment.updateMany({
      where: { orgId, contactId, status: 'ACTIVE', sequence: { stopOnReply: true } },
      data: { status: 'STOPPED', nextRunAt: null },
    })
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueEnrollments() {
    await withAdvisoryLock(this.prisma, 'cron:sequences', async () => {
      const due = await this.prisma.sequenceEnrollment.findMany({
        where: { status: 'ACTIVE', nextRunAt: { lte: new Date() } },
        include: { sequence: { include: { steps: { orderBy: { sortOrder: 'asc' } } } }, contact: true },
        orderBy: { nextRunAt: 'asc' },
        take: 200,
      })
      for (const enrollment of due) await this.runStep(enrollment)
    }).catch(err => this.logger.error(`Sequence job failed: ${err?.message}`))
  }

  private async runStep(enrollment: any) {
    const stop = (status: 'COMPLETED' | 'STOPPED' | 'PAUSED') =>
      this.prisma.sequenceEnrollment.update({ where: { id: enrollment.id }, data: { status, nextRunAt: null } })

    if (!enrollment.sequence.isActive) return stop('PAUSED')
    const steps = enrollment.sequence.steps
    const step = steps[enrollment.currentStep]
    if (!step) return stop('COMPLETED')
    if (!enrollment.contact.phone || !enrollment.contact.subscribed) return stop('STOPPED')

    let owner: Owner | undefined
    let conversationId: string | undefined
    try {
      // Re-read before sending: a reply/unenroll may have happened since the cron query.
      const latest = await this.prisma.sequenceEnrollment.findUnique({ where: { id: enrollment.id } })
      if (!latest || latest.status !== 'ACTIVE' || latest.currentStep !== enrollment.currentStep) return
      let sent = false
      const messages = await this.messages()
      const { conv } = await messages.findOrCreateConversation(enrollment.orgId, {
        channel: 'whatsapp',
        externalId: enrollment.contact.phone,
        inbound: false,
      })
      conversationId = conv.id
      if (this.orchestration) {
        owner = await this.orchestration.acquire(enrollment.orgId, conv.id, 'SEQUENCE', enrollment.id, 10)
        if (!owner) throw new AutomationSuppressed()
      }
      if (step.templateId) {
        // The first variable defaults to the contact's name (e.g. "Hi {{1}}")
        await messages.sendTemplate(enrollment.orgId, conv.id, step.templateId, ['{{contact.name}}'], null, { automation: owner })
        sent = true
      } else if (step.bodyText) {
        const windowOpen = conv.lastInboundAt && Date.now() - new Date(conv.lastInboundAt).getTime() < 24 * 3600_000
        if (windowOpen) {
          await messages.sendText(enrollment.orgId, conv.id, step.bodyText, null, { automated: true, automation: owner })
          sent = true
        }
        else this.logger.log(`Skipped text step for enrollment ${enrollment.id}: 24-hour window closed`)
      }

      const nextIndex = enrollment.currentStep + 1
      if (nextIndex >= steps.length) {
        await this.prisma.sequenceEnrollment.updateMany({
          where: { id: enrollment.id, status: 'ACTIVE', currentStep: enrollment.currentStep },
          data: { status: 'COMPLETED', currentStep: nextIndex, ...(sent ? { lastSentAt: new Date() } : {}), lastOutcome: sent ? 'SENT' : 'SKIPPED_WINDOW_CLOSED', lastError: null, nextRunAt: null },
        })
      } else {
        await this.prisma.sequenceEnrollment.updateMany({
          where: { id: enrollment.id, status: 'ACTIVE', currentStep: enrollment.currentStep },
          data: {
            currentStep: nextIndex,
            ...(sent ? { lastSentAt: new Date() } : {}),
            lastOutcome: sent ? 'SENT' : 'SKIPPED_WINDOW_CLOSED', lastError: null,
            nextRunAt: new Date(Date.now() + (steps[nextIndex].delayHours || 0) * 3600_000),
          },
        })
      }
    } catch (err: any) {
      if (err instanceof AutomationSuppressed) {
        await this.prisma.sequenceEnrollment.updateMany({ where: { id: enrollment.id, status: 'ACTIVE', currentStep: enrollment.currentStep }, data: { lastOutcome: 'DEFERRED_PRIORITY', lastError: null, nextRunAt: new Date(Date.now() + 5 * 60000) } })
        return
      }
      this.logger.warn(`Sequence enrollment ${enrollment.id} failed: ${err?.message || err}`)
      // Back off instead of retrying every minute; this also keeps other enrollments moving
      await this.prisma.sequenceEnrollment.updateMany({
        where: { id: enrollment.id, status: 'ACTIVE', currentStep: enrollment.currentStep },
        data: { lastOutcome: 'FAILED', lastError: String(err?.message || err).slice(0, 500), nextRunAt: new Date(Date.now() + RETRY_DELAY_MS) },
      })
    } finally {
      if (owner && conversationId) await this.orchestration?.release(enrollment.orgId, conversationId, owner)
    }
  }
}
