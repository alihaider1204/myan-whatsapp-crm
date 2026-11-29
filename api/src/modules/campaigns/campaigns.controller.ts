import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { CampaignsService } from './campaigns.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Campaigns')
@ApiBearerAuth()
@Roles('MANAGER')
@Controller('campaigns')
export class CampaignsController {
  constructor(private campaigns: CampaignsService) {}

  @Get() list(@OrgId() orgId: string, @Query() q: any) { return this.campaigns.list(orgId, q) }
  @Get(':id') findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.findOne(orgId, id) }
  @Post() create(@OrgId() orgId: string, @Body() body: any) { return this.campaigns.create(orgId, body) }
  @Patch(':id') update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) { return this.campaigns.update(orgId, id, body) }
  @Delete(':id') delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.delete(orgId, id) }

  @Post(':id/contacts')
  addContacts(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { contactIds?: string[]; tags?: string[]; leadStatus?: string; all?: boolean },
  ) {
    return this.campaigns.addAudience(orgId, id, body || {})
  }

  @Delete(':id/contacts') clearContacts(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.clearAudience(orgId, id) }
  @Get(':id/recipients') recipients(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: any) { return this.campaigns.recipients(orgId, id, q) }
  @Post(':id/schedule') schedule(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { scheduledAt: string }) { return this.campaigns.schedule(orgId, id, body?.scheduledAt) }
  @Post(':id/unschedule') unschedule(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.unschedule(orgId, id) }
  @Post(':id/send') send(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.send(orgId, id) }
  @Post(':id/pause') pause(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.pause(orgId, id) }
  @Post(':id/resume') resume(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.resume(orgId, id) }
  @Post(':id/cancel') cancel(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.cancel(orgId, id) }
  @Get(':id/stats') stats(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.getStats(orgId, id) }
}
