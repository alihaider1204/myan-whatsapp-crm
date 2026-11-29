import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { WhatsappService } from './whatsapp.service'
import { WhatsappController } from './whatsapp.controller'
import { MockWhatsAppProvider } from './providers/mock.provider'
import { MetaCloudApiProvider } from './providers/meta.provider'

@Module({
  controllers: [WhatsappController],
  providers: [
    WhatsappService,
    MockWhatsAppProvider,
    MetaCloudApiProvider,
    {
      provide: 'WHATSAPP_PROVIDER',
      inject: [ConfigService, MockWhatsAppProvider, MetaCloudApiProvider],
      useFactory: (config: ConfigService, mock: MockWhatsAppProvider, meta: MetaCloudApiProvider) => {
        return config.get('WHATSAPP_PROVIDER', 'mock') === 'meta' ? meta : mock
      },
    },
  ],
  exports: [WhatsappService, 'WHATSAPP_PROVIDER'],
})
export class WhatsappModule {}
