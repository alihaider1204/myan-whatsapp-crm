import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, ParseUUIDPipe, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Response } from 'express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { HrService } from './hr.service'
import { HrDocumentsService } from './hr-documents.service'
import { HrExpensesService } from './hr-expenses.service'
import { CheckInOutDto, CreateLeaveRequestDto, ReviewLeaveDto, UpdateEmployeeProfileDto } from './dto/hr.dto'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'

@ApiTags('HR & Attendance')
@ApiBearerAuth()
@Controller('hr')
export class HrController {
  constructor(
    private hr: HrService,
    private hrDocs: HrDocumentsService,
    private hrExpenses: HrExpensesService,
  ) {}

  @Get('me')
  getMyDashboard(@OrgId() orgId: string, @CurrentUser() user: any) {
    return this.hr.getMyDashboard(orgId, user.id)
  }

  @Post('attendance/check-in')
  checkIn(@OrgId() orgId: string, @CurrentUser() user: any, @Body() dto: CheckInOutDto) {
    return this.hr.checkIn(orgId, user.id, dto)
  }

  @Post('attendance/check-out')
  checkOut(@OrgId() orgId: string, @CurrentUser() user: any, @Body() dto: CheckInOutDto) {
    return this.hr.checkOut(orgId, user.id, dto)
  }

  @Get('attendance')
  listAttendance(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('scope') scope?: string,
    @Query('userId') userId?: string,
  ) {
    return this.hr.listAttendance(orgId, user, { date, month, scope, userId })
  }

  @Get('employees')
  listEmployees(@OrgId() orgId: string, @CurrentUser() user: any, @Query('scope') scope?: string) {
    return this.hr.listEmployees(orgId, user, scope)
  }

  @Patch('employees/:userId')
  @Roles('ADMIN')
  updateEmployee(@OrgId() orgId: string, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: UpdateEmployeeProfileDto) {
    return this.hr.updateEmployeeProfile(orgId, userId, dto)
  }

  @Get('leaves')
  listLeaves(@OrgId() orgId: string, @CurrentUser() user: any, @Query('status') status?: string, @Query('scope') scope?: string) {
    return this.hr.listLeaves(orgId, user, { status, scope })
  }

  @Post('leaves')
  createLeave(@OrgId() orgId: string, @CurrentUser() user: any, @Body() dto: CreateLeaveRequestDto) {
    return this.hr.createLeave(orgId, user.id, dto)
  }

  @Post('leaves/:id/review')
  @Roles('MANAGER')
  reviewLeave(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any, @Body() dto: ReviewLeaveDto) {
    return this.hr.reviewLeave(orgId, id, user, dto)
  }

  @Post('leaves/:id/cancel')
  cancelLeave(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.hr.cancelLeave(orgId, id, user.id)
  }

  @Get('payroll')
  getPayroll(@OrgId() orgId: string, @CurrentUser() user: any, @Query('month') month?: string, @Query('scope') scope?: string) {
    return this.hr.getPayrollSummary(orgId, user, { month, scope })
  }

  @Post('payroll/lock')
  @Roles('ADMIN')
  lockPayroll(@OrgId() orgId: string, @CurrentUser() user: any, @Query('month') month?: string, @Query('scope') scope?: string) {
    return this.hr.lockPayrollMonth(orgId, user, { month, scope })
  }

  @Get('payroll/wps')
  @Roles('ADMIN')
  async exportWps(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('month') month: string | undefined,
    @Query('scope') scope: string | undefined,
    @Res() res: Response,
  ) {
    const sif = await this.hr.generateWpsSif(orgId, user, { month, scope })
    res.set({
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="${sif.fileName}"`,
    })
    res.send(sif.content)
  }

  // ── Employee Documents & Expiry Tracking ──────

  @Get('documents')
  listDocuments(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('filter') filter?: string,
    @Query('docType') docType?: string,
    @Query('userId') userId?: string,
    @Query('search') search?: string,
    @Query('scope') scope?: string,
  ) {
    return this.hrDocs.list(orgId, user, { filter, docType, userId, search, scope })
  }

  @Post('documents')
  @Roles('MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  createDocument(
    @OrgId() orgId: string,
    @Body() body: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.hrDocs.create(orgId, body, file)
  }

  @Patch('documents/:id')
  @Roles('MANAGER')
  @UseInterceptors(FileInterceptor('file'))
  updateDocument(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.hrDocs.update(orgId, id, body, file)
  }

  @Get('documents/:id/download')
  async downloadDocument(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const file = await this.hrDocs.download(orgId, user, id)
    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': `inline; filename="${file.fileName}"`,
      'Cache-Control': 'private, max-age=3600',
    })
    res.send(file.data)
  }

  @Delete('documents/:id')
  @Roles('MANAGER')
  deleteDocument(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrDocs.delete(orgId, id)
  }

  @Post('documents/send-reminders')
  @Roles('MANAGER')
  sendDocumentReminders(@OrgId() orgId: string, @CurrentUser() user: any, @Query('scope') scope?: string) {
    return this.hrDocs.sendExpiryReminders(orgId, user, scope)
  }

  // ── Employee Self-Service Payslips & Branded Payslip PDF ──────────────────

  @Get('my-payslip')
  getMyPayslip(@OrgId() orgId: string, @CurrentUser() user: any, @Query('month') month?: string) {
    return this.hr.getEmployeePayslipData(orgId, user, user.id, month)
  }

  @Get('my-payslip/pdf')
  async downloadMyPayslipPdf(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('month') month: string | undefined,
    @Res() res: Response,
  ) {
    const pdf = await this.hr.renderPayslipPdf(orgId, user, user.id, month)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdf.fileName}"`,
      'Cache-Control': 'no-store',
    })
    res.send(pdf.buffer)
  }

  @Get('payroll/payslip/:userId/pdf')
  @Roles('ADMIN')
  async downloadEmployeePayslipPdf(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('month') month: string | undefined,
    @Res() res: Response,
  ) {
    const pdf = await this.hr.renderPayslipPdf(orgId, user, userId, month)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdf.fileName}"`,
      'Cache-Control': 'no-store',
    })
    res.send(pdf.buffer)
  }

  // ── Employee Expense Claims & Petty Cash ──────────────────────────────────

  @Get('expenses')
  listExpenses(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('status') status?: string,
    @Query('scope') scope?: string,
  ) {
    return this.hrExpenses.listExpenses(orgId, user, { status, scope })
  }

  @Post('expenses')
  createExpense(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrExpenses.createExpense(orgId, user.id, body)
  }

  @Post('expenses/:id/review')
  @Roles('MANAGER')
  reviewExpense(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.hrExpenses.reviewExpense(orgId, id, user, body)
  }

  @Delete('expenses/:id')
  deleteExpense(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.hrExpenses.deleteExpense(orgId, id, user)
  }

  // ── Employee Salary Advances / Loans ──────────────────────────────────────

  @Get('advances')
  listAdvances(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('status') status?: string,
    @Query('scope') scope?: string,
  ) {
    return this.hrExpenses.listAdvances(orgId, user, { status, scope })
  }

  @Post('advances')
  createAdvance(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrExpenses.createAdvance(orgId, user.id, body)
  }

  @Post('advances/:id/review')
  @Roles('ADMIN')
  reviewAdvance(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.hrExpenses.reviewAdvance(orgId, id, user, body)
  }

  @Delete('advances/:id')
  deleteAdvance(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.hrExpenses.deleteAdvance(orgId, id, user)
  }
}
