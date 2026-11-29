import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'
import { OrchestrationService } from './orchestration.service'

@ApiTags('Conversation automation')
@ApiBearerAuth()
@Controller('conversations/:id/automation')
export class OrchestrationController {
  constructor(private orchestration: OrchestrationService) {}
  @Get() inspect(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.orchestration.inspect(orgId, id, agentScopeUserId(user)) }
  @Post('takeover') takeover(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.orchestration.control(orgId, id, 'HUMAN', user.id, true, agentScopeUserId(user)) }
  @Post('stop') stop(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.orchestration.control(orgId, id, 'STOPPED', user.id, false, agentScopeUserId(user)) }
  @Post('resume') resume(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) { return this.orchestration.control(orgId, id, 'AUTO', user.id, false, agentScopeUserId(user)) }
}
