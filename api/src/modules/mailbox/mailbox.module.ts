import { Module, forwardRef } from '@nestjs/common'
import { MailboxController } from './mailbox.controller'
import { MailboxService } from './mailbox.service'
import { AssignmentModule } from '../assignment/assignment.module'
import { EmailModule } from '../email/email.module'
import { GatewayModule } from '../../gateway/gateway.module'
import { MessagesModule } from '../messages/messages.module'

@Module({
  imports: [AssignmentModule, EmailModule, GatewayModule, forwardRef(() => MessagesModule)],
  controllers: [MailboxController],
  providers: [MailboxService],
  exports: [MailboxService],
})
export class MailboxModule {}
