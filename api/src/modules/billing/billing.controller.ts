import { Controller, Get, Post, Body, Req, Headers, RawBodyRequest, HttpCode } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiExcludeEndpoint } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { BillingService } from './billing.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Public } from '../../common/decorators/public.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Billing')
@Controller('billing')
export class BillingController {
  constructor(private billing: BillingService) {}

  @ApiBearerAuth()
  @Get('subscription')
  getSubscription(@OrgId() orgId: string) {
    return this.billing.getSubscription(orgId)
  }

  @ApiBearerAuth()
  @Get('plans')
  plans() {
    return this.billing.getPlans()
  }

  @ApiBearerAuth()
  @Roles('OWNER')
  @Post('checkout')
  createCheckout(@OrgId() orgId: string, @Body() body: { plan: string; successUrl?: string; cancelUrl?: string }) {
    return this.billing.createCheckoutSession(orgId, body?.plan, body?.successUrl, body?.cancelUrl)
  }

  @ApiBearerAuth()
  @Roles('OWNER')
  @Post('portal')
  portal(@OrgId() orgId: string) {
    return this.billing.createPortalSession(orgId)
  }

  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  webhook(@Req() req: RawBodyRequest<any>, @Headers('stripe-signature') sig: string) {
    return this.billing.handleWebhook(req.rawBody, sig)
  }
}
