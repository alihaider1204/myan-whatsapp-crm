import { Module } from '@nestjs/common'
import { NotificationsModule } from '../notifications/notifications.module'
import { EmailModule } from '../email/email.module'
import { PlatformPowerController } from './platform-power.controller'
import { PlatformPowerService } from './platform-power.service'

@Module({
  imports: [NotificationsModule, EmailModule],
  controllers: [PlatformPowerController],
  providers: [PlatformPowerService],
  exports: [PlatformPowerService],
})
export class PlatformPowerModule {}
