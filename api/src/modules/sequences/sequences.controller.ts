import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { SequencesService } from './sequences.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Sequences')
@ApiBearerAuth()
@Controller('sequences')
export class SequencesController {
  constructor(private sequences: SequencesService) {}

  @Get()
  list(@OrgId() orgId: string, @Query() q: any) {
    return this.sequences.list(orgId, q)
  }

  @Get(':id')
  findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.sequences.findOne(orgId, id)
  }

  @Get(':id/enrollments')
  enrollments(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: any) {
    return this.sequences.enrollments(orgId, id, q)
  }

  @Post()
  @Roles('MANAGER')
  create(@OrgId() orgId: string, @Body() body: any) {
    return this.sequences.create(orgId, body)
  }

  @Patch(':id')
  @Roles('MANAGER')
  update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.sequences.update(orgId, id, body)
  }

  @Post(':id/enroll')
  enroll(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { contactIds?: string[]; tags?: string[] }) {
    return this.sequences.enroll(orgId, id, body || {})
  }

  @Delete(':id/enrollments/:contactId')
  unenroll(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return this.sequences.unenroll(orgId, id, contactId)
  }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.sequences.delete(orgId, id)
  }
}
