import { Controller, Get, Post, Delete, Param, UploadedFile, UseInterceptors } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { MediaService } from './media.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { FileInterceptor } from '@nestjs/platform-express'

@ApiTags('Media')
@ApiBearerAuth()
@Controller('media')
export class MediaController {
  constructor(private media: MediaService) {}

  @Get()
  list(@OrgId() orgId: string) {
    return this.media.list(orgId)
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  upload(@OrgId() orgId: string, @UploadedFile() file: Express.Multer.File) {
    return this.media.upload(orgId, file)
  }

  @Delete(':id')
  @Roles('MANAGER')
  delete(@OrgId() orgId: string, @Param('id') id: string) {
    return this.media.delete(orgId, id)
  }
}
