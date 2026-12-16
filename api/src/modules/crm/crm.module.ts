import { Module, forwardRef } from '@nestjs/common'
import { CrmController } from './crm.controller'
import { CrmService } from './crm.service'
import { IncomingLeadsService } from './incoming-leads.service'
import { TaskReminderService } from './task-reminder.service'
import { CommissionsService } from './commissions.service'
import { NotificationsModule } from '../notifications/notifications.module'
import { AutomationModule } from '../automation/automation.module'

@Module({
  imports: [NotificationsModule, forwardRef(() => AutomationModule)],
  controllers: [CrmController],
  providers: [CrmService, IncomingLeadsService, TaskReminderService, CommissionsService],
  exports: [CrmService, IncomingLeadsService, CommissionsService],
})
export class CrmModule {}
