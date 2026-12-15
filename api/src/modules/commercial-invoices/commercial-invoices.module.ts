import { Module } from '@nestjs/common'
import { CommercialInvoicesController } from './commercial-invoices.controller'
import { CommercialInvoicesService } from './commercial-invoices.service'
import { CommercialInvoicePdfService } from './commercial-invoice-pdf.service'

@Module({
  controllers: [CommercialInvoicesController],
  providers: [CommercialInvoicesService, CommercialInvoicePdfService],
  exports: [CommercialInvoicesService, CommercialInvoicePdfService],
})
export class CommercialInvoicesModule {}
