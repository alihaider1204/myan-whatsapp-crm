import { Controller, Post, Body } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiSecurity } from '@nestjs/swagger'
import { EventsService } from './events.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'

@ApiTags('Events')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('events')
export class EventsController {
  constructor(private events: EventsService) {}

  /** Call with an API key (x-api-key header) from your store or backend. */
  @Post('order')
  @AllowApiKey()
  order(@OrgId() orgId: string, @Body() body: any) {
    return this.events.handleOrderEvent(orgId, body)
  }
}
