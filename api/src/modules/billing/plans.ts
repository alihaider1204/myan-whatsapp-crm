import { PlanName } from '@prisma/client'

export type PlanDefinition = {
  id: PlanName
  name: string
  price: number
  maxAgents: number
  maxPhoneNumbers: number
  aiEnabled: boolean
  features: string[]
}

/** Single source of truth for plan limits. Keep in sync with Stripe prices (STRIPE_PRICE_<PLAN>). */
export const PLANS: Record<PlanName, PlanDefinition> = {
  STARTER: {
    id: 'STARTER',
    name: 'Starter',
    price: 49,
    maxAgents: 3,
    maxPhoneNumbers: 2,
    aiEnabled: false,
    features: ['3 team members', '2 WhatsApp numbers', 'Shared inbox', 'Chatbot builder', 'Campaigns', 'Email support'],
  },
  GROWTH: {
    id: 'GROWTH',
    name: 'Growth',
    price: 149,
    maxAgents: 10,
    maxPhoneNumbers: 5,
    aiEnabled: true,
    features: ['10 team members', '5 WhatsApp numbers', 'Instagram & Messenger', 'Automations & sequences', 'CRM pipeline', 'AI reply suggestions', 'Priority support'],
  },
  ENTERPRISE: {
    id: 'ENTERPRISE',
    name: 'Enterprise',
    price: 499,
    maxAgents: 1000,
    maxPhoneNumbers: 100,
    aiEnabled: true,
    features: ['Unlimited team members', 'Unlimited numbers', 'API access & webhooks', 'Custom integrations', 'Dedicated success manager'],
  },
}

export function planFromPriceId(priceId?: string | null): PlanName | null {
  if (!priceId) return null
  for (const plan of Object.keys(PLANS) as PlanName[]) {
    if (process.env[`STRIPE_PRICE_${plan}`] === priceId) return plan
  }
  return null
}

export function isBillingEnabled() {
  return !!process.env.STRIPE_SECRET_KEY
}
