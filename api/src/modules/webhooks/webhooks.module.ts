import { Module } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { WebhooksController } from './webhooks.controller'
import { WebhooksService } from './webhooks.service'
import { WebhookProcessor } from '../../workers/webhook.processor'
import { MessagesModule } from '../messages/messages.module'
import { NotificationsModule } from '../notifications/notifications.module'

@Module({
  imports: [BullModule.registerQueue({ name: 'webhook-ingest' }), MessagesModule, NotificationsModule],
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhookProcessor],
  exports: [WebhooksService],
})
export class WebhooksModule {}
