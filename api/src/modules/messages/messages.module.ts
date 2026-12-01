import { Module, forwardRef } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { ChatbotReplyProcessor } from '../../workers/chatbot-reply.processor'
import { MulterModule } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'
import { MessagesController } from './messages.controller'
import { MessageMediaController } from './message-media.controller'
import { MessagesService } from './messages.service'
import { WhatsappModule } from '../whatsapp/whatsapp.module'
import { MetaMessagingModule } from '../meta-messaging/meta-messaging.module'
import { GatewayModule } from '../../gateway/gateway.module'
import { ChatbotModule } from '../chatbot/chatbot.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { AssignmentModule } from '../assignment/assignment.module'
import { AutomationModule } from '../automation/automation.module'
import { SequencesModule } from '../sequences/sequences.module'
import { MediaModule } from '../media/media.module'
import { MAX_UPLOAD_BYTES } from '../media/media.service'
import { OutboundWebhookModule } from '../webhooks/outbound-webhook.module'
import { MailboxModule } from '../mailbox/mailbox.module'

@Module({
  imports: [
    BullModule.registerQueue({ name: 'chatbot-replies' }),
    WhatsappModule,
    MetaMessagingModule,
    GatewayModule,
    ChatbotModule,
    NotificationsModule,
    AssignmentModule,
    MediaModule,
    OutboundWebhookModule,
    MulterModule.register({ storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }),
    forwardRef(() => AutomationModule),
    forwardRef(() => SequencesModule),
    forwardRef(() => MailboxModule),
  ],
  controllers: [MessagesController, MessageMediaController],
  providers: [MessagesService, ChatbotReplyProcessor],
  exports: [MessagesService],
})
export class MessagesModule {}
