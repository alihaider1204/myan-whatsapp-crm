import { IsString, IsNotEmpty, IsOptional, IsInt, Min, Max, IsBoolean, IsEmail, MaxLength } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class ConnectMailboxDto {
  @ApiProperty({ example: 'info@myqequipment.com' })
  @IsEmail()
  email: string

  @ApiPropertyOptional({ example: 'MYQ Equipment Sales' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  displayName?: string

  @ApiProperty({ example: 'imap.gmail.com' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  imapHost: string

  @ApiPropertyOptional({ default: 993 })
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  imapPort?: number

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  imapSecure?: boolean

  @ApiProperty({ example: 'smtp.gmail.com' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  smtpHost: string

  @ApiPropertyOptional({ default: 465 })
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  smtpPort?: number

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  smtpSecure?: boolean

  @ApiPropertyOptional({ description: 'Defaults to email if omitted' })
  @IsString()
  @IsOptional()
  @MaxLength(160)
  username?: string

  @ApiProperty({ description: 'Mailbox password or app-specific password' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  password: string

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  autoAssign?: boolean

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  verifyConnection?: boolean
}

export class SimulateInboundEmailDto {
  @IsEmail()
  fromEmail: string

  @IsString()
  @IsOptional()
  @MaxLength(120)
  fromName?: string

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  subject: string

  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  body: string

  @IsString()
  @IsOptional()
  @MaxLength(250)
  messageId?: string
}
