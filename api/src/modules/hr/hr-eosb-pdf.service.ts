import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { amountInWords } from '../quotations/quotation-pdf.service'
import { registerArabicFonts, shapeArabicForPdf } from '../../common/utils/arabic-pdf.util'

export interface EosbPdfInput {
  language?: 'EN' | 'EN_AR'
  currency: string
  lastWorkingDate: string
  org: {
    name: string
    trn?: string | null
    tradeLicenseNumber?: string | null
    address?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  employee: {
    name: string
    email: string
    employeeCode?: string | null
    designation?: string | null
    department?: string | null
    joiningDate?: string | null
    laborCardNumber?: string | null
    bankIban?: string | null
  }
  settlement: {
    baseSalary: number
    grossSalary: number
    workedDaysInLastMonth: number
    unusedAnnualLeaveDays: number
    proratedSalary: number
    leaveEncashment: number
    gratuity: { yearsOfService: number; dailyBasic: number; gratuityAmount: number; capped: boolean; eligible: boolean }
    otherAdditions: number
    outstandingAdvances: number
    otherDeductions: number
    totalEarnings: number
    totalDeductions: number
    netFinalSettlement: number
    clearanceBlocked: boolean
  }
  unreturnedAssets: Array<{ assetTag: string; category: string; name: string; serialNumber?: string | null }>
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

@Injectable()
export class HrEosbPdfService {
  render(input: EosbPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    const cur = input.currency || 'AED'

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const bilingual = input.language === 'EN_AR' && registerArabicFonts(doc)
      const pw = doc.page.width - 80

      // Top Header Banner
      doc.rect(0, 0, doc.page.width, 84).fill(primary)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name, 40, 20, { width: 320 })
      doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8.2)
      const orgMeta = [
        input.org.tradeLicenseNumber ? `License: ${input.org.tradeLicenseNumber}` : '',
        input.org.trn ? `TRN: ${input.org.trn}` : '',
      ].filter(Boolean).join('  •  ')
      if (orgMeta) doc.text(orgMeta, 40, 42, { width: 320 })
      if (input.org.address) doc.text(input.org.address, 40, 56, { width: 320 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13.5).text('END-OF-SERVICE FINAL SETTLEMENT', 330, 20, { width: pw - 290, align: 'right' })
      if (bilingual) {
        doc.font('Arabic-Bold').fontSize(10.5).fillColor('#E2E8F0')
          .text(shapeArabicForPdf('تسوية مستحقات نهاية الخدمة'), 330, 38, { width: pw - 290, align: 'right' })
      }
      doc.font('Helvetica').fontSize(8.5).fillColor('#CBD5E1')
        .text(`Last Working Date: ${input.lastWorkingDate}`, 330, bilingual ? 56 : 40, { width: pw - 290, align: 'right' })

      let y = 100

      // Employee Summary Card
      doc.roundedRect(40, y, pw, 72, 4).fillAndStroke('#F8FAFC', '#E2E8F0')
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5).text('EMPLOYEE DETAILS', 50, y + 8)
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(input.employee.name, 50, y + 20, { width: 250 })
      doc.fillColor('#475569').font('Helvetica').fontSize(8.2)
      doc.text(`${input.employee.designation || 'Staff'}${input.employee.department ? ` • ${input.employee.department}` : ''}`, 50, y + 36, { width: 250 })
      doc.text(`Code: ${input.employee.employeeCode || '—'}  |  Labor Card: ${input.employee.laborCardNumber || '—'}`, 50, y + 50, { width: 250 })

      doc.text(`Joining Date: ${input.employee.joiningDate || 'Not set'}`, 310, y + 20, { width: pw - 280 })
      doc.text(`Total Service: ${input.settlement.gratuity.yearsOfService} year(s)  |  Basic: ${fmtMoney(input.settlement.baseSalary, cur)}`, 310, y + 35, { width: pw - 280 })
      doc.text(`Gross: ${fmtMoney(input.settlement.grossSalary, cur)}  |  IBAN: ${input.employee.bankIban || '—'}`, 310, y + 50, { width: pw - 280 })

      y += 88

      // Settlement Breakdown Table
      doc.rect(40, y, pw, 22).fill('#0F172A')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.2)
      doc.text('Settlement Component', 48, y + 7, { width: 270 })
      doc.text('Calculation Basis', 320, y + 7, { width: 120 })
      doc.text('Amount', 445, y + 7, { width: 102, align: 'right' })
      y += 22

      const s = input.settlement
      const lines: Array<{ label: string; basis: string; amount: number; isDed?: boolean; bold?: boolean }> = [
        { label: 'Last-Month Pro-Rated Salary', basis: `${s.workedDaysInLastMonth} day(s) of Gross`, amount: s.proratedSalary },
        { label: 'Unused Annual Leave Encashment', basis: `${s.unusedAnnualLeaveDays} day(s) accrued`, amount: s.leaveEncashment },
        {
          label: 'UAE Statutory Gratuity (EOSB on Basic)',
          basis: s.gratuity.eligible
            ? `${s.gratuity.yearsOfService} yrs${s.gratuity.capped ? ' (24m cap)' : ''}`
            : '< 1 year service',
          amount: s.gratuity.gratuityAmount,
        },
      ]
      if (s.otherAdditions > 0) {
        lines.push({ label: 'Other Additions / Repatriation Ticket', basis: 'Approved addition', amount: s.otherAdditions })
      }
      lines.push(
        { label: 'Less: Outstanding Salary Advances / Loans', basis: 'Active balances', amount: -s.outstandingAdvances, isDed: true },
      )
      if (s.otherDeductions > 0) {
        lines.push({ label: 'Less: Other Deductions', basis: 'HR deduction', amount: -s.otherDeductions, isDed: true })
      }
      lines.push({ label: 'NET FINAL SETTLEMENT PAYABLE', basis: 'Full & Final', amount: s.netFinalSettlement, bold: true })

      lines.forEach((ln, idx) => {
        const bg = ln.bold ? '#ECFDF5' : idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'
        doc.rect(40, y, pw, 22).fill(bg)
        doc.strokeColor('#E2E8F0').moveTo(40, y + 22).lineTo(40 + pw, y + 22).stroke()
        doc.font(ln.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(ln.bold ? 9 : 8.2)
        doc.fillColor(ln.isDed ? '#DC2626' : '#0F172A').text(ln.label, 48, y + 7, { width: 270 })
        doc.fillColor('#64748B').text(ln.basis, 320, y + 7, { width: 120 })
        const sign = ln.amount < 0 ? '-' : ''
        doc.fillColor(ln.bold ? accent : ln.isDed ? '#DC2626' : '#0F172A')
          .text(`${sign}${fmtMoney(Math.abs(ln.amount), cur)}`, 445, y + 7, { width: 102, align: 'right' })
        y += 22
      })

      y += 8
      doc.fillColor('#475569').font('Helvetica-Oblique').fontSize(8)
        .text(`Amount in words: ${amountInWords(Math.max(0, s.netFinalSettlement), cur)}`, 40, y, { width: pw })
      y += 22

      // Asset Clearance Box
      const hasUnreturned = input.unreturnedAssets.length > 0
      const boxH = hasUnreturned ? 32 + Math.min(6, input.unreturnedAssets.length) * 16 : 38
      doc.roundedRect(40, y, pw, boxH, 4).fillAndStroke(hasUnreturned ? '#FEF2F2' : '#F0FDF4', hasUnreturned ? '#FECACA' : '#BBF7D0')
      doc.fillColor(hasUnreturned ? '#B91C1C' : '#15803D').font('Helvetica-Bold').fontSize(8.5).text(
        hasUnreturned
          ? `ASSET CLEARANCE HOLD — ${input.unreturnedAssets.length} UNRETURNED COMPANY ASSET(S)`
          : 'ASSET CLEARANCE COMPLETE — NO UNRETURNED COMPANY ASSETS',
        50,
        y + 10,
      )
      if (hasUnreturned) {
        let ay = y + 26
        for (const a of input.unreturnedAssets.slice(0, 6)) {
          doc.fillColor('#7F1D1D').font('Helvetica').fontSize(8)
            .text(`• [${a.assetTag}] ${a.name} (${a.category.replace(/_/g, ' ')})${a.serialNumber ? ` — S/N: ${a.serialNumber}` : ''}`, 54, ay, { width: pw - 24 })
          ay += 15
        }
      } else {
        doc.fillColor('#166534').font('Helvetica').fontSize(8)
          .text('All assigned vehicles, laptops, SIM cards, fuel cards, and REMACH technician tool kits have been cleared.', 50, y + 23)
      }
      y += boxH + 18

      // Employee Full & Final Acknowledgement + Signatures
      if (y > doc.page.height - 150) {
        doc.addPage()
        y = 50
      }
      doc.fillColor('#334155').font('Helvetica').fontSize(8).text(
        `I, ${input.employee.name}, hereby confirm that I have received the above final settlement in full and final satisfaction of all my statutory and contractual dues under UAE Federal Decree-Law No. 33 of 2021, and have no further claims against ${input.org.name}.`,
        40,
        y,
        { width: pw },
      )
      y += 46

      const sigW = (pw - 30) / 3
      const sigLabels = ['Employee Signature & Date', 'HR / Accounts Verification', 'CEO / Authorized Signatory']
      sigLabels.forEach((lbl, idx) => {
        const sx = 40 + idx * (sigW + 15)
        doc.strokeColor('#94A3B8').moveTo(sx, y + 32).lineTo(sx + sigW, y + 32).stroke()
        doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8).text(lbl, sx, y + 38, { width: sigW, align: 'center' })
      })

      // Footer
      const range = doc.bufferedPageRange()
      for (let p = 0; p < range.count; p++) {
        doc.switchToPage(p)
        doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(
          `UAE End-of-Service Final Settlement • ${input.org.name} • Page ${p + 1} of ${range.count}`,
          40,
          doc.page.height - 30,
          { width: pw, align: 'center' },
        )
      }

      doc.end()
    })
  }
}
