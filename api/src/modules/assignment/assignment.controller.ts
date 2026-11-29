import { Controller, Get, Post, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { AssignmentService } from './assignment.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Assignment')
@ApiBearerAuth()
@Controller('assignment-rules')
export class AssignmentController {
  constructor(private assignment: AssignmentService) {}

  @Get()
  list(@OrgId() orgId: string) {
    return this.assignment.listRules(orgId)
  }

  @Get('sla-transfers')
  @Roles('MANAGER')
  slaTransfers(@OrgId() orgId: string, @Query() query: any) {
    return this.assignment.listSlaTransfers(orgId, query)
  }

  @Post()
  @Roles('ADMIN')
  upsert(@OrgId() orgId: string, @Body() body: any) {
    return this.assignment.upsertRule(orgId, body)
  }

  @Delete(':id')
  @Roles('ADMIN')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignment.deleteRule(orgId, id)
  }
}
