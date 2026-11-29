import { Module } from '@nestjs/common'
import { MediaController } from './media.controller'
import { MediaService, MAX_UPLOAD_BYTES } from './media.service'
import { MulterModule } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'

@Module({
  imports: [MulterModule.register({ storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } })],
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
