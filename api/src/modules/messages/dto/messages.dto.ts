import { IsString, IsNotEmpty, IsOptional, IsIn, MaxLength, IsUUID } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class SendTextMessageDto {
  @ApiProperty({ example: 'Hello from ChatFlow CRM!' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  body: string
}

export class SendMediaMessageDto {
  @ApiPropertyOptional({ example: 'https://example.com/image.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  mediaUrl?: string

  @ApiPropertyOptional({ enum: ['image', 'video', 'audio', 'document'] })
  @IsOptional()
  @IsIn(['image', 'video', 'audio', 'document', 'file'])
  type?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  caption?: string
}

export class SendNoteDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  body: string
}

export class SendTemplateMessageDto {
  @ApiProperty()
  @IsUUID()
  templateId: string

  @ApiPropertyOptional({ description: 'Body variable values in order, e.g. ["John", "#1234"]. Supports {{contact.name}}.' })
  @IsOptional()
  variables?: any
}

export class StartConversationDto extends SendTemplateMessageDto {
  @ApiProperty()
  @IsUUID()
  contactId: string
}
