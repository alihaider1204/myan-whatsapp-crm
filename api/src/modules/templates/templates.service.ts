import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { WhatsappService } from '../whatsapp/whatsapp.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { oneOf } from '../../common/utils/pick.util'

const CATEGORIES = ['MARKETING', 'UTILITY', 'AUTHENTICATION'] as const
const META_STATUS_MAP: Record<string, string> = {
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PENDING: 'PENDING',
  IN_APPEAL: 'PENDING',
  PAUSED: 'PAUSED',
  DISABLED: 'DISABLED',
  PENDING_DELETION: 'DISABLED',
  DELETED: 'DISABLED',
  LIMIT_EXCEEDED: 'REJECTED',
}

function varCount(text: string) {
  const nums = (String(text || '').match(/\{\{\s*(\d+)\s*\}\}/g) || []).map(m => Number(m.replace(/\D/g, '')))
  if (!nums.length) return 0
  const max = Math.max(...nums)
  for (let i = 1; i <= max; i++) {
    if (!nums.includes(i)) throw new BadRequestException(`Variables must be numbered in order: {{${i}}} is missing`)
  }
  return max
}

@Injectable()
export class TemplatesService {
  private readonly logger = new Logger(TemplatesService.name)

  constructor(private prisma: PrismaService, private whatsapp: WhatsappService) {}

  async list(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const where: Prisma.TemplateWhereInput = { orgId }
    if (query.status) where.status = String(query.status).toUpperCase() as any
    const category = oneOf(query.category, CATEGORIES)
    if (category) where.category = category
    if (query.search) where.name = { contains: String(query.search).toLowerCase() }
    const [data, total] = await Promise.all([
      this.prisma.template.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.template.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async findOne(orgId: string, id: string) {
    const t = await this.prisma.template.findFirst({ where: { id, orgId } })
    if (!t) throw new NotFoundException('Template not found')
    return t
  }

  /**
   * Accepts either structured fields ({ headerText, body, footer, buttons, bodyExamples })
   * or a raw Meta `components` array, and produces Meta-compliant components.
   */
  private buildComponents(body: any): any[] {
    if (Array.isArray(body?.components) && !body?.body) {
      const raw = body.components
      const bodyComp = raw.find((c: any) => String(c?.type).toUpperCase() === 'BODY')
      if (!bodyComp?.text) throw new BadRequestException('Template body is required')
      return this.buildComponents({
        headerText: raw.find((c: any) => String(c?.type).toUpperCase() === 'HEADER')?.text,
        body: bodyComp.text,
        bodyExamples: bodyComp.example?.body_text?.[0],
        footer: raw.find((c: any) => String(c?.type).toUpperCase() === 'FOOTER')?.text,
        buttons: raw.find((c: any) => String(c?.type).toUpperCase() === 'BUTTONS')?.buttons,
      })
    }

    const components: any[] = []
    const headerText = String(body?.headerText || '').trim()
    if (headerText) {
      if (headerText.length > 60) throw new BadRequestException('Header can be at most 60 characters')
      const n = varCount(headerText)
      if (n > 1) throw new BadRequestException('Header supports at most one variable')
      const header: any = { type: 'HEADER', format: 'TEXT', text: headerText }
      if (n) header.example = { header_text: [String(body?.headerExample || 'Sample')] }
      components.push(header)
    }

    const text = String(body?.body || '').trim()
    if (!text) throw new BadRequestException('Template body is required')
    if (text.length > 1024) throw new BadRequestException('Body can be at most 1024 characters')
    const n = varCount(text)
    const bodyComp: any = { type: 'BODY', text }
    if (n) {
      const examples: string[] = Array.isArray(body?.bodyExamples) ? body.bodyExamples.map(String) : []
      bodyComp.example = { body_text: [Array.from({ length: n }, (_, i) => examples[i]?.trim() || `Sample ${i + 1}`)] }
    }
    components.push(bodyComp)

    const footer = String(body?.footer || '').trim()
    if (footer) {
      if (footer.length > 60) throw new BadRequestException('Footer can be at most 60 characters')
      if (/\{\{/.test(footer)) throw new BadRequestException('Footer cannot contain variables')
      components.push({ type: 'FOOTER', text: footer })
    }

    const buttons = Array.isArray(body?.buttons) ? body.buttons.slice(0, 10) : []
    if (buttons.length) {
      components.push({
        type: 'BUTTONS',
        buttons: buttons.map((b: any) => {
          const type = String(b?.type || 'QUICK_REPLY').toUpperCase()
          const label = String(b?.text || '').trim().slice(0, 25)
          if (!label) throw new BadRequestException('Every button needs a label')
          if (type === 'URL') {
            if (!/^https:\/\//.test(String(b.url || ''))) throw new BadRequestException('URL buttons need an https:// link')
            return { type, text: label, url: String(b.url) }
          }
          if (type === 'PHONE_NUMBER') {
            const phone = String(b.phone_number || b.phoneNumber || '').replace(/[^\d+]/g, '')
            if (phone.length < 8) throw new BadRequestException('Phone buttons need a valid phone number')
            return { type, text: label, phone_number: phone }
          }
          return { type: 'QUICK_REPLY', text: label }
        }),
      })
    }
    return components
  }

  private parseMeta(body: any, partial: boolean) {
    const data: Record<string, any> = {}
    if (body?.name !== undefined || !partial) {
      const name = String(body?.name || '').trim().toLowerCase().replace(/\s+/g, '_')
      if (!/^[a-z0-9_]{1,512}$/.test(name)) throw new BadRequestException('Name may only contain lowercase letters, numbers and underscores')
      data.name = name
    }
    if (body?.category !== undefined || !partial) {
      data.category = oneOf(body?.category, CATEGORIES) || 'MARKETING'
    }
    if (body?.language !== undefined || !partial) {
      const language = String(body?.language || 'en').trim()
      if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) throw new BadRequestException('Language must be a code like en, en_US or ar')
      data.language = language
    }
    return data
  }

  async create(orgId: string, body: any) {
    const data = this.parseMeta(body, false)
    const components = this.buildComponents(body)
    const exists = await this.prisma.template.findFirst({ where: { orgId, name: data.name, language: data.language } })
    if (exists) throw new ConflictException('A template with this name and language already exists')
    return this.prisma.template.create({ data: { ...(data as any), orgId, components, status: 'DRAFT' } })
  }

  async update(orgId: string, id: string, body: any) {
    const template = await this.findOne(orgId, id)
    if (!['DRAFT', 'REJECTED'].includes(template.status)) {
      throw new BadRequestException('Only draft or rejected templates can be edited. Create a new template instead.')
    }
    const data: Record<string, any> = this.parseMeta(body, true)
    if (body?.body !== undefined || body?.components !== undefined) data.components = this.buildComponents(body)
    if (template.status === 'REJECTED') {
      data.status = 'DRAFT'
      data.rejectionReason = null
      data.metaTemplateId = null
    }
    return this.prisma.template.update({ where: { id }, data })
  }

  async delete(orgId: string, id: string) {
    const template = await this.findOne(orgId, id)
    const inUse = await this.prisma.campaign.count({ where: { orgId, templateId: id, status: { in: ['SCHEDULED', 'RUNNING', 'PAUSED'] } } })
    if (inUse) throw new BadRequestException('This template is used by an active campaign')

    if (template.metaTemplateId && !this.whatsapp.isMock) {
      try {
        const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId)
        await provider.deleteTemplate(account.wabaId, account.accessToken, template.name)
      } catch (err: any) {
        this.logger.warn(`Deleting template on Meta failed: ${err?.message}`)
      }
    }
    await this.prisma.template.delete({ where: { id } })
    return { message: 'Template deleted' }
  }

  async submit(orgId: string, id: string) {
    const template = await this.findOne(orgId, id)
    if (!['DRAFT', 'REJECTED'].includes(template.status)) {
      throw new BadRequestException(`This template is already ${template.status.toLowerCase()}`)
    }
    const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId)
    const result = await provider.createTemplate(account.wabaId, account.accessToken, {
      name: template.name,
      category: template.category,
      language: template.language,
      components: template.components as any[],
    })
    return this.prisma.template.update({
      where: { id },
      data: {
        status: (META_STATUS_MAP[String(result.status || '').toUpperCase()] || 'PENDING') as any,
        metaTemplateId: result.id,
        rejectionReason: null,
      },
    })
  }

  async syncStatus(orgId: string, id: string) {
    const template = await this.findOne(orgId, id)
    if (!template.metaTemplateId) return template
    const { provider, account } = await this.whatsapp.getProviderAndCredentials(orgId)
    const remote = await provider.getTemplate(template.metaTemplateId, account.accessToken)
    const status = META_STATUS_MAP[String(remote.status || '').toUpperCase()]
    if (!status) return template
    return this.prisma.template.update({
      where: { id },
      data: {
        status: status as any,
        rejectionReason: status === 'REJECTED' ? remote.rejectedReason || 'Rejected by Meta' : null,
      },
    })
  }

  /** Refreshes every template that is waiting for review. */
  async syncAll(orgId: string) {
    const pending = await this.prisma.template.findMany({ where: { orgId, status: 'PENDING', metaTemplateId: { not: null } }, take: 100 })
    let updated = 0
    for (const t of pending) {
      try {
        const res = await this.syncStatus(orgId, t.id)
        if (res.status !== t.status) updated++
      } catch (err: any) {
        this.logger.warn(`Sync template ${t.id} failed: ${err?.message}`)
      }
    }
    return { checked: pending.length, updated }
  }
}
