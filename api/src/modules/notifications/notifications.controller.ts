import { Controller, Get, Patch, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { NotificationsService } from './notifications.service'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private notifs: NotificationsService) {}

  @Get() list(@OrgId() orgId: string, @CurrentUser() user: any, @Query() q: any) { return this.notifs.list(orgId, user.id, q) }
  @Patch('read-all') readAll(@CurrentUser() user: any, @OrgId() orgId: string) { return this.notifs.markAllRead(user.id, orgId) }
  @Patch(':id/read') read(@CurrentUser() user: any, @OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifs.markRead(user.id, orgId, id)
  }
}
