import { Module } from '@nestjs/common'
import { QuotationsController } from './quotations.controller'
import { PublicQuotationsController } from './public-quotations.controller'
import { QuotationsService } from './quotations.service'
import { PublicQuotationsService } from './public-quotations.service'
import { QuotationFollowUpService } from './quotation-followup.service'
import { QuotationPdfService } from './quotation-pdf.service'
import { MediaModule } from '../media/media.module'
import { MessagesModule } from '../messages/messages.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'
import { MailboxModule } from '../mailbox/mailbox.module'

@Module({
  imports: [MediaModule, MessagesModule, NotificationsModule, EmailModule, MailboxModule],
  controllers: [QuotationsController, PublicQuotationsController],
  providers: [QuotationsService, PublicQuotationsService, QuotationFollowUpService, QuotationPdfService],
  exports: [QuotationsService, PublicQuotationsService, QuotationFollowUpService, QuotationPdfService],
})
export class QuotationsModule {}
