import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'
import {
  IMetaMessagingProvider,
  MetaMediaDownloadResult,
  MetaMessageResult,
  SendMetaMediaOptions,
  SendMetaTextOptions,
} from './meta-messaging.interface'

@Injectable()
export class MockMetaMessagingProvider implements IMetaMessagingProvider {
  readonly isMock = true
  private readonly logger = new Logger(MockMetaMessagingProvider.name)

  async sendText(options: SendMetaTextOptions): Promise<MetaMessageResult> {
    const id = `mock_meta_${randomUUID()}`
    this.logger.log(`[MOCK] ${options.channel} text → ${options.recipientId}: ${options.body.slice(0, 80)} (${id})`)
    return { providerMessageId: id, status: 'sent' }
  }

  async sendMedia(options: SendMetaMediaOptions): Promise<MetaMessageResult> {
    const id = `mock_meta_media_${randomUUID()}`
    this.logger.log(`[MOCK] ${options.channel} ${options.type} → ${options.recipientId} (${id})`)
    return { providerMessageId: id, status: 'sent' }
  }

  async downloadMedia(_url: string, _accessToken: string): Promise<MetaMediaDownloadResult> {
    return {
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mO8+x8AAuMB8Dv0qL0AAAAASUVORK5CYII=', 'base64'),
      mimeType: 'image/png',
    }
  }
}
