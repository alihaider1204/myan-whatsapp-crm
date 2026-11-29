import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { MetaMessagingService } from './meta-messaging.service'
import { MetaMessagingController } from './meta-messaging.controller'
import { MockMetaMessagingProvider } from './providers/mock.provider'
import { MetaGraphMessagingProvider } from './providers/meta.provider'

@Module({
  controllers: [MetaMessagingController],
  providers: [
    MetaMessagingService,
    MockMetaMessagingProvider,
    MetaGraphMessagingProvider,
    {
      provide: 'META_MESSAGING_PROVIDER',
      inject: [ConfigService, MockMetaMessagingProvider, MetaGraphMessagingProvider],
      useFactory: (
        config: ConfigService,
        mock: MockMetaMessagingProvider,
        meta: MetaGraphMessagingProvider,
      ) => {
        const mode =
          config.get<string>('META_MESSAGING_PROVIDER') ||
          config.get<string>('WHATSAPP_PROVIDER') ||
          'mock'
        return mode === 'meta' ? meta : mock
      },
    },
  ],
  exports: [MetaMessagingService, 'META_MESSAGING_PROVIDER'],
})
export class MetaMessagingModule {}
