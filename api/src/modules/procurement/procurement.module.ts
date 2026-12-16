import { Module } from '@nestjs/common'
import { ProcurementController } from './procurement.controller'
import { ProcurementService } from './procurement.service'
import { ProcurementPdfService } from './procurement-pdf.service'

@Module({
  controllers: [ProcurementController],
  providers: [ProcurementService, ProcurementPdfService],
  exports: [ProcurementService, ProcurementPdfService],
})
export class ProcurementModule {}
