import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { InventoryService } from './inventory.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Inventory & Warehouses')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private inventory: InventoryService) {}

  @Get('overview')
  getOverview(
    @OrgId() orgId: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('search') search?: string,
  ) {
    return this.inventory.getOverview(orgId, { warehouseId, search })
  }

  @Post('warehouses')
  @Roles('MANAGER')
  createWarehouse(@OrgId() orgId: string, @Body() body: any) {
    return this.inventory.createWarehouse(orgId, body)
  }

  @Patch('warehouses/:id')
  @Roles('MANAGER')
  updateWarehouse(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.inventory.updateWarehouse(orgId, id, body)
  }

  @Delete('warehouses/:id')
  @Roles('ADMIN')
  deleteWarehouse(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.deleteWarehouse(orgId, id)
  }

  @Post('adjust')
  @Roles('MANAGER')
  adjustStock(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.inventory.adjustStock(orgId, user.id, body)
  }

  @Post('transfer')
  @Roles('MANAGER')
  transferStock(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.inventory.transferStock(orgId, user.id, body)
  }

  @Post('reserve')
  reserveStock(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.inventory.reserveStock(orgId, user.id, body)
  }

  @Post('release')
  releaseReservation(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.inventory.releaseReservation(orgId, user.id, body)
  }
}
