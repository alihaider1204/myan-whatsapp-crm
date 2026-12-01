import { Injectable, Inject, NotFoundException, ConflictException, ForbiddenException, BadRequestException, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../../prisma/prisma.service'
import { IWhatsAppProvider } from './providers/whatsapp.interface'
import { QrWhatsAppProvider } from './providers/qr.provider'
import { QrSessionService } from './qr-session.service'
import { encrypt, decrypt } from '../../common/utils/crypto.util'
import { normalizePhone } from '../../common/utils/phone.util'

const PUBLIC_FIELDS = {
  id: true, phoneNumber: true, displayName: true, status: true, phoneNumberId: true,
  wabaId: true, qualityRating: true, messagingLimit: true, createdAt: true, updatedAt: true,
} as const

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name)

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    @Inject('WHATSAPP_PROVIDER') private provider: IWhatsAppProvider,
    private qrProvider: QrWhatsAppProvider,
    private qrSessions: QrSessionService,
  ) {}

  get isMock() {
    return this.provider.isMock
  }

  get isQrDefault() {
    return this.config.get('WHATSAPP_PROVIDER', 'mock') === 'qr'
  }

  getProvider() {
    return this.provider
  }

  async getAccounts(orgId: string) {
    return this.prisma.wabaAccount.findMany({ where: { orgId }, select: PUBLIC_FIELDS, orderBy: { createdAt: 'asc' } })
  }

  getSetupInfo() {
    const appUrl = (this.config.get<string>('APP_URL') || 'http://localhost:4000').replace(/\/$/, '')
    return {
      provider: this.config.get('WHATSAPP_PROVIDER', 'mock'),
      webhookUrl: `${appUrl}/api/v1/webhooks/whatsapp`,
      verifyToken: this.config.get('META_VERIFY_TOKEN', ''),
      subscribeFields: ['messages', 'message_template_status_update'],
    }
  }

  async connectAccount(
    orgId: string,
    data: { phoneNumber?: string; phoneNumberId: string; wabaId: string; businessId?: string; accessToken: string; displayName?: string },
  ) {
    const phoneNumberId = String(data.phoneNumberId).trim()
    const wabaId = String(data.wabaId).trim()
    const accessToken = String(data.accessToken).trim()

    const existing = await this.prisma.wabaAccount.findUnique({ where: { phoneNumberId } })
    if (existing && existing.orgId !== orgId) {
      throw new ConflictException('This WhatsApp number is already connected to another workspace')
    }
    if (!existing) {
      const settings = await this.prisma.orgSettings.findUnique({ where: { orgId } })
      const limit = settings?.maxPhoneNumbers ?? 2
      const used = await this.prisma.wabaAccount.count({ where: { orgId, status: { not: 'DISCONNECTED' } } })
      if (used >= limit) throw new ForbiddenException(`Your plan allows ${limit} WhatsApp numbers. Upgrade to connect more.`)
    }

    // Verify the credentials with Meta before saving them
    const info = await this.provider.getPhoneNumber(phoneNumberId, accessToken)
    try {
      await this.provider.subscribeApp(wabaId, accessToken)
    } catch (err: any) {
      throw new BadRequestException(`Credentials are valid but subscribing your app to the WhatsApp Business Account failed: ${err?.message}`)
    }

    const phoneNumber = normalizePhone(this.provider.isMock ? data.phoneNumber : info.displayPhoneNumber || data.phoneNumber) || String(data.phoneNumber || '').trim()
    if (!phoneNumber) throw new BadRequestException('Phone number is required')

    const record = {
      phoneNumber,
      wabaId,
      businessId: data.businessId?.trim() || null,
      accessTokenEnc: encrypt(accessToken),
      displayName: data.displayName?.trim() || info.verifiedName || null,
      qualityRating: info.qualityRating || null,
      messagingLimit: info.messagingLimit || null,
      status: 'CONNECTED' as const,
    }
    return this.prisma.wabaAccount.upsert({
      where: { phoneNumberId },
      create: { orgId, phoneNumberId, ...record },
      update: record,
      select: PUBLIC_FIELDS,
    })
  }

  async disconnectAccount(orgId: string, accountId: string) {
    const account = await this.prisma.wabaAccount.findFirst({ where: { id: accountId, orgId } })
    if (!account) throw new NotFoundException('WhatsApp account not found')
    if (account.businessId === 'qr') {
      await this.qrSessions.disconnect(orgId)
      return { message: 'Account disconnected' }
    }
    await this.prisma.wabaAccount.updateMany({ where: { id: accountId, orgId }, data: { status: 'DISCONNECTED' } })
    return { message: 'Account disconnected' }
  }

  private resolveProvider(account: { businessId?: string | null }): IWhatsAppProvider {
    return account.businessId === 'qr' ? this.qrProvider : this.provider
  }

  private resolveAccessToken(accessTokenEnc: string): string {
    try {
      return decrypt(accessTokenEnc)
    } catch (err) {
      if (this.provider.isMock) return 'mock-dev-token'
      throw err
    }
  }

  async refreshAccount(orgId: string, accountId: string) {
    const account = await this.prisma.wabaAccount.findFirst({ where: { id: accountId, orgId } })
    if (!account) throw new NotFoundException('WhatsApp account not found')
    const provider = this.resolveProvider(account)
    const info = await provider.getPhoneNumber(account.phoneNumberId, this.resolveAccessToken(account.accessTokenEnc))
    return this.prisma.wabaAccount.update({
      where: { id: account.id },
      data: { qualityRating: info.qualityRating || null, messagingLimit: info.messagingLimit || null, status: 'CONNECTED' },
      select: PUBLIC_FIELDS,
    })
  }

  /** Returns the provider and decrypted credentials of a connected number (a specific one when given). */
  async getProviderAndCredentials(orgId: string, phoneNumberId?: string | null) {
    let account = phoneNumberId
      ? await this.prisma.wabaAccount.findFirst({ where: { phoneNumberId, orgId, status: 'CONNECTED' } })
      : null
    if (!account) {
      account = await this.prisma.wabaAccount.findFirst({
        where: { orgId, status: 'CONNECTED' },
        orderBy: { createdAt: 'asc' },
      })
    }
    if (!account) throw new NotFoundException('No WhatsApp number is connected. Connect one under Integrations.')
    return { provider: this.resolveProvider(account), account: { ...account, accessToken: this.resolveAccessToken(account.accessTokenEnc) } }
  }

  async getAccountById(orgId: string, accountId?: string | null) {
    if (!accountId) return null
    return this.prisma.wabaAccount.findFirst({ where: { id: accountId, orgId } })
  }
}
