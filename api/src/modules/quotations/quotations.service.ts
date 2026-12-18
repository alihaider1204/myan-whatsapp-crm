import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { Prisma } from '@prisma/client'
import { AutomationEngineService } from '../automation/automation-engine.service'
import { PrismaService } from '../../prisma/prisma.service'
import { MediaService } from '../media/media.service'
import { MessagesService } from '../messages/messages.service'
import { NotificationsService } from '../notifications/notifications.service'
import { EmailService } from '../email/email.service'
import { MailboxService } from '../mailbox/mailbox.service'
import { QuotationPdfService, QuotationPdfItem, QuotationPdfAttachmentPage } from './quotation-pdf.service'
import { resolveExchangeRateToAed } from '../commercial-invoices/uae-einvoice.util'
import { buildSampleProductsWorkbook, normalizeImportedProducts, parseSpreadsheetBuffer } from './product-import.util'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { optionalDate, optionalNumber, optionalString, requiredString } from '../../common/utils/pick.util'
import { escapeHtml } from '../../common/utils/html.util'

export function canViewCostAndMargin(role?: string | null): boolean {
  return role === 'OWNER' || role === 'ADMIN'
}

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/

@Injectable()
export class QuotationsService {
  private readonly logger = new Logger(QuotationsService.name)

  constructor(
    private prisma: PrismaService,
    private pdf: QuotationPdfService,
    private media: MediaService,
    @Optional() private messages?: MessagesService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private email?: EmailService,
    @Optional() private mailbox?: MailboxService,
    @Optional() private moduleRef?: ModuleRef,
  ) {}

  private emitAutomation(event: Record<string, any>) {
    try {
      const engine = this.moduleRef?.get(AutomationEngineService, { strict: false })
      if (engine) engine.evaluate(event as any).catch(() => undefined)
    } catch {
      // Optional hook — never block quotation lifecycle
    }
  }

  // ── Visibility sanitizers ────────────────────────────────────────

  async resolveVisibility(orgId: string, userId?: string, role?: string | null): Promise<{ showCost: boolean; showMargin: boolean; canDelete: boolean }> {
    const def = canViewCostAndMargin(role)
    if (!userId || !this.prisma.membership?.findUnique) {
      return { showCost: def, showMargin: def, canDelete: def }
    }
    const m = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
      select: { role: true, canViewCostPrice: true, canViewProfitMargin: true, canDeleteRecords: true },
    })
    const roleDef = canViewCostAndMargin(m?.role || role)
    return {
      showCost: m?.canViewCostPrice ?? roleDef,
      showMargin: m?.canViewProfitMargin ?? roleDef,
      canDelete: m?.canDeleteRecords ?? roleDef,
    }
  }

  private sanitizeProduct<T extends Record<string, any>>(product: T, showCost: boolean, showMargin = showCost) {
    const isLowStock = (product.minStock ?? 0) > 0 && (product.stockQuantity ?? 0) <= (product.minStock ?? 0)
    const margin =
      product.purchaseCost != null && product.sellingPrice > 0
        ? Number((((product.sellingPrice - product.purchaseCost) / product.sellingPrice) * 100).toFixed(2))
        : null
    const base: Record<string, any> = { ...product, isLowStock }
    if (!showCost) delete base.purchaseCost
    if (showMargin) base.profitMarginPercent = margin
    return base
  }

  private sanitizeQuotation<T extends Record<string, any>>(q: T, showCost: boolean, showMargin = showCost) {
    const out: Record<string, any> = { ...q }
    const baseExcl = Number(out.totalExclVat || out.total || 0)
    if (showMargin && out.profitMargin != null && baseExcl > 0) {
      out.marginPercent = Number(((Number(out.profitMargin) / baseExcl) * 100).toFixed(2))
    }
    if (!showCost) delete out.totalCost
    if (!showMargin) {
      delete out.profitMargin
      delete out.marginPercent
    }
    if (Array.isArray(out.revisions)) {
      out.revisions = out.revisions.map((r: any) => {
        const revOut: Record<string, any> = { ...r }
        if (!showCost) delete revOut.totalCost
        if (!showMargin) delete revOut.profitMargin
        return revOut
      })
    }
    return out
  }

  // ── Company Quotation Template ───────────────────────────────────

  async getTemplate(orgId: string) {
    const [existing, org] = await Promise.all([
      this.prisma.quotationTemplate.findUnique({ where: { orgId } }),
      this.prisma.organization.findUnique({
        where: { id: orgId },
        select: {
          name: true,
          website: true,
          currency: true,
          tradeLicenseNumber: true,
          trn: true,
          phone: true,
          email: true,
          address: true,
          vatRate: true,
          bankDetails: true,
        },
      }),
    ])
    const currency = org?.currency || 'AED'
    const orgMeta = {
      currency,
      vatRate: org?.vatRate ?? 5,
      tradeLicenseNumber: org?.tradeLicenseNumber ?? null,
      trn: org?.trn ?? null,
      companyPhone: org?.phone ?? null,
      companyEmail: org?.email ?? null,
      companyAddress: org?.address ?? null,
      bankDetails: org?.bankDetails ?? null,
    }
    if (existing) return { ...existing, ...orgMeta }
    return {
      id: null,
      orgId,
      companyDisplayName: org?.name || 'Company',
      tagline: '',
      primaryColor: '#0F172A',
      accentColor: '#D97706',
      logoUrl: null,
      coverTitle: 'COMMERCIAL QUOTATION',
      coverSubtitle: '',
      termsAndConditions: '',
      backCoverTitle: 'Thank You for Your Business',
      backCoverContact: org?.website || '',
      footerText: `${org?.name || 'Company'} · Commercial Quotation`,
      ...orgMeta,
    }
  }

  async upsertTemplate(orgId: string, body: any) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, currency: true } })
    const primaryColor = body?.primaryColor && HEX_COLOR.test(String(body.primaryColor)) ? String(body.primaryColor) : '#0F172A'
    const accentColor = body?.accentColor && HEX_COLOR.test(String(body.accentColor)) ? String(body.accentColor) : '#D97706'
    const requestedCurrency = optionalString(body?.currency, 10)?.toUpperCase()
    if (requestedCurrency && /^[A-Z]{3}$/.test(requestedCurrency) && requestedCurrency !== org?.currency && this.prisma.organization?.update) {
      await this.prisma.organization.update({ where: { id: orgId }, data: { currency: requestedCurrency } })
    }
    const data = {
      companyDisplayName: optionalString(body?.companyDisplayName, 160) || org?.name || 'Company',
      tagline: optionalString(body?.tagline, 200) ?? null,
      primaryColor,
      accentColor,
      logoUrl: optionalString(body?.logoUrl, 500) ?? null,
      coverTitle: optionalString(body?.coverTitle, 120) || 'COMMERCIAL QUOTATION',
      coverSubtitle: optionalString(body?.coverSubtitle, 300) ?? null,
      termsAndConditions: optionalString(body?.termsAndConditions, 10000) || '',
      backCoverTitle: optionalString(body?.backCoverTitle, 160) || 'Thank You for Your Business',
      backCoverContact: optionalString(body?.backCoverContact, 1000) ?? null,
      footerText: optionalString(body?.footerText, 240) ?? null,
    }
    const saved = await this.prisma.quotationTemplate.upsert({
      where: { orgId },
      create: { orgId, ...data },
      update: data,
    })
    return { ...saved, currency: requestedCurrency || org?.currency || 'AED' }
  }

  // ── Per-Company PDF Attachment Pages (Page Pictures) ─────────────

  async listAttachmentPages(orgId: string) {
    const pages = await this.prisma.quotationAttachmentPage.findMany({
      where: { orgId },
      select: { id: true, orgId: true, title: true, mimeType: true, size: true, sortOrder: true, createdAt: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    })
    return pages
  }

  async getAttachmentPageImage(orgId: string, id: string) {
    const page = await this.prisma.quotationAttachmentPage.findFirst({
      where: { id, orgId },
      select: { id: true, mimeType: true, data: true },
    })
    if (!page) throw new NotFoundException('Attachment page not found')
    return { ...page, data: Buffer.from(page.data) }
  }

  async uploadAttachmentPage(orgId: string, file: Express.Multer.File | undefined, title?: string) {
    if (!file?.buffer?.length) throw new BadRequestException('Please select an image file to upload')
    if (file.size > 10 * 1024 * 1024) throw new BadRequestException('Page image must be under 10 MB')
    const mime = (file.mimetype || '').toLowerCase().split(';')[0].trim()
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(mime)) {
      throw new BadRequestException('Only PNG and JPG/JPEG page images are supported for PDF embedding')
    }
    const count = await this.prisma.quotationAttachmentPage.count({ where: { orgId } })
    const cleanName = (title || file.originalname || `Page ${count + 1}`).replace(/\.[^.]+$/, '').trim().slice(0, 120) || `Page ${count + 1}`
    const created = await this.prisma.quotationAttachmentPage.create({
      data: {
        orgId,
        title: cleanName,
        mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
        size: file.size,
        data: file.buffer,
        sortOrder: count,
      },
      select: { id: true, orgId: true, title: true, mimeType: true, size: true, sortOrder: true, createdAt: true },
    })
    return created
  }

  async deleteAttachmentPage(orgId: string, id: string) {
    const res = await this.prisma.quotationAttachmentPage.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Attachment page not found')
    return { message: 'Attachment page deleted' }
  }

  private async resolveAttachmentPages(orgId: string, rawIds: unknown): Promise<{ ids: string[]; pages: QuotationPdfAttachmentPage[] }> {
    if (!Array.isArray(rawIds) || !rawIds.length) return { ids: [], pages: [] }
    if (!this.prisma.quotationAttachmentPage?.findMany) return { ids: [], pages: [] }
    const requestedIds = [...new Set(rawIds.map(v => String(v || '').trim()).filter(Boolean))].slice(0, 30)
    if (!requestedIds.length) return { ids: [], pages: [] }
    const rows = await this.prisma.quotationAttachmentPage.findMany({
      where: { orgId, id: { in: requestedIds } },
      select: { id: true, title: true, mimeType: true, data: true },
    })
    const byId = new Map(rows.map(r => [r.id, r]))
    const orderedIds: string[] = []
    const pages: QuotationPdfAttachmentPage[] = []
    for (const id of requestedIds) {
      const row = byId.get(id)
      if (!row) continue
      orderedIds.push(row.id)
      pages.push({
        id: row.id,
        title: row.title,
        mimeType: row.mimeType,
        buffer: Buffer.from(row.data),
      })
    }
    return { ids: orderedIds, pages }
  }

  // ── Product / Machine Catalog ────────────────────────────────────

  private parseSpecs(raw: unknown): Array<{ label: string; value: string }> {
    if (!Array.isArray(raw)) return []
    return raw
      .slice(0, 50)
      .map(s => ({ label: String(s?.label || '').trim().slice(0, 80), value: String(s?.value || '').trim().slice(0, 240) }))
      .filter(s => s.label && s.value)
  }

  private parseImages(raw: unknown): string[] {
    if (!Array.isArray(raw)) return []
    return raw
      .map(v => String(v || '').trim())
      .filter(v => /^https?:\/\//i.test(v))
      .slice(0, 10)
  }

  async listProducts(orgId: string, query: any, showCost: boolean, showMargin = showCost) {
    const fetchAll = query?.all === 'true'
    const { skip, take } = fetchAll ? { skip: 0, take: 2000 } : paginate(query)
    const where: Prisma.ProductWhereInput = { orgId }
    if (query.active !== 'all') where.isActive = true
    if (query.category) where.category = String(query.category)
    if (query.search) {
      const s = String(query.search).slice(0, 100)
      where.OR = [
        { name: { contains: s, mode: 'insensitive' } },
        { sku: { contains: s, mode: 'insensitive' } },
        { brand: { contains: s, mode: 'insensitive' } },
        { category: { contains: s, mode: 'insensitive' } },
        { modelNumber: { contains: s, mode: 'insensitive' } },
      ]
    }
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({ where, orderBy: [{ category: 'asc' }, { name: 'asc' }], skip, take }),
      this.prisma.product.count({ where }),
    ])
    const sanitized = rows.map(r => this.sanitizeProduct(r, showCost, showMargin))
    if (fetchAll) {
      return { data: sanitized, total, page: 1, limit: sanitized.length || 1, totalPages: 1 }
    }
    return buildPaginatedResult(sanitized, total, query)
  }

  async getProductsImportTemplate(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, currency: true } })
    const currency = org?.currency || 'AED'
    const buffer = await buildSampleProductsWorkbook(currency, org?.name || 'Company')
    return { buffer, fileName: `Stock-Price-List-Template-${currency}.xlsx` }
  }

  async importProducts(orgId: string, file: Express.Multer.File | undefined, updateExisting = true) {
    if (!file?.buffer?.length) throw new BadRequestException('Please select an Excel (.xlsx) or CSV file to upload')
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, name: true } })
    const defaultCurrency = org?.currency || 'AED'

    const rawRows = await parseSpreadsheetBuffer(file.buffer, file.originalname || '', file.mimetype || '')
    const parsed = normalizeImportedProducts(rawRows, defaultCurrency)

    if (!parsed.items.length) {
      throw new BadRequestException(
        parsed.errors[0] || 'No valid products with a name and positive price were found in the file',
      )
    }

    const skus = parsed.items.map(i => i.sku)
    const existing = await this.prisma.product.findMany({
      where: { orgId, sku: { in: skus } },
      select: { id: true, sku: true },
    })
    const existingBySku = new Map(existing.map(e => [e.sku, e.id]))

    const toCreate = parsed.items.filter(i => !existingBySku.has(i.sku))
    const toUpdate = parsed.items.filter(i => existingBySku.has(i.sku))

    let created = 0
    let updated = 0
    let skipped = 0

    if (toCreate.length) {
      if (typeof this.prisma.product.createMany === 'function') {
        const res = await this.prisma.product.createMany({
          data: toCreate.map(item => ({
            orgId,
            sku: item.sku,
            name: item.name,
            category: item.category,
            description: item.description,
            sellingPrice: item.sellingPrice,
            currency: item.currency,
            specs: [],
            imageUrls: [],
            isActive: true,
          })),
          skipDuplicates: true,
        })
        created = res.count
      } else {
        for (const item of toCreate) {
          await this.prisma.product.create({
            data: {
              orgId,
              sku: item.sku,
              name: item.name,
              category: item.category,
              description: item.description,
              sellingPrice: item.sellingPrice,
              currency: item.currency,
              specs: [],
              imageUrls: [],
              isActive: true,
            },
          })
          created++
        }
      }
    }

    if (toUpdate.length) {
      if (!updateExisting) {
        skipped = toUpdate.length
      } else {
        // Batch updates in chunks of 25 to avoid saturating Neon connection pool
        const chunkSize = 25
        for (let i = 0; i < toUpdate.length; i += chunkSize) {
          const chunk = toUpdate.slice(i, i + chunkSize)
          await Promise.all(
            chunk.map(item =>
              this.prisma.product.update({
                where: { id: existingBySku.get(item.sku)! },
                data: {
                  name: item.name,
                  sellingPrice: item.sellingPrice,
                  currency: item.currency,
                  isActive: true,
                  ...(item.category !== null ? { category: item.category } : {}),
                  ...(item.description !== null ? { description: item.description } : {}),
                },
              }),
            ),
          )
          updated += chunk.length
        }
      }
    }

    return {
      message: `Imported ${created} new and updated ${updated} existing products${skipped ? `, skipped ${skipped}` : ''}${parsed.invalid ? `, ${parsed.invalid} invalid rows` : ''}`,
      totalRows: parsed.totalRows,
      created,
      updated,
      skipped,
      invalid: parsed.invalid,
      errors: parsed.errors,
    }
  }

  async createProduct(orgId: string, body: any, showCost: boolean) {
    const sku = requiredString(body?.sku, 'SKU', 64).toUpperCase()
    const existing = await this.prisma.product.findUnique({ where: { orgId_sku: { orgId, sku } } })
    if (existing) throw new ConflictException('A product with this SKU already exists')
    const sellingPrice = optionalNumber(body?.sellingPrice)
    if (sellingPrice == null || sellingPrice <= 0) throw new BadRequestException('Selling price must be greater than 0')
    const purchaseCost = showCost ? optionalNumber(body?.purchaseCost) : undefined
    if (purchaseCost != null && purchaseCost < 0) throw new BadRequestException('Purchase cost cannot be negative')
    const weightKg = optionalNumber(body?.weightKg) ?? null
    if (weightKg != null && weightKg < 0) throw new BadRequestException('Weight cannot be negative')
    const rawVideo = optionalString(body?.videoUrl, 500)
    const videoUrl = rawVideo && /^https?:\/\//i.test(rawVideo) ? rawVideo : null
    const stockQuantity = Math.max(0, Math.floor(Number(body?.stockQuantity ?? 0) || 0))
    const minStock = Math.max(0, Math.floor(Number(body?.minStock ?? 0) || 0))
    const condition = ['NEW', 'USED'].includes(String(body?.condition || '').toUpperCase()) ? String(body.condition).toUpperCase() : 'NEW'
    const stockAvailability = ['IN_STOCK', 'ON_ORDER', 'OUT_OF_STOCK'].includes(String(body?.stockAvailability || '').toUpperCase())
      ? String(body.stockAvailability).toUpperCase()
      : 'IN_STOCK'
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true } })

    const created = await this.prisma.product.create({
      data: {
        orgId,
        sku,
        name: requiredString(body?.name, 'Name', 160),
        brand: optionalString(body?.brand, 80) ?? null,
        category: optionalString(body?.category, 80) ?? null,
        condition,
        description: optionalString(body?.description, 2000) ?? null,
        modelNumber: optionalString(body?.modelNumber, 80) ?? null,
        machineType: optionalString(body?.machineType, 40) ?? null,
        manufacturer: optionalString(body?.manufacturer, 100) ?? null,
        originCountry: optionalString(body?.originCountry, 80) ?? null,
        powerRequirement: optionalString(body?.powerRequirement, 120) ?? null,
        dimensions: optionalString(body?.dimensions, 120) ?? null,
        weightKg,
        warranty: optionalString(body?.warranty, 160) ?? null,
        videoUrl,
        specs: this.parseSpecs(body?.specs),
        imageUrls: this.parseImages(body?.imageUrls),
        sellingPrice,
        ...(purchaseCost !== undefined ? { purchaseCost } : {}),
        stockQuantity,
        minStock,
        stockAvailability,
        currency: optionalString(body?.currency, 10) || org?.currency || 'AED',
        isActive: body?.isActive !== false,
      },
    })
    return this.sanitizeProduct(created, showCost)
  }

  async updateProduct(orgId: string, id: string, body: any, showCost: boolean) {
    const before = await this.prisma.product.findFirst({ where: { id, orgId } })
    if (!before) throw new NotFoundException('Product not found')
    const data: Prisma.ProductUpdateInput = {}
    if (body?.sku !== undefined) {
      const sku = requiredString(body.sku, 'SKU', 64).toUpperCase()
      if (sku !== before.sku) {
        const clash = await this.prisma.product.findUnique({ where: { orgId_sku: { orgId, sku } } })
        if (clash) throw new ConflictException('Another product already uses this SKU')
      }
      data.sku = sku
    }
    if (body?.name !== undefined) data.name = requiredString(body.name, 'Name', 160)
    if (body?.brand !== undefined) data.brand = optionalString(body.brand, 80) ?? null
    if (body?.category !== undefined) data.category = optionalString(body.category, 80) ?? null
    if (body?.condition !== undefined && ['NEW', 'USED'].includes(String(body.condition).toUpperCase())) {
      data.condition = String(body.condition).toUpperCase()
    }
    if (body?.description !== undefined) data.description = optionalString(body.description, 2000) ?? null
    if (body?.modelNumber !== undefined) data.modelNumber = optionalString(body.modelNumber, 80) ?? null
    if (body?.machineType !== undefined) data.machineType = optionalString(body.machineType, 40) ?? null
    if (body?.manufacturer !== undefined) data.manufacturer = optionalString(body.manufacturer, 100) ?? null
    if (body?.originCountry !== undefined) data.originCountry = optionalString(body.originCountry, 80) ?? null
    if (body?.powerRequirement !== undefined) data.powerRequirement = optionalString(body.powerRequirement, 120) ?? null
    if (body?.dimensions !== undefined) data.dimensions = optionalString(body.dimensions, 120) ?? null
    if (body?.weightKg !== undefined) {
      const w = optionalNumber(body.weightKg) ?? null
      if (w != null && w < 0) throw new BadRequestException('Weight cannot be negative')
      data.weightKg = w
    }
    if (body?.warranty !== undefined) data.warranty = optionalString(body.warranty, 160) ?? null
    if (body?.videoUrl !== undefined) {
      const rawV = optionalString(body.videoUrl, 500)
      data.videoUrl = rawV && /^https?:\/\//i.test(rawV) ? rawV : null
    }
    if (body?.stockQuantity !== undefined) data.stockQuantity = Math.max(0, Math.floor(Number(body.stockQuantity) || 0))
    if (body?.minStock !== undefined) data.minStock = Math.max(0, Math.floor(Number(body.minStock) || 0))
    if (body?.stockAvailability !== undefined && ['IN_STOCK', 'ON_ORDER', 'OUT_OF_STOCK'].includes(String(body.stockAvailability).toUpperCase())) {
      data.stockAvailability = String(body.stockAvailability).toUpperCase()
    }
    if (body?.specs !== undefined) data.specs = this.parseSpecs(body.specs)
    if (body?.imageUrls !== undefined) data.imageUrls = this.parseImages(body.imageUrls)
    if (body?.sellingPrice !== undefined) {
      const p = optionalNumber(body.sellingPrice)
      if (p == null || p <= 0) throw new BadRequestException('Selling price must be greater than 0')
      data.sellingPrice = p
    }
    if (showCost && body?.purchaseCost !== undefined) {
      const c = optionalNumber(body.purchaseCost)
      if (c != null && c < 0) throw new BadRequestException('Purchase cost cannot be negative')
      data.purchaseCost = c ?? null
    }
    if (body?.currency !== undefined) data.currency = optionalString(body.currency, 10) || before.currency
    if (body?.isActive !== undefined) data.isActive = !!body.isActive

    const updated = await this.prisma.product.update({ where: { id }, data })
    return this.sanitizeProduct(updated, showCost)
  }

  async deleteProduct(orgId: string, id: string) {
    const res = await this.prisma.product.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Product not found')
    return { message: 'Product deleted' }
  }

  // ── Quotations & Revisions ───────────────────────────────────────

  private async resolveItems(orgId: string, rawItems: unknown, defaultVatRate = 0) {
    if (!Array.isArray(rawItems) || !rawItems.length) throw new BadRequestException('Add at least one item to the quotation')
    if (rawItems.length > 50) throw new BadRequestException('Maximum 50 items per quotation')

    const productIds = [...new Set(rawItems.map(i => (typeof i?.productId === 'string' ? i.productId : null)).filter(Boolean) as string[])]
    const products = productIds.length
      ? await this.prisma.product.findMany({ where: { orgId, id: { in: productIds } } })
      : []
    const byId = new Map(products.map(p => [p.id, p]))

    let subtotal = 0
    let rawVatSum = 0
    let totalCost = 0
    let hasCost = false
    const items: QuotationPdfItem[] = []

    for (const raw of rawItems) {
      const product = raw?.productId ? byId.get(String(raw.productId)) : undefined
      if (raw?.productId && !product) throw new BadRequestException('Selected product was not found in this company catalog')
      const quantity = Number(raw?.quantity ?? 1)
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) throw new BadRequestException('Quantity must be between 1 and 10000')
      const unitPrice = raw?.unitPrice !== undefined && raw?.unitPrice !== '' ? Number(raw.unitPrice) : product?.sellingPrice
      if (unitPrice == null || !Number.isFinite(unitPrice) || unitPrice <= 0) throw new BadRequestException('Unit price must be greater than 0')

      const vatRateRaw = raw?.vatRate !== undefined && raw?.vatRate !== '' ? Number(raw.vatRate) : defaultVatRate
      const vatRate = Number.isFinite(vatRateRaw) && vatRateRaw >= 0 && vatRateRaw <= 100 ? Number(vatRateRaw.toFixed(2)) : 0
      const lineTotal = Number((quantity * unitPrice).toFixed(2))
      const lineVat = Number(((lineTotal * vatRate) / 100).toFixed(2))
      const netAmount = Number((lineTotal + lineVat).toFixed(2))
      subtotal += lineTotal
      rawVatSum += lineVat
      if (product?.purchaseCost != null) {
        hasCost = true
        totalCost += Number((quantity * product.purchaseCost).toFixed(2))
      }

      items.push({
        productId: product?.id || null,
        sku: optionalString(raw?.sku, 64) || product?.sku || null,
        name: optionalString(raw?.name, 160) || product?.name || requiredString(raw?.name, 'Item name', 160),
        category: optionalString(raw?.category, 80) || product?.category || null,
        description: optionalString(raw?.description, 2000) ?? product?.description ?? null,
        specs: Array.isArray(raw?.specs) ? this.parseSpecs(raw.specs) : ((product?.specs as any) || []),
        imageUrls: Array.isArray(raw?.imageUrls) ? this.parseImages(raw.imageUrls) : (product?.imageUrls || []),
        quantity,
        unitPrice,
        lineTotal,
        vatRate,
        vatAmount: lineVat,
        netAmount,
      })
    }

    return {
      items,
      subtotal: Number(subtotal.toFixed(2)),
      rawVatSum: Number(rawVatSum.toFixed(2)),
      totalCost: hasCost ? Number(totalCost.toFixed(2)) : null,
    }
  }

  private computeTotals(subtotal: number, discountPercentRaw: unknown, totalCost: number | null, rawVatSum = 0) {
    const discountPercent = Number(discountPercentRaw ?? 0)
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      throw new BadRequestException('Discount percentage must be between 0 and 100')
    }
    const discountAmount = Number(((subtotal * discountPercent) / 100).toFixed(2))
    const totalExclVat = Number(Math.max(0, subtotal - discountAmount).toFixed(2))
    // Apply discount proportionally to taxable VAT amount
    const vatAmount = subtotal > 0 ? Number((rawVatSum * (1 - discountPercent / 100)).toFixed(2)) : 0
    const total = Number((totalExclVat + vatAmount).toFixed(2))
    const profitMargin = totalCost != null ? Number((totalExclVat - totalCost).toFixed(2)) : null
    return { discountPercent, discountAmount, totalExclVat, vatAmount, total, profitMargin }
  }

  private async nextQuoteNumber(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { slug: true } })
    const prefix = (org?.slug || 'QT').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() || 'QT'
    const year = new Date().getFullYear()
    const basePrefix = `${prefix}-${year}-`
    if (typeof this.prisma.quotation.findMany !== 'function') {
      const count = await this.prisma.quotation.count({ where: { orgId } })
      return `${basePrefix}${String(count + 1).padStart(4, '0')}`
    }
    const existing = await this.prisma.quotation.findMany({
      where: { orgId, quoteNumber: { startsWith: basePrefix } },
      select: { quoteNumber: true },
    })
    let maxSeq = 0
    for (const row of existing) {
      const n = Number(String(row.quoteNumber).slice(basePrefix.length))
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n
    }
    return `${basePrefix}${String(maxSeq + 1).padStart(4, '0')}`
  }

  private async generateAndStorePdf(
    orgId: string,
    quotation: any,
    revisionNumber: number,
    items: QuotationPdfItem[],
    attachmentPages: QuotationPdfAttachmentPage[] = [],
    mode: 'brochure' | 'compact' = 'brochure',
    languageOverride?: 'EN' | 'EN_AR',
  ) {
    const [template, creator] = await Promise.all([
      this.getTemplate(orgId),
      this.prisma.user.findUnique({ where: { id: quotation.createdById }, select: { firstName: true, lastName: true } }),
    ])
    const language: 'EN' | 'EN_AR' = languageOverride || (quotation.language === 'EN_AR' ? 'EN_AR' : 'EN')
    const buffer = await this.pdf.render({
      quoteNumber: quotation.quoteNumber,
      revisionNumber,
      createdAt: quotation.createdAt || new Date(),
      validUntil: quotation.validUntil,
      currency: quotation.currency,
      subtotal: quotation.subtotal,
      discountPercent: quotation.discountPercent,
      discountAmount: quotation.discountAmount,
      totalExclVat: quotation.totalExclVat,
      vatAmount: quotation.vatAmount,
      total: quotation.total,
      paymentTerms: quotation.paymentTerms || null,
      notes: quotation.notes,
      mode,
      language,
      customer: quotation.contact
        ? {
            ...quotation.contact,
            company: quotation.customerCompany || quotation.contact.company || null,
            trn: quotation.customerTrn || quotation.contact.trn || null,
            address: quotation.customerAddress || quotation.contact.address || null,
          }
        : quotation.customerCompany || quotation.customerName || quotation.customerEmail || quotation.customerPhone
          ? {
              name: quotation.customerName || null,
              company: quotation.customerCompany || null,
              email: quotation.customerEmail || null,
              phone: quotation.customerPhone || null,
              trn: quotation.customerTrn || null,
              address: quotation.customerAddress || null,
            }
          : null,
      preparedBy: creator ? `${creator.firstName} ${creator.lastName}`.trim() : null,
      template,
      items,
      attachmentPages,
    })
    const suffix = `${mode === 'compact' ? '-1Page' : ''}${language === 'EN_AR' ? '-EN-AR' : ''}`
    const fileName = `${quotation.quoteNumber}-Rev${revisionNumber}${suffix}.pdf`
    if (mode === 'compact' || languageOverride) {
      return { buffer, storageKey: '', url: '', fileName }
    }
    const stored = await this.media.store(orgId, buffer, 'application/pdf', fileName)
    return { buffer, storageKey: stored.key, url: stored.url, fileName }
  }

  async list(orgId: string, query: any, showCost: boolean, scopedAgentId?: string, showMargin = showCost) {
    const { skip, take } = paginate(query)
    const where: Prisma.QuotationWhereInput = { orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) }
    if (query.status) {
      const allowed = new Set(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED'])
      const st = String(query.status).toUpperCase()
      if (allowed.has(st)) where.status = st as any
      else return buildPaginatedResult([], 0, query)
    }
    if (query.contactId) where.contactId = String(query.contactId)
    if (query.search) {
      const s = String(query.search).slice(0, 100)
      where.OR = [
        { quoteNumber: { contains: s, mode: 'insensitive' } },
        { customerCompany: { contains: s, mode: 'insensitive' } },
        { contact: { name: { contains: s, mode: 'insensitive' } } },
        { contact: { company: { contains: s, mode: 'insensitive' } } },
      ]
    }
    const [rows, total] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        include: {
          contact: { select: { id: true, name: true, company: true, phone: true, email: true, trn: true, address: true } },
          lead: { select: { id: true, title: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.quotation.count({ where }),
    ])
    return buildPaginatedResult(rows.map(r => this.sanitizeQuotation(r, showCost, showMargin)), total, query)
  }

  async findOne(orgId: string, id: string, showCost: boolean, scopedAgentId?: string, showMargin = showCost) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true, email: true, trn: true, address: true, city: true, country: true } },
        lead: { select: { id: true, title: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
        revisions: { orderBy: { revisionNumber: 'desc' } },
      },
    })
    if (!q) throw new NotFoundException('Quotation not found')
    return this.sanitizeQuotation(q, showCost, showMargin)
  }

  private async resolveApprovalState(orgId: string, userId: string, discountPercent: number, discountAmount = 0) {
    if (discountPercent <= 0 && discountAmount <= 0) {
      return { requiresApproval: false, status: 'DRAFT' as const, maxDiscountPercent: 100, approverLevel: 'OWNER' }
    }
    const member = this.prisma.membership?.findUnique
      ? await this.prisma.membership.findUnique({
          where: { userId_orgId: { userId, orgId } },
          select: { role: true, maxDiscountPercent: true, maxDiscountAmount: true, approvalRequiredAbovePercent: true, approverLevel: true },
        })
      : null
    if (!member || member.role === 'OWNER' || member.role === 'ADMIN') {
      return { requiresApproval: false, status: 'DRAFT' as const, maxDiscountPercent: 100, approverLevel: 'OWNER' }
    }
    const pctLimit =
      typeof member.approvalRequiredAbovePercent === 'number'
        ? member.approvalRequiredAbovePercent
        : typeof member.maxDiscountPercent === 'number'
          ? member.maxDiscountPercent
          : 5
    const maxPct = typeof member.maxDiscountPercent === 'number' ? member.maxDiscountPercent : 5
    const effectivePctLimit = Math.min(pctLimit, maxPct)
    const exceedsAmount = typeof member.maxDiscountAmount === 'number' && member.maxDiscountAmount > 0 && discountAmount > member.maxDiscountAmount
    if (discountPercent > effectivePctLimit || exceedsAmount) {
      return {
        requiresApproval: true,
        status: 'PENDING_APPROVAL' as const,
        maxDiscountPercent: effectivePctLimit,
        approverLevel: member.approverLevel || 'OWNER',
      }
    }
    return { requiresApproval: false, status: 'DRAFT' as const, maxDiscountPercent: effectivePctLimit, approverLevel: member.approverLevel || 'OWNER' }
  }

  private async notifyCeoForApproval(orgId: string, quote: { id: string; quoteNumber: string; discountPercent: number; total: number; currency: string; createdById: string }, maxLimit: number) {
    if (!this.prisma.membership?.findMany) return
    const [owners, creator, org] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId, status: 'ACTIVE', role: 'OWNER' },
        include: { user: { select: { id: true, email: true } } },
      }),
      this.prisma.user.findUnique({ where: { id: quote.createdById }, select: { firstName: true, lastName: true } }),
      this.prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }),
    ])
    const salesman = creator ? `${creator.firstName} ${creator.lastName}`.trim() : 'Salesman'
    const title = `Discount approval required: ${quote.quoteNumber}`
    const body = `[${org?.name || 'Company'}] ${salesman} requested ${quote.discountPercent}% discount (limit ${maxLimit}%) on ${quote.quoteNumber} — Total ${quote.currency} ${quote.total.toFixed(2)}.`
    for (const owner of owners) {
      if (this.notifications) {
        await this.notifications.create(orgId, owner.userId, 'SYSTEM', title, body, { quotationId: quote.id, quoteNumber: quote.quoteNumber })
      }
      if (this.email?.isConfigured && owner.user?.email) {
        this.email.send(owner.user.email, title, `<p>${escapeHtml(body)}</p>`).catch(err =>
          this.logger.warn(`Approval alert email failed: ${err?.message || err}`),
        )
      }
    }
  }

  async create(orgId: string, body: any, userId: string, showCost: boolean, scopedAgentId?: string, showMargin = showCost) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { currency: true, vatRate: true } })
    const defaultVat = body?.applyVat === true ? Number(org?.vatRate ?? 5) : 0
    const { items, subtotal, rawVatSum, totalCost } = await this.resolveItems(orgId, body?.items, defaultVat)
    const { discountPercent, discountAmount, totalExclVat, vatAmount, total, profitMargin } = this.computeTotals(
      subtotal,
      body?.discountPercent,
      totalCost,
      rawVatSum,
    )
    const approval = await this.resolveApprovalState(orgId, userId, discountPercent, discountAmount)

    let contact: any = null
    if (body?.contactId) {
      contact = await this.prisma.contact.findFirst({
        where: {
          id: String(body.contactId),
          orgId,
          ...(scopedAgentId
            ? { OR: [{ conversations: { some: { assigneeId: scopedAgentId } } }, { leads: { some: { assigneeId: scopedAgentId } } }] }
            : {}),
        },
      })
      if (!contact) throw new BadRequestException('Contact not found')
    }

    const customerCompany = optionalString(body?.customerCompany, 160) || contact?.company || null
    const customerName = optionalString(body?.customerName, 120) || contact?.name || null
    const customerEmail = optionalString(body?.customerEmail, 254) || contact?.email || null
    const customerPhone = optionalString(body?.customerPhone, 40) || contact?.phone || null
    const customerTrn = optionalString(body?.customerTrn, 80) || contact?.trn || null
    const customerAddress = optionalString(body?.customerAddress, 500) || contact?.address || null
    const paymentTerms = optionalString(body?.paymentTerms, 240) ?? null
    if (contact && this.prisma.contact?.update) {
      const contactPatch: Record<string, any> = {}
      if (customerCompany && customerCompany !== contact.company) contactPatch.company = customerCompany
      if (customerName && customerName !== contact.name) contactPatch.name = customerName
      if (customerEmail && customerEmail !== contact.email) contactPatch.email = customerEmail.toLowerCase()
      if (customerTrn && customerTrn !== contact.trn) contactPatch.trn = customerTrn
      if (customerAddress && customerAddress !== contact.address) contactPatch.address = customerAddress
      if (Object.keys(contactPatch).length > 0) {
        contact = await this.prisma.contact.update({ where: { id: contact.id }, data: contactPatch })
      }
    }

    const quoteNumber = await this.nextQuoteNumber(orgId)
    const validUntil = optionalDate(body?.validUntil) ?? new Date(Date.now() + 15 * 86400_000)
    const currency = (optionalString(body?.currency, 10) || org?.currency || 'AED').toUpperCase()
    const notes = optionalString(body?.notes, 5000) ?? null
    const { ids: attachmentPageIds, pages: attachmentPages } = await this.resolveAttachmentPages(orgId, body?.attachmentPageIds)

    const pdfResult = await this.generateAndStorePdf(
      orgId,
      {
        quoteNumber,
        createdById: userId,
        createdAt: new Date(),
        validUntil,
        currency,
        subtotal,
        discountPercent,
        discountAmount,
        totalExclVat,
        vatAmount,
        total,
        paymentTerms,
        notes,
        contact,
        customerCompany,
        customerName,
        customerEmail,
        customerPhone,
        customerTrn,
        customerAddress,
      },
      1,
      items,
      attachmentPages,
    )

    const created = await this.prisma.quotation.create({
      data: {
        orgId,
        quoteNumber,
        contactId: contact?.id || null,
        customerCompany,
        customerTrn,
        customerAddress,
        paymentTerms,
        leadId: optionalString(body?.leadId, 64) ?? null,
        conversationId: optionalString(body?.conversationId, 64) ?? null,
        createdById: userId,
        status: approval.status,
        currency,
        exchangeRateToAed: resolveExchangeRateToAed(currency, body?.exchangeRateToAed),
        subtotal,
        discountPercent,
        discountAmount,
        totalExclVat,
        vatAmount,
        total,
        totalCost,
        profitMargin,
        requestedDiscountPercent: approval.requiresApproval ? discountPercent : null,
        validUntil,
        notes,
        currentRevision: 1,
        items: items as any,
        attachmentPageIds,
        pdfStorageKey: pdfResult.storageKey,
        pdfUrl: pdfResult.url,
        revisions: {
          create: {
            orgId,
            revisionNumber: 1,
            items: items as any,
            subtotal,
            discountPercent,
            discountAmount,
            totalExclVat,
            vatAmount,
            total,
            totalCost,
            profitMargin,
            notes,
            attachmentPageIds,
            pdfStorageKey: pdfResult.storageKey,
            pdfUrl: pdfResult.url,
            createdById: userId,
          },
        },
      },
      include: {
        contact: { select: { id: true, name: true, phone: true, email: true, trn: true, address: true } },
        revisions: { orderBy: { revisionNumber: 'desc' } },
      },
    })
    if (approval.requiresApproval) {
      await this.notifyCeoForApproval(orgId, created, approval.maxDiscountPercent)
    }
    this.emitAutomation({
      type: 'QUOTATION_CREATED',
      orgId,
      eventId: `quote-created:${created.id}`,
      quotationId: created.id,
      contactId: created.contactId || undefined,
      leadId: created.leadId || undefined,
      conversationId: created.conversationId || undefined,
      reference: created.quoteNumber,
      amount: created.total,
      currency: created.currency || 'AED',
      status: created.status,
      entityType: 'QUOTATION',
      entityId: created.id,
    })
    return this.sanitizeQuotation(created, showCost, showMargin)
  }

  /** Creates a new revision of an existing quotation and regenerates the multi-page PDF. */
  async revise(orgId: string, id: string, body: any, userId: string, showCost: boolean, scopedAgentId?: string, showMargin = showCost) {
    const existing = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
      include: { contact: { select: { id: true, name: true, company: true, phone: true, email: true, trn: true, address: true, city: true, country: true } } },
    })
    if (!existing) throw new NotFoundException('Quotation not found')

    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { vatRate: true } })
    const defaultVat = body?.applyVat === true ? Number(org?.vatRate ?? 5) : 0
    const { items, subtotal, rawVatSum, totalCost } = await this.resolveItems(orgId, body?.items ?? existing.items, defaultVat)
    const { discountPercent, discountAmount, totalExclVat, vatAmount, total, profitMargin } = this.computeTotals(
      subtotal,
      body?.discountPercent !== undefined ? body.discountPercent : existing.discountPercent,
      totalCost,
      rawVatSum,
    )
    const approval = await this.resolveApprovalState(orgId, userId, discountPercent, discountAmount)
    const nextRev = existing.currentRevision + 1
    const currency = (optionalString(body?.currency, 10) || existing.currency || 'AED').toUpperCase()
    const customerCompany = optionalString(body?.customerCompany, 160) || existing.customerCompany || existing.contact?.company || null
    const customerTrn = body?.customerTrn !== undefined ? (optionalString(body.customerTrn, 80) ?? null) : existing.customerTrn
    const customerAddress = body?.customerAddress !== undefined ? (optionalString(body.customerAddress, 500) ?? null) : existing.customerAddress
    const paymentTerms = body?.paymentTerms !== undefined ? (optionalString(body.paymentTerms, 240) ?? null) : existing.paymentTerms
    const validUntil = body?.validUntil !== undefined ? (optionalDate(body.validUntil) ?? null) : existing.validUntil
    const notes = body?.notes !== undefined ? (optionalString(body.notes, 5000) ?? null) : existing.notes
    const rawPageIds = body?.attachmentPageIds !== undefined ? body.attachmentPageIds : existing.attachmentPageIds
    const { ids: attachmentPageIds, pages: attachmentPages } = await this.resolveAttachmentPages(orgId, rawPageIds)

    const pdfResult = await this.generateAndStorePdf(
      orgId,
      { ...existing, currency, customerCompany, customerTrn, customerAddress, paymentTerms, validUntil, subtotal, discountPercent, discountAmount, totalExclVat, vatAmount, total, notes },
      nextRev,
      items,
      attachmentPages,
    )

    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        status: approval.requiresApproval ? 'PENDING_APPROVAL' : 'DRAFT',
        currency,
        customerCompany,
        customerTrn,
        customerAddress,
        paymentTerms,
        subtotal,
        discountPercent,
        discountAmount,
        totalExclVat,
        vatAmount,
        total,
        totalCost,
        profitMargin,
        requestedDiscountPercent: approval.requiresApproval ? discountPercent : null,
        approvedDiscountPercent: null,
        approvedById: null,
        approvedAt: null,
        approvalNote: null,
        validUntil,
        notes,
        currentRevision: nextRev,
        items: items as any,
        attachmentPageIds,
        pdfStorageKey: pdfResult.storageKey,
        pdfUrl: pdfResult.url,
        revisions: {
          create: {
            orgId,
            revisionNumber: nextRev,
            items: items as any,
            subtotal,
            discountPercent,
            discountAmount,
            totalExclVat,
            vatAmount,
            total,
            totalCost,
            profitMargin,
            notes,
            attachmentPageIds,
            pdfStorageKey: pdfResult.storageKey,
            pdfUrl: pdfResult.url,
            createdById: userId,
          },
        },
      },
      include: {
        contact: { select: { id: true, name: true, phone: true, email: true, trn: true, address: true } },
        revisions: { orderBy: { revisionNumber: 'desc' } },
      },
    })
    if (approval.requiresApproval) {
      await this.notifyCeoForApproval(orgId, updated, approval.maxDiscountPercent)
    }
    return this.sanitizeQuotation(updated, showCost, showMargin)
  }

  /** Updates quotation lifecycle status: SENT, ACCEPTED, or DECLINED. */
  async updateStatus(orgId: string, id: string, body: any, scopedAgentId?: string, showCost = false, showMargin = false) {
    const status = String(body?.status || '').toUpperCase()
    if (!['SENT', 'ACCEPTED', 'DECLINED'].includes(status)) {
      throw new BadRequestException('Status must be SENT, ACCEPTED, or DECLINED')
    }
    const existing = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
    })
    if (!existing) throw new NotFoundException('Quotation not found')
    if (existing.status === 'PENDING_APPROVAL') {
      throw new ForbiddenException('Quotation discount is pending approval before changing status')
    }
    if (existing.status === 'REJECTED') {
      throw new ForbiddenException('Discount was rejected — create a revised quotation first')
    }
    const now = new Date()
    const data: Record<string, any> = { status }
    if (status === 'SENT' && !existing.sentAt) data.sentAt = now
    if (status === 'ACCEPTED') {
      data.acceptedAt = now
      data.declinedAt = null
      data.declineReason = null
    }
    if (status === 'DECLINED') {
      data.declinedAt = now
      data.acceptedAt = null
      data.declineReason = optionalString(body?.reason || body?.declineReason, 500) ?? null
    }
    const updated = await this.prisma.quotation.update({
      where: { id },
      data,
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true, email: true } },
        createdBy: { select: { id: true, firstName: true, lastName: true } },
      },
    })
    this.emitAutomation({
      type: 'QUOTATION_STATUS_CHANGED',
      orgId,
      eventId: `quote-status:${updated.id}:${status}:${now.getTime()}`,
      quotationId: updated.id,
      contactId: updated.contactId || undefined,
      leadId: updated.leadId || undefined,
      conversationId: updated.conversationId || undefined,
      reference: updated.quoteNumber,
      amount: updated.total,
      currency: updated.currency || 'AED',
      status,
      entityType: 'QUOTATION',
      entityId: updated.id,
    })
    return this.sanitizeQuotation(updated, showCost, showMargin)
  }

  /** Lists pending discount approval requests (CEO can pass scope=all across all owned companies). */
  async listApprovals(orgId: string, userId: string, query: any, role?: string) {
    const { skip, take } = paginate(query)
    let orgIds = [orgId]
    if (query?.scope === 'all' && role === 'OWNER') {
      const owned = await this.prisma.membership.findMany({
        where: { userId, role: 'OWNER', status: 'ACTIVE' },
        select: { orgId: true },
      })
      orgIds = owned.map(m => m.orgId)
      if (!orgIds.length) orgIds = [orgId]
    }
    const where: Prisma.QuotationWhereInput = { orgId: { in: orgIds }, status: 'PENDING_APPROVAL' }
    const [data, total] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        include: {
          org: { select: { id: true, name: true, slug: true } },
          contact: { select: { id: true, name: true, phone: true, email: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.quotation.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  /** Approver (CEO / Admin / Manager) approves, rejects, or revises price/discount directly. */
  async decideApproval(orgId: string, id: string, body: any, approverUserId: string, approverRole?: string) {
    const action = String(body?.action || '').toUpperCase()
    if (!['APPROVE', 'REJECT', 'REVISE'].includes(action)) {
      throw new BadRequestException('Action must be APPROVE, REJECT, or REVISE')
    }
    const q = await this.prisma.quotation.findUnique({
      where: { id },
      include: { contact: { select: { id: true, name: true, company: true, phone: true, email: true, trn: true, address: true, city: true, country: true } } },
    })
    if (!q) throw new NotFoundException('Quotation not found')

    if (q.orgId !== orgId) {
      const owns = await this.prisma.membership.findFirst({
        where: { userId: approverUserId, orgId: q.orgId, role: 'OWNER', status: 'ACTIVE' },
      })
      if (!owns) throw new ForbiddenException('You do not have approval access for this company')
    }

    if (approverRole && approverRole !== 'OWNER' && this.prisma.membership?.findUnique) {
      const creatorMem = await this.prisma.membership.findUnique({
        where: { userId_orgId: { userId: q.createdById, orgId: q.orgId } },
        select: { approverLevel: true },
      })
      const requiredLvl = creatorMem?.approverLevel || 'OWNER'
      const rank: Record<string, number> = { AGENT: 1, MANAGER: 2, ADMIN: 3, OWNER: 4 }
      if ((rank[approverRole] || 0) < (rank[requiredLvl] || 4)) {
        throw new ForbiddenException(`This discount request requires ${requiredLvl} approval`)
      }
    }

    const note = optionalString(body?.note, 1000) ?? null
    const now = new Date()

    if (action === 'APPROVE') {
      const updated = await this.prisma.quotation.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedDiscountPercent: q.discountPercent,
          approvedById: approverUserId,
          approvedAt: now,
          approvalNote: note,
        },
        include: { contact: { select: { id: true, name: true, phone: true } } },
      })
      await this.notifications?.create(
        q.orgId,
        q.createdById,
        'SYSTEM',
        `Discount approved: ${q.quoteNumber}`,
        `Approved ${q.discountPercent}% discount on ${q.quoteNumber}. You can now send the PDF.${note ? ` Note: ${note}` : ''}`,
        { quotationId: q.id },
      )
      return updated
    }

    if (action === 'REJECT') {
      const updated = await this.prisma.quotation.update({
        where: { id },
        data: {
          status: 'REJECTED',
          approvedById: approverUserId,
          approvedAt: now,
          approvalNote: note,
        },
        include: { contact: { select: { id: true, name: true, phone: true } } },
      })
      await this.notifications?.create(
        q.orgId,
        q.createdById,
        'SYSTEM',
        `Discount rejected: ${q.quoteNumber}`,
        `Rejected the requested ${q.discountPercent}% discount on ${q.quoteNumber}.${note ? ` Reason: ${note}` : ''}`,
        { quotationId: q.id },
      )
      return updated
    }

    // REVISE: adjusts discount % and/or unit prices, creates a new approved revision & regenerates PDF
    const { items, subtotal, rawVatSum, totalCost } = await this.resolveItems(q.orgId, body?.revisedItems ?? q.items)
    const { discountPercent, discountAmount, totalExclVat, vatAmount, total, profitMargin } = this.computeTotals(
      subtotal,
      body?.revisedDiscountPercent !== undefined ? body.revisedDiscountPercent : q.discountPercent,
      totalCost,
      rawVatSum,
    )
    const nextRev = q.currentRevision + 1
    const { ids: attachmentPageIds, pages: attachmentPages } = await this.resolveAttachmentPages(q.orgId, q.attachmentPageIds)
    const pdfResult = await this.generateAndStorePdf(
      q.orgId,
      { ...q, subtotal, discountPercent, discountAmount, totalExclVat, vatAmount, total },
      nextRev,
      items,
      attachmentPages,
    )

    const updated = await this.prisma.quotation.update({
      where: { id },
      data: {
        status: 'APPROVED',
        subtotal,
        discountPercent,
        discountAmount,
        totalExclVat,
        vatAmount,
        total,
        totalCost,
        profitMargin,
        approvedDiscountPercent: discountPercent,
        approvedById: approverUserId,
        approvedAt: now,
        approvalNote: note,
        currentRevision: nextRev,
        items: items as any,
        pdfStorageKey: pdfResult.storageKey,
        pdfUrl: pdfResult.url,
        revisions: {
          create: {
            orgId: q.orgId,
            revisionNumber: nextRev,
            items: items as any,
            subtotal,
            discountPercent,
            discountAmount,
            totalExclVat,
            vatAmount,
            total,
            totalCost,
            profitMargin,
            notes: note || q.notes,
            attachmentPageIds,
            pdfStorageKey: pdfResult.storageKey,
            pdfUrl: pdfResult.url,
            createdById: approverUserId,
          },
        },
      },
      include: {
        contact: { select: { id: true, name: true, phone: true } },
        revisions: { orderBy: { revisionNumber: 'desc' } },
      },
    })
    await this.notifications?.create(
      q.orgId,
      q.createdById,
      'SYSTEM',
      `Price revised & approved: ${q.quoteNumber}`,
      `Revised ${q.quoteNumber} to Rev ${nextRev} (${discountPercent}% discount, total ${q.currency} ${total.toFixed(2)}). Ready to send.${note ? ` Note: ${note}` : ''}`,
      { quotationId: q.id, revisionNumber: nextRev },
    )
    return updated
  }

  async getPdfBuffer(
    orgId: string,
    id: string,
    revisionNumber?: number,
    scopedAgentId?: string,
    mode: 'brochure' | 'compact' = 'brochure',
    languageOverride?: 'EN' | 'EN_AR',
  ) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
      include: {
        contact: { select: { name: true, company: true, phone: true, email: true, trn: true, address: true, city: true, country: true } },
        revisions: true,
      },
    })
    if (!q) throw new NotFoundException('Quotation not found')
    const rev = revisionNumber ? q.revisions.find(r => r.revisionNumber === revisionNumber) : null
    if (revisionNumber && !rev) throw new NotFoundException('Quotation revision not found')

    const key = rev ? rev.pdfStorageKey : q.pdfStorageKey
    const revNum = rev ? rev.revisionNumber : q.currentRevision
    const langTag = languageOverride === 'EN_AR' ? '-EN-AR' : ''
    const fileName = `${q.quoteNumber}-Rev${revNum}${mode === 'compact' ? '-1Page' : ''}${langTag}.pdf`
    if (mode === 'brochure' && !languageOverride && key) {
      try {
        const file = await this.media.read(key)
        return { buffer: file.buffer, fileName }
      } catch {
        // fallback to fresh render if local file was pruned
      }
    }
    const items = (rev ? rev.items : q.items) as unknown as QuotationPdfItem[]
    const pageIds = mode === 'compact' ? [] : (rev ? rev.attachmentPageIds : q.attachmentPageIds)
    const { pages: attachmentPages } = await this.resolveAttachmentPages(orgId, pageIds)
    const rendered = await this.generateAndStorePdf(orgId, { ...q, ...(rev || {}) }, revNum, items, attachmentPages, mode, languageOverride)
    return { buffer: rendered.buffer, fileName }
  }

  async sendViaWhatsApp(orgId: string, id: string, conversationId: string | undefined, userId: string, scopedAgentId?: string) {
    if (!this.messages) throw new BadRequestException('Messaging service unavailable')
    const q = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
    })
    if (!q) throw new NotFoundException('Quotation not found')
    if (q.status === 'PENDING_APPROVAL') throw new BadRequestException('This quotation requires CEO discount approval before sending')
    if (q.status === 'REJECTED') throw new BadRequestException('Rejected quotations cannot be sent; create a new revision first')

    let targetConvId = conversationId || q.conversationId || undefined
    if (!targetConvId && q.contactId) {
      const conv = await this.prisma.conversation.findFirst({
        where: { orgId, contactId: q.contactId, channel: 'whatsapp', ...(scopedAgentId ? { assigneeId: scopedAgentId } : {}) },
        orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        select: { id: true },
      })
      targetConvId = conv?.id
    }
    if (!targetConvId) throw new BadRequestException('Select or open a WhatsApp conversation for this customer first')

    const { buffer, fileName } = await this.getPdfBuffer(orgId, id, undefined, scopedAgentId)
    const file = {
      buffer,
      mimetype: 'application/pdf',
      originalname: fileName,
      size: buffer.length,
    } as Express.Multer.File

    const message = await this.messages.sendMedia(
      orgId,
      targetConvId,
      { file, caption: `Quotation ${q.quoteNumber} (Rev ${q.currentRevision}) — Total: ${q.currency} ${q.total.toFixed(2)}` },
      userId,
      { scopedAgentId },
    )
    await this.prisma.quotation.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date(), conversationId: targetConvId },
    })
    return { quotationId: id, conversationId: targetConvId, message }
  }

  async sendViaEmail(orgId: string, id: string, toEmailOverride: string | undefined, _userId: string, scopedAgentId?: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id, orgId, ...(scopedAgentId ? { createdById: scopedAgentId } : {}) },
      include: {
        org: { select: { name: true } },
        contact: { select: { name: true, email: true } },
      },
    })
    if (!q) throw new NotFoundException('Quotation not found')
    if (q.status === 'PENDING_APPROVAL') throw new BadRequestException('This quotation requires CEO discount approval before sending')
    if (q.status === 'REJECTED') throw new BadRequestException('Rejected quotations cannot be sent; create a new revision first')

    const toEmail = String(toEmailOverride || q.contact?.email || '').trim().toLowerCase()
    if (!toEmail || !toEmail.includes('@')) {
      throw new BadRequestException('Customer email address is required to send quotation via email')
    }

    const { buffer, fileName } = await this.getPdfBuffer(orgId, id, undefined, scopedAgentId)
    const companyName = q.org?.name || 'MYAN Group'
    const customerName = q.contact?.name || 'Valued Customer'
    const subject = `Commercial Quotation ${q.quoteNumber} (Rev ${q.currentRevision}) — ${companyName}`
    const bodyText = [
      `Dear ${customerName},`,
      '',
      `Please find attached our commercial quotation ${q.quoteNumber} (Revision ${q.currentRevision}).`,
      `Grand Total: ${q.currency} ${q.total.toFixed(2)}`,
      q.validUntil ? `Valid Until: ${new Date(q.validUntil).toISOString().slice(0, 10)}` : '',
      '',
      `Best regards,`,
      companyName,
    ].filter(Boolean).join('\n')

    const bodyHtml = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827">
      <p>Dear ${escapeHtml(customerName)},</p>
      <p>Please find attached our commercial quotation <strong>${escapeHtml(q.quoteNumber)}</strong> (Revision ${q.currentRevision}).</p>
      <p><strong>Grand Total:</strong> ${escapeHtml(q.currency)} ${q.total.toFixed(2)}</p>
      <p>Best regards,<br>${escapeHtml(companyName)}</p>
    </div>`

    let sent: { messageId: string }
    if (this.mailbox) {
      sent = await this.mailbox.sendEmailViaOrgMailbox(orgId, {
        to: toEmail,
        subject,
        bodyText,
        bodyHtml,
        attachments: [{ filename: fileName, content: buffer, contentType: 'application/pdf' }],
      })
    } else if (this.email) {
      sent = await this.email.sendEmail({
        to: toEmail,
        subject,
        html: bodyHtml,
        text: bodyText,
        attachments: [{ filename: fileName, content: buffer, contentType: 'application/pdf' }],
      })
    } else {
      throw new BadRequestException('Email delivery service unavailable')
    }

    await this.prisma.quotation.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date() },
    })
    return { quotationId: id, email: toEmail, messageId: sent.messageId }
  }

  async sendMultiChannel(
    orgId: string,
    id: string,
    body: { channel?: string; conversationId?: string; email?: string },
    userId: string,
    scopedAgentId?: string,
  ) {
    const channel = String(body?.channel || 'whatsapp').toLowerCase()
    if (!['whatsapp', 'email', 'both'].includes(channel)) {
      throw new BadRequestException('Channel must be whatsapp, email, or both')
    }
    const result: Record<string, any> = { quotationId: id, channel }
    if (channel === 'whatsapp' || channel === 'both') {
      result.whatsapp = await this.sendViaWhatsApp(orgId, id, body?.conversationId, userId, scopedAgentId)
    }
    if (channel === 'email' || channel === 'both') {
      result.email = await this.sendViaEmail(orgId, id, body?.email, userId, scopedAgentId)
    }
    return result
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.quotation.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('Quotation not found')
    return { message: 'Quotation deleted' }
  }
}
