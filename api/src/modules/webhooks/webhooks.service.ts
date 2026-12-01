import { Injectable, Logger, BadRequestException } from '@nestjs/common'
import { InjectQueue } from '@nestjs/bullmq'
import { OnEvent } from '@nestjs/event-emitter'
import { Queue } from 'bullmq'
import { randomUUID } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { encrypt } from '../../common/utils/crypto.util'
import { normalizePhone } from '../../common/utils/phone.util'

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name)

  constructor(
    private prisma: PrismaService,
    @InjectQueue('webhook-ingest') private ingestQueue: Queue,
  ) {}

  @OnEvent('qr.whatsapp.inbound')
  async handleQrInbound(payload: any) {
    await this.ingestWhatsApp(payload)
  }

  /** Splits a WhatsApp payload per entry and routes each to the organisation owning the number. */
  async ingestWhatsApp(body: any) {
    for (const entry of body?.entry || []) {
      const changes = entry?.changes || []
      const phoneNumberId = changes.find((c: any) => c?.value?.metadata?.phone_number_id)?.value?.metadata?.phone_number_id
      let orgId: string | undefined
      let wabaAccountId: string | undefined

      if (phoneNumberId) {
        const account = await this.prisma.wabaAccount.findUnique({ where: { phoneNumberId: String(phoneNumberId) } })
        orgId = account?.orgId
        wabaAccountId = account?.id
      } else if (entry?.id) {
        // Account-level events (e.g. template status updates) are keyed by WABA id
        const account = await this.prisma.wabaAccount.findFirst({ where: { wabaId: String(entry.id) } })
        orgId = account?.orgId
      }

      if (!orgId) {
        this.logger.warn(`No workspace found for WhatsApp entry ${entry?.id} / number ${phoneNumberId}`)
        continue
      }
      await this.ingest({ object: body.object, entry: [entry] }, orgId, { source: 'meta-whatsapp', wabaAccountId })
    }
  }

  /** Routes Messenger/Instagram entries to the organisation owning the Page/IG account. */
  async ingestMetaMessaging(body: any) {
    const objectType = body?.object
    for (const entry of body?.entry || []) {
      const entryId = String(entry?.id || '')
      const recipientId = String(entry?.messaging?.[0]?.recipient?.id || '')
      const ids = [entryId, recipientId].filter(Boolean)
      if (!ids.length) continue
      const account = await this.prisma.metaPageAccount.findFirst({
        where: {
          status: 'CONNECTED',
          OR: [{ pageId: { in: ids } }, { instagramBusinessAccountId: { in: ids } }],
        },
      })
      if (!account) {
        this.logger.warn(`No connected Page for ${objectType} entry ${entryId}`)
        continue
      }
      await this.ingest({ object: objectType, entry: [entry] }, account.orgId, {
        source: objectType === 'instagram' ? 'meta-instagram' : 'meta-messenger',
        pageAccountId: account.id,
      })
    }
  }

  async ingest(payload: any, orgId: string, opts: { source?: string; pageAccountId?: string; wabaAccountId?: string } = {}) {
    const event = await this.prisma.webhookEvent.create({
      data: { orgId, payload, source: opts.source || 'meta' },
    })
    await this.ingestQueue.add(
      'process',
      { eventId: event.id, payload, orgId, pageAccountId: opts.pageAccountId, wabaAccountId: opts.wabaAccountId },
      { attempts: 5, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    )
    return { id: event.id, queued: true }
  }

  /** Simulate an inbound message (development only). */
  async simulateInbound(
    orgId: string,
    data: { from: string; body: string; type?: string; channel?: 'whatsapp' | 'instagram' | 'messenger'; pageId?: string; name?: string },
  ) {
    const channel = data?.channel || 'whatsapp'
    if (!data?.from || !data?.body) throw new BadRequestException('from and body are required')

    if (channel === 'whatsapp') {
      const from = normalizePhone(data.from)
      if (!from) throw new BadRequestException('Enter a valid phone number including country code')
      let account = await this.prisma.wabaAccount.findFirst({ where: { orgId, status: 'CONNECTED' } })
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: account?.wabaId || 'dev',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: account?.phoneNumberId || 'dev' },
                  contacts: [{ wa_id: from, profile: { name: data.name || '' } }],
                  messages: [
                    {
                      from,
                      id: `sim_${randomUUID()}`,
                      type: 'text',
                      text: { body: data.body },
                      timestamp: String(Math.floor(Date.now() / 1000)),
                    },
                  ],
                },
              },
            ],
          },
        ],
      }
      return this.ingest(payload, orgId, { source: 'dev-whatsapp', wabaAccountId: account?.id })
    }

    let pageAccount = data.pageId
      ? await this.prisma.metaPageAccount.findFirst({ where: { orgId, OR: [{ pageId: data.pageId }, { id: data.pageId }] } })
      : await this.prisma.metaPageAccount.findFirst({ where: { orgId, status: 'CONNECTED' }, orderBy: { updatedAt: 'desc' } })

    if (!pageAccount) {
      pageAccount = await this.prisma.metaPageAccount.create({
        data: {
          orgId,
          pageId: `mock_page_${orgId.slice(0, 8)}`,
          pageName: 'Dev Mock Page',
          instagramBusinessAccountId: `mock_ig_${orgId.slice(0, 8)}`,
          instagramUsername: 'dev_ig',
          accessTokenEnc: encrypt('mock-dev-token'),
          status: 'CONNECTED',
          metadata: { mock: true },
        },
      })
    }

    const entryId = channel === 'instagram' ? pageAccount.instagramBusinessAccountId || pageAccount.pageId : pageAccount.pageId
    const payload = {
      object: channel === 'instagram' ? 'instagram' : 'page',
      entry: [
        {
          id: entryId,
          time: Date.now(),
          messaging: [
            {
              sender: { id: data.from },
              recipient: { id: entryId },
              timestamp: Date.now(),
              message: { mid: `sim_${channel}_${randomUUID()}`, text: data.body },
            },
          ],
        },
      ],
    }
    return this.ingest(payload, orgId, { source: `dev-${channel}`, pageAccountId: pageAccount.id })
  }
}
