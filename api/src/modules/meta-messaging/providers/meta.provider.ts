import { Injectable, Logger, BadRequestException } from '@nestjs/common'
import axios from 'axios'
import {
  IMetaMessagingProvider,
  MetaMediaDownloadResult,
  MetaMessageResult,
  SendMetaMediaOptions,
  SendMetaTextOptions,
} from './meta-messaging.interface'
import { META_GRAPH_URL, metaErrorMessage } from '../../../common/utils/meta.util'
import { isMetaMediaUrl } from '../../../common/utils/safe-url.util'

@Injectable()
export class MetaGraphMessagingProvider implements IMetaMessagingProvider {
  readonly isMock = false
  private readonly logger = new Logger(MetaGraphMessagingProvider.name)

  private async post(pageId: string, accessToken: string, body: any) {
    try {
      const res = await axios.post(`${META_GRAPH_URL}/${pageId}/messages`, body, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      return res.data?.message_id || res.data?.messages?.[0]?.id
    } catch (error) {
      const message = metaErrorMessage(error)
      this.logger.error(message)
      throw new BadRequestException(message)
    }
  }

  async sendText({ recipientId, body, pageId, accessToken }: SendMetaTextOptions): Promise<MetaMessageResult> {
    const mid = await this.post(pageId, accessToken, {
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { text: body },
    })
    return { providerMessageId: mid, status: 'sent' }
  }

  async sendMedia({ recipientId, type, mediaUrl, caption, pageId, accessToken }: SendMetaMediaOptions): Promise<MetaMessageResult> {
    const mid = await this.post(pageId, accessToken, {
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { attachment: { type, payload: { url: mediaUrl, is_reusable: true } } },
    })
    // Attachments cannot carry captions, so the caption is sent as a follow-up text
    if (caption) {
      await this.post(pageId, accessToken, {
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text: caption },
      }).catch(() => undefined)
    }
    return { providerMessageId: mid, status: 'sent' }
  }

  async downloadMedia(url: string, accessToken: string): Promise<MetaMediaDownloadResult> {
    // Only Meta's own CDNs ever receive the page token
    if (!isMetaMediaUrl(url)) throw new BadRequestException('Media URL is not hosted by Meta')
    try {
      const fileRes = await axios.get(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        responseType: 'arraybuffer',
        timeout: 60_000,
        maxContentLength: 110 * 1024 * 1024,
        maxRedirects: 3,
      })
      const mimeType = (fileRes.headers['content-type'] as string) || 'application/octet-stream'
      return { buffer: Buffer.from(fileRes.data), mimeType }
    } catch (error) {
      const message = metaErrorMessage(error)
      this.logger.error(`Failed to download media: ${message}`)
      throw new BadRequestException(message)
    }
  }
}
