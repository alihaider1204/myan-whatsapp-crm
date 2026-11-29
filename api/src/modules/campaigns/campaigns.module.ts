import { Module } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { CampaignsController } from './campaigns.controller'
import { CampaignsService, CAMPAIGN_QUEUE } from './campaigns.service'
import { CampaignSchedulerService } from './campaign-scheduler.service'
import { WhatsappModule } from '../whatsapp/whatsapp.module'
import { CampaignProcessor } from '../../workers/campaign.processor'
import { NotificationsModule } from '../notifications/notifications.module'
import { MessagesModule } from '../messages/messages.module'

@Module({
  imports: [WhatsappModule, NotificationsModule, MessagesModule, BullModule.registerQueue({ name: CAMPAIGN_QUEUE })],
  controllers: [CampaignsController],
  providers: [CampaignsService, CampaignSchedulerService, CampaignProcessor],
  exports: [CampaignsService],
})
export class CampaignsModule {}
