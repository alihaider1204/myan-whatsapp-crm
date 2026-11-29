import { Injectable, Inject, NotFoundException, BadRequestException, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import axios from 'axios'
import { createHmac, timingSafeEqual } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { encrypt, decrypt } from '../../common/utils/crypto.util'
import { META_GRAPH_URL, META_OAUTH_URL, metaErrorMessage } from '../../common/utils/meta.util'
import { IMetaMessagingProvider, MetaMessagingChannel } from './providers/meta-messaging.interface'

const DEFAULT_SCOPES = [
  'pages_show_list',
  'pages_messaging',
  'pages_manage_metadata',
  'instagram_basic',
  'instagram_manage_messages',
  'business_management',
].join(',')

const PAGE_SUBSCRIBED_FIELDS = 'messages,messaging_postbacks,message_deliveries,message_reads,message_echoes'

@Injectable()
export class MetaMessagingService {
  private readonly logger = new Logger(MetaMessagingService.name)

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    @Inject('META_MESSAGING_PROVIDER') private provider: IMetaMessagingProvider,
  ) {}

  getProvider() {
    return this.provider
  }

  getOAuthStartUrl(orgId: string, userId: string): { url: string } {
    const appId = this.config.get<string>('META_APP_ID')
    if (!appId) throw new BadRequestException('Instagram & Messenger are not configured on this server (META_APP_ID missing)')

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: this.getRedirectUri(),
      state: this.signState({ orgId, userId, ts: Date.now() }),
      scope: this.config.get('META_OAUTH_SCOPES', DEFAULT_SCOPES),
      response_type: 'code',
    })
    return { url: `${META_OAUTH_URL}?${params.toString()}` }
  }

  async handleOAuthCallback(code: string, state: string) {
    const { orgId } = this.verifyState(state)
    if (!code) throw new BadRequestException('Authorization code missing')
    const appId = this.config.get<string>('META_APP_ID')
    const appSecret = this.config.get<string>('META_APP_SECRET')
    if (!appId || !appSecret) throw new BadRequestException('Meta App credentials not configured')

    try {
      const tokenRes = await axios.get(`${META_GRAPH_URL}/oauth/access_token`, {
        params: { client_id: appId, client_secret: appSecret, redirect_uri: this.getRedirectUri(), code },
      })
      const userToken = tokenRes.data.access_token as string

      let longLived = userToken
      try {
        const llRes = await axios.get(`${META_GRAPH_URL}/oauth/access_token`, {
          params: { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: userToken },
        })
        longLived = llRes.data.access_token || userToken
      } catch (err) {
        this.logger.warn(`Long-lived token exchange failed: ${metaErrorMessage(err)}`)
      }

      const pagesRes = await axios.get(`${META_GRAPH_URL}/me/accounts`, {
        params: { access_token: longLived, fields: 'id,name,access_token,instagram_business_account{id,username}', limit: 100 },
      })
      const pages = pagesRes.data?.data || []
      if (!pages.length) throw new BadRequestException('No Facebook Pages were shared. Select at least one Page when authorizing.')

      const connected: any[] = []
      const skipped: string[] = []
      const scopes = String(this.config.get('META_OAUTH_SCOPES', DEFAULT_SCOPES)).split(',').map(s => s.trim())

      for (const page of pages) {
        if (!page.access_token || !page.id) continue
        const pageId = String(page.id)
        const existing = await this.prisma.metaPageAccount.findUnique({ where: { pageId } })
        if (existing && existing.orgId !== orgId && existing.status === 'CONNECTED') {
          skipped.push(page.name || pageId)
          continue
        }

        // Subscribe the Page to our app's webhooks so messages are delivered
        let subscribed = true
        try {
          await axios.post(`${META_GRAPH_URL}/${pageId}/subscribed_apps`, null, {
            params: { subscribed_fields: PAGE_SUBSCRIBED_FIELDS, access_token: page.access_token },
          })
        } catch (err) {
          subscribed = false
          this.logger.warn(`Subscribing page ${pageId} failed: ${metaErrorMessage(err)}`)
        }

        const ig = page.instagram_business_account
        const data = {
          orgId,
          pageName: page.name || null,
          instagramBusinessAccountId: ig?.id ? String(ig.id) : null,
          instagramUsername: ig?.username || null,
          accessTokenEnc: encrypt(page.access_token),
          status: (subscribed ? 'CONNECTED' : 'ERROR') as 'CONNECTED' | 'ERROR',
          scopes,
        }
        const row = await this.prisma.metaPageAccount.upsert({
          where: { pageId },
          create: { pageId, ...data },
          update: data,
        })
        connected.push({ id: row.id, pageId: row.pageId, pageName: row.pageName, status: row.status })
      }

      return { orgId, pages: connected, skipped }
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err
      throw new BadRequestException(metaErrorMessage(err))
    }
  }

  async listPages(orgId: string) {
    return this.prisma.metaPageAccount.findMany({
      where: { orgId },
      select: {
        id: true, pageId: true, pageName: true, instagramBusinessAccountId: true,
        instagramUsername: true, status: true, createdAt: true, updatedAt: true,
      },
      orderBy: { updatedAt: 'desc' },
    })
  }

  async disconnectPage(orgId: string, pageAccountId: string) {
    const account = await this.prisma.metaPageAccount.findFirst({ where: { id: pageAccountId, orgId } })
    if (!account) throw new NotFoundException('Page account not found')
    if (!this.provider.isMock) {
      await axios
        .delete(`${META_GRAPH_URL}/${account.pageId}/subscribed_apps`, { params: { access_token: decrypt(account.accessTokenEnc) } })
        .catch(err => this.logger.warn(`Unsubscribe page failed: ${metaErrorMessage(err)}`))
    }
    await this.prisma.metaPageAccount.update({ where: { id: account.id }, data: { status: 'DISCONNECTED' } })
    return { message: 'Page disconnected' }
  }

  async getProviderAndCredentials(orgId: string, pageId?: string | null) {
    const account = await this.prisma.metaPageAccount.findFirst({
      where: pageId ? { pageId, orgId, status: 'CONNECTED' } : { orgId, status: 'CONNECTED' },
      orderBy: { updatedAt: 'desc' },
    })
    if (!account) throw new NotFoundException('No connected Facebook Page found. Reconnect Instagram/Messenger under Integrations.')
    return { provider: this.provider, account: { ...account, accessToken: decrypt(account.accessTokenEnc) } }
  }

  normalizeChannel(channel: string): MetaMessagingChannel {
    return (channel || '').toLowerCase() === 'instagram' ? 'instagram' : 'messenger'
  }

  private getRedirectUri() {
    return this.config.get(
      'META_OAUTH_REDIRECT_URI',
      `${this.config.get('APP_URL', 'http://localhost:4000')}/api/v1/meta/oauth/callback`,
    )
  }

  private stateSecret() {
    return `${this.config.get('JWT_SECRET')}:meta-oauth-state`
  }

  private signState(payload: { orgId: string; userId: string; ts: number }) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const sig = createHmac('sha256', this.stateSecret()).update(body).digest('base64url')
    return `${body}.${sig}`
  }

  private verifyState(state: string): { orgId: string; userId: string; ts: number } {
    const [body, sig] = (state || '').split('.')
    if (!body || !sig) throw new BadRequestException('Invalid OAuth state')
    const expected = createHmac('sha256', this.stateSecret()).update(body).digest('base64url')
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new BadRequestException('Invalid OAuth state signature')
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (Date.now() - payload.ts > 15 * 60 * 1000) throw new BadRequestException('Authorization took too long. Please try again.')
    return payload
  }
}
