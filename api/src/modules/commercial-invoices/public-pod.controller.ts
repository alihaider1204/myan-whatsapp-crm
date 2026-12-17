import { Controller, Get, Post, Param, Body, Req } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { Request } from 'express'
import { Public } from '../../common/decorators/public.decorator'
import { OrderToCashService } from './order-to-cash.service'

@ApiTags('Public Delivery POD')
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('public/pod')
export class PublicPodController {
  constructor(private svc: OrderToCashService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.svc.getPublicPodView(token)
  }

  @Post(':token/sign')
  sign(@Param('token') token: string, @Body() body: any, @Req() req: Request) {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip
    return this.svc.signPublicPod(token, body, ip)
  }
}
