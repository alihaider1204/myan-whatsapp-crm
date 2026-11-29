import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuthGuard } from '@nestjs/passport'
import { createHash } from 'crypto'
import { IS_PUBLIC_KEY } from '../decorators/public.decorator'
import { ALLOW_API_KEY } from '../decorators/allow-api-key.decorator'
import { PrismaService } from '../../prisma/prisma.service'

/**
 * Registered globally. Every route requires a valid JWT unless marked @Public().
 * Routes marked @AllowApiKey() also accept an `x-api-key` header.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector, private prisma: PrismaService) {
    super()
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true

    const request = context.switchToHttp().getRequest()
    // Already authenticated by an earlier pass of this guard
    if (request.user) return true

    const apiKey = request.headers['x-api-key'] as string | undefined
    if (apiKey && !request.headers.authorization) {
      if (!this.reflector.getAllAndOverride<boolean>(ALLOW_API_KEY, targets)) {
        throw new UnauthorizedException('This endpoint does not accept API keys')
      }
      return this.validateApiKey(request, apiKey)
    }

    return (await super.canActivate(context)) as boolean
  }

  handleRequest(err: any, user: any) {
    if (err || !user) throw err || new UnauthorizedException('Invalid or expired token')
    return user
  }

  private async validateApiKey(request: any, apiKey: string) {
    const keyHash = createHash('sha256').update(apiKey).digest('hex')
    const record = await this.prisma.apiKey.findUnique({ where: { keyHash } })
    if (!record || !record.isActive) throw new UnauthorizedException('Invalid API key')
    if (record.expiresAt && record.expiresAt < new Date()) throw new UnauthorizedException('API key expired')

    this.prisma.apiKey
      .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined)

    request.user = { id: null, orgId: record.orgId, apiKeyId: record.id, role: 'AGENT', isApiKey: true }
    return true
  }
}
