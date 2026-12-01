import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsObject, MaxLength } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class CreateLeadSheetDto {
  @ApiProperty({ example: 'Instagram Excavator Lead Form' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string

  @ApiProperty({ example: 'https://docs.google.com/spreadsheets/d/1AbCdEfG/edit#gid=0' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  sheetUrl: string

  @ApiPropertyOptional({ example: { name: 'full_name', phone: 'phone_number', email: 'email', interest: 'interested_in' } })
  @IsObject()
  @IsOptional()
  columnMapping?: Record<string, string>

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1500)
  greetingTemplate?: string

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(120)
  webhookSecret?: string

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  autoStartWhatsapp?: boolean

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  autoAssign?: boolean

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean
}

export class UpdateLeadSheetDto {
  @IsString()
  @IsOptional()
  @MaxLength(120)
  name?: string

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  sheetUrl?: string

  @IsObject()
  @IsOptional()
  columnMapping?: Record<string, string>

  @IsString()
  @IsOptional()
  @MaxLength(1500)
  greetingTemplate?: string

  @IsString()
  @IsOptional()
  @MaxLength(120)
  webhookSecret?: string

  @IsBoolean()
  @IsOptional()
  autoStartWhatsapp?: boolean

  @IsBoolean()
  @IsOptional()
  autoAssign?: boolean

  @IsBoolean()
  @IsOptional()
  isActive?: boolean
}

export class IngestLeadRowDto {
  @IsString()
  @IsOptional()
  @MaxLength(120)
  name?: string

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  phone: string

  @IsString()
  @IsOptional()
  @MaxLength(160)
  email?: string

  @IsString()
  @IsOptional()
  @MaxLength(300)
  interest?: string

  @IsString()
  @IsOptional()
  @MaxLength(120)
  externalId?: string
}
