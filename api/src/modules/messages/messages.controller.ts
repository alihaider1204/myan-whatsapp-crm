import { Controller, Get, Post, Body, Param, Query, UploadedFile, UseInterceptors, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiBody, ApiConsumes } from '@nestjs/swagger'
import { FileInterceptor } from '@nestjs/platform-express'
import { Throttle } from '@nestjs/throttler'
import { MessagesService } from './messages.service'
import { SendTextMessageDto, SendMediaMessageDto, SendNoteDto, SendTemplateMessageDto } from './dto/messages.dto'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Messages')
@ApiBearerAuth()
@Controller('conversations/:conversationId')
export class MessagesController {
  constructor(private messages: MessagesService) {}

  @Get('messages')
  list(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Query() query: any, @CurrentUser() user: any) {
    return this.messages.listByConversation(orgId, conversationId, query, agentScopeUserId(user))
  }

  @Post('messages/text')
  @AllowApiKey()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiBody({ type: SendTextMessageDto })
  sendText(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) convId: string, @Body() body: SendTextMessageDto, @CurrentUser() user: any) {
    return this.messages.sendText(orgId, convId, body.body, user.id || null, {
      scopedAgentId: agentScopeUserId(user),
      skipWindowCheck: user?.role === 'OWNER',
    })
  }

  @Post('messages/media')
  @AllowApiKey()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiBody({ type: SendMediaMessageDto })
  sendMedia(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) convId: string, @Body() body: SendMediaMessageDto, @CurrentUser() user: any) {
    return this.messages.sendMedia(orgId, convId, body, user.id || null, {
      scopedAgentId: agentScopeUserId(user),
      skipWindowCheck: user?.role === 'OWNER',
    })
  }

  @Post('messages/upload')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @OrgId() orgId: string,
    @Param('conversationId', ParseUUIDPipe) convId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { caption?: string },
    @CurrentUser() user: any,
  ) {
    return this.messages.sendMedia(orgId, convId, { file, caption: body?.caption }, user.id || null, { scopedAgentId: agentScopeUserId(user) })
  }

  @Post('messages/template')
  @AllowApiKey()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiBody({ type: SendTemplateMessageDto })
  sendTemplate(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) convId: string, @Body() body: SendTemplateMessageDto, @CurrentUser() user: any) {
    return this.messages.sendTemplate(orgId, convId, body.templateId, body.variables, user.id || null, { scopedAgentId: agentScopeUserId(user) })
  }

  @Post('messages/note')
  sendNote(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) convId: string, @Body() body: SendNoteDto, @CurrentUser() user: any) {
    return this.messages.sendNote(orgId, convId, body.body, user.id, agentScopeUserId(user))
  }

  @Get('notes')
  listNotes(@OrgId() orgId: string, @Param('conversationId', ParseUUIDPipe) convId: string, @CurrentUser() user: any) {
    return this.messages.listNotes(orgId, convId, agentScopeUserId(user))
  }
}
