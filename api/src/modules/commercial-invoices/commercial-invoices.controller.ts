import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Res } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CommercialInvoicesService } from './commercial-invoices.service'

@ApiTags('Commercial Invoices & AR')
@ApiBearerAuth()
@Controller('commercial-invoices')
export class CommercialInvoicesController {
  constructor(private svc: CommercialInvoicesService) {}

  @Get()
  list(@OrgId() orgId: string, @Query() query: any) {
    return this.svc.list(orgId, query)
  }

  @Get('party-balances')
  partyBalances(@OrgId() orgId: string) {
    return this.svc.getPartyBalances(orgId)
  }

  @Post('from-quotation/:quotationId')
  convertFromQuotation(
    @OrgId() orgId: string,
    @Param('quotationId') quotationId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.svc.convertFromQuotation(orgId, quotationId, body, user.id)
  }

  @Post()
  create(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.createDirect(orgId, body, user.id)
  }

  @Post(':id/payments')
  @Roles('MANAGER')
  recordPayment(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.recordPayment(orgId, id, body, user.id)
  }

  @Delete(':id/payments/:paymentId')
  @Roles('ADMIN')
  deletePayment(@OrgId() orgId: string, @Param('id') id: string, @Param('paymentId') paymentId: string) {
    return this.svc.deletePayment(orgId, id, paymentId)
  }

  @Patch(':id/void')
  @Roles('ADMIN')
  voidInvoice(@OrgId() orgId: string, @Param('id') id: string) {
    return this.svc.voidInvoice(orgId, id)
  }

  @Get(':id/pdf')
  async downloadPdf(
    @OrgId() orgId: string,
    @Param('id') id: string,
    @Query('doc') doc: string | undefined,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const docType = doc === 'delivery-note' ? 'delivery-note' : 'invoice'
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : lang?.toLowerCase() === 'en' ? 'EN' : undefined
    const { buffer, fileName } = await this.svc.renderPdf(orgId, id, docType, language)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }
}
