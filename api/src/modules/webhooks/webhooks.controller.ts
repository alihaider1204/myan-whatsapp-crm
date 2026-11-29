import { Controller, Get, Post, Body, Query, Res, HttpCode, Req, Headers, NotFoundException, Logger, ForbiddenException, ServiceUnavailableException } from '@nestjs/common'
import { ApiTags, ApiBearerAuth, ApiExcludeEndpoint } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { ConfigService } from '@nestjs/config'
import { createHmac, timingSafeEqual } from 'crypto'
import { WebhooksService } from './webhooks.service'
import { Public } from '../../common/decorators/public.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Roles } from '../../common/decorators/roles.decorator'

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name)

  constructor(private webhooks: WebhooksService, private config: ConfigService) {}

  @Public()
  @SkipThrottle()
  @Get('whatsapp')
  @ApiExcludeEndpoint()
  verifyWhatsApp(@Query() q: any, @Res() res: any) {
    return this.respondToVerification(q, res)
  }

  @Public()
  @SkipThrottle()
  @Post('whatsapp')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async receiveWhatsApp(@Req() req: any, @Body() body: any, @Headers('x-hub-signature-256') signature: string) {
    this.assertSignature(req.rawBody, signature)
    this.debugLog('whatsapp', body)
    try {
      await this.webhooks.ingestWhatsApp(body)
    } catch (err: any) {
      this.logger.error(`WhatsApp ingest failed: ${err?.message || err}`)
      throw new ServiceUnavailableException('Webhook ingestion unavailable; retry delivery')
    }
    return 'OK'
  }

  @Public()
  @SkipThrottle()
  @Get('meta')
  @ApiExcludeEndpoint()
  verifyMeta(@Query() q: any, @Res() res: any) {
    return this.respondToVerification(q, res)
  }

  @Public()
  @SkipThrottle()
  @Post('meta')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async receiveMeta(@Req() req: any, @Body() body: any, @Headers('x-hub-signature-256') signature: string) {
    this.assertSignature(req.rawBody, signature)
    this.debugLog('meta', body)
    try {
      await this.webhooks.ingestMetaMessaging(body)
    } catch (err: any) {
      this.logger.error(`Meta ingest failed: ${err?.message || err}`)
      throw new ServiceUnavailableException('Webhook ingestion unavailable; retry delivery')
    }
    return 'OK'
  }

  /** Development helper to simulate a customer message. Disabled in production. */
  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('dev/simulate-inbound')
  simulateInbound(
    @OrgId() orgId: string,
    @Body() body: { from: string; body: string; type?: string; channel?: 'whatsapp' | 'instagram' | 'messenger'; pageId?: string; name?: string },
  ) {
    const allowed = this.config.get('NODE_ENV') !== 'production' || this.config.get('ALLOW_DEV_SIMULATE') === 'true'
    if (!allowed) throw new NotFoundException()
    return this.webhooks.simulateInbound(orgId, body)
  }

  private respondToVerification(q: any, res: any) {
    const expected = this.config.get<string>('META_VERIFY_TOKEN', '')
    if (expected && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === expected) {
      return res.status(200).type('text/plain').send(String(q['hub.challenge'] ?? ''))
    }
    return res.status(403).send('Forbidden')
  }

  /** Verifies Meta's X-Hub-Signature-256 HMAC so only Meta can post events. */
  private assertSignature(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = this.config.get<string>('META_APP_SECRET')
    if (!secret) {
      if (this.config.get('NODE_ENV') === 'production') throw new ForbiddenException('Webhook signature cannot be verified')
      return // development without Meta credentials
    }
    if (!rawBody || !signature?.startsWith('sha256=')) throw new ForbiddenException('Missing signature')
    const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`)
    const given = Buffer.from(signature)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      this.logger.warn('Rejected webhook with invalid signature')
      throw new ForbiddenException('Invalid signature')
    }
  }

  private debugLog(source: string, body: any) {
    if (this.config.get('WEBHOOK_DEBUG') === 'true') {
      this.logger.debug(`[${source}] ${JSON.stringify(body).slice(0, 4000)}`)
    }
  }
}
