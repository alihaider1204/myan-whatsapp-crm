import { Injectable, Logger } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'

export interface FollowUpEvaluation {
  eligible: boolean
  reason: 'EXPIRING_SOON' | 'DAY_7' | 'DAY_3' | null
  priority: 'HIGH' | 'MEDIUM'
  title: string
}

export function evaluateFollowUpEligibility(
  q: {
    quoteNumber: string
    customerCompany?: string | null
    status: string
    sentAt?: Date | null
    createdAt: Date
    validUntil?: Date | null
    followUpCount?: number
    lastFollowUpAt?: Date | null
  },
  now = new Date(),
): FollowUpEvaluation {
  if (q.status !== 'SENT') {
    return { eligible: false, reason: null, priority: 'MEDIUM', title: '' }
  }
  const nowMs = now.getTime()
  // Respect 48-hour cooldown between automated follow-up nudges
  if (q.lastFollowUpAt && nowMs - new Date(q.lastFollowUpAt).getTime() < 48 * 3600_000) {
    return { eligible: false, reason: null, priority: 'MEDIUM', title: '' }
  }
  const company = q.customerCompany ? ` — ${q.customerCompany}` : ''
  const count = Number(q.followUpCount || 0)

  // Priority 1: Expiring within 48 hours (and not already expired >7 days ago)
  if (q.validUntil) {
    const msToExpiry = new Date(q.validUntil).getTime() - nowMs
    if (msToExpiry >= -24 * 3600_000 && msToExpiry <= 48 * 3600_000 && count < 3) {
      return {
        eligible: true,
        reason: 'EXPIRING_SOON',
        priority: 'HIGH',
        title: `Expiring soon: Follow up on ${q.quoteNumber}${company}`,
      }
    }
  }

  const refTime = new Date(q.sentAt || q.createdAt).getTime()
  const ageDays = (nowMs - refTime) / 86_400_000

  if (ageDays >= 7 && count < 2) {
    return {
      eligible: true,
      reason: 'DAY_7',
      priority: 'HIGH',
      title: `7-day follow-up: ${q.quoteNumber}${company}`,
    }
  }
  if (ageDays >= 3 && count < 1) {
    return {
      eligible: true,
      reason: 'DAY_3',
      priority: 'MEDIUM',
      title: `3-day follow-up: ${q.quoteNumber}${company}`,
    }
  }
  return { eligible: false, reason: null, priority: 'MEDIUM', title: '' }
}

@Injectable()
export class QuotationFollowUpService {
  private readonly logger = new Logger(QuotationFollowUpService.name)

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_4_HOURS)
  async scheduledRun() {
    try {
      const orgs = await this.prisma.organization.findMany({ select: { id: true } })
      let totalTasks = 0
      for (const o of orgs) {
        const r = await this.runForOrg(o.id)
        totalTasks += r.tasksCreated + r.amcRemindersCreated
      }
      if (totalTasks > 0) {
        this.logger.log(`Automated follow-up cron created ${totalTasks} tasks across ${orgs.length} companies`)
      }
    } catch (err: any) {
      this.logger.error(`Follow-up cron error: ${err?.message || err}`)
    }
  }

  async runForOrg(orgId: string) {
    const now = new Date()
    let tasksCreated = 0
    let quotesNudged = 0
    let amcRemindersCreated = 0

    // 1. Sent quotations needing 3-day / 7-day / expiry follow-up
    const sentQuotes = await this.prisma.quotation.findMany({
      where: { orgId, status: 'SENT', followUpCount: { lt: 3 } },
      select: {
        id: true, quoteNumber: true, customerCompany: true, status: true, contactId: true, leadId: true,
        createdById: true, sentAt: true, createdAt: true, validUntil: true, followUpCount: true, lastFollowUpAt: true,
      },
      take: 200,
    })

    for (const q of sentQuotes) {
      const ev = evaluateFollowUpEligibility(q, now)
      if (!ev.eligible) continue

      await this.prisma.task.create({
        data: {
          orgId,
          title: ev.title,
          taskType: 'FOLLOW_UP',
          priority: ev.priority,
          status: 'PENDING',
          dueAt: new Date(now.getTime() + 24 * 3600_000),
          contactId: q.contactId,
          leadId: q.leadId,
          quotationId: q.id,
          assigneeId: q.createdById,
          createdById: q.createdById,
          description: `Automated ${ev.reason?.replace('_', ' ').toLowerCase()} reminder for sent quotation ${q.quoteNumber}.`,
        },
      })
      await this.prisma.quotation.update({
        where: { id: q.id },
        data: { followUpCount: { increment: 1 }, lastFollowUpAt: now },
      })
      await this.notifications.create(
        orgId,
        q.createdById,
        'SYSTEM',
        ev.title,
        `Check in with ${q.customerCompany || 'the customer'} on ${q.quoteNumber} to close the deal.`,
        { quotationId: q.id },
      ).catch(() => undefined)

      tasksCreated++
      quotesNudged++
    }

    // 2. Active AMC Contracts expiring within 30 days
    const in30Days = new Date(now.getTime() + 30 * 86_400_000)
    const expiringAmcs = await this.prisma.amcContract.findMany({
      where: { orgId, status: 'ACTIVE', renewalAlertSentAt: null, endDate: { gte: now, lte: in30Days } },
      include: { contact: { select: { company: true, name: true } } },
      take: 100,
    })

    if (expiringAmcs.length > 0) {
      const manager = await this.prisma.membership.findFirst({
        where: { orgId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] }, status: 'ACTIVE' },
        select: { userId: true },
      })
      for (const amc of expiringAmcs) {
        const clientName = amc.contact?.company || amc.contact?.name || 'Customer'
        await this.prisma.task.create({
          data: {
            orgId,
            title: `AMC Renewal due: ${amc.contractNumber} — ${clientName}`,
            taskType: 'FOLLOW_UP',
            priority: 'HIGH',
            status: 'PENDING',
            dueAt: new Date(Math.min(amc.endDate.getTime(), now.getTime() + 3 * 86_400_000)),
            contactId: amc.contactId,
            assigneeId: manager?.userId || null,
            createdById: manager?.userId || null,
            description: `AMC "${amc.title}" (${amc.contractNumber}) expires on ${amc.endDate.toISOString().slice(0, 10)}. Send renewal quotation.`,
          },
        })
        await this.prisma.amcContract.update({
          where: { id: amc.id },
          data: { renewalAlertSentAt: now },
        })
        if (manager?.userId) {
          await this.notifications.create(
            orgId,
            manager.userId,
            'SYSTEM',
            `AMC Expiring Soon: ${amc.contractNumber}`,
            `${clientName}'s maintenance contract expires on ${amc.endDate.toISOString().slice(0, 10)}.`,
          ).catch(() => undefined)
        }
        amcRemindersCreated++
      }
    }

    return { tasksCreated, quotesNudged, amcRemindersCreated, checkedQuotes: sentQuotes.length }
  }
}
