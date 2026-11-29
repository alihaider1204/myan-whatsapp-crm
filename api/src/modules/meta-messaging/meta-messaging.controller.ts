import { Controller, Get, Delete, Param, Query, Res, HttpCode } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ConfigService } from '@nestjs/config'
import { Response } from 'express'
import { MetaMessagingService } from './meta-messaging.service'
import { OrgId } from '../../common/decorators/org-id.decorator'
import { Public } from '../../common/decorators/public.decorator'
import { Roles } from '../../common/decorators/roles.decorator'
import { CurrentUser } from '../../common/decorators/current-user.decorator'

@ApiTags('Meta Messaging')
@Controller('meta')
export class MetaMessagingController {
  constructor(private meta: MetaMessagingService, private config: ConfigService) {}

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('oauth/start')
  startOAuth(@OrgId() orgId: string, @CurrentUser() user: any) {
    return this.meta.getOAuthStartUrl(orgId, user.id)
  }

  @Public()
  @Get('oauth/callback')
  async oauthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Query('error_description') errorDescription: string,
    @Res() res: Response,
  ) {
    const frontend = String(this.config.get('FRONTEND_URL', 'http://localhost:3000')).replace(/\/$/, '')
    if (error) {
      return res.redirect(`${frontend}/integrations?meta_error=${encodeURIComponent(errorDescription || error)}`)
    }
    try {
      const result = await this.meta.handleOAuthCallback(code, state)
      const params = new URLSearchParams({ meta_connected: '1', pages: String(result.pages.length) })
      if (result.skipped.length) params.set('skipped', result.skipped.join(', '))
      return res.redirect(`${frontend}/integrations?${params.toString()}`)
    } catch (err: any) {
      return res.redirect(`${frontend}/integrations?meta_error=${encodeURIComponent(err?.message || 'Authorization failed')}`)
    }
  }

  @ApiBearerAuth()
  @Get('pages')
  listPages(@OrgId() orgId: string) {
    return this.meta.listPages(orgId)
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Delete('pages/:id')
  @HttpCode(200)
  disconnect(@OrgId() orgId: string, @Param('id') id: string) {
    return this.meta.disconnectPage(orgId, id)
  }
}
