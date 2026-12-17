import { Controller, Get, Post, Param, Query, Body, Req, Res } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { Request, Response } from 'express'
import { Public } from '../../common/decorators/public.decorator'
import { PublicQuotationsService } from './public-quotations.service'

@ApiTags('Public Quotation Portal')
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('public/quotations')
export class PublicQuotationsController {
  constructor(private svc: PublicQuotationsService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.svc.getPublicView(token)
  }

  @Get(':token/pdf')
  async pdf(@Param('token') token: string, @Query('mode') mode: string | undefined, @Res() res: Response) {
    const pdfMode = mode === 'compact' ? 'compact' : 'brochure'
    const { buffer, fileName } = await this.svc.getPublicPdf(token, pdfMode)
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    })
    res.send(buffer)
  }

  @Post(':token/accept')
  accept(@Param('token') token: string, @Body() body: any, @Req() req: Request) {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip
    return this.svc.acceptAndSign(token, body, ip)
  }

  @Post(':token/request-revision')
  requestRevision(@Param('token') token: string, @Body() body: any) {
    return this.svc.requestRevision(token, body)
  }

  @Post(':token/payment-proof')
  submitPaymentProof(@Param('token') token: string, @Body() body: any, @Req() req: Request) {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip
    return this.svc.submitPaymentProof(token, body, ip)
  }
}
