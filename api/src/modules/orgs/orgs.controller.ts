import { Controller, Get, Patch, Post, Delete, Body, Param, Query } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { OrgsService } from './orgs.service'
import { Roles } from '../../common/decorators/roles.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('Organizations')
@ApiBearerAuth()
@Controller('orgs')
export class OrgsController {
  constructor(private orgs: OrgsService) {}

  @Get('me')
  getOrg(@OrgId() orgId: string, @CurrentUser() user: any) {
    return this.orgs.getOrg(orgId, user.role, user.id)
  }

  @Patch('me')
  @Roles('ADMIN')
  updateOrg(@OrgId() orgId: string, @Body() body: any, @CurrentUser() user: any) {
    return this.orgs.updateOrg(orgId, body, user.role, user.id)
  }

  @Get('me/members')
  getMembers(@OrgId() orgId: string) {
    return this.orgs.getMembers(orgId)
  }

  @Post('me/members')
  @Roles('ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  inviteMember(@OrgId() orgId: string, @Body() body: { email: string; role: string }, @CurrentUser() user: any) {
    return this.orgs.inviteMember(orgId, user, body?.email, body?.role)
  }

  @Post('me/members/:id/resend-invite')
  @Roles('ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  resendInvite(@OrgId() orgId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.orgs.resendInvite(orgId, user, id)
  }

  @Patch('me/members/:id/role')
  @Roles('ADMIN')
  updateRole(@OrgId() orgId: string, @Param('id') id: string, @Body() body: { role: string }, @CurrentUser() user: any) {
    return this.orgs.updateMemberRole(orgId, id, body?.role, user)
  }

  @Patch('me/members/:id/discount-limit')
  @Roles('ADMIN')
  updateDiscountLimit(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any) {
    return this.orgs.updateMemberDiscountLimit(orgId, id, body)
  }

  @Patch('me/members/:id/permissions')
  @Roles('ADMIN')
  updateMemberPermissions(@OrgId() orgId: string, @Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.orgs.updateMemberPermissions(orgId, id, body, user)
  }

  @Get('me/permissions-matrix')
  permissionsMatrix() {
    return this.orgs.getPermissionsMatrix()
  }

  @Post('me/members/:id/transfer-ownership')
  @Roles('OWNER')
  transferOwnership(@OrgId() orgId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.orgs.transferOwnership(orgId, id, user)
  }

  @Delete('me/members/:id')
  @Roles('ADMIN')
  removeMember(@OrgId() orgId: string, @Param('id') id: string, @CurrentUser() user: any) {
    return this.orgs.removeMember(orgId, id, user)
  }

  @Patch('me/presence')
  updatePresence(@CurrentUser() user: any, @OrgId() orgId: string, @Body() body: { presence: string }) {
    return this.orgs.updatePresence(user.id, orgId, body?.presence)
  }

  @Get('me/audit-logs')
  @Roles('ADMIN')
  auditLogs(@OrgId() orgId: string, @Query() query: any) {
    return this.orgs.auditLogs(orgId, query)
  }
}
