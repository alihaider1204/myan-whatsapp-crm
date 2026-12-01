import { Injectable, BadRequestException } from '@nestjs/common'
import {
  IWhatsAppProvider,
  MessageResult,
  SendTextOptions,
  SendTemplateOptions,
  SendMediaOptions,
  MediaDownloadResult,
  PhoneNumberInfo,
} from './whatsapp.interface'
import { QrSessionService, orgIdFromQrPhoneNumberId } from '../qr-session.service'

/**
 * WhatsApp Web QR-Scan Bridge provider (Baileys).
 * Allows connecting each company's WhatsApp Business phone by scanning a QR code
 * without Meta Business Verification or pre-approved templates.
 */
@Injectable()
export class QrWhatsAppProvider implements IWhatsAppProvider {
  readonly isMock = false

  constructor(private qrSessions: QrSessionService) {}

  private resolveOrgId(phoneNumberId: string): string {
    const orgId = orgIdFromQrPhoneNumberId(phoneNumberId)
    if (!orgId) throw new BadRequestException('Invalid QR WhatsApp phoneNumberId')
    return orgId
  }

  async sendText(options: SendTextOptions): Promise<MessageResult> {
    const orgId = this.resolveOrgId(options.phoneNumberId)
    return this.qrSessions.sendText(orgId, options.to, options.body)
  }

  async sendTemplate(options: SendTemplateOptions): Promise<MessageResult> {
    const orgId = this.resolveOrgId(options.phoneNumberId)
    const bodyParams = (options.components || [])
      .filter((c: any) => c?.type === 'body')
      .flatMap((c: any) => (c.parameters || []).map((p: any) => p?.text || ''))
      .filter(Boolean)
    const text = bodyParams.length
      ? bodyParams.join(' ')
      : `Hello! Message from ${options.templateName.replace(/_/g, ' ')}`
    return this.qrSessions.sendText(orgId, options.to, text)
  }

  async sendMedia(options: SendMediaOptions): Promise<MessageResult> {
    const orgId = this.resolveOrgId(options.phoneNumberId)
    return this.qrSessions.sendMedia(orgId, {
      to: options.to,
      type: options.type,
      mediaId: options.mediaId,
      mediaUrl: options.mediaUrl,
      caption: options.caption,
      filename: options.filename,
    })
  }

  async markRead(): Promise<void> {
    // Handled natively on the linked WhatsApp device when agent views in CRM
  }

  async uploadMedia(buffer: Buffer, mimeType: string, filename: string): Promise<string> {
    return this.qrSessions.cacheMedia(buffer, mimeType, filename)
  }

  async downloadMedia(mediaId: string): Promise<MediaDownloadResult> {
    const cached = this.qrSessions.getCachedMedia(mediaId)
    if (cached) {
      return { buffer: cached.buffer, mimeType: cached.mimeType }
    }
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mO8+x8AAuMB8Dv0qL0AAAAASUVORK5CYII=',
      'base64',
    )
    return { buffer: png, mimeType: 'image/png' }
  }

  async getPhoneNumber(phoneNumberId: string): Promise<PhoneNumberInfo> {
    const orgId = this.resolveOrgId(phoneNumberId)
    const status = this.qrSessions.getStatus(orgId)
    return {
      displayPhoneNumber: status.phoneNumber || '+0000000000',
      verifiedName: status.displayName || 'WhatsApp QR Linked',
      qualityRating: 'QR_LINKED',
      messagingLimit: 'UNLIMITED',
    }
  }

  async subscribeApp(): Promise<void> {}

  async createTemplate(_wabaId: string, _token: string, template: { name: string }) {
    return { id: `qr_tpl_${template.name}`, status: 'APPROVED' }
  }

  async getTemplate() {
    return { status: 'APPROVED' }
  }

  async deleteTemplate(): Promise<void> {}
}
