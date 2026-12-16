import { Injectable, Logger } from '@nestjs/common'
import axios from 'axios'
import * as PDFDocument from 'pdfkit'
import { assertSafeUrl } from '../../common/utils/safe-url.util'
import { AR_LABELS, registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'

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
  vatRate?: number
  vatAmount?: number
  netAmount?: number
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
  tradeLicenseNumber?: string | null
  trn?: string | null
  companyPhone?: string | null
  companyEmail?: string | null
  companyAddress?: string | null
  bankDetails?: string | null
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
  totalExclVat?: number
  vatAmount?: number
  total: number
  paymentTerms?: string | null
  notes?: string | null
  mode?: 'brochure' | 'compact'
  language?: 'EN' | 'EN_AR'
  customer?: {
    name?: string | null
    company?: string | null
    phone?: string | null
    email?: string | null
    trn?: string | null
    address?: string | null
    city?: string | null
    country?: string | null
  } | null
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

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion', 'Quadrillion']

function integerToWords(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return 'Zero'
  let num = Math.floor(n)
  const parts: string[] = []
  let scaleIdx = 0
  while (num > 0 && scaleIdx < SCALES.length) {
    const chunk = num % 1000
    if (chunk > 0) {
      const words: string[] = []
      const h = Math.floor(chunk / 100)
      const rem = chunk % 100
      if (h > 0) words.push(`${ONES[h]} Hundred`)
      if (rem >= 20) {
        words.push(TENS[Math.floor(rem / 10)])
        if (rem % 10 > 0) words.push(ONES[rem % 10])
      } else if (rem > 0) {
        words.push(ONES[rem])
      }
      if (SCALES[scaleIdx]) words.push(SCALES[scaleIdx])
      parts.unshift(words.join(' '))
    }
    num = Math.floor(num / 1000)
    scaleIdx++
  }
  return parts.join(' ') || String(Math.floor(n))
}

const CURRENCY_WORD_MAP: Record<string, { major: string; minor: string }> = {
  AED: { major: 'UAE Dirhams', minor: 'Fils' },
  SAR: { major: 'Saudi Riyals', minor: 'Halalas' },
  OMR: { major: 'Omani Rials', minor: 'Baisa' },
  PKR: { major: 'Pakistani Rupees', minor: 'Paisa' },
  USD: { major: 'US Dollars', minor: 'Cents' },
  EUR: { major: 'Euros', minor: 'Cents' },
  GBP: { major: 'Pounds Sterling', minor: 'Pence' },
  QAR: { major: 'Qatari Riyals', minor: 'Dirhams' },
  KWD: { major: 'Kuwaiti Dinars', minor: 'Fils' },
  BHD: { major: 'Bahraini Dinars', minor: 'Fils' },
}

export function amountInWords(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) && amount > 0 ? Number(amount) : 0
  const totalMinor = Math.round(safe * 100)
  const whole = Math.floor(totalMinor / 100)
  const frac = totalMinor % 100
  const meta = CURRENCY_WORD_MAP[currency.toUpperCase()] || { major: currency.toUpperCase(), minor: 'Subunits' }
  const wholeWords = integerToWords(whole)
  if (frac > 0) {
    return `${meta.major} ${wholeWords} and ${integerToWords(frac)} ${meta.minor} Only`
  }
  return `${meta.major} ${wholeWords} Only`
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

  async render(rawInput: QuotationPdfInput): Promise<Buffer> {
    const input: QuotationPdfInput = {
      ...rawInput,
      template: rawInput.template || {
        companyDisplayName: 'Company Quotation',
        primaryColor: '#0F172A',
        accentColor: '#D97706',
        coverTitle: 'QUOTATION',
        termsAndConditions: 'Standard terms and conditions apply.',
        backCoverTitle: 'Thank You For Your Business',
      },
    }
    const primary = safeColor(input.template.primaryColor, '#0F172A')
    const accent = safeColor(input.template.accentColor, '#D97706')
    const isCompact = input.mode === 'compact'
    const vatAmount = Number(input.vatAmount ?? 0)
    const hasVat = vatAmount > 0 || input.items.some(i => Number(i.vatRate || 0) > 0)
    const totalExclVat = input.totalExclVat != null && input.totalExclVat > 0
      ? Number(input.totalExclVat)
      : Number(Math.max(0, input.subtotal - input.discountAmount).toFixed(2))

    // Pre-fetch logo and (for brochure mode) item photos
    const logoBuf = await this.fetchImage(input.template.logoUrl)
    const itemImages = isCompact
      ? []
      : await Promise.all(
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
      const hasArabic = input.language === 'EN_AR' && registerArabicFonts(doc)

      const drawHeaderBar = (title: string) => {
        doc.save()
        doc.rect(0, 0, pageW, 56).fill(primary)
        doc.rect(0, 56, pageW, 4).fill(accent)
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text(input.template.companyDisplayName, 48, 20, { width: contentW - 140 })
        doc.font('Helvetica').fontSize(10).text(`${input.quoteNumber} · Rev ${input.revisionNumber}`, pageW - 188, 22, { width: 140, align: 'right' })
        doc.restore()
        doc.y = 76
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(15).text(title, 48, doc.y)
        doc.moveDown(0.4)
      }

      const drawPriceTableAndTotals = (startY: number) => {
        const tableY = startY
        const tableHeadH = hasArabic ? 32 : 24
        doc.rect(48, tableY, contentW, tableHeadH).fill(primary)
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9)
        if (hasVat) {
          doc.text('#', 54, tableY + 6, { width: 18 })
          doc.text('Equipment / Item', 74, tableY + 6, { width: 175 })
          doc.text('Qty', 252, tableY + 6, { width: 30, align: 'right' })
          doc.text('Unit Price', 286, tableY + 6, { width: 72, align: 'right' })
          doc.text('VAT', 362, tableY + 6, { width: 58, align: 'right' })
          doc.text('Net Total', 424, tableY + 6, { width: 118, align: 'right' })
          if (hasArabic) {
            doc.fillColor('#CBD5E1').font('Arabic').fontSize(7.5)
            doc.text(shapeArabicForPdf(AR_LABELS.DESCRIPTION), 74, tableY + 18, { width: 175 })
            doc.text(shapeArabicForPdf(AR_LABELS.QTY), 252, tableY + 18, { width: 30, align: 'right' })
            doc.text(shapeArabicForPdf(AR_LABELS.UNIT_PRICE), 286, tableY + 18, { width: 72, align: 'right' })
            doc.text(shapeArabicForPdf(AR_LABELS.VAT), 362, tableY + 18, { width: 58, align: 'right' })
            doc.text(shapeArabicForPdf(AR_LABELS.TOTAL), 424, tableY + 18, { width: 118, align: 'right' })
          }
        } else {
          doc.text('#', 56, tableY + 6, { width: 24 })
          doc.text('Equipment / Description', 82, tableY + 6, { width: 225 })
          doc.text('Qty', 310, tableY + 6, { width: 40, align: 'right' })
          doc.text('Unit Price', 356, tableY + 6, { width: 90, align: 'right' })
          doc.text('Line Total', 450, tableY + 6, { width: 90, align: 'right' })
          if (hasArabic) {
            doc.fillColor('#CBD5E1').font('Arabic').fontSize(7.5)
            doc.text(shapeArabicForPdf(AR_LABELS.DESCRIPTION), 82, tableY + 18, { width: 225 })
            doc.text(shapeArabicForPdf(AR_LABELS.QTY), 310, tableY + 18, { width: 40, align: 'right' })
            doc.text(shapeArabicForPdf(AR_LABELS.UNIT_PRICE), 356, tableY + 18, { width: 90, align: 'right' })
            doc.text(shapeArabicForPdf(AR_LABELS.TOTAL), 450, tableY + 18, { width: 90, align: 'right' })
          }
        }

        let y = tableY + tableHeadH
        input.items.forEach((item, idx) => {
          if (y > pageH - 170) {
            doc.addPage()
            drawHeaderBar('Commercial Price Schedule (cont.)')
            y = doc.y + 8
          }
          if (idx % 2 === 1) doc.rect(48, y, contentW, 28).fill('#F8FAFC')
          doc.fillColor('#0F172A').font('Helvetica').fontSize(9)
          if (hasVat) {
            const iVatRate = Number(item.vatRate ?? 0)
            const iVatAmt = Number(item.vatAmount ?? 0)
            const iNet = Number(item.netAmount ?? item.lineTotal + iVatAmt)
            doc.text(String(idx + 1), 54, y + 8, { width: 18 })
            doc.font('Helvetica-Bold').text(item.name, 74, y + 6, { width: 175, ellipsis: true })
            if (item.sku) doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(item.sku, 74, y + 17, { width: 175 })
            doc.fillColor('#0F172A').font('Helvetica').fontSize(9)
            doc.text(String(item.quantity), 252, y + 8, { width: 30, align: 'right' })
            doc.text(money(input.currency, item.unitPrice), 286, y + 8, { width: 72, align: 'right' })
            doc.text(iVatRate > 0 ? `${iVatRate}%` : '0%', 362, y + 8, { width: 58, align: 'right' })
            doc.font('Helvetica-Bold').text(money(input.currency, iNet), 424, y + 8, { width: 118, align: 'right' })
          } else {
            doc.text(String(idx + 1), 56, y + 8, { width: 24 })
            doc.font('Helvetica-Bold').text(item.name, 82, y + 6, { width: 225, ellipsis: true })
            if (item.sku) doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(item.sku, 82, y + 17, { width: 225 })
            doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5)
            doc.text(String(item.quantity), 310, y + 8, { width: 40, align: 'right' })
            doc.text(money(input.currency, item.unitPrice), 356, y + 8, { width: 90, align: 'right' })
            doc.font('Helvetica-Bold').text(money(input.currency, item.lineTotal), 450, y + 8, { width: 90, align: 'right' })
          }
          y += 28
        })

        // Totals + Amount in Words + Payment Terms / Bank Details block
        y += 12
        const rowsInBox = 2 + (input.discountAmount > 0 ? 1 : 0) + (hasVat ? 2 : 0)
        const totalsH = 22 + rowsInBox * 20
        if (y + totalsH + 70 > pageH - 48) {
          doc.addPage()
          drawHeaderBar('Commercial Summary')
          y = doc.y + 10
        }

        // Left side: Amount in words & Payment terms
        const leftW = contentW - 255
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('AMOUNT IN WORDS', 48, y + 2, { width: leftW })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(amountInWords(input.total, input.currency), 48, y + 15, { width: leftW })
        let leftY = doc.y + 10
        if (input.paymentTerms) {
          doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('PAYMENT TERMS', 48, leftY, { width: leftW })
          doc.fillColor('#334155').font('Helvetica').fontSize(9).text(input.paymentTerms, 48, leftY + 13, { width: leftW })
          leftY = doc.y + 8
        }
        if (input.notes) {
          doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('NOTES', 48, leftY, { width: leftW })
          doc.fillColor('#334155').font('Helvetica').fontSize(9).text(input.notes, 48, leftY + 13, { width: leftW })
          leftY = doc.y + 8
        }

        // Right side: Totals box
        const boxW = 248
        const boxX = pageW - 48 - boxW
        const rowStep = hasArabic ? 23 : 19
        const dynTotalsH = 26 + rowsInBox * rowStep
        doc.roundedRect(boxX, y, boxW, dynTotalsH, 6).fillAndStroke('#F8FAFC', '#CBD5E1')
        let ry = y + 10
        const drawTotRow = (label: string, arLabel: string, val: string, col = '#475569', valCol = '#0F172A') => {
          doc.fillColor(col).font('Helvetica').fontSize(hasArabic ? 8.5 : 9.5).text(label, boxX + 12, ry)
          if (hasArabic) {
            doc.fillColor('#64748B').font('Arabic').fontSize(7).text(shapeArabicForPdf(arLabel), boxX + 12, ry + 10)
          }
          doc.fillColor(valCol).font('Helvetica-Bold').fontSize(9.5).text(val, boxX + 12, ry + (hasArabic ? 3 : 0), { width: boxW - 24, align: 'right' })
          ry += rowStep
        }
        drawTotRow('Subtotal', AR_LABELS.SUBTOTAL, money(input.currency, input.subtotal))
        if (input.discountAmount > 0) {
          drawTotRow(`Discount (${input.discountPercent}%)`, AR_LABELS.DISCOUNT, `- ${money(input.currency, input.discountAmount)}`, '#B45309', '#B45309')
        }
        if (hasVat) {
          drawTotRow('Total Excl. VAT', AR_LABELS.TOTAL_EXCL_VAT, money(input.currency, totalExclVat))
          drawTotRow('VAT Amount', AR_LABELS.VAT_TOTAL, money(input.currency, vatAmount))
        }
        doc.moveTo(boxX + 12, ry - 4).lineTo(boxX + boxW - 12, ry - 4).strokeColor('#CBD5E1').stroke()
        ry += 4
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(hasArabic ? 9.5 : 11).text(hasVat ? 'GRAND TOTAL (INCL. VAT)' : 'GRAND TOTAL', boxX + 12, ry)
        if (hasArabic) {
          doc.fillColor(accent).font('Arabic-Bold').fontSize(8).text(shapeArabicForPdf(AR_LABELS.GRAND_TOTAL), boxX + 12, ry + 11)
        }
        doc.fillColor(primary).font('Helvetica-Bold').fontSize(11).text(money(input.currency, input.total), boxX + 12, ry + (hasArabic ? 3 : 0), { width: boxW - 24, align: 'right' })

        let bottomY = Math.max(leftY, y + dynTotalsH + 14)

        // Bank details block if configured on company
        if (input.template.bankDetails?.trim()) {
          if (bottomY + 85 > pageH - 48) {
            doc.addPage()
            drawHeaderBar('Banking & Remittance Details')
            bottomY = doc.y + 8
          }
          const bankText = input.template.bankDetails.trim()
          const bankH = Math.max(54, doc.heightOfString(bankText, { width: contentW - 24 }) + 28)
          doc.roundedRect(48, bottomY, contentW, bankH, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
          doc.fillColor(primary).font('Helvetica-Bold').fontSize(8.5).text('BANK DETAILS FOR REMITTANCE', 60, bottomY + 10)
          doc.fillColor('#334155').font('Helvetica').fontSize(9).text(bankText, 60, bottomY + 23, { width: contentW - 24, lineGap: 2 })
          bottomY += bankH + 14
        }

        return bottomY
      }

      if (isCompact) {
        // ── COMPACT 1-PAGE COMMERCIAL QUOTATION ────────────────────
        doc.rect(0, 0, pageW, 92).fill(primary)
        doc.rect(0, 92, pageW, 5).fill(accent)
        let titleX = 48
        if (logoBuf) {
          try {
            doc.image(logoBuf, 48, 18, { fit: [84, 54] })
            titleX = 144
          } catch {
            // ignore malformed image
          }
        }
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(input.template.companyDisplayName, titleX, 20, { width: contentW - (titleX - 48) - 140 })
        const companyMeta = [
          input.template.trn ? `TRN: ${input.template.trn}` : null,
          input.template.tradeLicenseNumber ? `Trade License: ${input.template.tradeLicenseNumber}` : null,
          [input.template.companyPhone, input.template.companyEmail].filter(Boolean).join(' · ') || null,
          input.template.companyAddress || null,
        ].filter(Boolean)
        if (companyMeta.length) {
          doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.5).text(companyMeta.join('  |  '), titleX, 44, { width: contentW - (titleX - 48) - 120 })
        }
        doc.fillColor(accent).font('Helvetica-Bold').fontSize(12).text('QUOTATION', pageW - 178, hasArabic ? 14 : 22, { width: 130, align: 'right' })
        if (hasArabic) {
          doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(11).text(shapeArabicForPdf(AR_LABELS.QUOTATION), pageW - 178, 28, { width: 130, align: 'right' })
        }
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text(`${input.quoteNumber}`, pageW - 178, hasArabic ? 47 : 40, { width: 130, align: 'right' })
        doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.5).text(`Rev ${input.revisionNumber} · ${dateLabel(input.createdAt)}`, pageW - 178, hasArabic ? 62 : 56, { width: 130, align: 'right' })

        // Compact Customer & Quote Info Box
        const infoY = 110
        doc.roundedRect(48, infoY, contentW, 92, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('BILL TO / PREPARED FOR', 60, infoY + 10)
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text(input.customer?.company || input.customer?.name || 'Valued Customer', 60, infoY + 23, { width: 265 })
        const cLines = [
          input.customer?.company && input.customer?.name ? `Attn: ${input.customer.name}` : null,
          [input.customer?.phone, input.customer?.email].filter(Boolean).join(' · ') || null,
          input.customer?.trn ? `TRN: ${input.customer.trn}` : null,
          input.customer?.address || [input.customer?.city, input.customer?.country].filter(Boolean).join(', ') || null,
        ].filter(Boolean) as string[]
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(cLines.join('\n') || '—', 60, doc.y + 2, { width: 265 })

        const c2 = 342
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('QUOTATION SUMMARY', c2, infoY + 10)
        doc.fillColor('#0F172A').font('Helvetica').fontSize(8.5)
          .text(`Date: ${dateLabel(input.createdAt)}`, c2, infoY + 24)
          .text(`Valid Until: ${dateLabel(input.validUntil)}`, c2, infoY + 38)
          .text(`Currency: ${input.currency}`, c2, infoY + 52)
          .text(`Prepared By: ${input.preparedBy || 'Sales Team'}`, c2, infoY + 66)

        const afterTotalsY = drawPriceTableAndTotals(infoY + 106)

        // Authorized signatory footer on compact estimate
        const sigY = Math.min(pageH - 76, Math.max(afterTotalsY + 10, pageH - 108))
        doc.moveTo(pageW - 210, sigY + 22).lineTo(pageW - 48, sigY + 22).strokeColor('#94A3B8').lineWidth(0.75).stroke()
        doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8.5).text('Authorized Signatory', pageW - 210, sigY + 28, { width: 162, align: 'center' })
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(8).text(
          input.template.footerText || `${input.template.companyDisplayName} · Commercial Quotation`,
          48,
          pageH - 36,
          { width: contentW, align: 'center' },
        )
        doc.end()
        return
      }

      // ── FULL MULTI-PAGE BROCHURE MODE ────────────────────────────
      // PAGE 1: COMPANY COVER PAGE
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
      const coverMeta = [
        input.template.trn ? `TRN: ${input.template.trn}` : null,
        input.template.tradeLicenseNumber ? `Trade License: ${input.template.tradeLicenseNumber}` : null,
      ].filter(Boolean)
      if (coverMeta.length) {
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(9.5).text(coverMeta.join('   ·   '), 48, doc.y + 4, { width: contentW })
      }
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(13).text(input.template.coverTitle || 'COMMERCIAL QUOTATION', 48, 212, { width: contentW - 140 })
      if (hasArabic) {
        doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(14).text(shapeArabicForPdf(AR_LABELS.QUOTATION), pageW - 188, 208, { width: 140, align: 'right' })
      }

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(22).text(input.quoteNumber, 48, 290)
      doc.fillColor('#475569').font('Helvetica').fontSize(12).text(`Revision ${input.revisionNumber}`, 48, doc.y + 4)
      if (input.template.coverSubtitle) {
        doc.fillColor('#334155').font('Helvetica').fontSize(11).text(input.template.coverSubtitle, 48, doc.y + 12, { width: contentW })
      }

      // Metadata card
      const cardY = 400
      doc.roundedRect(48, cardY, contentW, 180, 8).lineWidth(1).strokeColor('#E2E8F0').fillAndStroke('#F8FAFC', '#E2E8F0')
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
        input.customer?.trn ? `TRN: ${input.customer.trn}` : null,
        input.customer?.address || [input.customer?.city, input.customer?.country].filter(Boolean).join(', ') || null,
      ].filter(Boolean) as string[]
      doc.fillColor('#475569').font('Helvetica').fontSize(9.5).text(custLines.join('\n') || '—', 66, custNextY, { width: 245 })

      const col2X = 330
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(9).text('QUOTATION DETAILS', col2X, cardY + 18)
      doc.fillColor('#0F172A').font('Helvetica').fontSize(10)
        .text(`Date: ${dateLabel(input.createdAt)}`, col2X, cardY + 36)
        .text(`Valid Until: ${dateLabel(input.validUntil)}`, col2X, cardY + 54)
        .text(`Currency: ${input.currency}`, col2X, cardY + 72)
        .text(`Prepared By: ${input.preparedBy || 'Sales Team'}`, col2X, cardY + 90)
        .text(`Total Value: ${money(input.currency, input.total)}`, col2X, cardY + 108)
      if (input.paymentTerms) {
        doc.fillColor('#475569').font('Helvetica').fontSize(9).text(`Payment: ${input.paymentTerms}`, col2X, cardY + 128, { width: 205 })
      }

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
      drawPriceTableAndTotals(doc.y + 8)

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
      const backLines = [
        input.template.backCoverContact || null,
        input.template.companyAddress || null,
        [input.template.companyPhone, input.template.companyEmail].filter(Boolean).join(' · ') || null,
      ].filter(Boolean)
      if (backLines.length) {
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(10.5).text(
          backLines.join('\n'),
          48,
          pageH / 2 + 40,
          { width: contentW, align: 'center', lineGap: 4 },
        )
      }

      doc.end()
    })
  }
}
