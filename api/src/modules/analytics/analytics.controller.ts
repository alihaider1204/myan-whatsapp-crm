import { Controller, Get, Post, Query } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { AnalyticsService } from './analytics.service'
import { DailyReportService } from './daily-report.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private analytics: AnalyticsService, private dailyReports: DailyReportService) {}

  @Get('dashboard') dashboard(@OrgId() orgId: string, @Query('range') range: string) { return this.analytics.getDashboard(orgId, range) }
  @Get('messages') messages(@OrgId() orgId: string, @Query() q: any) { return this.analytics.getMessageStats(orgId, q.from, q.to) }
  @Get('campaigns') campaigns(@OrgId() orgId: string, @Query('range') range: string) { return this.analytics.getCampaignStats(orgId, range) }
  @Get('conversations') conversations(@OrgId() orgId: string, @Query('range') range: string) { return this.analytics.getConversationStats(orgId, range) }
  @Get('report') report(@OrgId() orgId: string, @Query('from') from: string, @Query('to') to: string) { return this.analytics.report(orgId, from, to) }
  @Get('lifecycle-funnel') lifecycleFunnel(@OrgId() orgId: string) { return this.analytics.getLifecycleFunnel(orgId) }
  @Get('sales-insights') salesInsights(@OrgId() orgId: string, @Query('from') from?: string, @Query('to') to?: string) { return this.analytics.getSalesInsights(orgId, from, to) }

  @Get('executive-summary')
  executiveSummary(@OrgId() orgId: string, @Query('scope') scope: string, @CurrentUser() user: any) {
    return this.analytics.getExecutiveSummary(orgId, user?.id, user?.role, scope === 'all' ? 'all' : 'current')
  }

  @Get('team-summary')
  @Roles('MANAGER')
  teamSummary(@OrgId() orgId: string, @Query('range') range: string) {
    return this.analytics.getCompanyMetrics(orgId, range)
  }

  @Get('ceo-overview')
  @Roles('OWNER')
  ceoOverview(@OrgId() orgId: string, @Query('range') range: string, @CurrentUser() user: any) {
    return this.analytics.getCeoOverview(user.id, orgId, range)
  }

  @Post('ceo-overview/send-daily-report')
  @Roles('OWNER')
  sendDailyReport(@CurrentUser() user: any) {
    return this.dailyReports.sendDailyReports(user.id)
  }
}
