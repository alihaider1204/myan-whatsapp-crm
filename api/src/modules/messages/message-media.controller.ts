import { Controller, Get, Param, Res, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { MessagesService } from './messages.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Messages')
@ApiBearerAuth()
@Controller('messages')
export class MessageMediaController {
  constructor(private messages: MessagesService) {}

  @Get(':id/media')
  media(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response, @CurrentUser() user: any) {
    return this.messages.streamMedia(orgId, id, res, agentScopeUserId(user))
  }
}
