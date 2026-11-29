import { Module } from '@nestjs/common'
import { ConversationsController } from './conversations.controller'
import { ConversationsService } from './conversations.service'
import { GatewayModule } from '../../gateway/gateway.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { MessagesModule } from '../messages/messages.module'
import { WhatsappModule } from '../whatsapp/whatsapp.module'

@Module({
  imports: [GatewayModule, NotificationsModule, MessagesModule, WhatsappModule],
  controllers: [ConversationsController],
  providers: [ConversationsService],
  exports: [ConversationsService],
})
export class ConversationsModule {}
