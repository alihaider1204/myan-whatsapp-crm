import { Module } from '@nestjs/common'
import { CommercialInvoicesController } from './commercial-invoices.controller'
import { OrderToCashController } from './order-to-cash.controller'
import { PublicPodController } from './public-pod.controller'
import { CommercialInvoicesService } from './commercial-invoices.service'
import { CommercialInvoicePdfService } from './commercial-invoice-pdf.service'
import { SoaPdfService } from './soa-pdf.service'
import { PdcCreditNotesService } from './pdc-credit-notes.service'
import { VatErpService } from './vat-erp.service'
import { UaeComplianceService } from './uae-compliance.service'
import { OrderToCashService } from './order-to-cash.service'
import { DeliveryOrderPdfService } from './delivery-order-pdf.service'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'

@Module({
  imports: [NotificationsModule, EmailModule],
  controllers: [CommercialInvoicesController, OrderToCashController, PublicPodController],
  providers: [
    CommercialInvoicesService,
    CommercialInvoicePdfService,
    SoaPdfService,
    PdcCreditNotesService,
    VatErpService,
    UaeComplianceService,
    OrderToCashService,
    DeliveryOrderPdfService,
  ],
  exports: [
    CommercialInvoicesService,
    CommercialInvoicePdfService,
    SoaPdfService,
    PdcCreditNotesService,
    VatErpService,
    UaeComplianceService,
    OrderToCashService,
    DeliveryOrderPdfService,
  ],
})
export class CommercialInvoicesModule {}
