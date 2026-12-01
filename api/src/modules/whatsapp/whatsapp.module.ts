import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { GatewayModule } from '../../gateway/gateway.module'
import { WhatsappService } from './whatsapp.service'
import { WhatsappController } from './whatsapp.controller'
import { MockWhatsAppProvider } from './providers/mock.provider'
import { MetaCloudApiProvider } from './providers/meta.provider'
import { QrWhatsAppProvider } from './providers/qr.provider'
import { QrSessionService } from './qr-session.service'

@Module({
  imports: [GatewayModule],
  controllers: [WhatsappController],
  providers: [
    WhatsappService,
    MockWhatsAppProvider,
    MetaCloudApiProvider,
    QrSessionService,
    QrWhatsAppProvider,
    {
      provide: 'WHATSAPP_PROVIDER',
      inject: [ConfigService, MockWhatsAppProvider, MetaCloudApiProvider, QrWhatsAppProvider],
      useFactory: (config: ConfigService, mock: MockWhatsAppProvider, meta: MetaCloudApiProvider, qr: QrWhatsAppProvider) => {
        const mode = config.get('WHATSAPP_PROVIDER', 'mock')
        if (mode === 'meta') return meta
        if (mode === 'qr') return qr
        return mock
      },
    },
  ],
  exports: [WhatsappService, QrSessionService, QrWhatsAppProvider, 'WHATSAPP_PROVIDER'],
})
export class WhatsappModule {}
