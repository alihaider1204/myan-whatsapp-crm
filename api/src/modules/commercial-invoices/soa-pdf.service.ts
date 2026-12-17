import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { amountInWords } from '../quotations/quotation-pdf.service'
import { registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'
import { encodeFtaZatcaTlvBase64, generateQrPngBuffer } from './uae-einvoice.util'
import type { AgingBuckets, StatementLedgerRow } from './finance-ledger.util'

export interface SoaPdfInput {
  language?: 'EN' | 'EN_AR'
  currency: string
  fromDate: string
  toDate: string
  org: {
    name: string
    trn?: string | null
    tradeLicenseNumber?: string | null
    phone?: string | null
    email?: string | null
    address?: string | null
    bankDetails?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  customer: {
    name: string
    company?: string | null
    phone?: string | null
    email?: string | null
    trn?: string | null
    address?: string | null
    creditLimit?: number
  }
  openingBalance: number
  totalDebits: number
  totalCredits: number
  closingBalance: number
  aging: AgingBuckets
  rows: StatementLedgerRow[]
  holdingPdcs?: Array<{ chequeNumber: string; bankName: string; maturityDate: string; amount: number }>
}

export interface CreditNotePdfInput {
  language?: 'EN' | 'EN_AR'
  creditNoteNumber: string
  invoiceNumber: string
  issueDate: Date | string
  currency: string
  status: string
  reason: string
  notes?: string | null
  subtotal: number
  vatRate: number
  vatAmount: number
  total: number
  org: {
    name: string
    trn?: string | null
    tradeLicenseNumber?: string | null
    phone?: string | null
    email?: string | null
    address?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  customer: {
    name?: string | null
    company?: string | null
    phone?: string | null
    email?: string | null
    trn?: string | null
    address?: string | null
  }
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d?: Date | string | null) {
  if (!d) return '—'
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

@Injectable()
export class SoaPdfService {
  renderSoa(input: SoaPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 80
      const hasArabic = input.language === 'EN_AR' && registerArabicFonts(doc)

      // Header Banner
      doc.rect(0, 0, pageW, hasArabic ? 82 : 72).fill(primary)
      doc.rect(0, hasArabic ? 82 : 72, pageW, 4).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14.5).text(input.org.name || 'Company', 40, 15, { width: contentW - 210 })
      const meta = [input.org.trn ? `TRN: ${input.org.trn}` : null, input.org.phone, input.org.email].filter(Boolean).join('  ·  ')
      if (meta) doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8).text(meta, 40, 35, { width: contentW - 210 })
      if (input.org.address) doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(input.org.address, 40, 48, { width: contentW - 210 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13).text('STATEMENT OF ACCOUNT', pageW - 245, 15, { width: 205, align: 'right' })
      if (hasArabic) {
        doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(10.5).text(shapeArabicForPdf('كشف حساب العميل'), pageW - 245, 31, { width: 205, align: 'right' })
      }
      doc.fillColor('#E2E8F0').font('Helvetica').fontSize(8.5).text(`${input.fromDate} to ${input.toDate}`, pageW - 245, hasArabic ? 51 : 36, { width: 205, align: 'right' })

      // Customer + Account Summary Grid
      let y = hasArabic ? 98 : 90
      const leftW = contentW * 0.54
      doc.roundedRect(40, y, leftW, 78, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('ACCOUNT HOLDER', 50, y + 8)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(input.customer.company || input.customer.name, 50, y + 20, { width: leftW - 20 })
      const cMeta = [
        input.customer.company && input.customer.name ? `Attn: ${input.customer.name}` : null,
        input.customer.trn ? `TRN: ${input.customer.trn}` : null,
        [input.customer.phone, input.customer.email].filter(Boolean).join('  ·  ') || null,
        input.customer.creditLimit && input.customer.creditLimit > 0 ? `Credit Limit: ${fmtMoney(input.customer.creditLimit, input.currency)}` : null,
      ].filter(Boolean)
      doc.fillColor('#334155').font('Helvetica').fontSize(8).text(cMeta.join('\n'), 50, y + 34, { width: leftW - 20, lineGap: 1.5 })

      const rightX = 40 + contentW * 0.56
      const rightW = contentW * 0.44
      doc.roundedRect(rightX, y, rightW, 78, 6).fillAndStroke('#FFFFFF', '#E2E8F0')
      const sumRows: Array<[string, string, boolean?]> = [
        ['Opening Balance', fmtMoney(input.openingBalance, input.currency)],
        ['Total Invoiced (Debit)', fmtMoney(input.totalDebits, input.currency)],
        ['Payments & Credits', fmtMoney(input.totalCredits, input.currency)],
        ['Closing Balance Due', fmtMoney(input.closingBalance, input.currency), true],
      ]
      let sy = y + 9
      for (const [k, v, bold] of sumRows) {
        doc.fillColor(bold ? primary : '#64748B').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 8.5 : 8).text(k, rightX + 10, sy, { width: 105 })
        doc.fillColor(bold ? (input.closingBalance > 0 ? '#DC2626' : '#059669') : '#0F172A').font('Helvetica-Bold').fontSize(bold ? 9 : 8)
          .text(v, rightX + 110, sy, { width: rightW - 120, align: 'right' })
        sy += 16
      }

      // AR Aging Strip (0-30 / 31-60 / 61-90 / 90+)
      y += 90
      const buckets: Array<[string, number, string]> = [
        ['0–30 Days', input.aging.days0to30, '#0F172A'],
        ['31–60 Days', input.aging.days31to60, '#D97706'],
        ['61–90 Days', input.aging.days61to90, '#EA580C'],
        ['90+ Days', input.aging.days90plus, '#DC2626'],
        ['Total Due', input.aging.totalOutstanding, primary],
      ]
      const bw = (contentW - 16) / 5
      buckets.forEach(([lbl, amt, col], i) => {
        const bx = 40 + i * (bw + 4)
        doc.roundedRect(bx, y, bw, 36, 4).fillAndStroke(i === 4 ? '#ECFDF5' : '#F8FAFC', i === 4 ? '#A7F3D0' : '#E2E8F0')
        doc.fillColor('#64748B').font('Helvetica').fontSize(7).text(lbl, bx + 6, y + 6, { width: bw - 12 })
        doc.fillColor(amt > 0 ? col : '#64748B').font('Helvetica-Bold').fontSize(8.5).text(fmtMoney(amt, input.currency), bx + 6, y + 18, { width: bw - 12 })
      })

      // Ledger Table
      y += 48
      const drawTableHeader = (ty: number) => {
        doc.rect(40, ty, contentW, 22).fill(primary)
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5)
        doc.text('DATE', 46, ty + 7, { width: 62 })
        doc.text('REFERENCE', 110, ty + 7, { width: 88 })
        doc.text('DESCRIPTION', 200, ty + 7, { width: 132 })
        doc.text('DEBIT', 334, ty + 7, { width: 68, align: 'right' })
        doc.text('CREDIT', 404, ty + 7, { width: 68, align: 'right' })
        doc.text('BALANCE', 474, ty + 7, { width: 76, align: 'right' })
        return ty + 22
      }
      y = drawTableHeader(y)

      // Opening Balance Row
      doc.rect(40, y, contentW, 20).fill('#F1F5F9')
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8)
      doc.text(input.fromDate, 46, y + 6, { width: 62 })
      doc.text('OPENING', 110, y + 6, { width: 88 })
      doc.text('Balance brought forward', 200, y + 6, { width: 132 })
      doc.text(fmtMoney(input.openingBalance, input.currency), 474, y + 6, { width: 76, align: 'right' })
      y += 20

      for (let i = 0; i < input.rows.length; i++) {
        const r = input.rows[i]
        if (y > pageH - 120) {
          doc.addPage()
          y = drawTableHeader(44)
        }
        if (i % 2 === 1) doc.rect(40, y, contentW, 20).fill('#F8FAFC')
        doc.fillColor('#0F172A').font('Helvetica').fontSize(7.8)
        doc.text(r.isoDate, 46, y + 6, { width: 62 })
        doc.font('Helvetica-Bold').text(r.reference.slice(0, 18), 110, y + 6, { width: 88 })
        doc.font('Helvetica').text(r.description.slice(0, 32), 200, y + 6, { width: 132 })
        doc.text(r.debit > 0 ? r.debit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—', 334, y + 6, { width: 68, align: 'right' })
        doc.fillColor('#059669').text(r.credit > 0 ? r.credit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—', 404, y + 6, { width: 68, align: 'right' })
        doc.fillColor('#0F172A').font('Helvetica-Bold').text(r.runningBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }), 474, y + 6, { width: 76, align: 'right' })
        doc.moveTo(40, y + 20).lineTo(pageW - 40, y + 20).strokeColor('#E2E8F0').lineWidth(0.4).stroke()
        y += 20
      }

      // Closing Balance Row
      y += 8
      doc.roundedRect(40, y, contentW, 26, 5).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text('CLOSING BALANCE DUE', 52, y + 8)
      doc.text(fmtMoney(input.closingBalance, input.currency), pageW - 220, y + 8, { width: 168, align: 'right' })
      y += 34

      // Post-Dated Cheques Held (if any)
      if (input.holdingPdcs && input.holdingPdcs.length > 0 && y < pageH - 130) {
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('POST-DATED CHEQUES ON HAND (PENDING CLEARANCE)', 40, y)
        y += 13
        for (const p of input.holdingPdcs.slice(0, 5)) {
          doc.fillColor('#334155').font('Helvetica').fontSize(8).text(
            `Cheque #${p.chequeNumber} (${p.bankName})  ·  Maturity: ${fmtDate(p.maturityDate)}  —  ${fmtMoney(p.amount, input.currency)}`,
            40,
            y,
          )
          y += 12
        }
        y += 8
      }

      if (input.org.bankDetails && y < pageH - 90) {
        doc.roundedRect(40, y, contentW, 56, 5).fillAndStroke('#F8FAFC', '#E2E8F0')
        doc.fillColor('#059669').font('Helvetica-Bold').fontSize(7.5).text('BANK REMITTANCE DETAILS', 50, y + 7)
        doc.fillColor('#334155').font('Helvetica').fontSize(8).text(input.org.bankDetails, 50, y + 19, { width: contentW - 20 })
      }

      const range = doc.bufferedPageRange()
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `${input.org.name}  ·  Statement of Account  ·  Page ${i + 1} of ${range.count}`,
          40,
          pageH - 26,
          { width: contentW, align: 'center' },
        )
      }

      doc.end()
    })
  }

  async renderCreditNote(input: CreditNotePdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    let qrPng: Buffer | null = null
    try {
      const tlv = encodeFtaZatcaTlvBase64({
        sellerName: input.org.name || 'Company',
        sellerTrn: input.org.trn || '',
        timestampIso: new Date(input.issueDate || Date.now()).toISOString(),
        totalWithVat: input.total,
        vatAmount: input.vatAmount,
      })
      qrPng = await generateQrPngBuffer(tlv, 132)
    } catch {
      qrPng = null
    }

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42 })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 84
      const hasArabic = input.language === 'EN_AR' && registerArabicFonts(doc)

      doc.rect(0, 0, pageW, hasArabic ? 82 : 72).fill(primary)
      doc.rect(0, hasArabic ? 82 : 72, pageW, 4).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14.5).text(input.org.name || 'Company', 42, 15, { width: contentW - 210 })
      const meta = [input.org.trn ? `TRN: ${input.org.trn}` : null, input.org.tradeLicenseNumber ? `License: ${input.org.tradeLicenseNumber}` : null, input.org.phone].filter(Boolean).join('  ·  ')
      if (meta) doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8).text(meta, 42, 35, { width: contentW - 210 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13.5).text('TAX CREDIT NOTE', pageW - 242, 15, { width: 200, align: 'right' })
      if (hasArabic) {
        doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(11).text(shapeArabicForPdf('إشعار دائن ضريبي'), pageW - 242, 31, { width: 200, align: 'right' })
      }
      doc.fillColor('#E2E8F0').font('Helvetica-Bold').fontSize(9.5).text(input.creditNoteNumber, pageW - 242, hasArabic ? 50 : 37, { width: 200, align: 'right' })
      doc.fillColor(input.status === 'VOID' ? '#F87171' : '#34D399').font('Helvetica-Bold').fontSize(8).text(`STATUS: ${input.status}`, pageW - 242, hasArabic ? 64 : 52, { width: 200, align: 'right' })

      let y = hasArabic ? 100 : 92
      doc.roundedRect(42, y, contentW, 82, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('CREDIT ISSUED TO', 52, y + 9)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(input.customer.company || input.customer.name || 'Customer', 52, y + 22, { width: contentW * 0.52 })
      const cInfo = [
        input.customer.trn ? `Customer TRN: ${input.customer.trn}` : null,
        [input.customer.phone, input.customer.email].filter(Boolean).join(' · ') || null,
        input.customer.address || null,
      ].filter(Boolean)
      doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(cInfo.join('\n'), 52, y + 37, { width: contentW * 0.52 })

      const rx = 42 + contentW * 0.56
      doc.fillColor('#64748B').font('Helvetica').fontSize(8.2)
        .text(`Original Invoice:  ${input.invoiceNumber}`, rx, y + 18)
        .text(`Issue Date:  ${fmtDate(input.issueDate)}`, rx, y + 34)
        .text(`Reason:  ${input.reason.replace(/_/g, ' ')}`, rx, y + 50)

      y += 98
      doc.rect(42, y, contentW, 24).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.2)
      doc.text('CREDIT DESCRIPTION', 52, y + 8, { width: 240 })
      doc.text('EXCL. VAT', 298, y + 8, { width: 75, align: 'right' })
      doc.text(`VAT (${input.vatRate}%)`, 380, y + 8, { width: 65, align: 'right' })
      doc.text('TOTAL CREDIT', 450, y + 8, { width: 92, align: 'right' })
      y += 24

      doc.rect(42, y, contentW, 34).fillAndStroke('#FFFFFF', '#E2E8F0')
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(
        `Credit adjustment against Tax Invoice ${input.invoiceNumber} (${input.reason.replace(/_/g, ' ')})`,
        52,
        y + 8,
        { width: 240 },
      )
      doc.font('Helvetica').fontSize(8.5)
        .text(fmtMoney(input.subtotal, input.currency), 298, y + 11, { width: 75, align: 'right' })
        .text(fmtMoney(input.vatAmount, input.currency), 380, y + 11, { width: 65, align: 'right' })
        .font('Helvetica-Bold')
        .text(fmtMoney(input.total, input.currency), 450, y + 11, { width: 92, align: 'right' })
      y += 48

      const qrBoxW = qrPng ? 84 : 0
      const wordsBoxW = qrPng ? contentW - qrBoxW - 12 : contentW
      doc.roundedRect(42, y, wordsBoxW, 56, 5).fillAndStroke('#ECFDF5', '#A7F3D0')
      doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(8).text('CREDIT AMOUNT IN WORDS', 52, y + 7)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.8).text(amountInWords(input.total, input.currency), 52, y + 20, { width: wordsBoxW - 20 })
      if (qrPng) {
        const qx = 42 + wordsBoxW + 12
        doc.roundedRect(qx, y, qrBoxW, 92, 5).fillAndStroke('#FFFFFF', '#CBD5E1')
        doc.image(qrPng, qx + 8, y + 6, { width: 68, height: 68 })
        doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.2).text('UAE e-Credit QR', qx + 2, y + 77, { width: qrBoxW - 4, align: 'center' })
      }
      y += qrPng ? 104 : 66

      if (input.notes) {
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(`Remarks: ${input.notes}`, 42, y, { width: contentW })
      }

      doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
        `${input.org.name}  ·  UAE FTA Compliant Tax Credit Note  ·  ${input.creditNoteNumber}`,
        42,
        pageH - 28,
        { width: contentW, align: 'center' },
      )

      doc.end()
    })
  }
}
