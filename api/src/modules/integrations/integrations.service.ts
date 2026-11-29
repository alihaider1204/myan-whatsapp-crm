import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createHmac, timingSafeEqual } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { EventsService } from '../events/events.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { assertSafeUrl } from '../../common/utils/safe-url.util'
import { randomToken } from '../../common/utils/crypto.util'
import { normalizePhone } from '../../common/utils/phone.util'

export const INTEGRATION_TYPES = ['webhook', 'shopify', 'hubspot', 'slack', 'zapier'] as const
const SECRET_FIELDS = ['secret', 'accessToken', 'webhookSecret', 'ingestToken']

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a || '')
  const y = Buffer.from(b || '')
  return x.length === y.length && timingSafeEqual(x, y)
}

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name)

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    @Optional() private events?: EventsService,
    @Optional() private automation?: AutomationEngineService,
  ) {}

  private ingestUrl(orgId: string, type: string, token: string) {
    const base = String(this.config.get('APP_URL', 'http://localhost:4000')).replace(/\/$/, '')
    return `${base}/api/v1/integrations/${orgId}/${type}/ingest?token=${token}`
  }

  /** Secrets are never returned in full; admins get the ingest URL to paste into the other system. */
  private present(integ: any, revealIngest: boolean) {
    const config = { ...((integ.config as any) || {}) }
    const ingestToken = config.ingestToken
    for (const f of SECRET_FIELDS) if (config[f]) config[f] = '••••••••'
    return {
      ...integ,
      config,
      ingestUrl: revealIngest && ingestToken ? this.ingestUrl(integ.orgId, integ.type, ingestToken) : undefined,
    }
  }

  async list(orgId: string, isAdmin: boolean) {
    const rows = await this.prisma.integration.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } })
    return rows.map(r => this.present(r, isAdmin))
  }

  async upsert(orgId: string, type: string, name: string, config: any) {
    if (!INTEGRATION_TYPES.includes(type as any)) throw new BadRequestException('Unknown integration type')
    const existing = await this.prisma.integration.findUnique({ where: { orgId_type: { orgId, type } } })
    const previous = (existing?.config as any) || {}
    const normalized: Record<string, any> = await this.normalizeConfig(type, config || {}, previous)
    normalized.ingestToken = previous.ingestToken || randomToken(24)
    const row = await this.prisma.integration.upsert({
      where: { orgId_type: { orgId, type } },
      create: { orgId, type, name: String(name || type).slice(0, 100), config: normalized, isActive: true },
      update: { config: normalized, name: String(name || type).slice(0, 100), isActive: true },
    })
    return this.present(row, true)
  }

  async rotateToken(orgId: string, type: string) {
    const integ = await this.prisma.integration.findUnique({ where: { orgId_type: { orgId, type } } })
    if (!integ) throw new NotFoundException('Integration not found')
    const row = await this.prisma.integration.update({
      where: { id: integ.id },
      data: { config: { ...((integ.config as any) || {}), ingestToken: randomToken(24) } },
    })
    return this.present(row, true)
  }

  async toggle(orgId: string, type: string, active: boolean) {
    const res = await this.prisma.integration.updateMany({ where: { orgId, type }, data: { isActive: !!active } })
    if (!res.count) throw new NotFoundException('Integration not found')
    return { message: active ? 'Integration enabled' : 'Integration paused' }
  }

  async delete(orgId: string, type: string) {
    await this.prisma.integration.deleteMany({ where: { orgId, type } })
    return { message: 'Integration removed' }
  }

  private keep(value: any, previous: any) {
    // Masked values sent back from the UI mean "unchanged"
    return value === '••••••••' || value === undefined ? previous ?? '' : String(value || '')
  }

  private async normalizeConfig(type: string, config: any, previous: any) {
    switch (type) {
      case 'webhook': {
        const url = String(config.url || '').trim()
        if (!url) throw new BadRequestException('Webhook URL is required')
        await assertSafeUrl(url)
        return { url, secret: this.keep(config.secret, previous.secret) }
      }
      case 'shopify':
        return {
          shopDomain: String(config.shopDomain || config.shop || '').trim().slice(0, 200),
          webhookSecret: this.keep(config.webhookSecret, previous.webhookSecret),
          map: config.map && typeof config.map === 'object' ? config.map : previous.map || {
            'orders/create': 'order.confirmed',
            'orders/paid': 'payment.confirmed',
            'orders/fulfilled': 'order.shipped',
            'checkouts/create': 'cart.abandoned',
          },
          templates: config.templates && typeof config.templates === 'object' ? config.templates : previous.templates || {},
        }
      case 'hubspot':
        return {
          portalId: String(config.portalId || '').slice(0, 50),
          accessToken: this.keep(config.accessToken, previous.accessToken),
          syncContacts: config.syncContacts !== false,
        }
      case 'slack': {
        const webhookUrl = String(config.webhookUrl || config.url || '').trim()
        if (!/^https:\/\/hooks\.slack\.com\//.test(webhookUrl)) throw new BadRequestException('Enter a Slack incoming webhook URL (https://hooks.slack.com/…)')
        return { webhookUrl }
      }
      case 'zapier': {
        const hookUrl = String(config.hookUrl || config.url || '').trim()
        if (!/^https:\/\/hooks\.zapier\.com\//.test(hookUrl)) throw new BadRequestException('Enter a Zapier catch hook URL (https://hooks.zapier.com/…)')
        return { hookUrl }
      }
      default:
        return {}
    }
  }

  /** Public endpoint for platform webhooks. Requires the per-integration token (and Shopify HMAC when set). */
  async handleInbound(orgId: string, type: string, payload: any, headers: Record<string, string>, rawBody: Buffer | undefined, token?: string) {
    if (!INTEGRATION_TYPES.includes(type as any)) throw new NotFoundException()
    const integ = await this.prisma.integration.findFirst({ where: { orgId, type } }).catch(() => null)
    const config = (integ?.config as any) || {}
    if (!integ || !config.ingestToken || !safeEqual(String(token || ''), config.ingestToken)) {
      throw new ForbiddenException('Invalid integration token')
    }
    if (!integ.isActive) return { ok: false, reason: 'inactive' }

    if (type === 'shopify') {
      if (config.webhookSecret) {
        const expected = createHmac('sha256', config.webhookSecret).update(rawBody || Buffer.from('')).digest('base64')
        if (!safeEqual(expected, String(headers['x-shopify-hmac-sha256'] || ''))) throw new ForbiddenException('Invalid Shopify signature')
      }
      const topic = headers['x-shopify-topic'] || payload?.topic || ''
      // Paid receipts always record payment confirmation; keep legacy template mappings below.
      const mappedType = (config.map || {})[topic]
      const orderType = topic === 'orders/paid' ? 'payment.confirmed' : mappedType
      const phone = this.extractShopifyPhone(payload)
      if (!orderType || !phone || !this.events) return { ok: true, skipped: true }
      const template = (config.templates || {})[orderType] || (config.templates || {})[mappedType]
      return this.events.handleOrderEvent(orgId, {
        type: orderType,
        phone,
        customerName: [payload?.customer?.first_name, payload?.customer?.last_name].filter(Boolean).join(' ') || undefined,
        orderId: String(payload?.name || payload?.id || ''),
        eventId: String(headers['x-shopify-webhook-id'] || `shopify:${topic}:${payload?.id || payload?.name || ''}`),
        email: payload?.email || payload?.customer?.email,
        templateName: template?.name,
        variables: template?.variables,
      })
    }

    if (type === 'hubspot') {
      const items = Array.isArray(payload) ? payload : [payload]
      for (const item of items.slice(0, 100)) {
        const dealStage = item?.propertyName === 'dealstage' ? item?.propertyValue : item?.dealstage
        if (dealStage && this.automation) {
          await this.automation.evaluate({ type: 'DEAL_STAGE_CHANGED', orgId, dealStage: String(dealStage).toLowerCase() })
        }
        const phone = normalizePhone(item?.phone || item?.properties?.phone)
        if (phone && config.syncContacts !== false) {
          await this.prisma.contact.upsert({
            where: { orgId_phone: { orgId, phone } },
            create: {
              orgId,
              phone,
              name: String(item?.properties?.firstname || item?.firstname || '').slice(0, 120) || null,
              email: item?.properties?.email || item?.email || null,
              tags: ['hubspot'],
              identities: { create: { orgId, channel: 'WHATSAPP', externalId: phone } },
            },
            update: {},
          }).catch(err => this.logger.warn(`HubSpot contact sync failed: ${err?.message}`))
        }
      }
      return { ok: true }
    }

    if ((type === 'zapier' || type === 'webhook') && this.events && String(payload?.type || '').match(/^(order|payment|cart)\./)) {
      return this.events.handleOrderEvent(orgId, payload)
    }
    return { ok: true, received: true }
  }

  private extractShopifyPhone(payload: any): string | null {
    return normalizePhone(
      payload?.phone || payload?.customer?.phone || payload?.billing_address?.phone || payload?.shipping_address?.phone,
    )
  }
}
