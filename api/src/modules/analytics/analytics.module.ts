import { Module } from '@nestjs/common'
import { AnalyticsController } from './analytics.controller'
import { AnalyticsService } from './analytics.service'
import { DailyReportService } from './daily-report.service'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'

@Module({
  imports: [NotificationsModule, EmailModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, DailyReportService],
  exports: [AnalyticsService, DailyReportService],
})
export class AnalyticsModule {}
