import { IsString, IsOptional, IsNumber, IsBoolean, IsEnum, IsInt, Min, Max, MaxLength, Matches } from 'class-validator'
import { LeaveType } from '@prisma/client'

export class CheckInOutDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  @IsOptional()
  lat?: number

  @IsNumber()
  @Min(-180)
  @Max(180)
  @IsOptional()
  lng?: number

  @IsString()
  @MaxLength(250)
  @IsOptional()
  address?: string

  @IsString()
  @MaxLength(500)
  @IsOptional()
  note?: string

  @IsBoolean()
  @IsOptional()
  isFieldVisit?: boolean
}

export class UpdateEmployeeProfileDto {
  @IsString()
  @MaxLength(40)
  @IsOptional()
  employeeCode?: string

  @IsString()
  @MaxLength(80)
  @IsOptional()
  department?: string

  @IsString()
  @MaxLength(80)
  @IsOptional()
  designation?: string

  @Matches(/^\d{2}:\d{2}$/)
  @IsOptional()
  shiftStart?: string

  @Matches(/^\d{2}:\d{2}$/)
  @IsOptional()
  shiftEnd?: string

  @IsInt()
  @Min(0)
  @Max(180)
  @IsOptional()
  graceMinutes?: number

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  baseSalary?: number

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  housingAllowance?: number

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  transportAllowance?: number

  @IsNumber()
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  otherAllowance?: number

  @IsString()
  @MaxLength(40)
  @IsOptional()
  bankIban?: string

  @IsString()
  @MaxLength(30)
  @IsOptional()
  laborCardNumber?: string

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsOptional()
  joiningDate?: string

  @IsInt()
  @Min(0)
  @Max(90)
  @IsOptional()
  annualLeaveQuota?: number

  @IsInt()
  @Min(0)
  @Max(90)
  @IsOptional()
  sickLeaveQuota?: number

  @IsInt()
  @Min(0)
  @Max(90)
  @IsOptional()
  casualLeaveQuota?: number

  @IsNumber()
  @Min(-90)
  @Max(90)
  @IsOptional()
  officeLat?: number | null

  @IsNumber()
  @Min(-180)
  @Max(180)
  @IsOptional()
  officeLng?: number | null

  @IsInt()
  @Min(50)
  @Max(50000)
  @IsOptional()
  geofenceMeters?: number
}

export class CreateLeaveRequestDto {
  @IsEnum(LeaveType)
  type: LeaveType

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate: string

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate: string

  @IsString()
  @MaxLength(1000)
  @IsOptional()
  reason?: string
}

export class ReviewLeaveDto {
  @IsString()
  action: 'APPROVE' | 'REJECT'

  @IsString()
  @MaxLength(500)
  @IsOptional()
  note?: string
}
