import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { isBillingEnabled } from '../../modules/billing/plans'
import { hasSubscriptionAccess } from '../utils/subscription.util'
import { isReadOnlyWorkflowRequest } from '../utils/workflow-preview.util'

const EXEMPT_PREFIXES = ['/api/v1/auth', '/api/v1/billing', '/api/v1/users/me', '/api/v1/webhooks', '/api/v1/health', '/api/v1/notifications', '/api/v1/orgs/me/presence']
const SUB_CACHE_TTL_MS = 30_000
const SUB_CACHE_MAX = 500
const subCache = new Map<string, { ok: boolean; expiresAt: number }>()

export function invalidateSubscriptionCache(orgId?: string) {
  if (!orgId) subCache.clear()
  else subCache.delete(orgId)
}

/**
 * When Stripe billing is enabled, blocks write actions for organisations whose trial has ended
 * or whose subscription is no longer active. Reading data and managing billing stay available.
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {

  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || !isBillingEnabled()) return true
    const req = context.switchToHttp().getRequest()
    if (req.method === 'GET' || req.method === 'OPTIONS') return true
    const orgId = req.user?.orgId
    if (!orgId) return true
    const path: string = req.originalUrl || req.url || ''
    if (isReadOnlyWorkflowRequest(req.method, path)) return true
    if (EXEMPT_PREFIXES.some(p => path.startsWith(p))) return true

    const now = Date.now()
    const cached = subCache.get(orgId)
    let ok: boolean
    if (cached && cached.expiresAt > now) {
      ok = cached.ok
    } else {
      const sub = await this.prisma.subscription.findUnique({ where: { orgId } })
      ok = this.isActive(sub)
      if (subCache.size >= SUB_CACHE_MAX) {
        const oldest = subCache.keys().next().value
        if (oldest) subCache.delete(oldest)
      }
      subCache.set(orgId, { ok, expiresAt: now + SUB_CACHE_TTL_MS })
    }
    if (!ok) {
      throw new HttpException(
        'Your trial has ended or your subscription is inactive. Please choose a plan in Billing to continue.',
        HttpStatus.PAYMENT_REQUIRED,
      )
    }
    return true
  }

  private isActive(sub: { status: string; trialEndsAt: Date | null; graceEndsAt?: Date | null } | null) {
    return hasSubscriptionAccess(sub)
  }
}
