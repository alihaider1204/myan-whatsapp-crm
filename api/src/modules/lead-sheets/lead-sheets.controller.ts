import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Headers } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { LeadSheetsService } from './lead-sheets.service'
import { CreateLeadSheetDto, UpdateLeadSheetDto, IngestLeadRowDto } from './dto/lead-sheet.dto'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Public } from '../../common/decorators/public.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Lead Sheets')
@ApiBearerAuth()
@Controller('lead-sheets')
export class LeadSheetsController {
  constructor(private sheets: LeadSheetsService) {}

  @Get()
  @Roles('MANAGER')
  listSources(@OrgId() orgId: string) {
    return this.sheets.listSources(orgId)
  }

  @Post()
  @Roles('ADMIN')
  createSource(@OrgId() orgId: string, @Body() dto: CreateLeadSheetDto) {
    return this.sheets.createSource(orgId, dto)
  }

  @Patch(':id')
  @Roles('ADMIN')
  updateSource(@OrgId() orgId: string, @Param('id') id: string, @Body() dto: UpdateLeadSheetDto) {
    return this.sheets.updateSource(orgId, id, dto)
  }

  @Delete(':id')
  @Roles('ADMIN')
  deleteSource(@OrgId() orgId: string, @Param('id') id: string) {
    return this.sheets.deleteSource(orgId, id)
  }

  @Post(':id/sync')
  @Roles('MANAGER')
  syncSource(@OrgId() orgId: string, @Param('id') id: string) {
    return this.sheets.syncSource(orgId, id)
  }

  @Post(':id/ingest')
  @Roles('ADMIN')
  ingestDirectRow(@OrgId() orgId: string, @Param('id') id: string, @Body() dto: IngestLeadRowDto) {
    return this.sheets.ingestDirectRow(orgId, id, dto)
  }

  @Get('rows')
  listRows(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('sourceId') sourceId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.sheets.listRows(orgId, sourceId, Number(limit || 50), agentScopeUserId(user))
  }

  @Public()
  @SkipThrottle()
  @Post('webhook/:id')
  ingestWebhook(
    @Param('id') id: string,
    @Headers('x-sheet-secret') secret: string | undefined,
    @Body() dto: IngestLeadRowDto,
  ) {
    return this.sheets.ingestWebhookRow(id, secret, dto)
  }
}
