import { BadRequestException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { BusinessHoursConfig, isWithinBusinessHours } from '../../common/utils/business-hours.util'
import { ConditionContext } from './conditions.util'

/** Resolve entity references only within the event's workspace; never accept client snapshots. */
export async function loadAutomationContext(prisma: PrismaService, event: Record<string, any>, businessHours = false): Promise<ConditionContext> {
  const orgId = event.orgId
  const requireEntity = <T>(row: T | null, label: string): T => {
    if (!row) throw new BadRequestException(`${label} was not found in this workspace`)
    return row
  }
  const conversation = event.conversationId ? requireEntity(await prisma.conversation.findFirst({ where: { id: event.conversationId, orgId }, select: { id: true, contactId: true, channel: true, status: true, assigneeId: true } }), 'Conversation') : null
  const deal = event.dealId ? requireEntity(await prisma.deal.findFirst({ where: { id: event.dealId, orgId }, select: { leadId: true, stage: true, value: true } }), 'Deal') : null
  if (event.leadId && deal?.leadId && event.leadId !== deal.leadId) throw new BadRequestException('Deal and lead references do not match')
  const leadId = event.leadId || deal?.leadId
  const lead = leadId ? requireEntity(await prisma.lead.findFirst({ where: { id: leadId, orgId }, select: { contactId: true, status: true, value: true } }), 'Lead') : null
  const ids = [event.contactId, conversation?.contactId, lead?.contactId].filter(Boolean)
  if (new Set(ids).size > 1) throw new BadRequestException('Contact references do not match')
  const contact = ids[0] ? requireEntity(await prisma.contact.findFirst({ where: { id: ids[0], orgId }, select: { name: true, email: true, phone: true, city: true, country: true, subscribed: true, tags: true } }), 'Contact') : null
  const context: ConditionContext = {
    'event.type': event.type, 'event.message': event.message, 'event.orderType': event.orderType, 'event.orderId': event.orderId,
    'event.reference': event.reference, 'event.amount': event.amount, 'event.currency': event.currency,
    'event.status': event.status, 'event.priority': event.priority, 'event.daysOverdue': event.daysOverdue,
    'event.entityTitle': event.entityTitle,
    'conversation.channel': conversation?.channel, 'conversation.status': conversation?.status, 'conversation.assigneeId': conversation?.assigneeId,
    'lead.status': lead?.status, 'lead.value': lead?.value, 'deal.stage': deal?.stage, 'deal.value': deal?.value,
  }
  if (contact) for (const [key, value] of Object.entries(contact)) context[`contact.${key}`] = value
  if (businessHours) {
    const org = requireEntity(await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true, businessHours: true } }), 'Workspace')
    const config = org.businessHours as BusinessHoursConfig | null
    context['business.isOpen'] = isWithinBusinessHours(config ? { ...config, timezone: config.timezone || org.timezone } : null)
  }
  return context
}

/** Explicit event fields only: a simulator cannot choose another org or inject saved entity data. */
export function parsePreviewEvent(orgId: string, raw: any) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Provide a sample event')
  const out: Record<string, any> = { orgId }
  for (const key of ['type', 'message', 'orderType', 'orderId', 'tag', 'leadStatus', 'dealStage', 'campaignId', 'conversationId', 'contactId', 'leadId', 'dealId', 'reference', 'currency', 'status', 'priority', 'entityTitle']) {
    if (raw[key] === undefined || raw[key] === '') continue
    const max = key === 'message' ? 4096 : 200
    if (typeof raw[key] !== 'string' || raw[key].length > max) throw new BadRequestException(`Invalid sample event ${key}`)
    out[key] = raw[key]
  }
  for (const numKey of ['amount', 'daysOverdue']) {
    if (raw[numKey] !== undefined && raw[numKey] !== '') {
      const n = Number(raw[numKey])
      if (Number.isFinite(n)) out[numKey] = n
    }
  }
  if (!out.type) throw new BadRequestException('Choose a sample event type')
  const allowedTypes = [
    'MESSAGE_INBOUND', 'NEW_CONVERSATION', 'LEAD_STATUS_CHANGED', 'DEAL_STAGE_CHANGED', 'TAG_ADDED', 'OUTSIDE_BUSINESS_HOURS', 'ORDER_EVENT', 'CAMPAIGN_REPLIED',
    'QUOTATION_CREATED', 'QUOTATION_STATUS_CHANGED', 'QUOTATION_STALE', 'INVOICE_OVERDUE', 'INVOICE_PAID', 'PDC_MATURING_SOON', 'DELIVERY_POD_SIGNED', 'LOW_STOCK_ALERT', 'SERVICE_TICKET_CREATED', 'DEAL_STALE', 'DOCUMENT_EXPIRING',
  ]
  if (!allowedTypes.includes(out.type)) throw new BadRequestException('Unknown sample event type')
  return out
}
