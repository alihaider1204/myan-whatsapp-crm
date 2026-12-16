import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, ParseUUIDPipe, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Response } from 'express'
import { QuotationsService, canViewCostAndMargin } from './quotations.service'
import { PublicQuotationsService } from './public-quotations.service'
import { QuotationFollowUpService } from './quotation-followup.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { agentScopeUserId } from '../../common/utils/agent-scope.util'

@ApiTags('Quotations & Catalog')
@ApiBearerAuth()
@Controller('quotations')
export class QuotationsController {
  constructor(
    private quotations: QuotationsService,
    private publicQuotations: PublicQuotationsService,
    private followUps: QuotationFollowUpService,
  ) {}

  // ── Company PDF Template ──────────────────────

  @Get('template')
  getTemplate(@OrgId() orgId: string) {
    return this.quotations.getTemplate(orgId)
  }

  @Patch('template')
  @Roles('ADMIN')
  upsertTemplate(@OrgId() orgId: string, @Body() body: any) {
    return this.quotations.upsertTemplate(orgId, body)
  }

  // ── Company Attachment Pages (Per-Company PDF Page Pictures) ──

  @Get('pages')
  listAttachmentPages(@OrgId() orgId: string) {
    return this.quotations.listAttachmentPages(orgId)
  }

  @Get('pages/:id/image')
  async getAttachmentPageImage(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const page = await this.quotations.getAttachmentPageImage(orgId, id)
    res.set({
      'Content-Type': page.mimeType,
      'Cache-Control': 'private, max-age=86400',
    })
    res.send(page.data)
  }

  @Post('pages')
  @UseInterceptors(FileInterceptor('file'))
  uploadAttachmentPage(
    @OrgId() orgId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('title') title?: string,
  ) {
    return this.quotations.uploadAttachmentPage(orgId, file, title)
  }

  @Delete('pages/:id')
  @Roles('MANAGER')
  deleteAttachmentPage(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotations.deleteAttachmentPage(orgId, id)
  }

  // ── Product / Machine Catalog ─────────────────

  @Get('products')
  async listProducts(@OrgId() orgId: string, @Query() q: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.listProducts(orgId, q, vis.showCost, vis.showMargin)
  }

  @Get('products/import-template')
  async downloadProductsTemplate(@OrgId() orgId: string, @Res() res: Response) {
    const { buffer, fileName } = await this.quotations.getProductsImportTemplate(orgId)
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    })
    res.send(buffer)
  }

  @Post('products/import')
  @Roles('MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  importProducts(
    @OrgId() orgId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('updateExisting') updateExisting?: string,
  ) {
    return this.quotations.importProducts(orgId, file, updateExisting !== 'false')
  }

  @Post('products')
  @Roles('MANAGER')
  async createProduct(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.createProduct(orgId, body, vis.showCost)
  }

  @Patch('products/:id')
  @Roles('MANAGER')
  async updateProduct(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.updateProduct(orgId, id, body, vis.showCost)
  }

  @Delete('products/:id')
  @Roles('ADMIN')
  deleteProduct(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotations.deleteProduct(orgId, id)
  }

  // ── Quotations & Revisions ────────────────────

  @Get('approvals')
  @Roles('OWNER')
  listApprovals(@OrgId() orgId: string, @Query() q: any, @CurrentUser() user: any) {
    return this.quotations.listApprovals(orgId, user.id, q, user?.role)
  }

  @Get()
  async list(@OrgId() orgId: string, @Query() q: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.list(orgId, q, vis.showCost, agentScopeUserId(user), vis.showMargin)
  }

  @Get(':id')
  async findOne(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.findOne(orgId, id, vis.showCost, agentScopeUserId(user), vis.showMargin)
  }

  @Post()
  async create(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.create(orgId, body, user.id, vis.showCost, agentScopeUserId(user), vis.showMargin)
  }

  @Post(':id/revisions')
  async revise(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.revise(orgId, id, body, user.id, vis.showCost, agentScopeUserId(user), vis.showMargin)
  }

  @Post(':id/status')
  async updateStatus(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    const vis = await this.quotations.resolveVisibility(orgId, user?.id, user?.role)
    return this.quotations.updateStatus(orgId, id, body, agentScopeUserId(user), vis.showCost, vis.showMargin)
  }

  @Post(':id/approve')
  @Roles('OWNER')
  approve(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.quotations.decideApproval(orgId, id, body, user.id, user?.role)
  }

  @Get(':id/pdf')
  async pdf(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('rev') rev: string | undefined,
    @Query('mode') mode: string | undefined,
    @Query('lang') lang: string | undefined,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const revNum = rev ? Number(rev) : undefined
    const pdfMode = mode === 'compact' ? 'compact' : 'brochure'
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : lang?.toLowerCase() === 'en' ? 'EN' : undefined
    const { buffer, fileName } = await this.quotations.getPdfBuffer(orgId, id, Number.isFinite(revNum) ? revNum : undefined, agentScopeUserId(user), pdfMode, language)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Cache-Control': 'private, max-age=300',
    })
    res.send(buffer)
  }

  @Post(':id/send-whatsapp')
  sendWhatsApp(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { conversationId?: string }, @CurrentUser() user: any) {
    return this.quotations.sendViaWhatsApp(orgId, id, body?.conversationId, user.id, agentScopeUserId(user))
  }

  @Post(':id/send-email')
  sendEmail(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: { email?: string }, @CurrentUser() user: any) {
    return this.quotations.sendViaEmail(orgId, id, body?.email, user.id, agentScopeUserId(user))
  }

  @Post(':id/send')
  sendMultiChannel(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { channel?: 'whatsapp' | 'email' | 'both'; conversationId?: string; email?: string },
    @CurrentUser() user: any,
  ) {
    return this.quotations.sendMultiChannel(orgId, id, body, user.id, agentScopeUserId(user))
  }

  @Post('run-followups')
  @Roles('MANAGER')
  runFollowUps(@OrgId() orgId: string) {
    return this.followUps.runForOrg(orgId)
  }

  @Post(':id/share-link')
  shareLink(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.publicQuotations.ensureShareToken(orgId, id, agentScopeUserId(user))
  }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.quotations.delete(orgId, id)
  }
}
