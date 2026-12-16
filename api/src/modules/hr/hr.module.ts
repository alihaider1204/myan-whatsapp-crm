import { Module } from '@nestjs/common'
import { HrController } from './hr.controller'
import { HrService } from './hr.service'
import { HrDocumentsService } from './hr-documents.service'
import { HrPayslipPdfService } from './hr-payslip-pdf.service'
import { HrExpensesService } from './hr-expenses.service'
import { HrEosbPdfService } from './hr-eosb-pdf.service'
import { HrExtensionsService } from './hr-extensions.service'
import { NotificationsModule } from '../notifications/notifications.module'

@Module({
  imports: [NotificationsModule],
  controllers: [HrController],
  providers: [HrService, HrDocumentsService, HrPayslipPdfService, HrExpensesService, HrEosbPdfService, HrExtensionsService],
  exports: [HrService, HrDocumentsService, HrPayslipPdfService, HrExpensesService, HrEosbPdfService, HrExtensionsService],
})
export class HrModule {}
