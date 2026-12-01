import { Module } from '@nestjs/common'
import { QuotationsController } from './quotations.controller'
import { QuotationsService } from './quotations.service'
import { QuotationPdfService } from './quotation-pdf.service'
import { MediaModule } from '../media/media.module'
import { MessagesModule } from '../messages/messages.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'
import { MailboxModule } from '../mailbox/mailbox.module'

@Module({
  imports: [MediaModule, MessagesModule, NotificationsModule, EmailModule, MailboxModule],
  controllers: [QuotationsController],
  providers: [QuotationsService, QuotationPdfService],
  exports: [QuotationsService, QuotationPdfService],
})
export class QuotationsModule {}
