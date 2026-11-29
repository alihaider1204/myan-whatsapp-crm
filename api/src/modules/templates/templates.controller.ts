import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { TemplatesService } from './templates.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'

@ApiTags('Templates')
@ApiBearerAuth()
@Controller('templates')
export class TemplatesController {
  constructor(private templates: TemplatesService) {}

  @Get() @AllowApiKey() list(@OrgId() orgId: string, @Query() q: any) { return this.templates.list(orgId, q) }
  @Post('sync') @Roles('MANAGER') syncAll(@OrgId() orgId: string) { return this.templates.syncAll(orgId) }
  @Get(':id') findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.templates.findOne(orgId, id) }
  @Post() @Roles('MANAGER') create(@OrgId() orgId: string, @Body() body: any) { return this.templates.create(orgId, body) }
  @Patch(':id') @Roles('MANAGER') update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) { return this.templates.update(orgId, id, body) }
  @Delete(':id') @Roles('MANAGER') delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.templates.delete(orgId, id) }
  @Post(':id/submit') @Roles('MANAGER') submit(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.templates.submit(orgId, id) }
  @Post(':id/sync') syncStatus(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.templates.syncStatus(orgId, id) }
}
