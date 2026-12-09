import { Module } from '@nestjs/common'
import { HrController } from './hr.controller'
import { HrService } from './hr.service'
import { HrDocumentsService } from './hr-documents.service'
import { NotificationsModule } from '../notifications/notifications.module'

@Module({
  imports: [NotificationsModule],
  controllers: [HrController],
  providers: [HrService, HrDocumentsService],
  exports: [HrService, HrDocumentsService],
})
export class HrModule {}
