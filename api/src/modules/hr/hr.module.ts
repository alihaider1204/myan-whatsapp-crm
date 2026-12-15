import { Module } from '@nestjs/common'
import { HrController } from './hr.controller'
import { HrService } from './hr.service'
import { HrDocumentsService } from './hr-documents.service'
import { HrPayslipPdfService } from './hr-payslip-pdf.service'
import { HrExpensesService } from './hr-expenses.service'
import { NotificationsModule } from '../notifications/notifications.module'

@Module({
  imports: [NotificationsModule],
  controllers: [HrController],
  providers: [HrService, HrDocumentsService, HrPayslipPdfService, HrExpensesService],
  exports: [HrService, HrDocumentsService, HrPayslipPdfService, HrExpensesService],
})
export class HrModule {}
