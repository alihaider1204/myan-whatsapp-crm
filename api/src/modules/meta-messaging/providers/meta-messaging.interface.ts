export type MetaMessagingChannel = 'instagram' | 'messenger'

export interface SendMetaTextOptions {
  recipientId: string
  body: string
  pageId: string
  accessToken: string
  channel: MetaMessagingChannel
}

export interface SendMetaMediaOptions {
  recipientId: string
  type: 'image' | 'video' | 'audio' | 'file'
  mediaUrl: string
  caption?: string
  pageId: string
  accessToken: string
  channel: MetaMessagingChannel
}

export interface MetaMessageResult {
  providerMessageId: string
  status: string
}

export interface MetaMediaDownloadResult {
  buffer: Buffer
  mimeType: string
}

export interface IMetaMessagingProvider {
  readonly isMock: boolean
  sendText(options: SendMetaTextOptions): Promise<MetaMessageResult>
  sendMedia(options: SendMetaMediaOptions): Promise<MetaMessageResult>
  downloadMedia(url: string, accessToken: string): Promise<MetaMediaDownloadResult>
}
