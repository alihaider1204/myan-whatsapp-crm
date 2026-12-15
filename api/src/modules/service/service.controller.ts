import { Controller, Get, Post, Patch, Delete, Param, Query, Body } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { ServiceModuleService } from './service.service'

@ApiTags('After-Sales Service, Warranty & AMC')
@ApiBearerAuth()
@Controller('service')
export class ServiceController {
  constructor(private svc: ServiceModuleService) {}

  @Get('summary')
  summary(@OrgId() orgId: string) {
    return this.svc.getSummary(orgId)
  }

  // Installed Machines / Assets
  @Get('assets')
  listAssets(@OrgId() orgId: string, @Query() query: any) {
    return this.svc.listAssets(orgId, query)
  }

  @Post('assets')
  createAsset(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.createAsset(orgId, body)
  }

  @Patch('assets/:id')
  updateAsset(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any) {
    return this.svc.updateAsset(orgId, id, body)
  }

  @Delete('assets/:id')
  @Roles('ADMIN')
  deleteAsset(@OrgId() orgId: string, @Param('id') id: string) {
    return this.svc.deleteAsset(orgId, id)
  }

  // AMC Contracts
  @Get('amc')
  listAmcs(@OrgId() orgId: string, @Query() query: any) {
    return this.svc.listAmcs(orgId, query)
  }

  @Post('amc')
  createAmc(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.createAmc(orgId, body)
  }

  @Post('amc/:id/renew')
  @Roles('MANAGER')
  renewAmc(@OrgId() orgId: string, @Param('id') id: string) {
    return this.svc.renewAmc(orgId, id)
  }

  @Delete('amc/:id')
  @Roles('ADMIN')
  deleteAmc(@OrgId() orgId: string, @Param('id') id: string) {
    return this.svc.deleteAmc(orgId, id)
  }

  // Service Tickets
  @Get('tickets')
  listTickets(@OrgId() orgId: string, @Query() query: any) {
    return this.svc.listTickets(orgId, query)
  }

  @Post('tickets')
  createTicket(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.createTicket(orgId, body, user.id)
  }

  @Patch('tickets/:id')
  updateTicket(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any) {
    return this.svc.updateTicket(orgId, id, body)
  }

  @Post('tickets/:id/checkin')
  checkIn(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any) {
    return this.svc.technicianCheckIn(orgId, id, body)
  }

  @Delete('tickets/:id')
  @Roles('ADMIN')
  deleteTicket(@OrgId() orgId: string, @Param('id') id: string) {
    return this.svc.deleteTicket(orgId, id)
  }
}
