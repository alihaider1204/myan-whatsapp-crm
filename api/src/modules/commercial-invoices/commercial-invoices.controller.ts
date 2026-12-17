import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Res, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CommercialInvoicesService } from './commercial-invoices.service'
import { PdcCreditNotesService } from './pdc-credit-notes.service'
import { VatErpService } from './vat-erp.service'
import { UaeComplianceService } from './uae-compliance.service'

@ApiTags('Commercial Invoices & AR')
@ApiBearerAuth()
@Controller('commercial-invoices')
export class CommercialInvoicesController {
  constructor(
    private svc: CommercialInvoicesService,
    private finance: PdcCreditNotesService,
    private vatErp: VatErpService,
    private compliance: UaeComplianceService,
  ) {}

  @Get()
  list(@OrgId() orgId: string, @Query() query: any) {
    return this.svc.list(orgId, query)
  }

  @Get('party-balances')
  partyBalances(@OrgId() orgId: string) {
    return this.svc.getPartyBalances(orgId)
  }

  // ── Tier A: UAE e-Invoicing (PINT-AE), TRN Validator, FX Rates, Corporate Tax & Bank Slips ──

  @Get('fx-rates')
  getFxRates() {
    return this.compliance.getFxRates()
  }

  @Get('validate-trn')
  validateTrn(@Query('trn') trn?: string) {
    return this.compliance.validateTrn(trn)
  }

  @Get('corporate-tax')
  @Roles('MANAGER')
  getCorporateTax(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('year') year?: string,
    @Query('scope') scope?: string,
  ) {
    return this.compliance.getCorporateTaxSummary(orgId, user.id, user.role, { year, scope })
  }

  @Get('corporate-tax/pdf')
  @Roles('MANAGER')
  async downloadCorporateTaxPdf(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('year') year: string | undefined,
    @Query('scope') scope: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.compliance.renderCorporateTaxPdf(orgId, user.id, user.role, { year, scope })
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  @Get('payment-proofs')
  @Roles('MANAGER')
  listPaymentProofs(@OrgId() orgId: string, @Query('status') status?: string) {
    return this.compliance.listPaymentProofs(orgId, { status })
  }

  @Post('payment-proofs/:id/verify')
  @Roles('MANAGER')
  verifyPaymentProof(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.compliance.verifyPaymentProof(orgId, id, user.id, body)
  }

  @Post('payment-proofs/:id/reject')
  @Roles('MANAGER')
  rejectPaymentProof(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: { reason?: string },
  ) {
    return this.compliance.rejectPaymentProof(orgId, id, user.id, body?.reason)
  }

  @Get('credit-notes/:id/einvoice/xml')
  async downloadCreditNotePintXml(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.compliance.exportCreditNotePintAeXml(orgId, id)
    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  // ── Customer Statement of Account (SOA) & Credit Limits ───────────────────

  @Get('soa/:contactId')
  getStatement(
    @OrgId() orgId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.finance.getStatement(orgId, contactId, { from, to })
  }

  @Get('soa/:contactId/pdf')
  async downloadSoaPdf(
    @OrgId() orgId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : 'EN'
    const { buffer, fileName } = await this.finance.renderSoaPdf(orgId, contactId, { from, to, lang: language })
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  @Post('soa/:contactId/send')
  sendSoa(
    @OrgId() orgId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() body: any,
  ) {
    return this.finance.sendSoa(orgId, contactId, body)
  }

  @Patch('credit-limit/:contactId')
  @Roles('ADMIN')
  updateCreditLimit(
    @OrgId() orgId: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() body: { creditLimit: number },
  ) {
    return this.finance.updateCreditLimit(orgId, contactId, body?.creditLimit)
  }

  // ── UAE FTA Tax Credit Notes ──────────────────────────────────────────────

  @Get('credit-notes')
  listCreditNotes(
    @OrgId() orgId: string,
    @Query('contactId') contactId?: string,
    @Query('invoiceId') invoiceId?: string,
  ) {
    return this.finance.listCreditNotes(orgId, { contactId, invoiceId })
  }

  @Post('credit-notes')
  @Roles('MANAGER')
  createCreditNote(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.finance.createCreditNote(orgId, user.id, body)
  }

  @Patch('credit-notes/:id/void')
  @Roles('ADMIN')
  voidCreditNote(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.finance.voidCreditNote(orgId, id)
  }

  @Get('credit-notes/:id/pdf')
  async downloadCreditNotePdf(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : 'EN'
    const { buffer, fileName } = await this.finance.renderCreditNotePdf(orgId, id, language)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  // ── Post-Dated Cheque (PDC) Vault & Alerts ────────────────────────────────

  @Get('pdc')
  listPdcs(
    @OrgId() orgId: string,
    @Query('status') status?: string,
    @Query('contactId') contactId?: string,
  ) {
    return this.finance.listPdcs(orgId, { status, contactId })
  }

  @Post('pdc')
  @Roles('MANAGER')
  createPdc(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.finance.createPdc(orgId, user.id, body)
  }

  @Patch('pdc/:id/status')
  @Roles('MANAGER')
  updatePdcStatus(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.finance.updatePdcStatus(orgId, id, user.id, body)
  }

  @Delete('pdc/:id')
  @Roles('ADMIN')
  deletePdc(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.finance.deletePdc(orgId, id)
  }

  @Post('pdc/run-reminders')
  @Roles('MANAGER')
  runPdcReminders(@OrgId() orgId: string) {
    return this.finance.runMaturityReminders(orgId)
  }

  // ── UAE FTA Quarterly VAT Return & Accounting ERP Exports ─────────────────

  @Get('vat-return')
  @Roles('MANAGER')
  getVatReturn(
    @OrgId() orgId: string,
    @Query('year') year?: string,
    @Query('quarter') quarter?: string,
  ) {
    return this.vatErp.getVatReturn(orgId, { year, quarter })
  }

  @Get('vat-return/pdf')
  @Roles('MANAGER')
  async downloadVatReturnPdf(
    @OrgId() orgId: string,
    @Query('year') year: string | undefined,
    @Query('quarter') quarter: string | undefined,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : 'EN'
    const { buffer, fileName } = await this.vatErp.renderVatReturnPdf(orgId, { year, quarter }, language)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  @Get('vat-return/excel')
  @Roles('MANAGER')
  async downloadVatReturnExcel(
    @OrgId() orgId: string,
    @Query('year') year: string | undefined,
    @Query('quarter') quarter: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.vatErp.renderVatReturnExcel(orgId, { year, quarter })
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  @Get('erp-export')
  @Roles('MANAGER')
  async exportAccountingErp(
    @OrgId() orgId: string,
    @Query('erp') erp: string | undefined,
    @Query('dataset') dataset: string | undefined,
    @Query('format') format: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('month') month: string | undefined,
    @Res() res: Response,
  ) {
    const out = await this.vatErp.exportAccounting(orgId, { erp, dataset, format, from, to, month })
    res.setHeader('Content-Type', out.contentType)
    res.setHeader('Content-Disposition', `attachment; filename="${out.fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(out.buffer)
  }

  // ── Commercial Invoices CRUD & Payments ───────────────────────────────────

  @Post('from-quotation/:quotationId')
  convertFromQuotation(
    @OrgId() orgId: string,
    @Param('quotationId') quotationId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.svc.convertFromQuotation(orgId, quotationId, body, user.id, user?.role)
  }

  @Post()
  create(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.createDirect(orgId, body, user.id, user?.role)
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

  @Get(':id/einvoice/readiness')
  getInvoiceEinvoiceReadiness(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.compliance.getInvoiceEinvoiceReadiness(orgId, id)
  }

  @Get(':id/einvoice/xml')
  async downloadInvoicePintXml(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.compliance.exportInvoicePintAeXml(orgId, id)
    res.setHeader('Content-Type', 'application/xml; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  @Post(':id/payment-link')
  @Roles('MANAGER')
  generatePaymentLink(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { provider?: string; customUrl?: string },
  ) {
    return this.compliance.generateInvoicePaymentLink(orgId, id, body)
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
