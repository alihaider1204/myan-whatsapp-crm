export interface SendTextOptions {
  to: string
  body: string
  phoneNumberId: string
  accessToken: string
  previewUrl?: boolean
}

export interface SendTemplateOptions {
  to: string
  templateName: string
  language: string
  components: any[]
  phoneNumberId: string
  accessToken: string
}

export interface SendMediaOptions {
  to: string
  type: 'image' | 'video' | 'audio' | 'document'
  mediaUrl?: string
  mediaId?: string
  caption?: string
  filename?: string
  phoneNumberId: string
  accessToken: string
}

export interface MessageResult {
  waMessageId: string
  status: string
}

export interface MediaDownloadResult {
  buffer: Buffer
  mimeType: string
}

export interface PhoneNumberInfo {
  displayPhoneNumber: string
  verifiedName?: string
  qualityRating?: string
  messagingLimit?: string
}

export interface IWhatsAppProvider {
  readonly isMock: boolean
  sendText(options: SendTextOptions): Promise<MessageResult>
  sendTemplate(options: SendTemplateOptions): Promise<MessageResult>
  sendMedia(options: SendMediaOptions): Promise<MessageResult>
  markRead(messageId: string, phoneNumberId: string, accessToken: string): Promise<void>
  uploadMedia(buffer: Buffer, mimeType: string, filename: string, phoneNumberId: string, accessToken: string): Promise<string>
  downloadMedia(mediaId: string, accessToken: string): Promise<MediaDownloadResult>
  getPhoneNumber(phoneNumberId: string, accessToken: string): Promise<PhoneNumberInfo>
  subscribeApp(wabaId: string, accessToken: string): Promise<void>
  createTemplate(wabaId: string, accessToken: string, template: { name: string; category: string; language: string; components: any[] }): Promise<{ id: string; status?: string }>
  getTemplate(templateId: string, accessToken: string): Promise<{ status: string; rejectedReason?: string }>
  deleteTemplate(wabaId: string, accessToken: string, name: string): Promise<void>
}
