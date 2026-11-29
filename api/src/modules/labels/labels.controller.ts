import { Controller, Get, Post, Patch, Delete, Body, Param, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { LabelsService } from './labels.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Labels')
@ApiBearerAuth()
@Controller('labels')
export class LabelsController {
  constructor(private labels: LabelsService) {}

  @Get()
  list(@OrgId() orgId: string) {
    return this.labels.list(orgId)
  }

  @Post()
  create(@OrgId() orgId: string, @Body() body: { name: string; color?: string }) {
    return this.labels.create(orgId, body)
  }

  @Patch(':id')
  @Roles('MANAGER')
  update(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { name?: string; color?: string }) {
    return this.labels.update(orgId, id, body)
  }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.labels.delete(orgId, id)
  }
}
