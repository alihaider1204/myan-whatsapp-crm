import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Res, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { ProcurementService } from './procurement.service'

@ApiTags('Procurement & Suppliers')
@ApiBearerAuth()
@Controller('procurement')
export class ProcurementController {
  constructor(private svc: ProcurementService) {}

  // ── Suppliers Directory ───────────────────────────────────────────────────

  @Get('suppliers')
  @Roles('MANAGER')
  listSuppliers(
    @OrgId() orgId: string,
    @Query('search') search?: string,
    @Query('country') country?: string,
    @Query('supplierType') supplierType?: string,
  ) {
    return this.svc.listSuppliers(orgId, { search, country, supplierType })
  }

  @Post('suppliers')
  @Roles('MANAGER')
  createSupplier(@OrgId() orgId: string, @Body() body: any) {
    return this.svc.createSupplier(orgId, body)
  }

  @Patch('suppliers/:id')
  @Roles('MANAGER')
  updateSupplier(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.svc.updateSupplier(orgId, id, body)
  }

  @Delete('suppliers/:id')
  @Roles('ADMIN')
  deleteSupplier(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteSupplier(orgId, id)
  }

  // ── Purchase Orders, Shipment ETA & Goods Receipt (GRN) ───────────────────

  @Get('purchase-orders')
  @Roles('MANAGER')
  listPurchaseOrders(
    @OrgId() orgId: string,
    @Query('status') status?: string,
    @Query('supplierId') supplierId?: string,
  ) {
    return this.svc.listPurchaseOrders(orgId, { status, supplierId })
  }

  @Post('purchase-orders')
  @Roles('MANAGER')
  createPurchaseOrder(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.svc.createPurchaseOrder(orgId, user.id, body)
  }

  @Patch('purchase-orders/:id')
  @Roles('MANAGER')
  updatePurchaseOrder(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.svc.updatePurchaseOrder(orgId, id, body)
  }

  @Post('purchase-orders/:id/receive')
  @Roles('MANAGER')
  receiveGoods(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.receiveGoods(orgId, id, user.id, body)
  }

  @Delete('purchase-orders/:id')
  @Roles('ADMIN')
  deletePurchaseOrder(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deletePurchaseOrder(orgId, id)
  }

  @Get('purchase-orders/:id/pdf')
  @Roles('MANAGER')
  async downloadPdf(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('doc') doc: string | undefined,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const docType = doc?.toLowerCase() === 'grn' ? 'grn' : 'po'
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : 'EN'
    const { buffer, fileName } = await this.svc.renderPurchaseOrderPdf(orgId, id, docType, language)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }
}
