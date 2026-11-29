import { BadRequestException, ForbiddenException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import OpenAI from 'openai'
import { PrismaService } from '../../prisma/prisma.service'
import { clampInt } from '../../common/utils/pick.util'
import { isBillingEnabled, PLANS } from '../billing/plans'
import { hasSubscriptionAccess } from '../../common/utils/subscription.util'

const MAX_INPUT = 6000

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name)
  private openai: OpenAI | null = null
  private model: string

  constructor(private config: ConfigService, private prisma: PrismaService) {
    const key = config.get('OPENAI_API_KEY')
    this.model = config.get('OPENAI_MODEL', 'gpt-4o-mini')
    if (key) this.openai = new OpenAI({ apiKey: key, timeout: 30_000, maxRetries: 1 })
    else this.logger.warn('No OPENAI_API_KEY set. AI features are disabled.')
  }

  private dailyLimit() { return clampInt(this.config.get('AI_DAILY_REQUEST_LIMIT') ?? 500, 0, 100_000, 500) }

  async status(orgId: string) {
    const day = new Date().toISOString().slice(0, 10)
    const [s, usage] = await Promise.all([
      this.prisma.orgSettings.findUnique({ where: { orgId } }),
      this.prisma.aiUsage.findUnique({ where: { orgId_day: { orgId, day } } }),
    ])
    return {
      configured: !!this.openai,
      enabled: !!this.openai && !!s?.aiEnabled,
      usage: { day, requests: usage?.requests || 0, inputTokens: usage?.inputTokens || 0, outputTokens: usage?.outputTokens || 0, dailyLimit: this.dailyLimit() },
    }
  }

  private async assertEnabled(orgId: string) {
    if (!this.openai) throw new ServiceUnavailableException('AI features are not configured on this server')
    const settings = await this.prisma.orgSettings.findUnique({ where: { orgId } })
    if (!settings?.aiEnabled) throw new ForbiddenException('AI features are turned off for this workspace. Enable them in Settings.')
    if (isBillingEnabled()) {
      const sub = await this.prisma.subscription.findUnique({ where: { orgId } })
      if (!hasSubscriptionAccess(sub) || !PLANS[sub?.plan || 'STARTER'].aiEnabled) throw new ForbiddenException('Your active plan does not include AI features')
    }
    return this.openai
  }

  private clip(text: unknown) {
    const s = String(text ?? '').trim()
    if (!s) throw new BadRequestException('Text is required')
    return s.slice(0, MAX_INPUT)
  }

  private async complete(orgId: string, client: OpenAI, messages: OpenAI.ChatCompletionMessageParam[], json = false) {
    const day = new Date().toISOString().slice(0, 10)
    await this.prisma.aiUsage.upsert({ where: { orgId_day: { orgId, day } }, create: { orgId, day }, update: {} })
    const reserved = await this.prisma.aiUsage.updateMany({ where: { orgId, day, requests: { lt: this.dailyLimit() } }, data: { requests: { increment: 1 } } })
    if (!reserved.count) throw new ForbiddenException('Daily AI request limit reached. Usage resets at midnight UTC.')
    try {
      const res = await client.chat.completions.create({
        model: this.model,
        messages,
        temperature: 0.4,
        max_tokens: 500,
        ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      })
      await this.prisma.aiUsage.update({ where: { orgId_day: { orgId, day } }, data: { inputTokens: { increment: res.usage?.prompt_tokens || 0 }, outputTokens: { increment: res.usage?.completion_tokens || 0 } } })
      return res.choices[0]?.message?.content?.trim() || ''
    } catch (err: any) {
      this.logger.warn(`OpenAI request failed: ${err?.message}`)
      throw new ServiceUnavailableException('The AI service is temporarily unavailable')
    }
  }

  async suggestReply(orgId: string, body: { conversationId?: string; context?: string; lastMessage?: string }): Promise<string[]> {
    const client = await this.assertEnabled(orgId)
    let context = String(body?.context || '')
    let lastMessage = String(body?.lastMessage || '')
    if (body?.conversationId) {
      const msgs = await this.prisma.message.findMany({
        where: { conversationId: body.conversationId, orgId, body: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 12,
      })
      if (!msgs.length) return []
      const ordered = msgs.reverse()
      context = ordered.map(m => `${m.direction === 'INBOUND' ? 'Customer' : 'Agent'}: ${m.body}`).join('\n')
      lastMessage = [...ordered].reverse().find(m => m.direction === 'INBOUND')?.body || ''
    }
    if (!lastMessage) return []
    const content = await this.complete(
      orgId,
      client,
      [
        {
          role: 'system',
          content:
            'You are a helpful, professional customer support agent. Suggest 3 short replies (max 2 sentences each) to the customer\'s last message, in the customer\'s language. Never invent order details, prices or policies. Respond as JSON: {"suggestions": ["...", "...", "..."]}',
        },
        { role: 'user', content: `Conversation:\n${context.slice(-MAX_INPUT)}\n\nCustomer's last message: ${lastMessage.slice(0, 1000)}` },
      ],
      true,
    )
    try {
      const parsed = JSON.parse(content)
      const list = Array.isArray(parsed) ? parsed : parsed.suggestions || parsed.replies || []
      return list.filter((s: any) => typeof s === 'string' && s.trim()).slice(0, 3)
    } catch {
      return []
    }
  }

  async summarize(orgId: string, text: string) {
    const client = await this.assertEnabled(orgId)
    return { summary: await this.complete(orgId, client, [{ role: 'user', content: `Summarize this customer conversation in 2-3 sentences:\n\n${this.clip(text)}` }]) }
  }

  async translate(orgId: string, text: string, targetLanguage: string) {
    const client = await this.assertEnabled(orgId)
    const lang = String(targetLanguage || 'English').slice(0, 40)
    return {
      translation: await this.complete(orgId, client, [
        { role: 'system', content: `Translate the user's text to ${lang}. Reply with the translation only.` },
        { role: 'user', content: this.clip(text) },
      ]),
    }
  }

  async detectSentiment(orgId: string, text: string): Promise<{ sentiment: string; score: number }> {
    const client = await this.assertEnabled(orgId)
    const content = await this.complete(
      orgId,
      client,
      [
        { role: 'system', content: 'Analyze sentiment. Return JSON: {"sentiment": "positive|neutral|negative", "score": 0-1}' },
        { role: 'user', content: this.clip(text) },
      ],
      true,
    )
    try {
      const parsed = JSON.parse(content)
      const score = Number(parsed.score)
      return { sentiment: ['positive', 'neutral', 'negative'].includes(parsed.sentiment) ? parsed.sentiment : 'neutral', score: Number.isFinite(score) ? Math.min(1, Math.max(0, score)) : 0.5 }
    } catch {
      return { sentiment: 'neutral', score: 0.5 }
    }
  }

  async rewrite(orgId: string, text: string, tone: string) {
    const client = await this.assertEnabled(orgId)
    const t = String(tone || 'friendly and professional').slice(0, 40)
    return {
      text: await this.complete(orgId, client, [
        { role: 'system', content: `Rewrite the user's message in a ${t} tone. Keep the meaning and language. Reply with the rewritten message only.` },
        { role: 'user', content: this.clip(text) },
      ]),
    }
  }
}
