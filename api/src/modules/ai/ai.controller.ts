import { Controller, Get, Post, Body } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { AiService } from './ai.service'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('AI')
@ApiBearerAuth()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('ai')
export class AiController {
  constructor(private ai: AiService) {}
  @Get('status') status(@OrgId() o: string) { return this.ai.status(o) }
  @Post('suggest-reply') suggestReply(@OrgId() o: string, @Body() b: { conversationId?: string; context?: string; lastMessage?: string }) { return this.ai.suggestReply(o, b) }
  @Post('summarize') summarize(@OrgId() o: string, @Body() b: { text: string }) { return this.ai.summarize(o, b?.text) }
  @Post('translate') translate(@OrgId() o: string, @Body() b: { text: string; language: string }) { return this.ai.translate(o, b?.text, b?.language) }
  @Post('sentiment') sentiment(@OrgId() o: string, @Body() b: { text: string }) { return this.ai.detectSentiment(o, b?.text) }
  @Post('rewrite') rewrite(@OrgId() o: string, @Body() b: { text: string; tone: string }) { return this.ai.rewrite(o, b?.text, b?.tone) }
}
