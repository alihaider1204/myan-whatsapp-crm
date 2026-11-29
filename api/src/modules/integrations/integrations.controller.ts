import { Controller, Get, Post, Patch, Delete, Body, Param, Headers, Query, Req, HttpCode } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiExcludeEndpoint } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { IntegrationsService } from './integrations.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Public } from '../../common/decorators/public.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { ROLE_HIERARCHY } from '../../common/guards/roles.guard'
import { OutboundWebhookService } from '../webhooks/outbound-webhook.service'

@ApiTags('Integrations')
@Controller('integrations')
export class IntegrationsController {
  constructor(private integrations: IntegrationsService, private outbound: OutboundWebhookService) {}

  @Get('deliveries')
  @Roles('ADMIN')
  deliveries(@OrgId() orgId: string, @Query() q: any) { return this.outbound.list(orgId, q) }

  @Post('deliveries/:id/retry')
  @Roles('ADMIN')
  retryDelivery(@OrgId() orgId: string, @Param('id') id: string) { return this.outbound.retry(orgId, id) }

  @ApiBearerAuth()
  @Get()
  list(@OrgId() orgId: string, @CurrentUser() user: any) {
    return this.integrations.list(orgId, ROLE_HIERARCHY[user.role] >= ROLE_HIERARCHY.ADMIN)
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post()
  upsert(@OrgId() orgId: string, @Body() b: any) {
    return this.integrations.upsert(orgId, String(b?.type || ''), b?.name, b?.config)
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post(':type/rotate-token')
  rotate(@OrgId() orgId: string, @Param('type') type: string) {
    return this.integrations.rotateToken(orgId, type)
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch(':type/toggle')
  toggle(@OrgId() orgId: string, @Param('type') type: string, @Body() b: { active: boolean }) {
    return this.integrations.toggle(orgId, type, !!b?.active)
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Delete(':type')
  delete(@OrgId() orgId: string, @Param('type') type: string) {
    return this.integrations.delete(orgId, type)
  }

  /** Platform webhooks: POST /integrations/:orgId/:type/ingest?token=… */
  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post(':orgId/:type/ingest')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  ingest(
    @Param('orgId') orgId: string,
    @Param('type') type: string,
    @Query('token') token: string,
    @Body() body: any,
    @Headers() headers: Record<string, string>,
    @Req() req: any,
  ) {
    return this.integrations.handleInbound(orgId, type, body, headers, req.rawBody, token || headers['x-chatflow-token'])
  }
}
