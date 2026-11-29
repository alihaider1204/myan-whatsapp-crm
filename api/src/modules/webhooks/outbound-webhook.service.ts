import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { createHmac } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { safeFetch } from '../../common/utils/safe-url.util'
import { encrypt, decrypt } from '../../common/utils/crypto.util'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import { paginate, buildPaginatedResult } from '../../common/utils/pagination.util'

const SLACK_EVENTS: Record<string, (d: any) => string> = {
  'conversation.created': d => `💬 New conversation from *${d.contactName || 'a customer'}*: ${d.body || ''}`,
  'conversation.assigned': d => `👤 Conversation assigned (${d.conversationId})`,
  'lead.created': d => `🎯 New lead: *${d.title || d.leadId}*`,
  'campaign.completed': d => `📣 Campaign *${d.name}* finished — ${d.sent ?? 0} sent, ${d.failed ?? 0} failed`,
  'order.event': d => `🛒 ${d.type} for ${d.phone}`,
}

/**
 * Delivers organisation events to the configured webhook URL and active integrations
 * (generic webhook, Zapier, Slack). Requests are signed, time-limited and SSRF-checked.
 */
@Injectable()
export class OutboundWebhookService {
  private readonly logger = new Logger(OutboundWebhookService.name)

  constructor(private prisma: PrismaService) {}

  async emit(orgId: string, event: string, payload: Record<string, any>) {
    const [settings, integrations] = await Promise.all([
      this.prisma.orgSettings.findUnique({ where: { orgId } }),
      this.prisma.integration.findMany({ where: { orgId, isActive: true, type: { in: ['webhook', 'zapier', 'slack'] } } }),
    ])
    if (!settings?.webhookUrl && !integrations.length) return

    const body = JSON.stringify({ event, orgId, timestamp: new Date().toISOString(), data: payload })
    const deliveries: Promise<void>[] = []

    if (settings?.webhookUrl) {
      deliveries.push(this.post(orgId, settings.webhookUrl, body, event, settings.webhookSecret))
    }
    for (const integ of integrations) {
      const config = (integ.config as any) || {}
      if (integ.type === 'webhook' && config.url) {
        deliveries.push(this.post(orgId, config.url, body, event, config.secret))
      } else if (integ.type === 'zapier' && config.hookUrl) {
        deliveries.push(this.post(orgId, config.hookUrl, body, event))
      } else if (integ.type === 'slack' && config.webhookUrl && SLACK_EVENTS[event]) {
        const text = SLACK_EVENTS[event](payload)
        deliveries.push(this.post(orgId, config.webhookUrl, JSON.stringify({ text }), event))
      }
    }
    await Promise.all(deliveries)
  }

  private async post(orgId: string, url: string, body: string, event: string, secret?: string | null) {
    await this.prisma.webhookDelivery.create({ data: { orgId, url, body, event, secretEnc: secret ? encrypt(secret) : null } })
  }

  @Cron(CronExpression.EVERY_10_SECONDS)
  async processPending() {
    await withAdvisoryLock(this.prisma, 'outbound-webhook-deliveries', async () => {
      const rows = await this.prisma.webhookDelivery.findMany({ where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: 'asc' }, take: 25 })
      for (const row of rows) await this.deliver(row)
    }).catch(err => this.logger.error(`Webhook delivery worker: ${err?.message}`))
  }

  private async deliver(row: { id: string; url: string; event: string; body: string; secretEnc: string | null; attempts: number }) {
    const { url, body, event } = row
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'ChatFlow-Webhooks/1.0',
      'X-ChatFlow-Event': event,
      'X-ChatFlow-Delivery': row.id,
    }
    let responseCode: number | undefined
    let error: string | undefined
    try {
      const secret = row.secretEnc ? decrypt(row.secretEnc) : null
      if (secret) {
        const timestamp = Math.floor(Date.now() / 1000).toString()
        headers['X-ChatFlow-Timestamp'] = timestamp
        headers['X-ChatFlow-Signature'] = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
      }
      const res = await safeFetch(url, { method: 'POST', headers, body }, 10_000)
      responseCode = res.status
      await res.body?.cancel()
      if (res.ok) {
        await this.prisma.webhookDelivery.update({ where: { id: row.id }, data: { status: 'DELIVERED', deliveredAt: new Date(), attempts: row.attempts + 1, responseCode, error: null } })
        return
      }
      error = `HTTP ${res.status}`
    } catch (err: any) {
      error = String(err?.message || err).slice(0, 300)
    }
    const attempts = row.attempts + 1
    const permanent = responseCode && responseCode >= 400 && responseCode < 500 && ![408, 429].includes(responseCode)
    await this.prisma.webhookDelivery.update({ where: { id: row.id }, data: {
      attempts, responseCode: responseCode ?? null, error, status: permanent || attempts >= 6 ? 'FAILED' : 'PENDING',
      nextAttemptAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** (attempts - 1)) * 1000),
    } })
  }

  async list(orgId: string, query: any) {
    const where = { orgId }
    const [rows, total] = await Promise.all([
      this.prisma.webhookDelivery.findMany({ where, ...paginate(query), orderBy: { createdAt: 'desc' }, select: { id: true, event: true, url: true, status: true, attempts: true, responseCode: true, error: true, createdAt: true, deliveredAt: true, nextAttemptAt: true } }),
      this.prisma.webhookDelivery.count({ where }),
    ])
    return buildPaginatedResult(rows.map(({ url, ...row }) => ({ ...row, destination: this.host(url) })), total, query)
  }

  async retry(orgId: string, id: string) {
    const row = await this.prisma.webhookDelivery.findFirst({ where: { id, orgId } })
    if (!row) throw new NotFoundException('Delivery not found')
    if (row.status !== 'FAILED') throw new BadRequestException('Only failed deliveries can be retried')
    await this.prisma.webhookDelivery.updateMany({ where: { id, orgId, status: 'FAILED' }, data: { status: 'PENDING', attempts: 0, error: null, nextAttemptAt: new Date() } })
    return { message: 'Delivery queued for retry' }
  }

  private host(url: string) {
    try {
      return new URL(url).host
    } catch {
      return 'invalid-url'
    }
  }
}
