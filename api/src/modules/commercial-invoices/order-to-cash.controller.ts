import { Controller, Get, Post, Patch, Param, Query, Body, Res, Req, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Request, Response } from 'express'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrderToCashService } from './order-to-cash.service'

@ApiTags('Order-to-Cash (Sales Orders, Gate Pass & Delivery POD)')
@ApiBearerAuth()
@Controller('order-to-cash')
export class OrderToCashController {
  constructor(private svc: OrderToCashService) {}

  @Get('sales-orders')
  listSalesOrders(@OrgId() orgId: string, @Query('status') status?: string, @Query('search') search?: string) {
    return this.svc.listSalesOrders(orgId, { status, search })
  }

  @Post('sales-orders/from-quotation/:quotationId')
  createFromQuotation(
    @OrgId() orgId: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.createFromQuotation(orgId, quotationId, user.id, body)
  }

  @Patch('sales-orders/:id/lpo')
  uploadLpo(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.svc.uploadLpo(orgId, id, body)
  }

  @Post('sales-orders/:id/confirm')
  @Roles('MANAGER')
  confirmSalesOrder(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.confirmSalesOrder(orgId, id, user.id, body)
  }

  @Post('sales-orders/:id/cancel')
  @Roles('MANAGER')
  cancelSalesOrder(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.svc.cancelSalesOrder(orgId, id, user.id)
  }

  @Post('sales-orders/:id/proforma')
  @Roles('MANAGER')
  generateProforma(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.generateProformaInvoice(orgId, id, user.id, body)
  }

  @Post('sales-orders/:id/delivery-orders')
  @Roles('MANAGER')
  createDeliveryOrder(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.createDeliveryOrder(orgId, id, user.id, body)
  }

  @Post('sales-orders/:id/invoice')
  @Roles('MANAGER')
  convertToTaxInvoice(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.svc.convertToTaxInvoice(orgId, id, user.id, user?.role, body)
  }

  @Post('delivery-orders/:id/pod')
  recordPod(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @Req() req: Request,
  ) {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip
    return this.svc.recordPodSignature(orgId, id, body, ip)
  }

  @Get('delivery-orders/:id/pdf')
  async downloadDoPdf(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : lang?.toLowerCase() === 'en' ? 'EN' : undefined
    const { buffer, fileName } = await this.svc.renderDeliveryOrderPdf(orgId, id, language)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }
}
