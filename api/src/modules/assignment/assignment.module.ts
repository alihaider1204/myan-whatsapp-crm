import { Module } from '@nestjs/common'
import { AssignmentService } from './assignment.service'
import { AssignmentController } from './assignment.controller'
import { GatewayModule } from '../../gateway/gateway.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'

@Module({
  imports: [GatewayModule, NotificationsModule, EmailModule],
  controllers: [AssignmentController],
  providers: [AssignmentService],
  exports: [AssignmentService],
})
export class AssignmentModule {}
