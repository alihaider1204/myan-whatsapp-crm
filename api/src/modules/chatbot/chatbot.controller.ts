import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ChatbotService } from './chatbot.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'

@ApiTags('Chatbot')
@ApiBearerAuth()
@Controller('chatbot/flows')
export class ChatbotController {
  constructor(private chatbot: ChatbotService) {}

  @Get() list(@OrgId() orgId: string, @Query() q: any) { return this.chatbot.list(orgId, q) }
  @Get('templates') templates() { return this.chatbot.templates() }
  @Post('templates/:templateId') @Roles('MANAGER') createFromTemplate(@OrgId() orgId: string, @Param('templateId') templateId: string, @Body() body: any) { return this.chatbot.createFromTemplate(orgId, templateId, body) }
  @Get(':id') findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.chatbot.findOne(orgId, id) }
  @Post() @Roles('MANAGER') create(@OrgId() orgId: string, @Body() body: any) { return this.chatbot.create(orgId, body) }
  @Patch(':id') @Roles('MANAGER') update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) { return this.chatbot.update(orgId, id, body) }
  @Post(':id/publish') @Roles('MANAGER') publish(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) { return this.chatbot.publish(orgId, id, body?.expectedRevision, user.id) }
  @Get(':id/versions') @Roles('MANAGER') versions(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: any) { return this.chatbot.versions(orgId, id, q) }
  @Get(':id/versions/:versionId') @Roles('MANAGER') version(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('versionId', ParseUUIDPipe) versionId: string) { return this.chatbot.version(orgId, id, versionId) }
  @Post(':id/versions/:versionId/rollback') @Roles('MANAGER') rollback(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('versionId', ParseUUIDPipe) versionId: string, @Body() body: any, @CurrentUser() user: any) { return this.chatbot.rollback(orgId, id, versionId, body?.expectedRevision, user.id) }
  @Post(':id/unpublish') @Roles('MANAGER') unpublish(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.chatbot.unpublish(orgId, id) }
  @Post(':id/test') test(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { message: string; state?: any; timeout?: boolean; versionId?: string }) {
    return this.chatbot.test(orgId, id, String(body?.message || ''), body?.state, body?.timeout === true, body?.versionId)
  }
  @Delete(':id') @Roles('MANAGER') delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.chatbot.delete(orgId, id) }
}
