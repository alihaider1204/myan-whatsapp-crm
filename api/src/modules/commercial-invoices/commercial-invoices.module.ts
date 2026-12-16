import { Module } from '@nestjs/common'
import { CommercialInvoicesController } from './commercial-invoices.controller'
import { CommercialInvoicesService } from './commercial-invoices.service'
import { CommercialInvoicePdfService } from './commercial-invoice-pdf.service'
import { SoaPdfService } from './soa-pdf.service'
import { PdcCreditNotesService } from './pdc-credit-notes.service'
import { VatErpService } from './vat-erp.service'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'

@Module({
  imports: [NotificationsModule, EmailModule],
  controllers: [CommercialInvoicesController],
  providers: [CommercialInvoicesService, CommercialInvoicePdfService, SoaPdfService, PdcCreditNotesService, VatErpService],
  exports: [CommercialInvoicesService, CommercialInvoicePdfService, SoaPdfService, PdcCreditNotesService, VatErpService],
})
export class CommercialInvoicesModule {}
