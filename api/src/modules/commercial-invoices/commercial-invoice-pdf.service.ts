import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { amountInWords } from '../quotations/quotation-pdf.service'
import { AR_LABELS, registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'
import { convertToAed, encodeFtaZatcaTlvBase64, generateQrPngBuffer, normalizeCurrency, resolveExchangeRateToAed } from './uae-einvoice.util'

export interface CommercialInvoicePdfItem {
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  vatRate: number
  vatAmount: number
  netAmount: number
}

export interface CommercialInvoicePdfInput {
  docType: 'invoice' | 'delivery-note'
  invoiceType: 'TAX_INVOICE' | 'PROFORMA'
  language?: 'EN' | 'EN_AR'
  invoiceNumber: string
  status: string
  currency: string
  exchangeRateToAed?: number
  issueDate: Date
  dueDate?: Date | null
  poNumber?: string | null
  paymentTerms?: string | null
  notes?: string | null
  subtotal: number
  discountAmount: number
  totalExclVat: number
  vatAmount: number
  total: number
  amountPaid: number
  balanceDue: number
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
    name?: string | null
    company?: string | null
    phone?: string | null
    email?: string | null
    trn?: string | null
    address?: string | null
  }
  items: CommercialInvoicePdfItem[]
  payments?: Array<{
    amount: number
    method: string
    reference?: string | null
    paidAt: Date
  }>
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d?: Date | string | null) {
  if (!d) return '—'
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

@Injectable()
export class CommercialInvoicePdfService {
  async render(input: CommercialInvoicePdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    const isDeliveryNote = input.docType === 'delivery-note'
    const docHeading = isDeliveryNote
      ? 'DELIVERY NOTE / PACKING SLIP'
      : input.invoiceType === 'PROFORMA'
        ? 'PROFORMA INVOICE'
        : 'TAX INVOICE'

    const cur = normalizeCurrency(input.currency)
    const fxToAed = resolveExchangeRateToAed(cur, input.exchangeRateToAed)
    let qrPng: Buffer | null = null
    if (!isDeliveryNote && input.invoiceType === 'TAX_INVOICE') {
      try {
        const tlv = encodeFtaZatcaTlvBase64({
          sellerName: input.org.name || 'Company',
          sellerTrn: input.org.trn || '',
          timestampIso: new Date(input.issueDate || Date.now()).toISOString(),
          totalWithVat: cur === 'AED' ? input.total : convertToAed(input.total, fxToAed),
          vatAmount: cur === 'AED' ? input.vatAmount : convertToAed(input.vatAmount, fxToAed),
        })
        qrPng = await generateQrPngBuffer(tlv, 132)
      } catch {
        qrPng = null
      }
    }

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 84
      const hasArabic = input.language === 'EN_AR' && registerArabicFonts(doc)
      const arHeading = isDeliveryNote
        ? AR_LABELS.DELIVERY_NOTE
        : input.invoiceType === 'PROFORMA'
          ? AR_LABELS.PROFORMA_INVOICE
          : AR_LABELS.TAX_INVOICE

      // Header Banner
      doc.rect(0, 0, pageW, hasArabic ? 82 : 74).fill(primary)
      doc.rect(0, hasArabic ? 82 : 74, pageW, 4).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name || 'Company', 42, 16, { width: contentW - 200 })
      const orgMeta = [
        input.org.tradeLicenseNumber ? `License: ${input.org.tradeLicenseNumber}` : null,
        input.org.trn ? `TRN: ${input.org.trn}` : null,
        input.org.phone || null,
        input.org.email || null,
      ].filter(Boolean).join('  ·  ')
      if (orgMeta) {
        doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8).text(orgMeta, 42, 36, { width: contentW - 200 })
      }
      if (input.org.address) {
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(input.org.address, 42, 49, { width: contentW - 200 })
      }

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13.5).text(docHeading, pageW - 240, 14, { width: 198, align: 'right' })
      if (hasArabic) {
        doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(11).text(shapeArabicForPdf(arHeading), pageW - 240, 30, { width: 198, align: 'right' })
      }
      doc.fillColor('#E2E8F0').font('Helvetica-Bold').fontSize(9.5).text(input.invoiceNumber, pageW - 240, hasArabic ? 49 : 38, { width: 198, align: 'right' })

      if (!isDeliveryNote) {
        const statusColor =
          input.status === 'PAID' ? '#10B981' : input.status === 'PARTIAL' ? '#F59E0B' : input.status === 'VOID' ? '#EF4444' : '#94A3B8'
        doc.fillColor(statusColor).font('Helvetica-Bold').fontSize(8.5).text(`STATUS: ${input.status}`, pageW - 240, hasArabic ? 64 : 54, { width: 198, align: 'right' })
      }

      // Bill To & Invoice Metadata Row
      let y = hasArabic ? 100 : 94
      doc.roundedRect(42, y, contentW * 0.56, 86, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text(isDeliveryNote ? 'DELIVER TO' : 'BILL TO', 52, y + 8)
      if (hasArabic) {
        doc.fillColor('#475569').font('Arabic-Bold').fontSize(8).text(
          shapeArabicForPdf(isDeliveryNote ? AR_LABELS.DELIVER_TO : AR_LABELS.BILL_TO),
          52,
          y + 6,
          { width: contentW * 0.56 - 20, align: 'right' },
        )
      }
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(input.customer.company || input.customer.name || 'Customer', 52, y + 20, { width: contentW * 0.56 - 20 })
      const custLines = [
        input.customer.name && input.customer.company ? `Attn: ${input.customer.name}` : null,
        input.customer.trn ? `Customer TRN: ${input.customer.trn}` : null,
        [input.customer.phone, input.customer.email].filter(Boolean).join('  ·  ') || null,
        input.customer.address || null,
      ].filter(Boolean)
      doc.fillColor('#334155').font('Helvetica').fontSize(8.5).text(custLines.join('\n'), 52, y + 36, { width: contentW * 0.56 - 20, lineGap: 2 })

      const metaX = 42 + contentW * 0.58
      const metaW = contentW * 0.42
      doc.roundedRect(metaX, y, metaW, 86, 6).fillAndStroke('#FFFFFF', '#E2E8F0')
      const metaRows: Array<[string, string]> = [
        ['Issue Date', fmtDate(input.issueDate)],
        ...(isDeliveryNote ? [['Reference', input.invoiceNumber] as [string, string]] : [['Due Date', fmtDate(input.dueDate)] as [string, string]]),
        ['PO Number', input.poNumber || '—'],
        ['Payment Terms', (input.paymentTerms || 'Standard').slice(0, 26)],
      ]
      let my = y + 10
      for (const [k, v] of metaRows) {
        doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(k, metaX + 10, my, { width: 80 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(v, metaX + 92, my, { width: metaW - 102, align: 'right' })
        my += 18
      }

      // Items Table
      y += 102
      const tblHeadH = hasArabic ? 32 : 24
      doc.rect(42, y, contentW, tblHeadH).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8)
      if (isDeliveryNote) {
        doc.text('#', 50, y + 7, { width: 24 })
        doc.text('SKU / CODE', 76, y + 7, { width: 100 })
        doc.text('ITEM / MACHINE DESCRIPTION', 180, y + 7, { width: contentW - 230 })
        doc.text('QTY', pageW - 100, y + 7, { width: 50, align: 'right' })
        if (hasArabic) {
          doc.fillColor('#CBD5E1').font('Arabic').fontSize(7.5)
          doc.text(shapeArabicForPdf(AR_LABELS.DESCRIPTION), 180, y + 18, { width: contentW - 230 })
          doc.text(shapeArabicForPdf(AR_LABELS.QTY), pageW - 100, y + 18, { width: 50, align: 'right' })
        }
      } else {
        doc.text('#', 48, y + 7, { width: 20 })
        doc.text('ITEM DESCRIPTION', 70, y + 7, { width: 195 })
        doc.text('QTY', 268, y + 7, { width: 32, align: 'right' })
        doc.text('UNIT PRICE', 304, y + 7, { width: 72, align: 'right' })
        doc.text('VAT %', 380, y + 7, { width: 36, align: 'right' })
        doc.text('VAT AMT', 420, y + 7, { width: 60, align: 'right' })
        doc.text('NET TOTAL', 484, y + 7, { width: 65, align: 'right' })
        if (hasArabic) {
          doc.fillColor('#CBD5E1').font('Arabic').fontSize(7.5)
          doc.text(shapeArabicForPdf(AR_LABELS.DESCRIPTION), 70, y + 18, { width: 195 })
          doc.text(shapeArabicForPdf(AR_LABELS.QTY), 268, y + 18, { width: 32, align: 'right' })
          doc.text(shapeArabicForPdf(AR_LABELS.UNIT_PRICE), 304, y + 18, { width: 72, align: 'right' })
          doc.text(shapeArabicForPdf(AR_LABELS.VAT), 420, y + 18, { width: 60, align: 'right' })
          doc.text(shapeArabicForPdf(AR_LABELS.TOTAL), 484, y + 18, { width: 65, align: 'right' })
        }
      }

      y += tblHeadH
      for (let idx = 0; idx < input.items.length; idx++) {
        const it = input.items[idx]
        if (y > pageH - 220) {
          doc.addPage()
          y = 48
        }
        const rowH = 24
        if (idx % 2 === 1) doc.rect(42, y, contentW, rowH).fill('#F8FAFC')
        doc.fillColor('#0F172A').font('Helvetica').fontSize(8.5)
        if (isDeliveryNote) {
          doc.text(String(idx + 1), 50, y + 7, { width: 24 })
          doc.font('Helvetica-Bold').text(it.sku || '—', 76, y + 7, { width: 100 })
          doc.font('Helvetica').text(it.name, 180, y + 7, { width: contentW - 230 })
          doc.font('Helvetica-Bold').text(String(it.quantity), pageW - 100, y + 7, { width: 50, align: 'right' })
        } else {
          doc.text(String(idx + 1), 48, y + 7, { width: 20 })
          doc.font('Helvetica-Bold').text(it.name.slice(0, 44), 70, y + 7, { width: 195 })
          doc.font('Helvetica').text(String(it.quantity), 268, y + 7, { width: 32, align: 'right' })
          doc.text(Number(it.unitPrice || 0).toLocaleString('en-US', { minimumFractionDigits: 2 }), 304, y + 7, { width: 72, align: 'right' })
          doc.text(`${Number(it.vatRate || 0)}%`, 380, y + 7, { width: 36, align: 'right' })
          doc.text(Number(it.vatAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 }), 420, y + 7, { width: 60, align: 'right' })
          doc.font('Helvetica-Bold').text(Number(it.netAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 }), 484, y + 7, { width: 65, align: 'right' })
        }
        doc.moveTo(42, y + rowH).lineTo(pageW - 42, y + rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke()
        y += rowH
      }

      y += 14
      if (isDeliveryNote) {
        const totalQty = input.items.reduce((s, i) => s + Number(i.quantity || 0), 0)
        doc.roundedRect(42, y, contentW, 28, 5).fillAndStroke('#ECFDF5', '#A7F3D0')
        doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(9.5).text(`Total Units Dispatched: ${totalQty}`, 54, y + 9)
        y += 44
        if (input.notes) {
          doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(`Dispatch Notes: ${input.notes}`, 42, y, { width: contentW })
          y += 28
        }
        // Receiver Sign-off Box
        const boxW = (contentW - 16) / 2
        doc.roundedRect(42, y, boxW, 82, 6).strokeColor('#CBD5E1').stroke()
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('DISPATCHED BY (WAREHOUSE)', 52, y + 10)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(8).text('Name: __________________________', 52, y + 32)
        doc.text('Sign & Date: ____________________', 52, y + 54)

        doc.roundedRect(42 + boxW + 16, y, boxW, 82, 6).strokeColor('#CBD5E1').stroke()
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text('RECEIVED IN GOOD CONDITION BY CUSTOMER', 52 + boxW + 16, y + 10)
        doc.fillColor('#64748B').font('Helvetica').fontSize(8).text('Name: __________________________', 52 + boxW + 16, y + 32)
        doc.text('Sign / Stamp / Date: ____________', 52 + boxW + 16, y + 54)
      } else {
        // Totals Box (Right) + Amount in Words, UAE e-Invoice QR & Bank Details (Left)
        const leftW = contentW * 0.54
        const rightX = 42 + contentW * 0.57
        const rightW = contentW * 0.43

        const qrW = qrPng ? 78 : 0
        const wordsW = qrPng ? leftW - qrW - 10 : leftW

        doc.roundedRect(42, y, wordsW, 56, 5).fillAndStroke('#F8FAFC', '#E2E8F0')
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('AMOUNT IN WORDS', 52, y + 7)
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.2).text(amountInWords(input.total, input.currency), 52, y + 19, { width: wordsW - 18 })

        if (qrPng) {
          const qrX = 42 + wordsW + 10
          doc.roundedRect(qrX, y, qrW, 92, 5).fillAndStroke('#FFFFFF', '#CBD5E1')
          doc.image(qrPng, qrX + 5, y + 5, { width: 68, height: 68 })
          doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.2).text('UAE e-Invoice QR', qrX + 2, y + 76, { width: qrW - 4, align: 'center' })
        }

        let leftCursorY = y + 64
        if (cur !== 'AED') {
          const aedNet = convertToAed(input.totalExclVat, fxToAed)
          const aedVat = convertToAed(input.vatAmount, fxToAed)
          const aedTot = convertToAed(input.total, fxToAed)
          doc.roundedRect(42, leftCursorY, wordsW, 44, 5).fillAndStroke('#ECFDF5', '#A7F3D0')
          doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(7).text(`UAE FTA ART. 59 AED EQUIVALENT (1 ${cur} = ${fxToAed} AED)`, 50, leftCursorY + 6, { width: wordsW - 14 })
          doc.fillColor('#0F172A').font('Helvetica').fontSize(7.5).text(
            `Net: AED ${aedNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}  ·  VAT: AED ${aedVat.toLocaleString('en-US', { minimumFractionDigits: 2 })}\nTotal: AED ${aedTot.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
            50,
            leftCursorY + 18,
            { width: wordsW - 14, lineGap: 1.5 },
          )
          leftCursorY += 50
        }

        if (input.org.bankDetails) {
          const bankY = Math.max(leftCursorY, qrPng ? y + 98 : leftCursorY)
          doc.roundedRect(42, bankY, leftW, 66, 5).fillAndStroke('#FFFFFF', '#E2E8F0')
          doc.fillColor('#059669').font('Helvetica-Bold').fontSize(7.5).text('BANK / PAYMENT DETAILS', 52, bankY + 7)
          doc.fillColor('#334155').font('Helvetica').fontSize(7.8).text(input.org.bankDetails, 52, bankY + 19, { width: leftW - 20, lineGap: 1.5 })
          leftCursorY = bankY + 72
        }

        const totRows: Array<[string, string, string, boolean?, string?]> = [
          ['Subtotal', AR_LABELS.SUBTOTAL, fmtMoney(input.subtotal, input.currency)],
          ...(input.discountAmount > 0 ? [['Discount', AR_LABELS.DISCOUNT, `- ${fmtMoney(input.discountAmount, input.currency)}`] as [string, string, string]] : []),
          ['Total Excl. VAT', AR_LABELS.TOTAL_EXCL_VAT, fmtMoney(input.totalExclVat, input.currency)],
          ['VAT Amount', AR_LABELS.VAT_TOTAL, fmtMoney(input.vatAmount, input.currency)],
          ['Grand Total', AR_LABELS.GRAND_TOTAL, fmtMoney(input.total, input.currency), true, primary],
          ['Amount Paid', AR_LABELS.AMOUNT_PAID, fmtMoney(input.amountPaid, input.currency), false, '#059669'],
          ['Balance Due', AR_LABELS.BALANCE_DUE, fmtMoney(input.balanceDue, input.currency), true, input.balanceDue > 0 ? '#DC2626' : '#059669'],
        ]
        let ty = y
        for (const [label, arLabel, val, bold, col] of totRows) {
          if (bold && col === primary) {
            const h = hasArabic ? 26 : 20
            doc.rect(rightX, ty, rightW, h).fill(primary)
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text(label, rightX + 8, ty + 4, { width: 112 })
            if (hasArabic) {
              doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(7.5).text(shapeArabicForPdf(arLabel), rightX + 8, ty + 14, { width: 112 })
            }
            doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5).text(val, rightX + 112, ty + (hasArabic ? 7 : 5), { width: rightW - 120, align: 'right' })
            ty += h + 3
          } else {
            doc.fillColor(col || '#334155').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9 : 8)
              .text(label, rightX + 8, ty + 2, { width: 112 })
            if (hasArabic) {
              doc.fillColor('#64748B').font('Arabic').fontSize(7).text(shapeArabicForPdf(arLabel), rightX + 8, ty + 11, { width: 112 })
            }
            doc.fillColor(col || '#334155').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9.5 : 8.5)
              .text(val, rightX + 112, ty + (hasArabic ? 5 : 3), { width: rightW - 120, align: 'right' })
            ty += hasArabic ? 22 : 17
          }
        }

        // Payment history if any
        if (input.payments && input.payments.length > 0) {
          let py = Math.max(leftCursorY + 8, ty + 14)
          if (py < pageH - 110) {
            doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('RECORDED PAYMENTS', 42, py)
            py += 14
            for (const p of input.payments.slice(0, 6)) {
              doc.fillColor('#334155').font('Helvetica').fontSize(8).text(
                `${fmtDate(p.paidAt)}  ·  ${p.method.replace('_', ' ')}${p.reference ? ` (Ref: ${p.reference})` : ''}  —  ${fmtMoney(p.amount, input.currency)}`,
                42,
                py,
              )
              py += 13
            }
          }
        }
      }

      // Footer on all pages
      const range = doc.bufferedPageRange()
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `${input.org.name}  ·  ${docHeading} ${input.invoiceNumber}  ·  Page ${i + 1} of ${range.count}`,
          42,
          pageH - 28,
          { width: contentW, align: 'center' },
        )
      }

      doc.end()
    })
  }
}
