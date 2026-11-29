import { Injectable, UnauthorizedException } from '@nestjs/common'
import { PassportStrategy } from '@nestjs/passport'
import { ExtractJwt, Strategy } from 'passport-jwt'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../../../prisma/prisma.service'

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
    const membership = await this.prisma.membership.findFirst({
      where: { userId: payload.sub, orgId: payload.orgId, status: 'ACTIVE' },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, emailVerified: true } },
      },
    })
    if (!membership) throw new UnauthorizedException('Session invalid')
    return {
      id: payload.sub,
      email: membership.user.email,
      firstName: membership.user.firstName,
      lastName: membership.user.lastName,
      avatarUrl: membership.user.avatarUrl,
      emailVerified: membership.user.emailVerified,
      orgId: payload.orgId,
      // Role is always read from the database so role changes apply immediately
      role: membership.role,
      membershipId: membership.id,
    }
  }
}
