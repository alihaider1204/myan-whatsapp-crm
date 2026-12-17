import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { AR_LABELS, registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'

export interface DeliveryOrderPdfInput {
  language?: 'EN' | 'EN_AR'
  doNumber: string
  gatePassNumber?: string | null
  soNumber: string
  lpoNumber?: string | null
  status: string
  dispatchedAt?: Date | string | null
  deliveredAt?: Date | string | null
  vehiclePlate?: string | null
  driverName?: string | null
  driverPhone?: string | null
  warehouseName?: string | null
  deliveryAddress?: string | null
  notes?: string | null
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
    address?: string | null
  }
  items: Array<{
    sku?: string | null
    name: string
    quantity: number
    serialNumbers?: string | null
  }>
  pod?: {
    signedByName: string
    signedByPhone?: string | null
    signedAt: Date | string
    signatureDataUrl?: string | null
    notes?: string | null
  } | null
}

function fmtDateTime(d?: Date | string | null) {
  if (!d) return '—'
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

function decodePngDataUrl(dataUrl?: string | null): Buffer | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  const m = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/)
  if (!m) return null
  try {
    return Buffer.from(m[1], 'base64')
  } catch {
    return null
  }
}

@Injectable()
export class DeliveryOrderPdfService {
  render(input: DeliveryOrderPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 84
      const hasArabic = input.language === 'EN_AR' && registerArabicFonts(doc)

      // Banner
      doc.rect(0, 0, pageW, hasArabic ? 84 : 74).fill(primary)
      doc.rect(0, hasArabic ? 84 : 74, pageW, 4).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name || 'Company', 42, 16, { width: contentW - 210 })
      const orgMeta = [
        input.org.tradeLicenseNumber ? `License: ${input.org.tradeLicenseNumber}` : null,
        input.org.trn ? `TRN: ${input.org.trn}` : null,
        input.org.phone || null,
      ].filter(Boolean).join('  ·  ')
      if (orgMeta) doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8).text(orgMeta, 42, 36, { width: contentW - 210 })
      if (input.org.address) doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(input.org.address, 42, 49, { width: contentW - 210 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12.5).text('DELIVERY ORDER / GATE PASS', pageW - 252, 14, { width: 210, align: 'right' })
      if (hasArabic) {
        doc.fillColor('#A7F3D0').font('Arabic-Bold').fontSize(10.5).text(shapeArabicForPdf(AR_LABELS.DELIVERY_NOTE), pageW - 252, 30, { width: 210, align: 'right' })
      }
      doc.fillColor('#E2E8F0').font('Helvetica-Bold').fontSize(9.5).text(
        `${input.doNumber}${input.gatePassNumber ? `  ·  ${input.gatePassNumber}` : ''}`,
        pageW - 252,
        hasArabic ? 49 : 36,
        { width: 210, align: 'right' },
      )
      const statusCol = input.status === 'DELIVERED' ? '#10B981' : input.status === 'CANCELLED' ? '#EF4444' : '#F59E0B'
      doc.fillColor(statusCol).font('Helvetica-Bold').fontSize(8.5).text(`STATUS: ${input.status}`, pageW - 252, hasArabic ? 65 : 53, { width: 210, align: 'right' })

      let y = hasArabic ? 102 : 92
      // Deliver To & Transport/Gate Pass Box
      doc.roundedRect(42, y, contentW * 0.54, 96, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('DELIVER TO (CONSIGNEE)', 52, y + 8)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(input.customer.company || input.customer.name || 'Customer', 52, y + 21, { width: contentW * 0.54 - 20 })
      const cLines = [
        input.customer.name && input.customer.company ? `Attn: ${input.customer.name}` : null,
        [input.customer.phone, input.customer.email].filter(Boolean).join('  ·  ') || null,
        input.deliveryAddress || input.customer.address || null,
      ].filter(Boolean)
      doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(cLines.join('\n'), 52, y + 36, { width: contentW * 0.54 - 20, lineGap: 2 })

      const rx = 42 + contentW * 0.56
      const rw = contentW * 0.44
      doc.roundedRect(rx, y, rw, 96, 6).fillAndStroke('#FFFFFF', '#E2E8F0')
      const meta: Array<[string, string]> = [
        ['Sales Order #', input.soNumber],
        ['Customer LPO #', input.lpoNumber || '—'],
        ['Warehouse', (input.warehouseName || 'Main Warehouse').slice(0, 24)],
        ['Truck / Plate #', input.vehiclePlate || '—'],
        ['Driver', [input.driverName, input.driverPhone].filter(Boolean).join(' · ').slice(0, 28) || '—'],
      ]
      let my = y + 8
      for (const [k, v] of meta) {
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.8).text(k, rx + 10, my, { width: 82 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(v, rx + 92, my, { width: rw - 102, align: 'right' })
        my += 17
      }

      // Items Table
      y += 112
      doc.rect(42, y, contentW, 24).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8)
      doc.text('#', 50, y + 8, { width: 22 })
      doc.text('SKU / CODE', 74, y + 8, { width: 92 })
      doc.text('MACHINE / ITEM DESCRIPTION', 170, y + 8, { width: 205 })
      doc.text('SERIAL NO(S)', 378, y + 8, { width: 112 })
      doc.text('QTY', 494, y + 8, { width: 52, align: 'right' })
      y += 24

      for (let i = 0; i < input.items.length; i++) {
        const it = input.items[i]
        if (y > pageH - 220) {
          doc.addPage()
          y = 48
        }
        const rowH = 25
        if (i % 2 === 1) doc.rect(42, y, contentW, rowH).fill('#F8FAFC')
        doc.fillColor('#0F172A').font('Helvetica').fontSize(8.3)
        doc.text(String(i + 1), 50, y + 8, { width: 22 })
        doc.font('Helvetica-Bold').text(it.sku || '—', 74, y + 8, { width: 92 })
        doc.font('Helvetica').text(String(it.name || 'Item').slice(0, 48), 170, y + 8, { width: 205 })
        doc.fillColor('#475569').text(it.serialNumbers || '—', 378, y + 8, { width: 112 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').text(String(it.quantity), 494, y + 8, { width: 52, align: 'right' })
        doc.moveTo(42, y + rowH).lineTo(pageW - 42, y + rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke()
        y += rowH
      }

      y += 14
      const totalUnits = input.items.reduce((s, x) => s + Number(x.quantity || 0), 0)
      doc.roundedRect(42, y, contentW, 28, 5).fillAndStroke('#ECFDF5', '#A7F3D0')
      doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(9).text(
        `Total Units Dispatched: ${totalUnits}   ·   Dispatched: ${fmtDateTime(input.dispatchedAt)}${input.deliveredAt ? `   ·   Delivered: ${fmtDateTime(input.deliveredAt)}` : ''}`,
        52,
        y + 9,
        { width: contentW - 20 },
      )
      y += 40

      if (input.notes) {
        doc.fillColor('#475569').font('Helvetica').fontSize(8.2).text(`Dispatch / Gate Pass Notes: ${input.notes}`, 42, y, { width: contentW })
        y += 24
      }

      // Sign-off & Proof of Delivery (POD) boxes
      const boxW = (contentW - 16) / 2
      const boxH = 112
      doc.roundedRect(42, y, boxW, boxH, 6).strokeColor('#CBD5E1').stroke()
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('GATE PASS / WAREHOUSE RELEASE', 52, y + 10)
      doc.fillColor('#334155').font('Helvetica').fontSize(8)
        .text(`Gate Pass #: ${input.gatePassNumber || '—'}`, 52, y + 28)
        .text(`Vehicle Plate: ${input.vehiclePlate || '—'}`, 52, y + 44)
        .text(`Driver: ${input.driverName || '________________________'}`, 52, y + 60)
        .text('Security / Warehouse Sign: _______________', 52, y + 84)

      const podX = 42 + boxW + 16
      doc.roundedRect(podX, y, boxW, boxH, 6).fillAndStroke(input.pod ? '#F0FDF4' : '#FFFFFF', input.pod ? '#86EFAC' : '#CBD5E1')
      doc.fillColor(input.pod ? '#065F46' : '#0F172A').font('Helvetica-Bold').fontSize(8).text(
        input.pod ? 'CUSTOMER PROOF OF DELIVERY (E-SIGNED)' : 'RECEIVED IN GOOD CONDITION BY CUSTOMER',
        podX + 10,
        y + 10,
      )
      if (input.pod) {
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(`Signed by: ${input.pod.signedByName}`, podX + 10, y + 24, { width: boxW - 20 })
        doc.fillColor('#475569').font('Helvetica').fontSize(7.5).text(
          `Signed At: ${fmtDateTime(input.pod.signedAt)}${input.pod.signedByPhone ? ` · ${input.pod.signedByPhone}` : ''}`,
          podX + 10,
          y + 37,
          { width: boxW - 20 },
        )
        const sigBuf = decodePngDataUrl(input.pod.signatureDataUrl)
        if (sigBuf) {
          try {
            doc.image(sigBuf, podX + 10, y + 50, { fit: [boxW - 20, 48] })
          } catch {
            // fallback if malformed
          }
        }
        if (input.pod.notes) {
          doc.fillColor('#475569').font('Helvetica').fontSize(7).text(input.pod.notes.slice(0, 70), podX + 10, y + 99, { width: boxW - 20 })
        }
      } else {
        doc.fillColor('#64748B').font('Helvetica').fontSize(8)
          .text('Receiver Name: ________________________', podX + 10, y + 34)
          .text('Mobile / ID: __________________________', podX + 10, y + 56)
          .text('Signature / Stamp & Date: ______________', podX + 10, y + 84)
      }

      const range = doc.bufferedPageRange()
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `${input.org.name}  ·  Delivery Order ${input.doNumber}  ·  Page ${i + 1} of ${range.count}`,
          42,
          pageH - 28,
          { width: contentW, align: 'center' },
        )
      }

      doc.end()
    })
  }
}
