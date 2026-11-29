import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Role } from '@prisma/client'
import { ROLES_KEY } from '../decorators/roles.decorator'

export const ROLE_HIERARCHY: Record<Role, number> = {
  [Role.OWNER]: 4,
  [Role.ADMIN]: 3,
  [Role.MANAGER]: 2,
  [Role.AGENT]: 1,
}

/** Registered globally after JwtAuthGuard. @Roles('MANAGER') means MANAGER or higher. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (!requiredRoles?.length) return true

    const { user } = context.switchToHttp().getRequest()
    const userLevel = ROLE_HIERARCHY[user?.role as Role] ?? 0
    const minRequired = Math.min(...requiredRoles.map(r => ROLE_HIERARCHY[r]))

    if (userLevel < minRequired) throw new ForbiddenException('You do not have permission to do this')
    return true
  }
}
