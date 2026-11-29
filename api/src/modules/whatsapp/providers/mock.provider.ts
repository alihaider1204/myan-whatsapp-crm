import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'
import {
  IWhatsAppProvider, MessageResult, SendTextOptions, SendTemplateOptions, SendMediaOptions, PhoneNumberInfo,
} from './whatsapp.interface'

/** Development provider: logs instead of calling Meta. Never used when WHATSAPP_PROVIDER=meta. */
@Injectable()
export class MockWhatsAppProvider implements IWhatsAppProvider {
  readonly isMock = true
  private readonly logger = new Logger(MockWhatsAppProvider.name)

  async sendText(options: SendTextOptions): Promise<MessageResult> {
    const id = `mock_${randomUUID()}`
    this.logger.log(`[MOCK] Send text to ${options.to}: "${options.body.slice(0, 80)}" → ${id}`)
    return { waMessageId: id, status: 'sent' }
  }

  async sendTemplate(options: SendTemplateOptions): Promise<MessageResult> {
    const id = `mock_${randomUUID()}`
    this.logger.log(`[MOCK] Send template "${options.templateName}" to ${options.to} → ${id}`)
    return { waMessageId: id, status: 'sent' }
  }

  async sendMedia(options: SendMediaOptions): Promise<MessageResult> {
    const id = `mock_${randomUUID()}`
    this.logger.log(`[MOCK] Send ${options.type} to ${options.to} → ${id}`)
    return { waMessageId: id, status: 'sent' }
  }

  async markRead(messageId: string): Promise<void> {
    this.logger.debug(`[MOCK] Mark read: ${messageId}`)
  }

  async uploadMedia(buffer: Buffer, mimeType: string): Promise<string> {
    const id = `mock_media_${randomUUID()}`
    this.logger.log(`[MOCK] Upload media ${mimeType} (${buffer.length} bytes) → ${id}`)
    return id
  }

  async downloadMedia(_mediaId: string, _accessToken: string) {
    // 1x1 grey PNG placeholder (not SVG, which could carry scripts)
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mO8+x8AAuMB8Dv0qL0AAAAASUVORK5CYII=',
      'base64',
    )
    return { buffer: png, mimeType: 'image/png' }
  }

  async getPhoneNumber(_phoneNumberId: string): Promise<PhoneNumberInfo> {
    return { displayPhoneNumber: '+1 555 000 0000', verifiedName: 'Mock Business', qualityRating: 'GREEN' }
  }

  async subscribeApp(): Promise<void> {
    this.logger.log('[MOCK] Subscribed app to WABA')
  }

  async createTemplate(_wabaId: string, _token: string, template: { name: string }) {
    this.logger.log(`[MOCK] Template "${template.name}" submitted (auto-approves on sync)`)
    return { id: `mock_tpl_${randomUUID()}`, status: 'PENDING' }
  }

  async getTemplate() {
    return { status: 'APPROVED' }
  }

  async deleteTemplate(): Promise<void> {
    return
  }
}
