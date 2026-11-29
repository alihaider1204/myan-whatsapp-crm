import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UploadedFile, UseInterceptors, Res, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger'
import { FileInterceptor } from '@nestjs/platform-express'
import { Throttle } from '@nestjs/throttler'
import { Response } from 'express'
import { ContactsService } from './contacts.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { AllowApiKey } from '../../common/decorators/allow-api-key.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Contacts')
@ApiBearerAuth()
@Controller('contacts')
export class ContactsController {
  constructor(private contacts: ContactsService) {}

  @Get()
  @AllowApiKey()
  list(@OrgId() orgId: string, @Query() query: any, @CurrentUser() user: any) {
    return this.contacts.list(orgId, query, agentScopeUserId(user))
  }

  @Get('tags')
  tags(@OrgId() orgId: string, @CurrentUser() user: any) {
    return this.contacts.tags(orgId, agentScopeUserId(user))
  }

  @Get('export/csv')
  @Roles('MANAGER')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async exportCsv(@OrgId() orgId: string, @Query() query: any, @Res() res: Response) {
    const csv = await this.contacts.exportCsv(orgId, query)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.csv"`)
    res.send(csv)
  }

  @Get(':id')
  @AllowApiKey()
  findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.contacts.findOne(orgId, id, agentScopeUserId(user))
  }

  @Post()
  @AllowApiKey()
  create(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.contacts.create(orgId, body, agentScopeUserId(user))
  }

  @Post('import')
  @Roles('MANAGER')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file'))
  importCsv(@OrgId() orgId: string, @UploadedFile() file: Express.Multer.File, @Body() body: { tags?: string; updateExisting?: string }) {
    return this.contacts.importCsv(orgId, file, {
      tags: body?.tags ? String(body.tags).split(',') : [],
      updateExisting: body?.updateExisting === 'true',
    })
  }

  @Post('bulk-tag')
  bulkTag(@OrgId() orgId: string, @Body() body: { ids: string[]; add?: string[]; remove?: string[] }, @CurrentUser() user: any) {
    return this.contacts.bulkTag(orgId, body?.ids || [], body?.add, body?.remove, agentScopeUserId(user))
  }

  @Patch(':id')
  @AllowApiKey()
  update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.contacts.update(orgId, id, body, agentScopeUserId(user))
  }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.contacts.delete(orgId, id)
  }

  @Post('bulk-delete')
  @Roles('MANAGER')
  bulkDelete(@OrgId() orgId: string, @Body() body: { ids: string[] }) {
    return this.contacts.bulkDelete(orgId, body?.ids)
  }

  /** Kept for backwards compatibility with DELETE /contacts { ids } */
  @Delete()
  @Roles('MANAGER')
  bulkDeleteLegacy(@OrgId() orgId: string, @Body() body: { ids: string[] }) {
    return this.contacts.bulkDelete(orgId, body?.ids)
  }
}
