import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'
import type { PurchaseOrderItemComputed } from './procurement.util'

export interface PurchaseOrderPdfInput {
  docType?: 'po' | 'grn'
  language?: 'EN' | 'EN_AR'
  poNumber: string
  status: string
  currency: string
  baseCurrency: string
  fxRateToBase: number
  incoterms: string
  orderDate: Date | string
  expectedEta?: Date | string | null
  receivedAt?: Date | string | null
  containerNumber?: string | null
  vesselOrCarrier?: string | null
  portOfDischarge?: string | null
  fobSubtotal: number
  shippingCost: number
  customsDuty: number
  otherLandedCost: number
  totalLandedBase: number
  notes?: string | null
  org: {
    name: string
    trn?: string | null
    phone?: string | null
    email?: string | null
    address?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  supplier: {
    name: string
    code: string
    country: string
    city?: string | null
    contactPerson?: string | null
    phone?: string | null
    email?: string | null
    paymentTerms?: string | null
  }
  warehouseName?: string | null
  items: PurchaseOrderItemComputed[]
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
export class ProcurementPdfService {
  render(input: PurchaseOrderPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    const isGrn = input.docType === 'grn'

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const bilingual = input.language === 'EN_AR' && registerArabicFonts(doc)
      const pw = doc.page.width - 80

      // Header Banner
      doc.rect(0, 0, doc.page.width, 86).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name, 40, 20, { width: 320 })
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.5)
      if (input.org.trn) doc.text(`TRN: ${input.org.trn}`, 40, 40, { width: 320 })
      if (input.org.address) doc.text(input.org.address, 40, 53, { width: 320 })
      if (input.org.phone || input.org.email) {
        doc.text([input.org.phone, input.org.email].filter(Boolean).join('  •  '), 40, 66, { width: 320 })
      }

      const titleEn = isGrn ? 'GOODS RECEIPT NOTE (GRN)' : 'PURCHASE ORDER'
      const titleAr = isGrn ? 'سند استلام بضاعة' : 'أمر شراء'
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(titleEn, 350, 20, { width: pw - 310, align: 'right' })
      if (bilingual) {
        doc.font('Arabic-Bold').fontSize(11).fillColor('#E2E8F0')
          .text(shapeArabicForPdf(titleAr), 350, 38, { width: pw - 310, align: 'right' })
      }
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#93C5FD')
        .text(`${input.poNumber}  •  ${input.status.replace(/_/g, ' ')}`, 350, bilingual ? 56 : 42, { width: pw - 310, align: 'right' })

      let y = 104

      // Two-Column Info Cards (Supplier vs Shipment/Destination)
      const colW = (pw - 12) / 2
      doc.roundedRect(40, y, colW, 86, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('SUPPLIER / FACTORY', 50, y + 8)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(input.supplier.name, 50, y + 20, { width: colW - 20 })
      doc.fillColor('#475569').font('Helvetica').fontSize(8.2)
      doc.text(`${input.supplier.code}  •  ${[input.supplier.city, input.supplier.country].filter(Boolean).join(', ')}`, 50, y + 35, { width: colW - 20 })
      if (input.supplier.contactPerson || input.supplier.phone) {
        doc.text([input.supplier.contactPerson, input.supplier.phone].filter(Boolean).join(' • '), 50, y + 48, { width: colW - 20 })
      }
      if (input.supplier.paymentTerms) {
        doc.text(`Terms: ${input.supplier.paymentTerms}`, 50, y + 61, { width: colW - 20 })
      }

      const rx = 40 + colW + 12
      doc.roundedRect(rx, y, colW, 86, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('SHIPMENT & LOGISTICS', rx + 10, y + 8)
      doc.fillColor('#0F172A').font('Helvetica').fontSize(8.2)
      doc.text(`Order Date: ${fmtDate(input.orderDate)}   |   Incoterms: ${input.incoterms}`, rx + 10, y + 21, { width: colW - 20 })
      doc.text(`Container ETA: ${fmtDate(input.expectedEta)}${input.receivedAt ? `   |   Received: ${fmtDate(input.receivedAt)}` : ''}`, rx + 10, y + 34, { width: colW - 20 })
      doc.text(`Container / Vessel: ${[input.containerNumber, input.vesselOrCarrier].filter(Boolean).join(' / ') || 'Pending'}`, rx + 10, y + 47, { width: colW - 20 })
      doc.text(`Destination: ${input.warehouseName || 'Main Warehouse'}${input.portOfDischarge ? ` (${input.portOfDischarge})` : ''}`, rx + 10, y + 60, { width: colW - 20 })

      y += 102

      // Line Items Table
      doc.rect(40, y, pw, 22).fill('#0F172A')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8)
      doc.text('#', 46, y + 7, { width: 18 })
      doc.text('SKU / Machine Description', 66, y + 7, { width: 186 })
      doc.text('Ordered', 256, y + 7, { width: 44, align: 'right' })
      doc.text('Received', 302, y + 7, { width: 46, align: 'right' })
      if (!isGrn) {
        doc.text(`Unit (${input.currency})`, 352, y + 7, { width: 64, align: 'right' })
        doc.text(`Landed/${input.baseCurrency}`, 418, y + 7, { width: 64, align: 'right' })
        doc.text(`Total (${input.currency})`, 484, y + 7, { width: 66, align: 'right' })
      } else {
        doc.text(`Landed Cost / Unit (${input.baseCurrency})`, 356, y + 7, { width: 100, align: 'right' })
        doc.text(`Line Landed (${input.baseCurrency})`, 460, y + 7, { width: 90, align: 'right' })
      }
      y += 22

      for (let i = 0; i < input.items.length; i++) {
        if (y > doc.page.height - 140) {
          doc.addPage()
          y = 44
        }
        const it = input.items[i]
        if (i % 2 === 1) doc.rect(40, y, pw, 22).fill('#F8FAFC')
        doc.fillColor('#0F172A').font('Helvetica').fontSize(8.2)
        doc.text(String(i + 1), 46, y + 6, { width: 18 })
        doc.font('Helvetica-Bold').text(`${it.sku ? `[${it.sku}] ` : ''}${it.name}`.slice(0, 44), 66, y + 6, { width: 186 })
        doc.font('Helvetica')
        doc.text(String(it.qtyOrdered), 256, y + 6, { width: 44, align: 'right' })
        doc.fillColor(it.qtyReceived >= it.qtyOrdered ? accent : '#0F172A').text(String(it.qtyReceived), 302, y + 6, { width: 46, align: 'right' })
        doc.fillColor('#0F172A')
        if (!isGrn) {
          doc.text(it.unitPriceFob.toLocaleString('en-US', { minimumFractionDigits: 2 }), 352, y + 6, { width: 64, align: 'right' })
          doc.text(it.landedUnitCostBase.toLocaleString('en-US', { minimumFractionDigits: 2 }), 418, y + 6, { width: 64, align: 'right' })
          doc.text(it.lineFobTotal.toLocaleString('en-US', { minimumFractionDigits: 2 }), 484, y + 6, { width: 66, align: 'right' })
        } else {
          doc.text(fmtMoney(it.landedUnitCostBase, input.baseCurrency), 356, y + 6, { width: 100, align: 'right' })
          doc.text(fmtMoney(it.lineLandedTotalBase, input.baseCurrency), 460, y + 6, { width: 90, align: 'right' })
        }
        y += 22
      }

      // Totals & Landed Cost Summary Box
      y += 14
      if (y > doc.page.height - 150) {
        doc.addPage()
        y = 44
      }
      const boxW = 245
      const bx = 40 + pw - boxW
      doc.roundedRect(bx, y, boxW, 96, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#475569').font('Helvetica').fontSize(8.5)
      const rows: Array<[string, string, boolean?]> = [
        [`FOB Subtotal (${input.currency})`, fmtMoney(input.fobSubtotal, input.currency)],
        [`FX Rate (1 ${input.currency} → ${input.baseCurrency})`, String(input.fxRateToBase)],
        [`Freight / Shipping (${input.baseCurrency})`, fmtMoney(input.shippingCost, input.baseCurrency)],
        [`Customs Duty + Other (${input.baseCurrency})`, fmtMoney(input.customsDuty + input.otherLandedCost, input.baseCurrency)],
        [`Total Landed Cost (${input.baseCurrency})`, fmtMoney(input.totalLandedBase, input.baseCurrency), true],
      ]
      let ry = y + 8
      for (const [label, val, bold] of rows) {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fillColor(bold ? accent : '#334155').fontSize(bold ? 9.5 : 8.2)
        doc.text(label, bx + 10, ry, { width: 145 })
        doc.text(val, bx + 152, ry, { width: 83, align: 'right' })
        ry += bold ? 18 : 16
      }

      if (input.notes) {
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('PROCUREMENT NOTES', 40, y + 4)
        doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(input.notes, 40, y + 18, { width: pw - boxW - 20 })
      }

      // Footer
      const range = doc.bufferedPageRange()
      for (let p = 0; p < range.count; p++) {
        doc.switchToPage(p)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `${titleEn} ${input.poNumber}  •  ${input.org.name}  •  Page ${p + 1} of ${range.count}`,
          40,
          doc.page.height - 32,
          { width: pw, align: 'center' },
        )
      }

      doc.end()
    })
  }
}
