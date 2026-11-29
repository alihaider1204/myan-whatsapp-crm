import { IsEmail, IsString, MinLength, MaxLength, IsOptional, IsNotEmpty, Matches } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'

const trim = ({ value }: { value: any }) => (typeof value === 'string' ? value.trim() : value)
const lowerTrim = ({ value }: { value: any }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)

const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/
const PASSWORD_MESSAGE = 'Password must be at least 8 characters and include a letter and a number'

export class RegisterDto {
  @ApiProperty() @Transform(lowerTrim) @IsEmail() @MaxLength(254) email: string
  @ApiProperty() @IsString() @MaxLength(128) @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password: string
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(80) firstName: string
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(80) lastName: string
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(120) orgName: string
  @ApiPropertyOptional() @Transform(trim) @IsString() @IsOptional() @MaxLength(30) phone?: string
}

export class LoginDto {
  @ApiProperty() @Transform(lowerTrim) @IsEmail() email: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(128) password: string
}

export class ForgotPasswordDto {
  @ApiProperty() @Transform(lowerTrim) @IsEmail() email: string
}

export class ResetPasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() token: string
  @ApiProperty() @IsString() @MaxLength(128) @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) password: string
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() currentPassword: string
  @ApiProperty() @IsString() @MaxLength(128) @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE }) newPassword: string
}

export class VerifyEmailDto {
  @ApiProperty() @IsString() @IsNotEmpty() token: string
}

export class RefreshDto {
  @ApiPropertyOptional() @IsString() @IsOptional() refreshToken?: string
}

export class AcceptInviteDto {
  @ApiProperty() @IsString() @IsNotEmpty() token: string
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(128) password: string
  @ApiPropertyOptional() @Transform(trim) @IsString() @IsOptional() @MaxLength(80) firstName?: string
  @ApiPropertyOptional() @Transform(trim) @IsString() @IsOptional() @MaxLength(80) lastName?: string
}

export class SwitchOrgDto {
  @ApiProperty() @IsString() @IsNotEmpty() orgId: string
}

export { PASSWORD_RULE, PASSWORD_MESSAGE }
