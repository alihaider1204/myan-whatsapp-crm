import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { CampaignsService } from './campaigns.service'
import { withAdvisoryLock } from '../../common/utils/lock.util'

@Injectable()
export class CampaignSchedulerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CampaignSchedulerService.name)

  constructor(private prisma: PrismaService, private campaigns: CampaignsService) {}

  /** After a restart, make sure every running campaign has a send job. */
  async onApplicationBootstrap() {
    try {
      const running = await this.prisma.campaign.findMany({ where: { status: 'RUNNING' }, select: { id: true, orgId: true } })
      for (const c of running) await this.campaigns.enqueue(c.id, c.orgId)
      if (running.length) this.logger.log(`Resumed ${running.length} running campaign(s)`)
    } catch (err: any) {
      this.logger.warn(`Could not resume running campaigns: ${err?.message}`)
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processScheduledCampaigns() {
    await withAdvisoryLock(this.prisma, 'cron:scheduled-campaigns', async () => {
      const due = await this.prisma.campaign.findMany({
        where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
        take: 50,
      })
      for (const campaign of due) {
        try {
          this.logger.log(`Starting scheduled campaign ${campaign.id}`)
          await this.campaigns.startScheduled(campaign.orgId, campaign.id)
        } catch (err: any) {
          this.logger.warn(`Failed to start campaign ${campaign.id}: ${err?.message || err}`)
        }
      }
    }).catch(err => this.logger.error(`Campaign scheduler failed: ${err?.message}`))
  }
}
