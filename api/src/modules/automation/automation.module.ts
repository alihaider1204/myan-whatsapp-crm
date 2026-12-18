import { Module } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { AutomationController } from './automation.controller'
import { AutomationService } from './automation.service'
import { AutomationEngineService } from './automation-engine.service'
import { AutomationSweeperService } from './automation-sweeper.service'
import { AutomationProcessor } from '../../workers/automation.processor'
import { AssignmentModule } from '../assignment/assignment.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { AutomationWaitsService } from './automation-waits.service'

@Module({
  imports: [AssignmentModule, NotificationsModule, BullModule.registerQueue({ name: 'automation-actions' })],
  controllers: [AutomationController],
  providers: [AutomationService, AutomationEngineService, AutomationSweeperService, AutomationProcessor, AutomationWaitsService],
  exports: [AutomationService, AutomationEngineService, AutomationSweeperService],
})
export class AutomationModule {}
