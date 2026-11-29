import { Injectable, BadRequestException, Logger, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'
import { normalizePhone } from '../../common/utils/phone.util'
import { optionalString, stringArray } from '../../common/utils/pick.util'
import type { MessagesService } from '../messages/messages.service'

export const ORDER_TYPES = ['order.confirmed', 'order.shipped', 'order.delivered', 'payment.reminder', 'payment.confirmed', 'cart.abandoned'] as const

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name)
  private messagesService?: MessagesService

  constructor(
    private prisma: PrismaService,
    private moduleRef: ModuleRef,
    @Optional() private automation?: AutomationEngineService,
    @Optional() private outbound?: OutboundWebhookService,
  ) {}

  private async messages(): Promise<MessagesService> {
    if (!this.messagesService) {
      const { MessagesService } = await import('../messages/messages.service')
      this.messagesService = this.moduleRef.get(MessagesService, { strict: false })
    }
    return this.messagesService
  }

  /**
   * Order / cart events from e-commerce systems. Triggers ORDER_EVENT automations and optionally
   * sends an approved template (`templateName` + `variables`) to the customer.
   */
  async handleOrderEvent(orgId: string, body: any) {
    const type = body?.type || body?.event
    if (!ORDER_TYPES.includes(type)) throw new BadRequestException(`type must be one of: ${ORDER_TYPES.join(', ')}`)
    if (type === 'payment.confirmed' && (!body?.orderId || typeof body.orderId !== 'string' || body.orderId.length > 100 || !body.orderId.trim() ||
      typeof body.eventId !== 'string' || !body.eventId.trim() || body.eventId.length > 160)) throw new BadRequestException('Payment confirmation requires orderId (1–100 characters) and a stable eventId (1–160 characters)')
    const orderId = optionalString(body?.orderId, 100) ?? undefined
    const eventId = optionalString(body?.eventId, 160) ?? undefined
    const phone = normalizePhone(body?.phone || body?.customerPhone)
    if (!phone) throw new BadRequestException('A valid customer phone number (with country code) is required')

    let contact = await this.prisma.contact.findUnique({ where: { orgId_phone: { orgId, phone } } })
    if (!contact) {
      contact = await this.prisma.$transaction(async tx => {
        const created = await tx.contact.create({
          data: {
            orgId,
            phone,
            name: optionalString(body?.customerName || body?.name, 120) ?? null,
            email: optionalString(body?.email, 254) ?? null,
            tags: stringArray(body?.tags) || [],
          },
        })
        const identity = await tx.contactIdentity.findUnique({
          where: { orgId_channel_externalId: { orgId, channel: 'WHATSAPP', externalId: phone } },
        })
        if (!identity) {
          await tx.contactIdentity.create({ data: { orgId, contactId: created.id, channel: 'WHATSAPP', externalId: phone, displayName: created.name } })
        }
        return created
      })
    }

    this.outbound?.emit(orgId, 'order.event', { type, phone, orderId: body?.orderId }).catch(() => undefined)
    if (this.automation) {
      await this.automation.evaluate({
        type: 'ORDER_EVENT',
        orgId,
        contactId: contact.id,
        phone,
        orderType: type,
        orderId, eventId,
      })
    }

    let messageId: string | undefined
    if (body?.templateName && contact.subscribed) {
      const template = await this.prisma.template.findFirst({
        where: { orgId, name: String(body.templateName), status: 'APPROVED', ...(body.language ? { language: String(body.language) } : {}) },
      })
      if (!template) throw new BadRequestException(`Approved template "${body.templateName}" not found`)
      const messages = await this.messages()
      const { conv } = await messages.findOrCreateConversation(orgId, { channel: 'whatsapp', externalId: phone, inbound: false })
      const msg = await messages.sendTemplate(orgId, conv.id, template.id, body.variables || [], null)
      messageId = msg.id
    }

    return { ok: true, contactId: contact.id, type, messageId }
  }
}
