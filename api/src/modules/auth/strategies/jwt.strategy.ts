import { Injectable, UnauthorizedException } from '@nestjs/common'
import { PassportStrategy } from '@nestjs/passport'
import { ExtractJwt, Strategy } from 'passport-jwt'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../../../prisma/prisma.service'

const MEMBERSHIP_CACHE_TTL_MS = 15_000
const MEMBERSHIP_CACHE_MAX = 1000

interface CachedAuthUser {
  expiresAt: number
  user: {
    id: string
    email: string
    firstName: string
    lastName: string
    avatarUrl: string | null
    emailVerified: boolean
    orgId: string
    role: string
    membershipId: string
  }
}

const membershipCache = new Map<string, CachedAuthUser>()

/** Immediately evicts cached JWT membership(s) on role change, removal, or logout. */
export function invalidateMembershipCache(userId?: string, orgId?: string) {
  if (!userId) {
    membershipCache.clear()
    return
  }
  if (orgId) {
    membershipCache.delete(`${userId}:${orgId}`)
    return
  }
  for (const key of membershipCache.keys()) {
    if (key.startsWith(`${userId}:`)) membershipCache.delete(key)
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_SECRET'),
    })
  }

  async validate(payload: any) {
    if (!payload?.sub || !payload?.orgId) throw new UnauthorizedException('Session invalid')
    const cacheKey = `${payload.sub}:${payload.orgId}`
    const now = Date.now()
    const cached = membershipCache.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return cached.user
    }

    const membership = await this.prisma.membership.findFirst({
      where: { userId: payload.sub, orgId: payload.orgId, status: 'ACTIVE' },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, emailVerified: true } },
      },
    })
    if (!membership) {
      membershipCache.delete(cacheKey)
      throw new UnauthorizedException('Session invalid')
    }
    const authUser = {
      id: payload.sub,
      email: membership.user.email,
      firstName: membership.user.firstName,
      lastName: membership.user.lastName,
      avatarUrl: membership.user.avatarUrl,
      emailVerified: membership.user.emailVerified,
      orgId: payload.orgId,
      role: membership.role,
      membershipId: membership.id,
    }
    if (membershipCache.size >= MEMBERSHIP_CACHE_MAX) {
      const oldestKey = membershipCache.keys().next().value
      if (oldestKey) membershipCache.delete(oldestKey)
    }
    membershipCache.set(cacheKey, { expiresAt: now + MEMBERSHIP_CACHE_TTL_MS, user: authUser })
    return authUser
  }
}
