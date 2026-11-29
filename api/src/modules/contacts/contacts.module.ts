import { Module, forwardRef } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { MulterModule } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'
import { ContactsController } from './contacts.controller'
import { ContactsService, MAX_IMPORT_BYTES } from './contacts.service'
import { ContactsImportProcessor } from '../../workers/contacts-import.processor'
import { NotificationsModule } from '../notifications/notifications.module'
import { AutomationModule } from '../automation/automation.module'

@Module({
  imports: [
    BullModule.registerQueue({ name: 'contacts-import' }),
    MulterModule.register({ storage: memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }),
    NotificationsModule,
    forwardRef(() => AutomationModule),
  ],
  controllers: [ContactsController],
  providers: [ContactsService, ContactsImportProcessor],
  exports: [ContactsService],
})
export class ContactsModule {}
