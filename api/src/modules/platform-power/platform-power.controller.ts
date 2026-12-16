import { Controller, Get, Post, Put, Delete, Param, Query, Body, Res, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { PlatformPowerService } from './platform-power.service'

@ApiTags('Platform Power Features')
@ApiBearerAuth()
@Controller('platform')
export class PlatformPowerController {
  constructor(private svc: PlatformPowerService) {}

  // ── 1. CEO Weekly Executive Digest ────────────────────────────────────────

  @Get('ceo-digest')
  @Roles('ADMIN')
  getCeoDigest(@OrgId() orgId: string, @CurrentUser() user: any, @Query('scope') scope?: string) {
    return this.svc.getCeoWeeklyDigest(orgId, user, scope)
  }

  @Post('ceo-digest/send')
  @Roles('ADMIN')
  sendCeoDigest(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.svc.sendCeoWeeklyDigest(orgId, user, body)
  }

  // ── 2. Internal @mentions & Unified Activity Timeline ─────────────────────

  @Get('comments')
  listComments(
    @OrgId() orgId: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.listComments(orgId, { entityType, entityId, limit })
  }

  @Post('comments')
  createComment(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.svc.createComment(orgId, user, body)
  }

  @Delete('comments/:id')
  deleteComment(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.svc.deleteComment(orgId, id, user)
  }

  // ── 3. Saved Filter Views, Bulk Actions & Filtered Excel Export ───────────

  @Get('saved-views')
  listSavedViews(@OrgId() orgId: string, @CurrentUser() user: any, @Query('entityType') entityType?: string) {
    return this.svc.listSavedViews(orgId, user.id, entityType)
  }

  @Post('saved-views')
  createSavedView(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.svc.createSavedView(orgId, user.id, body)
  }

  @Delete('saved-views/:id')
  deleteSavedView(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.svc.deleteSavedView(orgId, id, user)
  }

  @Post('bulk/contacts')
  @Roles('MANAGER')
  bulkContacts(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.bulkContacts(orgId, body)
  }

  @Post('bulk/leads')
  @Roles('MANAGER')
  bulkLeads(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.bulkLeads(orgId, body)
  }

  @Get('bulk/export')
  async exportFilteredExcel(
    @OrgId() orgId: string,
    @Query('entityType') entityType: string | undefined,
    @Query('ids') ids: string | undefined,
    @Query('search') search: string | undefined,
    @Query('status') status: string | undefined,
    @Res() res: Response,
  ) {
    const out = await this.svc.exportFilteredExcel(orgId, { entityType, ids, search, status })
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${out.fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(out.buffer)
  }

  // ── 4. Custom Fields Builder & Record Values ──────────────────────────────

  @Get('custom-fields')
  listCustomFields(@OrgId() orgId: string, @Query('entityType') entityType?: string) {
    return this.svc.listCustomFields(orgId, entityType)
  }

  @Post('custom-fields')
  @Roles('ADMIN')
  createCustomField(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.createCustomField(orgId, body)
  }

  @Post('custom-fields/presets')
  @Roles('ADMIN')
  seedCustomFieldPresets(@OrgId() orgId: string) {
    return this.svc.seedMachineryCustomFieldPresets(orgId)
  }

  @Delete('custom-fields/:id')
  @Roles('ADMIN')
  deleteCustomField(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteCustomField(orgId, id)
  }

  @Get('custom-fields/values/:entityType/:entityId')
  getCustomValues(
    @OrgId() orgId: string,
    @Param('entityType') entityType: string,
    @Param('entityId') entityId: string,
  ) {
    return this.svc.getEntityCustomValues(orgId, entityType, entityId)
  }

  @Put('custom-fields/values/:entityType/:entityId')
  setCustomValues(
    @OrgId() orgId: string,
    @Param('entityType') entityType: string,
    @Param('entityId') entityId: string,
    @CurrentUser() user: any,
    @Body() body: { values: Record<string, unknown> },
  ) {
    return this.svc.setEntityCustomValues(orgId, entityType, entityId, user.id, body?.values || {})
  }
}
