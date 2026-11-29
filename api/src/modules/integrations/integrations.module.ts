import { Module, forwardRef } from '@nestjs/common'
import { IntegrationsController } from './integrations.controller'
import { IntegrationsService } from './integrations.service'
import { EventsModule } from '../events/events.module'
import { AutomationModule } from '../automation/automation.module'

@Module({
  imports: [forwardRef(() => EventsModule), forwardRef(() => AutomationModule)],
  controllers: [IntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
