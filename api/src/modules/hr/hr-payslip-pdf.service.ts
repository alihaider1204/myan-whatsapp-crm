import { Injectable } from '@nestjs/common'
import * as PDFDocument from 'pdfkit'
import { amountInWords } from '../quotations/quotation-pdf.service'

export interface PayslipPdfInput {
  month: string
  locked: boolean
  currency: string
  org: {
    name: string
    tradeLicenseNumber?: string | null
    address?: string | null
    phone?: string | null
    email?: string | null
    primaryColor?: string | null
    accentColor?: string | null
  }
  employee: {
    name: string
    email: string
    employeeCode?: string | null
    designation?: string | null
    department?: string | null
    joiningDate?: Date | string | null
    bankIban?: string | null
    laborCardNumber?: string | null
  }
  attendance: {
    workingDays: number
    presentDays: number
    lateDays: number
    paidLeaveDays: number
    unpaidLeaveDays: number
  }
  earnings: {
    baseSalary: number
    housingAllowance: number
    transportAllowance: number
    otherAllowance: number
    grossSalary: number
    expenseReimbursement: number
  }
  deductions: {
    unpaidDeduction: number
    lateDeduction: number
    loanDeduction: number
    totalDeductions: number
  }
  netPayable: number
  gratuity?: {
    yearsOfService: number
    gratuityAmount: number
    eligible: boolean
  }
}

function fmtMoney(n: number, cur: string) {
  return `${cur} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtMonthLabel(ym: string) {
  const [y, m] = String(ym || '').split('-')
  const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1))
  return Number.isNaN(d.getTime()) ? ym : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function safeHex(c: string | null | undefined, fallback: string) {
  return c && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback
}

@Injectable()
export class HrPayslipPdfService {
  render(input: PayslipPdfInput): Promise<Buffer> {
    const primary = safeHex(input.org.primaryColor, '#0F172A')
    const accent = safeHex(input.org.accentColor, '#059669')
    const monthLabel = fmtMonthLabel(input.month)

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42 })
      const chunks: Buffer[] = []
      doc.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      doc.on('error', reject)
      doc.on('end', () => resolve(Buffer.concat(chunks)))

      const pageW = doc.page.width
      const pageH = doc.page.height
      const contentW = pageW - 84

      // Header Banner
      doc.rect(0, 0, pageW, 74).fill(primary)
      doc.rect(0, 74, pageW, 4).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.org.name || 'Company', 42, 16, { width: contentW - 180 })
      const metaLine = [input.org.tradeLicenseNumber ? `License: ${input.org.tradeLicenseNumber}` : null, input.org.phone, input.org.email].filter(Boolean).join('  ·  ')
      if (metaLine) doc.fillColor('#CBD5E1').font('Helvetica').fontSize(8).text(metaLine, 42, 36, { width: contentW - 180 })
      if (input.org.address) doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5).text(input.org.address, 42, 49, { width: contentW - 180 })

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text('SALARY PAYSLIP', pageW - 220, 18, { width: 178, align: 'right' })
      doc.fillColor('#E2E8F0').font('Helvetica-Bold').fontSize(10).text(monthLabel, pageW - 220, 38, { width: 178, align: 'right' })
      doc.fillColor(input.locked ? '#34D399' : '#FBBF24').font('Helvetica-Bold').fontSize(8)
        .text(input.locked ? 'FINALIZED / LOCKED' : 'PROVISIONAL STATEMENT', pageW - 220, 54, { width: 178, align: 'right' })

      // Employee Info Grid
      let y = 94
      doc.roundedRect(42, y, contentW, 88, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
      const colW = contentW / 2 - 16
      const leftInfo: Array<[string, string]> = [
        ['Employee Name', input.employee.name],
        ['Employee Code', input.employee.employeeCode || '—'],
        ['Designation', input.employee.designation || '—'],
        ['Department', input.employee.department || '—'],
      ]
      const joinStr = input.employee.joiningDate && !Number.isNaN(new Date(input.employee.joiningDate).getTime())
        ? new Date(input.employee.joiningDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        : '—'
      const rightInfo: Array<[string, string]> = [
        ['Email', input.employee.email],
        ['Joining Date', joinStr],
        ['Bank IBAN', input.employee.bankIban || '—'],
        ['Labor Card / MOL ID', input.employee.laborCardNumber || '—'],
      ]
      let iy = y + 11
      for (let i = 0; i < 4; i++) {
        doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(leftInfo[i][0], 54, iy, { width: 92 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(leftInfo[i][1].slice(0, 32), 148, iy, { width: colW - 94 })

        const rx = 42 + contentW / 2 + 6
        doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(rightInfo[i][0], rx, iy, { width: 94 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(rightInfo[i][1].slice(0, 32), rx + 96, iy, { width: colW - 96 })
        iy += 18
      }

      // Attendance Strip
      y += 100
      const attItems: Array<[string, string]> = [
        ['Working Days', String(input.attendance.workingDays)],
        ['Present Days', String(input.attendance.presentDays)],
        ['Late Arrivals', String(input.attendance.lateDays)],
        ['Paid Leave', `${input.attendance.paidLeaveDays}d`],
        ['Unpaid Leave', `${input.attendance.unpaidLeaveDays}d`],
      ]
      const boxW = (contentW - 24) / 5
      attItems.forEach(([label, val], idx) => {
        const bx = 42 + idx * (boxW + 6)
        doc.roundedRect(bx, y, boxW, 38, 5).fillAndStroke('#FFFFFF', '#E2E8F0')
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(label, bx + 8, y + 7, { width: boxW - 16 })
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text(val, bx + 8, y + 19, { width: boxW - 16 })
      })

      // Side-by-Side Earnings & Deductions Tables
      y += 54
      const halfW = (contentW - 14) / 2
      const rx = 42 + halfW + 14

      // Earnings Header
      doc.rect(42, y, halfW, 24).fill(accent)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text('EARNINGS', 52, y + 8)
      doc.text('AMOUNT', 42 + halfW - 90, y + 8, { width: 80, align: 'right' })

      // Deductions Header
      doc.rect(rx, y, halfW, 24).fill('#DC2626')
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text('DEDUCTIONS', rx + 10, y + 8)
      doc.text('AMOUNT', rx + halfW - 90, y + 8, { width: 80, align: 'right' })

      const earnRows: Array<[string, number]> = [
        ['Basic Salary (Gratuity Base)', input.earnings.baseSalary],
        ['Housing Allowance', input.earnings.housingAllowance],
        ['Transport Allowance', input.earnings.transportAllowance],
        ['Other Allowances', input.earnings.otherAllowance],
        ['Approved Expense Reimbursements', input.earnings.expenseReimbursement],
      ]
      const dedRows: Array<[string, number]> = [
        ['Unpaid Leave Deduction', input.deductions.unpaidDeduction],
        ['Late Attendance Penalty', input.deductions.lateDeduction],
        ['Salary Advance / Loan Installment', input.deductions.loanDeduction],
      ]

      const maxRows = Math.max(earnRows.length, dedRows.length)
      let ty = y + 24
      for (let i = 0; i < maxRows; i++) {
        const bg = i % 2 === 1 ? '#F8FAFC' : '#FFFFFF'
        doc.rect(42, ty, halfW, 24).fill(bg)
        doc.rect(rx, ty, halfW, 24).fill(bg)

        if (earnRows[i]) {
          doc.fillColor('#1E293B').font('Helvetica').fontSize(8.5).text(earnRows[i][0], 52, ty + 7, { width: halfW - 104 })
          doc.font('Helvetica-Bold').text(fmtMoney(earnRows[i][1], input.currency), 42 + halfW - 94, ty + 7, { width: 84, align: 'right' })
        }
        if (dedRows[i]) {
          doc.fillColor('#1E293B').font('Helvetica').fontSize(8.5).text(dedRows[i][0], rx + 10, ty + 7, { width: halfW - 104 })
          doc.fillColor(dedRows[i][1] > 0 ? '#DC2626' : '#64748B').font('Helvetica-Bold')
            .text(fmtMoney(dedRows[i][1], input.currency), rx + halfW - 94, ty + 7, { width: 84, align: 'right' })
        }
        doc.moveTo(42, ty + 24).lineTo(42 + halfW, ty + 24).strokeColor('#E2E8F0').lineWidth(0.5).stroke()
        doc.moveTo(rx, ty + 24).lineTo(rx + halfW, ty + 24).strokeColor('#E2E8F0').lineWidth(0.5).stroke()
        ty += 24
      }

      // Totals Row
      const totalEarnings = Number((input.earnings.grossSalary + input.earnings.expenseReimbursement).toFixed(2))
      doc.rect(42, ty, halfW, 26).fill('#ECFDF5')
      doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(9).text('Total Earnings', 52, ty + 8)
      doc.text(fmtMoney(totalEarnings, input.currency), 42 + halfW - 104, ty + 8, { width: 94, align: 'right' })

      doc.rect(rx, ty, halfW, 26).fill('#FEF2F2')
      doc.fillColor('#991B1B').font('Helvetica-Bold').fontSize(9).text('Total Deductions', rx + 10, ty + 8)
      doc.text(fmtMoney(input.deductions.totalDeductions, input.currency), rx + halfW - 104, ty + 8, { width: 94, align: 'right' })

      // Net Payable Banner
      y = ty + 40
      doc.roundedRect(42, y, contentW, 56, 6).fill(primary)
      doc.fillColor('#94A3B8').font('Helvetica-Bold').fontSize(8).text('NET PAYABLE SALARY', 56, y + 11)
      doc.fillColor('#34D399').font('Helvetica-Bold').fontSize(18).text(fmtMoney(input.netPayable, input.currency), 56, y + 23)
      doc.fillColor('#E2E8F0').font('Helvetica').fontSize(8).text(amountInWords(input.netPayable, input.currency), 240, y + 21, { width: contentW - 210, align: 'right' })

      // UAE Gratuity Accrual Snapshot
      y += 72
      if (input.gratuity) {
        doc.roundedRect(42, y, contentW, 44, 6).fillAndStroke('#F8FAFC', '#E2E8F0')
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('UAE End-of-Service Gratuity Accrual (Calculated strictly on Basic Salary per UAE Labor Law)', 54, y + 9)
        const gText = input.gratuity.eligible
          ? `Service Tenure: ${input.gratuity.yearsOfService} yrs  ·  Accrued Gratuity: ${fmtMoney(input.gratuity.gratuityAmount, input.currency)}`
          : `Service Tenure: ${input.gratuity.yearsOfService} yrs  ·  Eligible after completing 1 full year of continuous service`
        doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(gText, 54, y + 24)
        y += 60
      }

      // Sign-off & System Note
      doc.fillColor('#64748B').font('Helvetica').fontSize(8)
        .text('This is a computer-generated salary statement issued via MYAN Group HR & Payroll. For inquiries, contact HR / Accounts.', 42, pageH - 42, { width: contentW, align: 'center' })

      doc.end()
    })
  }
}
