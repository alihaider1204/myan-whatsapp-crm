import { Injectable, Logger, BadRequestException } from '@nestjs/common'
import axios from 'axios'
import {
  IWhatsAppProvider, MediaDownloadResult, MessageResult, SendTextOptions, SendTemplateOptions,
  SendMediaOptions, PhoneNumberInfo,
} from './whatsapp.interface'
import { META_GRAPH_URL, metaErrorMessage } from '../../../common/utils/meta.util'

function normalizeTo(to: string) {
  return String(to || '').replace(/\D/g, '')
}

@Injectable()
export class MetaCloudApiProvider implements IWhatsAppProvider {
  readonly isMock = false
  private readonly logger = new Logger(MetaCloudApiProvider.name)

  private async call<T = any>(fn: () => Promise<{ data: T }>, context: string): Promise<T> {
    try {
      const res = await fn()
      return res.data
    } catch (error) {
      const message = metaErrorMessage(error)
      this.logger.error(`${context}: ${message}`)
      throw new BadRequestException(message)
    }
  }

  private auth(accessToken: string) {
    return { headers: { Authorization: `Bearer ${accessToken}` } }
  }

  async sendText({ to, body, phoneNumberId, accessToken, previewUrl }: SendTextOptions): Promise<MessageResult> {
    const data = await this.call(
      () => axios.post(
        `${META_GRAPH_URL}/${phoneNumberId}/messages`,
        { messaging_product: 'whatsapp', recipient_type: 'individual', to: normalizeTo(to), type: 'text', text: { body, preview_url: !!previewUrl } },
        this.auth(accessToken),
      ),
      'sendText',
    )
    return { waMessageId: data.messages[0].id, status: 'sent' }
  }

  async sendTemplate({ to, templateName, language, components, phoneNumberId, accessToken }: SendTemplateOptions): Promise<MessageResult> {
    const template: any = { name: templateName, language: { code: language } }
    if (components?.length) template.components = components
    const data = await this.call(
      () => axios.post(
        `${META_GRAPH_URL}/${phoneNumberId}/messages`,
        { messaging_product: 'whatsapp', recipient_type: 'individual', to: normalizeTo(to), type: 'template', template },
        this.auth(accessToken),
      ),
      'sendTemplate',
    )
    return { waMessageId: data.messages[0].id, status: 'sent' }
  }

  async sendMedia({ to, type, mediaUrl, mediaId, caption, filename, phoneNumberId, accessToken }: SendMediaOptions): Promise<MessageResult> {
    const mediaObj: any = mediaId ? { id: mediaId } : { link: mediaUrl }
    if (caption && type !== 'audio') mediaObj.caption = caption
    if (filename && type === 'document') mediaObj.filename = filename
    const data = await this.call(
      () => axios.post(
        `${META_GRAPH_URL}/${phoneNumberId}/messages`,
        { messaging_product: 'whatsapp', recipient_type: 'individual', to: normalizeTo(to), type, [type]: mediaObj },
        this.auth(accessToken),
      ),
      'sendMedia',
    )
    return { waMessageId: data.messages[0].id, status: 'sent' }
  }

  async markRead(messageId: string, phoneNumberId: string, accessToken: string): Promise<void> {
    await axios
      .post(
        `${META_GRAPH_URL}/${phoneNumberId}/messages`,
        { messaging_product: 'whatsapp', status: 'read', message_id: messageId },
        this.auth(accessToken),
      )
      .catch(err => this.logger.warn(`markRead failed: ${metaErrorMessage(err)}`))
  }

  async uploadMedia(buffer: Buffer, mimeType: string, filename: string, phoneNumberId: string, accessToken: string): Promise<string> {
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', mimeType)
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename || 'upload')
    const data = await this.call(
      () => axios.post(`${META_GRAPH_URL}/${phoneNumberId}/media`, form, { ...this.auth(accessToken), timeout: 60_000 }),
      'uploadMedia',
    )
    return data.id
  }

  async downloadMedia(mediaId: string, accessToken: string): Promise<MediaDownloadResult> {
    const meta = await this.call(() => axios.get(`${META_GRAPH_URL}/${mediaId}`, this.auth(accessToken)), 'downloadMedia')
    const file = await this.call(
      () => axios.get(meta.url, { ...this.auth(accessToken), responseType: 'arraybuffer', timeout: 60_000, maxContentLength: 110 * 1024 * 1024 }),
      'downloadMedia',
    )
    return { buffer: Buffer.from(file as any), mimeType: meta.mime_type || 'application/octet-stream' }
  }

  async getPhoneNumber(phoneNumberId: string, accessToken: string): Promise<PhoneNumberInfo> {
    const data = await this.call(
      () => axios.get(`${META_GRAPH_URL}/${phoneNumberId}`, {
        ...this.auth(accessToken),
        params: { fields: 'display_phone_number,verified_name,quality_rating,messaging_limit_tier' },
      }),
      'getPhoneNumber',
    )
    return {
      displayPhoneNumber: data.display_phone_number,
      verifiedName: data.verified_name,
      qualityRating: data.quality_rating,
      messagingLimit: data.messaging_limit_tier,
    }
  }

  async subscribeApp(wabaId: string, accessToken: string): Promise<void> {
    await this.call(() => axios.post(`${META_GRAPH_URL}/${wabaId}/subscribed_apps`, null, this.auth(accessToken)), 'subscribeApp')
  }

  async createTemplate(wabaId: string, accessToken: string, template: { name: string; category: string; language: string; components: any[] }) {
    const data = await this.call(
      () => axios.post(`${META_GRAPH_URL}/${wabaId}/message_templates`, template, this.auth(accessToken)),
      'createTemplate',
    )
    return { id: String(data.id), status: data.status }
  }

  async getTemplate(templateId: string, accessToken: string) {
    const data = await this.call(
      () => axios.get(`${META_GRAPH_URL}/${templateId}`, { ...this.auth(accessToken), params: { fields: 'status,rejected_reason' } }),
      'getTemplate',
    )
    return { status: data.status, rejectedReason: data.rejected_reason }
  }

  async deleteTemplate(wabaId: string, accessToken: string, name: string) {
    await this.call(
      () => axios.delete(`${META_GRAPH_URL}/${wabaId}/message_templates`, { ...this.auth(accessToken), params: { name } }),
      'deleteTemplate',
    )
  }
}
