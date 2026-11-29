import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'
import { GuidedSessionsService } from './guided-sessions.service'

@ApiTags('Guided conversations')
@ApiBearerAuth()
@Controller('chatbot/conversations')
export class GuidedConversationsController {
  constructor(private sessions: GuidedSessionsService) {}
  @Get(':id') inspect(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.sessions.inspect(orgId, id, agentScopeUserId(user)) }
  @Post(':id/stop') stop(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.sessions.cancel(orgId, id, agentScopeUserId(user)) }
}
