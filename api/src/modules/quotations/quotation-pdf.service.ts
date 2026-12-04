import { Injectable, Logger } from '@nestjs/common'
import axios from 'axios'
import * as PDFDocument from 'pdfkit'
import { assertSafeUrl } from '../../common/utils/safe-url.util'

export interface QuotationPdfSpec {
  label: string
  value: string
}

export interface QuotationPdfItem {
  productId?: string | null
  sku?: string | null
  name: string
  category?: string | null
  description?: string | null
  specs?: QuotationPdfSpec[]
  imageUrls?: string[]
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface QuotationPdfTemplate {
  companyDisplayName: string
  tagline?: string | null
  primaryColor: string
  accentColor: string
  logoUrl?: string | null
  coverTitle: string
  coverSubtitle?: string | null
  termsAndConditions: string
  backCoverTitle: string
  backCoverContact?: string | null
  footerText?: string | null
}

export interface QuotationPdfAttachmentPage {
  id: string
  title: string
  mimeType: string
  buffer: Buffer
}

export interface QuotationPdfInput {
  quoteNumber: string
  revisionNumber: number
  createdAt: Date
  validUntil?: Date | null
  currency: string
  subtotal: number
  discountPercent: number
  discountAmount: number
  total: number
  notes?: string | null
  customer?: { name?: string | null; company?: string | null; phone?: string | null; email?: string | null; city?: string | null; country?: string | null } | null
  preparedBy?: string | null
  template: QuotationPdfTemplate
  items: QuotationPdfItem[]
  attachmentPages?: QuotationPdfAttachmentPage[]
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/

function safeColor(color: string | null | undefined, fallback: string) {
  return color && HEX_RE.test(color) ? color : fallback
}

function money(currency: string, amount: number) {
  return `${currency} ${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function dateLabel(d?: Date | null) {
  if (!d) return '—'
  return new Date(d).toISOString().slice(0, 10)
}

@Injectable()
export class QuotationPdfService {
  private readonly logger = new Logger(QuotationPdfService.name)

  private async fetchImage(url?: string | null): Promise<Buffer | null> {
    if (!url || !/^https?:\/\//i.test(url)) return null
    try {
      await assertSafeUrl(url)
      const res = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: 6000,
        maxContentLength: 5 * 1024 * 1024,
      })
      const ct = String(res.headers['content-type'] || '').toLowerCase()
      if (!ct.includes('png') && !ct.includes('jpeg') && !ct.includes('jpg')) return null
      return Buffer.from(res.data)
    } catch (err: any) {
      this.logger.warn(`Skipping quotation image ${url}: ${err?.message || err}`)
      return null
    }
  }

  async render(input: QuotationPdfInput): Promise<Buffer> {
    const primary = safeColor(input.template.primaryColor, '#0F172A')
    const accent = safeColor(input.template.accentColor, '#D97706')

    // Pre-fetch logo and up to 1 photo per item safely (non-blocking if offline)
    const logoBuf = await this.fetchImage(input.template.logoUrl)
    const itemImages = await Promise.all(
      input.items.map(item => this.fetchImage(Array.isArray(item.imageUrls) ? item.imageUrls[0] : null)),
    )

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 96

      const drawHeaderBar = (title: string) => {
        doc.save()
        doc.rect(0, 0, pageW, 56).fill(primary)
        doc.rect(0, 56, pageW, 4).fill(accent)
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text(input.template.companyDisplayName, 48, 20, { width: contentW - 140 })
        doc.font('Helvetica').fontSize(10).text(`${input.quoteNumber} · Rev ${input.revisionNumber}`, pageW - 188, 22, { width: 140, align: 'right' })
        doc.restore()
        doc.y = 80
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(16).text(title, 48, doc.y)
        doc.moveDown(0.5)
      }

      // ── PAGE 1: COMPANY COVER PAGE ───────────────────────────────
      doc.rect(0, 0, pageW, 250).fill(primary)
      doc.rect(0, 250, pageW, 8).fill(accent)

      if (logoBuf) {
        try {
          doc.image(logoBuf, 48, 38, { fit: [140, 60] })
        } catch {
          // ignore malformed image
        }
      }

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(24).text(input.template.companyDisplayName, 48, logoBuf ? 114 : 74, { width: contentW })
      if (input.template.tagline) {
        doc.fillColor('#CBD5E1').font('Helvetica').fontSize(11).text(input.template.tagline, 48, doc.y + 6, { width: contentW })
      }
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(13).text(input.template.coverTitle || 'COMMERCIAL QUOTATION', 48, 205, { width: contentW })

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(22).text(input.quoteNumber, 48, 295)
      doc.fillColor('#475569').font('Helvetica').fontSize(12).text(`Revision ${input.revisionNumber}`, 48, doc.y + 4)
      if (input.template.coverSubtitle) {
        doc.fillColor('#334155').font('Helvetica').fontSize(11).text(input.template.coverSubtitle, 48, doc.y + 12, { width: contentW })
      }

      // Metadata card
      const cardY = 410
      doc.roundedRect(48, cardY, contentW, 165, 8).lineWidth(1).strokeColor('#E2E8F0').fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(9).text('PREPARED FOR', 66, cardY + 18)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13).text(input.customer?.name || 'Valued Customer', 66, cardY + 34, { width: 245 })
      let custNextY = doc.y + 3
      if (input.customer?.company) {
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(10.5).text(input.customer.company, 66, custNextY, { width: 245 })
        custNextY = doc.y + 4
      }
      const custLines = [
        input.customer?.phone ? `Phone: ${input.customer.phone}` : null,
        input.customer?.email ? `Email: ${input.customer.email}` : null,
        [input.customer?.city, input.customer?.country].filter(Boolean).join(', ') || null,
      ].filter(Boolean) as string[]
      doc.fillColor('#475569').font('Helvetica').fontSize(10).text(custLines.join('\n') || '—', 66, custNextY, { width: 245 })

      const col2X = 330
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(9).text('QUOTATION DETAILS', col2X, cardY + 18)
      doc.fillColor('#0F172A').font('Helvetica').fontSize(10)
        .text(`Date: ${dateLabel(input.createdAt)}`, col2X, cardY + 36)
        .text(`Valid Until: ${dateLabel(input.validUntil)}`, col2X, cardY + 54)
        .text(`Currency: ${input.currency}`, col2X, cardY + 72)
        .text(`Prepared By: ${input.preparedBy || 'Sales Team'}`, col2X, cardY + 90)
        .text(`Total Value: ${money(input.currency, input.total)}`, col2X, cardY + 108)

      doc.fillColor('#94A3B8').font('Helvetica').fontSize(9).text(
        input.template.footerText || `${input.template.companyDisplayName} · Confidential Commercial Proposal`,
        48,
        pageH - 60,
        { width: contentW, align: 'center' },
      )

      // ── PAGE 2+: MACHINE PHOTOGRAPHS & TECHNICAL SPECIFICATIONS ──
      if (input.items.length > 0) {
        doc.addPage()
        drawHeaderBar('Equipment Photographs & Technical Specifications')

        input.items.forEach((item, idx) => {
          if (idx > 0 && doc.y > pageH - 260) {
            doc.addPage()
            drawHeaderBar('Equipment Photographs & Technical Specifications (cont.)')
          }

          const startY = doc.y + 6
          doc.fillColor(primary).font('Helvetica-Bold').fontSize(13).text(`${idx + 1}. ${item.name}`, 48, startY, { width: contentW })
          const metaParts = [item.sku ? `SKU: ${item.sku}` : null, item.category || null, `Qty: ${item.quantity}`].filter(Boolean)
          doc.fillColor('#64748B').font('Helvetica').fontSize(9.5).text(metaParts.join('  ·  '), 48, doc.y + 2)

          const imgBuf = itemImages[idx]
          if (imgBuf) {
            if (doc.y > pageH - 200) {
              doc.addPage()
              drawHeaderBar('Equipment Photographs & Technical Specifications (cont.)')
            }
            try {
              const imgY = doc.y + 8
              doc.image(imgBuf, 48, imgY, { fit: [210, 130] })
              doc.y = imgY + 138
            } catch {
              // ignore malformed image
            }
          }

          if (item.description) {
            doc.font('Helvetica').fontSize(10)
            const descHeight = doc.heightOfString(item.description, { width: contentW })
            if (doc.y + Math.min(descHeight, 120) > pageH - 70) {
              doc.addPage()
              drawHeaderBar('Equipment Photographs & Technical Specifications (cont.)')
            }
            doc.fillColor('#334155').font('Helvetica').fontSize(10).text(item.description, 48, doc.y + 6, { width: contentW })
          }

          const specs = Array.isArray(item.specs) ? item.specs.filter(s => s?.label && s?.value) : []
          if (specs.length) {
            doc.moveDown(0.4)
            for (let sIdx = 0; sIdx < specs.length; sIdx++) {
              const labelText = String(specs[sIdx].label)
              const valueText = String(specs[sIdx].value)
              doc.font('Helvetica-Bold').fontSize(9.5)
              const labelH = doc.heightOfString(labelText, { width: 180 })
              doc.font('Helvetica').fontSize(9.5)
              const valH = doc.heightOfString(valueText, { width: contentW - 204 })
              const rowH = Math.max(20, Math.ceil(Math.max(labelH, valH)) + 10)
              if (doc.y + rowH > pageH - 65) {
                doc.addPage()
                drawHeaderBar('Technical Specifications (cont.)')
              }
              const rowY = doc.y
              if (sIdx % 2 === 0) doc.rect(48, rowY, contentW, rowH).fill('#F8FAFC')
              doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9.5).text(labelText, 56, rowY + 5, { width: 180 })
              doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5).text(valueText, 244, rowY + 5, { width: contentW - 204 })
              doc.y = rowY + rowH
            }
          }

          doc.moveDown(1)
          doc.moveTo(48, doc.y).lineTo(pageW - 48, doc.y).strokeColor('#E2E8F0').lineWidth(0.75).stroke()
          doc.moveDown(0.6)
        })
      }

      // ── PRICE PAGE ───────────────────────────────────────────────
      doc.addPage()
      drawHeaderBar('Commercial Price Schedule')

      const tableY = doc.y + 8
      doc.rect(48, tableY, contentW, 24).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5)
      doc.text('#', 56, tableY + 7, { width: 24 })
      doc.text('Equipment / Description', 82, tableY + 7, { width: 225 })
      doc.text('Qty', 310, tableY + 7, { width: 40, align: 'right' })
      doc.text('Unit Price', 356, tableY + 7, { width: 90, align: 'right' })
      doc.text('Line Total', 450, tableY + 7, { width: 90, align: 'right' })

      let y = tableY + 24
      input.items.forEach((item, idx) => {
        if (y > pageH - 150) {
          doc.addPage()
          drawHeaderBar('Commercial Price Schedule (cont.)')
          y = doc.y + 8
        }
        if (idx % 2 === 1) doc.rect(48, y, contentW, 28).fill('#F8FAFC')
        doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5)
        doc.text(String(idx + 1), 56, y + 8, { width: 24 })
        doc.font('Helvetica-Bold').text(item.name, 82, y + 6, { width: 225, ellipsis: true })
        if (item.sku) doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(item.sku, 82, y + 17, { width: 225 })
        doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5)
        doc.text(String(item.quantity), 310, y + 8, { width: 40, align: 'right' })
        doc.text(money(input.currency, item.unitPrice), 356, y + 8, { width: 90, align: 'right' })
        doc.font('Helvetica-Bold').text(money(input.currency, item.lineTotal), 450, y + 8, { width: 90, align: 'right' })
        y += 28
      })

      // Totals block
      y += 14
      const totalsH = input.discountAmount > 0 ? 86 : 64
      if (y + totalsH > pageH - 60) {
        doc.addPage()
        drawHeaderBar('Commercial Price Schedule (cont.)')
        y = doc.y + 12
      }
      const boxX = pageW - 48 - 230
      doc.roundedRect(boxX, y, 230, totalsH, 6).fillAndStroke('#F8FAFC', '#CBD5E1')
      doc.fillColor('#475569').font('Helvetica').fontSize(10).text('Subtotal', boxX + 14, y + 12)
      doc.fillColor('#0F172A').font('Helvetica-Bold').text(money(input.currency, input.subtotal), boxX + 14, y + 12, { width: 202, align: 'right' })

      let totalRowY = y + 34
      if (input.discountAmount > 0) {
        doc.fillColor('#B45309').font('Helvetica').fontSize(10).text(`Discount (${input.discountPercent}%)`, boxX + 14, y + 32)
        doc.font('Helvetica-Bold').text(`- ${money(input.currency, input.discountAmount)}`, boxX + 14, y + 32, { width: 202, align: 'right' })
        totalRowY = y + 56
      }
      doc.moveTo(boxX + 12, totalRowY - 6).lineTo(boxX + 218, totalRowY - 6).strokeColor('#CBD5E1').stroke()
      doc.fillColor(primary).font('Helvetica-Bold').fontSize(11.5).text('GRAND TOTAL', boxX + 14, totalRowY)
      doc.text(money(input.currency, input.total), boxX + 14, totalRowY, { width: 202, align: 'right' })

      if (input.notes) {
        doc.y = y + 110
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(11).text('Notes', 48, doc.y)
        doc.fillColor('#334155').font('Helvetica').fontSize(10).text(input.notes, 48, doc.y + 4, { width: contentW })
      }

      // ── SELECTED COMPANY ATTACHMENT PAGES (IN EXACT USER ORDER) ──
      if (Array.isArray(input.attachmentPages) && input.attachmentPages.length > 0) {
        for (const page of input.attachmentPages) {
          if (!page?.buffer?.length) continue
          try {
            doc.addPage({ size: 'A4', margin: 0 })
            doc.image(page.buffer, 0, 0, { fit: [pageW, pageH], align: 'center', valign: 'center' })
          } catch (err: any) {
            this.logger.warn(`Skipping attachment page ${page.title}: ${err?.message || err}`)
          }
        }
      }

      // ── TERMS & CONDITIONS PAGE ──────────────────────────────────
      doc.addPage()
      drawHeaderBar('Terms & Conditions')
      const terms = input.template.termsAndConditions?.trim() ||
        '1. Validity: This quotation is valid for 15 days from the date of issue.\n2. Payment Terms: 50% advance with confirmed order, 50% prior to delivery.\n3. Delivery: Subject to stock availability and confirmation of advance payment.\n4. Warranty: Standard manufacturer warranty applies as per equipment specification.'
      doc.fillColor('#334155').font('Helvetica').fontSize(10.5).text(terms, 48, doc.y + 8, { width: contentW, lineGap: 6 })

      // ── BACK COVER PAGE ──────────────────────────────────────────
      doc.addPage()
      doc.rect(0, 0, pageW, pageH).fill(primary)
      doc.rect(0, pageH / 2 - 70, pageW, 6).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(24).text(
        input.template.backCoverTitle || 'Thank You for Your Business',
        48,
        pageH / 2 - 40,
        { width: contentW, align: 'center' },
      )
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(12).text(
        input.template.companyDisplayName,
        48,
        pageH / 2 + 8,
        { width: contentW, align: 'center' },
      )
      if (input.template.backCoverContact) {
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(10.5).text(
          input.template.backCoverContact,
          48,
          pageH / 2 + 40,
          { width: contentW, align: 'center', lineGap: 4 },
        )
      }

      doc.end()
    })
  }
}
