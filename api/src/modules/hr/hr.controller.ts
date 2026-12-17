import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Res, ParseUUIDPipe, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Response } from 'express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { HrService } from './hr.service'
import { HrDocumentsService } from './hr-documents.service'
import { HrExpensesService } from './hr-expenses.service'
import { HrExtensionsService } from './hr-extensions.service'
import { HrParityService } from './hr-parity.service'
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
    private hrExt: HrExtensionsService,
    private hrParity: HrParityService,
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

  // ── Enterprise UAE HR: End-of-Service Final Settlement (EOSB) ─────────────

  @Get('eosb/:userId')
  @Roles('ADMIN')
  calculateEosb(
    @OrgId() orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('lastWorkingDate') lastWorkingDate?: string,
    @Query('workedDays') workedDays?: string,
    @Query('unusedLeaveDays') unusedLeaveDays?: string,
    @Query('otherAdditions') otherAdditions?: string,
    @Query('otherDeductions') otherDeductions?: string,
  ) {
    return this.hrExt.calculateFinalSettlement(orgId, userId, {
      lastWorkingDate,
      workedDays,
      unusedLeaveDays,
      otherAdditions,
      otherDeductions,
    })
  }

  @Get('eosb/:userId/pdf')
  @Roles('ADMIN')
  async downloadEosbPdf(
    @OrgId() orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('lastWorkingDate') lastWorkingDate: string | undefined,
    @Query('workedDays') workedDays: string | undefined,
    @Query('unusedLeaveDays') unusedLeaveDays: string | undefined,
    @Query('otherAdditions') otherAdditions: string | undefined,
    @Query('otherDeductions') otherDeductions: string | undefined,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const language = lang?.toLowerCase() === 'en_ar' ? 'EN_AR' : 'EN'
    const { buffer, fileName } = await this.hrExt.renderFinalSettlementPdf(
      orgId,
      userId,
      { lastWorkingDate, workedDays, unusedLeaveDays, otherAdditions, otherDeductions },
      language,
    )
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.send(buffer)
  }

  // ── Company Asset Register ────────────────────────────────────────────────

  @Get('assets')
  listAssets(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('category') category?: string,
    @Query('status') status?: string,
    @Query('userId') userId?: string,
  ) {
    return this.hrExt.listAssets(orgId, user, { category, status, userId })
  }

  @Post('assets')
  @Roles('MANAGER')
  createAsset(@OrgId() orgId: string, @Body() body: any) {
    return this.hrExt.createAsset(orgId, body)
  }

  @Post('assets/:id/assign')
  @Roles('MANAGER')
  assignAsset(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { userId: string; conditionNotes?: string },
  ) {
    return this.hrExt.assignAsset(orgId, id, body?.userId, body?.conditionNotes)
  }

  @Post('assets/:id/return')
  @Roles('MANAGER')
  returnAsset(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body?: { conditionNotes?: string },
  ) {
    return this.hrExt.returnAsset(orgId, id, body?.conditionNotes)
  }

  @Delete('assets/:id')
  @Roles('ADMIN')
  deleteAsset(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrExt.deleteAsset(orgId, id)
  }

  // ── Public Holidays Calendar (UAE / Oman / Pakistan) ──────────────────────

  @Get('holidays')
  listHolidays(@OrgId() orgId: string, @Query('year') year?: string) {
    return this.hrExt.listHolidays(orgId, year)
  }

  @Post('holidays')
  @Roles('ADMIN')
  createHoliday(@OrgId() orgId: string, @Body() body: any) {
    return this.hrExt.createHoliday(orgId, body)
  }

  @Post('holidays/preset')
  @Roles('ADMIN')
  seedPresetHolidays(@OrgId() orgId: string, @Body() body: { country: string; year?: number }) {
    return this.hrExt.seedPresetHolidays(orgId, body?.country || 'UAE', body?.year)
  }

  @Delete('holidays/:id')
  @Roles('ADMIN')
  deleteHoliday(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrExt.deleteHoliday(orgId, id)
  }

  // ── Overtime Rules (1.25x / 1.5x Integrated into Payroll) ─────────────────

  @Get('overtime')
  listOvertime(
    @OrgId() orgId: string,
    @CurrentUser() user: any,
    @Query('month') month?: string,
    @Query('status') status?: string,
  ) {
    return this.hrExt.listOvertime(orgId, user, { month, status })
  }

  @Post('overtime')
  createOvertime(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrExt.createOvertime(orgId, user, body)
  }

  @Post('overtime/:id/review')
  @Roles('MANAGER')
  reviewOvertime(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
    @Body() body: { action: string; note?: string },
  ) {
    return this.hrExt.reviewOvertime(orgId, id, user.id, body)
  }

  @Delete('overtime/:id')
  @Roles('ADMIN')
  deleteOvertime(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrExt.deleteOvertime(orgId, id)
  }

  // ── Tier B: 1-Click UAE HR Letter Generator (EN & EN/AR Branded PDFs) ──────

  @Get('letters')
  @Roles('MANAGER')
  listLetters(
    @OrgId() orgId: string,
    @Query('type') type?: string,
    @Query('userId') userId?: string,
    @Query('search') search?: string,
  ) {
    return this.hrParity.listLetters(orgId, { type, userId, search })
  }

  @Post('letters')
  @Roles('MANAGER')
  createLetter(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrParity.createLetter(orgId, user.id, body)
  }

  @Post('letters/from-candidate/:candidateId')
  @Roles('MANAGER')
  createOfferLetterFromCandidate(
    @OrgId() orgId: string,
    @Param('candidateId', ParseUUIDPipe) candidateId: string,
    @CurrentUser() user: any,
    @Body() body: any,
  ) {
    return this.hrParity.createOfferLetterFromCandidate(orgId, candidateId, user.id, body)
  }

  @Get('letters/:id/pdf')
  @Roles('MANAGER')
  async downloadLetterPdf(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('lang') lang: string | undefined,
    @Res() res: Response,
  ) {
    const pdf = await this.hrParity.renderLetterPdf(orgId, id, lang)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdf.fileName}"`,
      'Cache-Control': 'no-store',
    })
    res.send(pdf.buffer)
  }

  @Delete('letters/:id')
  @Roles('ADMIN')
  deleteLetter(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrParity.deleteLetter(orgId, id)
  }

  // ── Tier B: 30-Day UAE Leave Accrual & Air Ticket Eligibility Tracker ──────

  @Get('benefits/tracker')
  @Roles('MANAGER')
  getLeaveAndTicketTracker(@OrgId() orgId: string) {
    return this.hrParity.getLeaveAndTicketTracker(orgId)
  }

  @Patch('benefits/employees/:userId')
  @Roles('ADMIN')
  updateEmployeeBenefits(
    @OrgId() orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: any,
  ) {
    return this.hrParity.updateEmployeeBenefits(orgId, userId, body)
  }

  @Post('benefits/employees/:userId/encash')
  @Roles('ADMIN')
  recordLeaveEncashment(
    @OrgId() orgId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: { days: number; note?: string },
  ) {
    return this.hrParity.recordLeaveEncashment(orgId, userId, body)
  }

  @Post('air-tickets')
  @Roles('ADMIN')
  issueAirTicket(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrParity.issueAirTicket(orgId, user.id, body)
  }

  // ── Tier B: Company-Level PRO & License Compliance Vault ───────────────────

  @Get('company-docs')
  @Roles('MANAGER')
  listCompanyDocs(
    @OrgId() orgId: string,
    @Query('category') category?: string,
    @Query('bucket') bucket?: string,
    @Query('search') search?: string,
  ) {
    return this.hrParity.listCompanyDocs(orgId, { category, bucket, search })
  }

  @Post('company-docs')
  @Roles('MANAGER')
  createCompanyDoc(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrParity.createCompanyDoc(orgId, user.id, body)
  }

  @Patch('company-docs/:id')
  @Roles('MANAGER')
  updateCompanyDoc(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
  ) {
    return this.hrParity.updateCompanyDoc(orgId, id, body)
  }

  @Get('company-docs/:id/attachment')
  @Roles('MANAGER')
  async downloadCompanyDocAttachment(
    @OrgId() orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const file = await this.hrParity.getCompanyDocAttachment(orgId, id)
    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': `inline; filename="${file.fileName}"`,
      'Cache-Control': 'private, max-age=3600',
    })
    res.send(file.buffer)
  }

  @Delete('company-docs/:id')
  @Roles('ADMIN')
  deleteCompanyDoc(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrParity.deleteCompanyDoc(orgId, id)
  }

  @Post('company-docs/send-reminders')
  @Roles('MANAGER')
  sendCompanyDocReminders(@OrgId() orgId: string) {
    return this.hrParity.sendCompanyDocReminders(orgId)
  }

  // ── Tier B: Shift & Technician Roster Planner ──────────────────────────────

  @Get('shifts/templates')
  @Roles('MANAGER')
  listShiftTemplates(@OrgId() orgId: string) {
    return this.hrParity.listShiftTemplates(orgId)
  }

  @Post('shifts/templates/seed')
  @Roles('ADMIN')
  seedDefaultUaeShifts(@OrgId() orgId: string) {
    return this.hrParity.seedDefaultUaeShifts(orgId)
  }

  @Post('shifts/templates')
  @Roles('ADMIN')
  createShiftTemplate(@OrgId() orgId: string, @Body() body: any) {
    return this.hrParity.createShiftTemplate(orgId, body)
  }

  @Delete('shifts/templates/:id')
  @Roles('ADMIN')
  deleteShiftTemplate(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrParity.deleteShiftTemplate(orgId, id)
  }

  @Get('roster')
  @Roles('MANAGER')
  getWeeklyRoster(@OrgId() orgId: string, @Query('weekStart') weekStart?: string) {
    return this.hrParity.getWeeklyRoster(orgId, weekStart)
  }

  @Post('roster/assign')
  @Roles('MANAGER')
  assignRosterBulk(@OrgId() orgId: string, @CurrentUser() user: any, @Body() body: any) {
    return this.hrParity.assignRosterBulk(orgId, user.id, body)
  }

  @Delete('roster/:id')
  @Roles('MANAGER')
  deleteRosterAssignment(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrParity.deleteRosterAssignment(orgId, id)
  }
}
