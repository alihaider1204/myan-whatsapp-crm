import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { PlanName, Prisma, SubscriptionStatus } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { ConfigService } from '@nestjs/config'
import Stripe from 'stripe'
import { PLANS, planFromPriceId } from './plans'
import { invalidateSubscriptionCache } from '../../common/guards/subscription.guard'

const STRIPE_STATUS_MAP: Record<string, SubscriptionStatus> = {
  trialing: 'TRIALING',
  active: 'ACTIVE',
  past_due: 'PAST_DUE',
  unpaid: 'INCOMPLETE',
  canceled: 'CANCELLED',
  incomplete: 'INCOMPLETE',
  incomplete_expired: 'CANCELLED',
  paused: 'CANCELLED',
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name)
  private stripe: Stripe | null = null

  constructor(private prisma: PrismaService, private config: ConfigService) {
    const key = config.get('STRIPE_SECRET_KEY')
    if (key) this.stripe = new Stripe(key, { apiVersion: '2024-06-20' })
    else this.logger.warn('No Stripe key configured. Billing runs in trial-only mode.')
  }

  get enabled() {
    return !!this.stripe
  }

  getPlans() {
    return Object.values(PLANS).map(p => ({
      ...p,
      available: !this.stripe || !!this.config.get(`STRIPE_PRICE_${p.id}`),
    }))
  }

  async getSubscription(orgId: string) {
    const [sub, settings, members, numbers] = await Promise.all([
      this.prisma.subscription.findUnique({ where: { orgId }, include: { invoices: { orderBy: { createdAt: 'desc' }, take: 24 } } }),
      this.prisma.orgSettings.findUnique({ where: { orgId } }),
      this.prisma.membership.count({ where: { orgId, status: { in: ['ACTIVE', 'INVITED'] } } }),
      this.prisma.wabaAccount.count({ where: { orgId, status: { not: 'DISCONNECTED' } } }),
    ])
    const plan = PLANS[sub?.plan || 'STARTER']
    const trialDaysLeft =
      sub?.status === 'TRIALING' && sub.trialEndsAt ? Math.max(0, Math.ceil((sub.trialEndsAt.getTime() - Date.now()) / 86400_000)) : null
    return {
      subscription: sub,
      plan,
      billingEnabled: this.enabled,
      trialDaysLeft,
      usage: {
        members: { used: members, limit: settings?.maxAgents ?? plan.maxAgents },
        phoneNumbers: { used: numbers, limit: settings?.maxPhoneNumbers ?? plan.maxPhoneNumbers },
      },
    }
  }

  private safeRedirect(url: string | undefined, fallbackPath: string) {
    const frontend = String(this.config.get('FRONTEND_URL', 'http://localhost:3000')).replace(/\/$/, '')
    if (url) {
      try {
        const candidate = new URL(url)
        if (candidate.origin === new URL(frontend).origin && !candidate.username && !candidate.password) return candidate.href
      } catch {}
    }
    return `${frontend}${fallbackPath}`
  }

  async createCheckoutSession(orgId: string, planRaw: string, successUrl?: string, cancelUrl?: string) {
    if (!this.stripe) throw new BadRequestException('Online payments are not enabled yet. Please contact support to upgrade.')
    const plan = String(planRaw || '').toUpperCase() as PlanName
    if (!PLANS[plan]) throw new BadRequestException('Unknown plan')
    const priceId = this.config.get(`STRIPE_PRICE_${plan}`)
    if (!priceId) throw new BadRequestException(`The ${PLANS[plan].name} plan is not available for online checkout`)

    const customerId = await this.ensureCustomer(orgId)
    const sub = await this.prisma.subscription.findUnique({ where: { orgId } })

    // Existing paying customers change plans through the billing portal
    if (sub?.stripeSubscriptionId && ['ACTIVE', 'PAST_DUE', 'TRIALING'].includes(sub.status) && sub.stripePriceId) {
      return this.createPortalSession(orgId)
    }

    const session = await this.stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: this.safeRedirect(successUrl, '/billing?success=1'),
      cancel_url: this.safeRedirect(cancelUrl, '/billing?cancelled=1'),
      client_reference_id: orgId,
      subscription_data: { metadata: { orgId } },
      allow_promotion_codes: true,
    })
    return { url: session.url }
  }

  async createPortalSession(orgId: string) {
    if (!this.stripe) throw new BadRequestException('Online billing is not enabled')
    const customerId = await this.ensureCustomer(orgId)
    const session = await this.stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: this.safeRedirect(undefined, '/billing'),
    })
    return { url: session.url }
  }

  private async ensureCustomer(orgId: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { orgId } })
    if (sub?.stripeCustomerId) return sub.stripeCustomerId
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: { memberships: { where: { role: 'OWNER' }, include: { user: true }, take: 1 } },
    })
    const customer = await this.stripe!.customers.create({
      name: org?.name,
      email: org?.memberships[0]?.user.email,
      metadata: { orgId },
    })
    await this.prisma.subscription.upsert({
      where: { orgId },
      create: { orgId, stripeCustomerId: customer.id, plan: 'STARTER', status: 'TRIALING' },
      update: { stripeCustomerId: customer.id },
    })
    return customer.id
  }

  async handleWebhook(rawBody: Buffer | undefined, signature: string) {
    if (!this.stripe) return { received: false }
    const webhookSecret = this.config.get('STRIPE_WEBHOOK_SECRET')
    if (!rawBody || !signature || !webhookSecret) throw new BadRequestException('Missing webhook signature')

    let event: Stripe.Event
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature, webhookSecret)
    } catch (err: any) {
      throw new BadRequestException(`Webhook signature verification failed: ${err.message}`)
    }

    // Serialise by customer, deduplicate atomically, and retrieve current Stripe
    // state so late webhook retries cannot restore an outdated subscription.
    const object = event.data.object as any
    const customerId = typeof object.customer === 'string' ? object.customer : object.customer?.id
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`billing:${customerId || event.id}`}))`
      if (await tx.billingEvent.findUnique({ where: { id: event.id } })) return
      switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        const current = await this.stripe!.subscriptions.retrieve(object.id)
        await this.syncSubscription(current, current.status === 'canceled', tx)
        break
      case 'invoice.paid':
      case 'invoice.payment_failed':
        await this.recordInvoice(await this.stripe!.invoices.retrieve(object.id), tx)
        break
      default:
        break
      }
      await tx.billingEvent.create({ data: { id: event.id, type: event.type } })
    }, { timeout: 30_000 })
    return { received: true }
  }

  private async syncSubscription(sub: Stripe.Subscription, deleted: boolean, db: Prisma.TransactionClient = this.prisma) {
    const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
    const dbSub = await db.subscription.findFirst({
      where: { OR: [{ stripeCustomerId: customerId }, ...(sub.metadata?.orgId ? [{ orgId: sub.metadata.orgId }] : [])] },
    })
    if (!dbSub) {
      this.logger.warn(`Stripe subscription ${sub.id} has no matching workspace`)
      return
    }
    // A deletion for an older subscription must not cancel a replacement.
    if (deleted && dbSub.stripeSubscriptionId && dbSub.stripeSubscriptionId !== sub.id) return
    if (dbSub.stripeSubscriptionId && dbSub.stripeSubscriptionId !== sub.id && ['ACTIVE', 'PAST_DUE'].includes(dbSub.status)) {
      this.logger.warn('Ignored an event for a different subscription on an already subscribed workspace')
      return
    }
    const priceId = sub.items?.data?.[0]?.price?.id || null
    const plan = planFromPriceId(priceId) || dbSub.plan
    const status: SubscriptionStatus = deleted ? 'CANCELLED' : STRIPE_STATUS_MAP[sub.status] || 'INCOMPLETE'

    const graceDays = Math.min(30, Math.max(0, Number(this.config.get('BILLING_GRACE_DAYS', '3')) || 0))
    const graceEndsAt = status === 'PAST_DUE'
      ? (dbSub.status === 'PAST_DUE' ? dbSub.graceEndsAt : new Date(Date.now() + graceDays * 86400_000))
      : null
    await db.subscription.update({
      where: { id: dbSub.id },
      data: {
        stripeCustomerId: customerId,
        stripeSubscriptionId: sub.id,
        stripePriceId: priceId,
        plan,
        status,
        graceEndsAt,
        currentPeriodStart: sub.current_period_start ? new Date(sub.current_period_start * 1000) : null,
        currentPeriodEnd: sub.current_period_end ? new Date(sub.current_period_end * 1000) : null,
        cancelledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : deleted ? new Date() : null,
        trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000) : dbSub.trialEndsAt,
      },
    })

    // Apply plan limits
    const limits = PLANS[plan]
    await db.orgSettings.upsert({
      where: { orgId: dbSub.orgId },
      create: { orgId: dbSub.orgId, maxAgents: limits.maxAgents, maxPhoneNumbers: limits.maxPhoneNumbers },
      update: {
        maxAgents: limits.maxAgents,
        maxPhoneNumbers: limits.maxPhoneNumbers,
        ...(limits.aiEnabled ? {} : { aiEnabled: false }),
      },
    })
    invalidateSubscriptionCache(dbSub.orgId)
  }

  private async recordInvoice(inv: Stripe.Invoice, db: Prisma.TransactionClient = this.prisma) {
    const customerId = typeof inv.customer === 'string' ? inv.customer : inv.customer?.id
    if (!customerId) return
    const dbSub = await db.subscription.findFirst({ where: { stripeCustomerId: customerId } })
    if (!dbSub) return
    const paid = inv.status === 'paid'
    await db.invoice.upsert({
      where: { stripeInvoiceId: inv.id },
      create: {
        subscriptionId: dbSub.id,
        stripeInvoiceId: inv.id,
        amount: paid ? inv.amount_paid : inv.amount_due,
        currency: inv.currency,
        status: inv.status || 'open',
        pdfUrl: inv.invoice_pdf || inv.hosted_invoice_url || null,
        dueAt: inv.due_date ? new Date(inv.due_date * 1000) : null,
        paidAt: paid ? new Date() : null,
      },
      update: {
        amount: paid ? inv.amount_paid : inv.amount_due,
        status: inv.status || 'open',
        pdfUrl: inv.invoice_pdf || inv.hosted_invoice_url || null,
        paidAt: paid ? new Date() : null,
      },
    })
  }
}
