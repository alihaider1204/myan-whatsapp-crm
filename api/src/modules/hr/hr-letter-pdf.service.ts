import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { amountInWords } from '../quotations/quotation-pdf.service'
import { registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'
import { buildHrLetterContent, HrLetterType } from './hr-parity.util'

export interface HrLetterPdfInput {
  letterNumber: string
  type: HrLetterType
  language: 'EN' | 'EN_AR'
  issuedAt: Date | string
  org: {
    name: string
    tradeLicenseNumber?: string | null
    trn?: string | null
    address?: string | null
    phone?: string | null
    email?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  recipientName: string
  recipientEmail?: string | null
  addressedTo?: string | null
  nocPurpose?: string | null
  designation?: string | null
  department?: string | null
  basicSalary: number
  housingAllowance: number
  transportAllowance: number
  otherAllowance: number
  monthlySalary: number
  currency: string
  joiningDate?: string | null
  lastWorkingDate?: string | null
  probationMonths?: number
  passportNumber?: string | null
  emiratesIdNumber?: string | null
  nationality?: string | null
  customBody?: string | null
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: Date | string) {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return String(d)
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
}

@Injectable()
export class HrLetterPdfService {
  render(input: HrLetterPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    const cur = input.currency || 'AED'
    const totalSalary = input.monthlySalary > 0
      ? input.monthlySalary
      : (input.basicSalary || 0) + (input.housingAllowance || 0) + (input.transportAllowance || 0) + (input.otherAllowance || 0)

    const content = buildHrLetterContent({
      type: input.type,
      orgName: input.org.name,
      recipientName: input.recipientName,
      addressedTo: input.addressedTo,
      nocPurpose: input.nocPurpose,
      designation: input.designation,
      department: input.department,
      monthlySalary: totalSalary,
      basicSalary: input.basicSalary,
      currency: cur,
      joiningDate: input.joiningDate,
      lastWorkingDate: input.lastWorkingDate,
      probationMonths: input.probationMonths,
      passportNumber: input.passportNumber,
      emiratesIdNumber: input.emiratesIdNumber,
      nationality: input.nationality,
      customBody: input.customBody,
    })

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const bilingual = input.language === 'EN_AR' && registerArabicFonts(doc)
      const pw = doc.page.width - 88

      // ── Executive Letterhead Header ─────────────────────────────
      doc.rect(0, 0, doc.page.width, 88).fill(primary)
      doc.rect(0, 88, doc.page.width, 4).fill(accent)

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name, 44, 18, { width: 310 })
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.2)
      const meta1 = [
        input.org.tradeLicenseNumber ? `Trade License: ${input.org.tradeLicenseNumber}` : '',
        input.org.trn ? `TRN: ${input.org.trn}` : '',
      ].filter(Boolean).join('  •  ')
      if (meta1) doc.text(meta1, 44, 40, { width: 310 })
      const meta2 = [input.org.address, input.org.phone, input.org.email].filter(Boolean).join('  •  ')
      if (meta2) doc.text(meta2, 44, 54, { width: 310 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12.5).text(content.titleEn, 330, 20, { width: pw - 286, align: 'right' })
      if (bilingual) {
        doc.font('Arabic-Bold').fontSize(11).fillColor('#E2E8F0')
          .text(shapeArabicForPdf(content.titleAr), 330, 38, { width: pw - 286, align: 'right' })
      }
      doc.font('Helvetica').fontSize(8.2).fillColor('#CBD5E1')
        .text(`Ref: ${input.letterNumber}  |  Date: ${fmtDate(input.issuedAt)}`, 330, bilingual ? 60 : 42, { width: pw - 286, align: 'right' })

      let y = 112

      // ── Official Addressee & Reference Row ──────────────────────
      doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8.5).text('TO:', 44, y)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(content.addressee, 44, y + 13, { width: 340 })
      doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text('United Arab Emirates', 44, y + 28)

      doc.fillColor('#64748B').font('Helvetica').fontSize(8.5)
        .text(`Reference No.: ${input.letterNumber}`, 360, y, { width: pw - 316, align: 'right' })
        .text(`Date of Issue: ${fmtDate(input.issuedAt)}`, 360, y + 14, { width: pw - 316, align: 'right' })

      y += 52

      // ── Subject Banner ──────────────────────────────────────────
      doc.roundedRect(44, y, pw, bilingual ? 38 : 24, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10)
        .text(`Subject: ${content.subjectEn}`, 54, y + 7, { width: pw - 20 })
      if (bilingual) {
        doc.fillColor('#334155').font('Arabic-Bold').fontSize(9.5)
          .text(shapeArabicForPdf(content.subjectAr), 54, y + 21, { width: pw - 20, align: 'right' })
      }
      y += bilingual ? 50 : 36

      // ── Employee / Candidate Identity Strip ─────────────────────
      doc.roundedRect(44, y, pw, 48, 4).fillAndStroke('#FFFFFF', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5)
      doc.text('EMPLOYEE / CANDIDATE', 54, y + 8)
      doc.text('DESIGNATION / DEPT', 220, y + 8)
      doc.text('IDENTITY & SERVICE', 385, y + 8)

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9)
      doc.text(input.recipientName, 54, y + 20, { width: 158 })
      doc.font('Helvetica').fontSize(8.3).fillColor('#334155')
      doc.text(`${input.designation || 'Staff'}${input.department ? ` • ${input.department}` : ''}`, 220, y + 20, { width: 158 })
      const idText = [
        input.passportNumber ? `PP: ${input.passportNumber}` : '',
        input.emiratesIdNumber ? `EID: ${input.emiratesIdNumber}` : '',
        input.joiningDate ? `Join: ${input.joiningDate}` : '',
      ].filter(Boolean).join(' | ') || 'UAE Employment Record'
      doc.text(idText, 385, y + 20, { width: pw - 350 })
      y += 62

      // ── Letter Body Paragraphs ──────────────────────────────────
      doc.fillColor('#0F172A').font('Helvetica').fontSize(9.8).text('Dear Sir / Madam,', 44, y)
      y += 20

      for (const para of content.paragraphs) {
        doc.fillColor('#1E293B').font('Helvetica').fontSize(9.6).text(para, 44, y, {
          width: pw,
          align: 'justify',
          lineGap: 3,
        })
        y = doc.y + 12
      }

      // ── Monthly Compensation Breakdown Table (Salary Cert & Offer) ──
      if (content.showSalaryTable && totalSalary > 0) {
        if (y > 590) {
          doc.addPage()
          y = 50
        }
        doc.rect(44, y, pw, 22).fill(primary)
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5)
        doc.text('Compensation Component', 54, y + 7, { width: 300 })
        doc.text(`Monthly Amount (${cur})`, 360, y + 7, { width: pw - 326, align: 'right' })
        y += 22

        const rows = [
          { label: 'Basic Salary', val: input.basicSalary || totalSalary },
          ...(input.housingAllowance > 0 ? [{ label: 'Housing Allowance', val: input.housingAllowance }] : []),
          ...(input.transportAllowance > 0 ? [{ label: 'Transport Allowance', val: input.transportAllowance }] : []),
          ...(input.otherAllowance > 0 ? [{ label: 'Other Fixed Allowances', val: input.otherAllowance }] : []),
        ]

        rows.forEach((r, idx) => {
          if (idx % 2 === 1) doc.rect(44, y, pw, 20).fill('#F8FAFC')
          doc.fillColor('#1E293B').font('Helvetica').fontSize(8.8).text(r.label, 54, y + 6, { width: 300 })
          doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.8)
            .text(fmtMoney(r.val, cur), 360, y + 6, { width: pw - 326, align: 'right' })
          y += 20
        })

        doc.rect(44, y, pw, 24).fill('#ECFDF5')
        doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(9.2).text('Total Monthly Gross Salary', 54, y + 7, { width: 300 })
        doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(9.8)
          .text(fmtMoney(totalSalary, cur), 360, y + 7, { width: pw - 326, align: 'right' })
        y += 28

        doc.fillColor('#475569').font('Helvetica-Oblique').fontSize(8.2)
          .text(`In Words: ${amountInWords(totalSalary, cur)}`, 44, y, { width: pw })
        y += 18
      }

      // ── Bilingual Arabic Official Summary Box ───────────────────
      if (bilingual) {
        if (y > 620) {
          doc.addPage()
          y = 50
        }
        doc.roundedRect(44, y, pw, 48, 4).fillAndStroke('#F8FAFC', '#CBD5E1')
        doc.fillColor('#0F172A').font('Arabic-Bold').fontSize(9.5)
          .text(shapeArabicForPdf(content.titleAr), 54, y + 7, { width: pw - 20, align: 'right' })
        doc.fillColor('#334155').font('Arabic').fontSize(8.6)
          .text(shapeArabicForPdf(content.arabicSummary), 54, y + 23, { width: pw - 20, align: 'right' })
        y += 58
      }

      // ── Signatory & Company Stamp Block ─────────────────────────
      if (y > 680) {
        doc.addPage()
        y = 60
      }
      y = Math.max(y + 10, 650)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.2).text(`For and on behalf of ${input.org.name}`, 44, y)
      doc.moveTo(44, y + 54).lineTo(220, y + 54).strokeColor('#94A3B8').lineWidth(0.8).stroke()
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5).text('Authorized Signatory / HR Department', 44, y + 60)
      doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(input.org.name, 44, y + 73)

      // Official Stamp Box
      doc.roundedRect(pw - 90, y + 8, 134, 62, 6).dash(3, { space: 3 }).strokeColor('#94A3B8').stroke().undash()
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(8).text('Official Company Stamp', pw - 90, y + 34, { width: 134, align: 'center' })

      // Offer Letter Candidate Acceptance Line
      if (input.type === 'OFFER_LETTER') {
        doc.moveTo(240, y + 54).lineTo(400, y + 54).strokeColor('#94A3B8').lineWidth(0.8).stroke()
        doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.2).text(`Accepted by: ${input.recipientName}`, 240, y + 60, { width: 160 })
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.8).text('Signature & Date', 240, y + 73, { width: 160 })
      }

      // Footer
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
        `Electronically issued via ${input.org.name} HR Portal • Ref ${input.letterNumber} • Verify authenticity with HR Department`,
        44,
        doc.page.height - 34,
        { width: pw, align: 'center' },
      )

      doc.end()
    })
  }
}
