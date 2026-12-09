import { Controller, Get, Patch, Post, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ConversationsService } from './conversations.service'
import { MessagesService } from '../messages/messages.service'
import { StartConversationDto } from '../messages/dto/messages.dto'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Conversations')
@ApiBearerAuth()
@Controller('conversations')
export class ConversationsController {
  constructor(private convos: ConversationsService, private messages: MessagesService) {}

  @Get()
  list(@OrgId() orgId: string, @Query() query: any, @CurrentUser() user: any) {
    return this.convos.list(orgId, query, user.id, agentScopeUserId(user))
  }

  /** Start a WhatsApp conversation with a contact using an approved template. */
  @Post('start')
  @AllowApiKey()
  start(@OrgId() orgId: string, @Body() body: StartConversationDto, @CurrentUser() user: any) {
    return this.messages.startConversation(orgId, body, user.id || null, agentScopeUserId(user))
  }

  @Get(':id')
  findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.findOne(orgId, id, agentScopeUserId(user))
  }

  @Patch(':id')
  update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.convos.update(orgId, id, body, agentScopeUserId(user))
  }

  @Patch(':id/assign')
  @Roles('MANAGER')
  assign(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { assigneeId: string | null }, @CurrentUser() user: any) {
    return this.convos.assign(orgId, id, body?.assigneeId || null, user.id)
  }

  @Patch(':id/resolve')
  resolve(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.resolve(orgId, id, agentScopeUserId(user))
  }

  @Patch(':id/reopen')
  reopen(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.reopen(orgId, id, agentScopeUserId(user))
  }

  @Patch(':id/archive')
  archive(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.archive(orgId, id, agentScopeUserId(user))
  }

  @Patch(':id/pin')
  pin(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { pin: boolean }, @CurrentUser() user: any) {
    return this.convos.pin(orgId, id, !!body?.pin, agentScopeUserId(user))
  }

  @Patch(':id/snooze')
  snooze(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { preset?: string; until?: string | null }, @CurrentUser() user: any) {
    return this.convos.snooze(orgId, id, body || {}, agentScopeUserId(user))
  }

  @Post(':id/summarize')
  summarize(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.summarize(orgId, id, agentScopeUserId(user))
  }

  @Patch(':id/read')
  markRead(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.convos.markRead(orgId, id, agentScopeUserId(user))
  }

  @Post(':id/labels/:labelId')
  addLabel(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('labelId', ParseUUIDPipe) labelId: string, @CurrentUser() user: any) {
    return this.convos.addLabel(orgId, id, labelId, agentScopeUserId(user))
  }

  @Delete(':id/labels/:labelId')
  removeLabel(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('labelId', ParseUUIDPipe) labelId: string, @CurrentUser() user: any) {
    return this.convos.removeLabel(orgId, id, labelId, agentScopeUserId(user))
  }
}
