import { Global, Module } from '@nestjs/common'
import { PublishingService } from './publishing.service'

@Global()
@Module({ providers: [PublishingService], exports: [PublishingService] })
export class PublishingModule {}
