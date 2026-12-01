import { IsString, IsNotEmpty, IsOptional, MaxLength } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class ConnectWhatsappAccountDto {
  @ApiPropertyOptional({ example: '+15552051393', description: 'Filled automatically from Meta when omitted' })
  @IsString()
  @IsOptional()
  @MaxLength(30)
  phoneNumber?: string

  @ApiProperty({ example: '1182888838252082' })
  @IsString()
  @IsNotEmpty()
  phoneNumberId: string

  @ApiProperty({ example: '1665070271652311' })
  @IsString()
  @IsNotEmpty()
  wabaId: string

  @ApiProperty({ description: 'Permanent or temporary Meta access token' })
  @IsString()
  @IsNotEmpty()
  accessToken: string

  @ApiPropertyOptional({ example: '1665070271652311' })
  @IsString()
  @IsOptional()
  businessId?: string

  @ApiPropertyOptional({ example: 'GPC Test' })
  @IsString()
  @IsOptional()
  displayName?: string
}

export class StartQrPairingDto {
  @ApiPropertyOptional({ example: 'MYQ Equipment Sales UAE' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  displayName?: string
}
