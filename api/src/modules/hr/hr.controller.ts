import { Controller, Get, Post, Patch, Body, Param, Query, Res, ParseUUIDPipe } from '@nestjs/common'
import { Response } from 'express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { HrService } from './hr.service'
import { CheckInOutDto, CreateLeaveRequestDto, ReviewLeaveDto, UpdateEmployeeProfileDto } from './dto/hr.dto'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'

@ApiTags('HR & Attendance')
@ApiBearerAuth()
@Controller('hr')
export class HrController {
  constructor(private hr: HrService) {}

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
}
