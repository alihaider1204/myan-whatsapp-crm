import { Module } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { AutomationController } from './automation.controller'
import { AutomationService } from './automation.service'
import { AutomationEngineService } from './automation-engine.service'
import { AutomationProcessor } from '../../workers/automation.processor'
import { AssignmentModule } from '../assignment/assignment.module'
import { AutomationWaitsService } from './automation-waits.service'

@Module({
  imports: [AssignmentModule, BullModule.registerQueue({ name: 'automation-actions' })],
  controllers: [AutomationController],
  providers: [AutomationService, AutomationEngineService, AutomationProcessor, AutomationWaitsService],
  exports: [AutomationService, AutomationEngineService],
})
export class AutomationModule {}
