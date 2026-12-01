import { Module } from '@nestjs/common'
import { LeadSheetsController } from './lead-sheets.controller'
import { LeadSheetsService } from './lead-sheets.service'
import { AssignmentModule } from '../assignment/assignment.module'
import { MessagesModule } from '../messages/messages.module'

@Module({
  imports: [AssignmentModule, MessagesModule],
  controllers: [LeadSheetsController],
  providers: [LeadSheetsService],
  exports: [LeadSheetsService],
})
export class LeadSheetsModule {}
