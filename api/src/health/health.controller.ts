import { Controller, Get, Res, ServiceUnavailableException, ForbiddenException } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { InjectQueue } from '@nestjs/bullmq'
import { Queue } from 'bullmq'
import { Public } from '../common/decorators/public.decorator'
import { PrismaService } from '../prisma/prisma.service'
import { probe } from './probe'
import { Roles } from '../common/decorators/roles.decorator'
import { OrgId } from '../common/decorators/org-id.decorator'

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService, @InjectQueue('webhook-ingest') private queue: Queue) {}

  @Public()
  @SkipThrottle()
  @Get('live')
  live() { return { status: 'ok' } }

  @Roles('MANAGER')
  @Get('automation')
  async automation(@OrgId() orgId: string) {
    if (!orgId) throw new ForbiddenException('Workspace is required')
    const now = new Date(), stale = new Date(now.getTime() - 120000)
    const [pendingRuns, overdueRuns, failedRuns, overdueWaits, pendingReplies, overdueReplies, failedReplies, unprocessedWebhooks] = await Promise.all([
      this.prisma.automationRun.count({ where: { orgId, status: 'PENDING' } }),
      this.prisma.automationRun.count({ where: { orgId, status: 'PENDING', nextRunAt: { lt: stale } } }),
      this.prisma.automationRun.count({ where: { orgId, status: 'FAILED' } }),
      this.prisma.automationWait.count({ where: { orgId, status: 'WAITING', deadline: { lt: stale } } }),
      this.prisma.chatbotTurn.count({ where: { orgId, status: 'PENDING' } }),
      this.prisma.chatbotTurn.count({ where: { orgId, status: 'PENDING', nextAttemptAt: { lt: stale } } }),
      this.prisma.chatbotTurn.count({ where: { orgId, status: 'FAILED' } }),
      this.prisma.webhookEvent.count({ where: { orgId, processed: false, createdAt: { lt: stale } } }),
    ])
    return { status: overdueRuns || failedRuns || overdueWaits || overdueReplies || failedReplies || unprocessedWebhooks ? 'attention' : 'ok', timestamp: now.toISOString(), thresholdSeconds: 120,
      counts: { pendingRuns, overdueRuns, failedRuns, overdueWaits, pendingReplies, overdueReplies, failedReplies, unprocessedWebhooks } }
  }

  @Public()
  @SkipThrottle()
  @Get()
  async check(@Res({ passthrough: true }) response?: { status: (code: number) => unknown }) {
    const [database, redis] = await Promise.all([probe(() => this.prisma.$queryRaw`SELECT 1`), probe(() => this.queue.client.then(c => (c as any).ping()))])
    const checks = { database, redis }
    const healthy = Object.values(checks).every(v => v === 'ok')
    const body = { status: healthy ? 'ok' : 'degraded', checks, timestamp: new Date().toISOString() }
    // Return the same diagnostic shape on 503; the global exception filter strips custom bodies.
    if (!healthy) {
      if (response) response.status(503)
      else throw new ServiceUnavailableException(body)
    }
    return body
  }
}
