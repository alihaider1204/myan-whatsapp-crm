import { Global, Module } from '@nestjs/common'
import { OutboundWebhookService } from './outbound-webhook.service'

@Global()
@Module({
  providers: [OutboundWebhookService],
  exports: [OutboundWebhookService],
})
export class OutboundWebhookModule {}
