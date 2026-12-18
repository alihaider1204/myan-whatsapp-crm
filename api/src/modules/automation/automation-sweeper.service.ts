import { Injectable, Logger } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { AutomationEngineService } from './automation-engine.service'

const SWEEP_TRIGGERS = [
  'QUOTATION_STALE',
  'INVOICE_OVERDUE',
  'PDC_MATURING_SOON',
  'DEAL_STALE',
  'LOW_STOCK_ALERT',
  'DOCUMENT_EXPIRING',
] as const

function daysBetween(older: Date, newer: Date): number {
  return Math.floor((newer.getTime() - older.getTime()) / 86_400_000)
}

@Injectable()
export class AutomationSweeperService {
  private readonly logger = new Logger(AutomationSweeperService.name)

  constructor(
    private prisma: PrismaService,
    private engine: AutomationEngineService,
  ) {}

  /** Daily 10:00 AM UAE (06:00 UTC) scheduled sweep across orgs with active sweep rules. */
  @Cron('0 6 * * *')
  async dailyScheduledSweeps() {
    try {
      const activeRules = await this.prisma.automation.findMany({
        where: { isActive: true, triggers: { some: { type: { in: [...SWEEP_TRIGGERS] } } } },
        distinct: ['orgId'],
        select: { orgId: true },
      })
      for (const { orgId } of activeRules) {
        await this.runOrgSweeps(orgId).catch(err =>
          this.logger.warn(`Scheduled sweep failed for org ${orgId}: ${err?.message}`),
        )
      }
    } catch (err: any) {
      this.logger.warn(`Daily automation sweep skipped: ${err?.message}`)
    }
  }

  /**
   * Runs all zero-AI scheduled CRM sweeps for a single workspace.
   * Zero-N+1: only queries tables that have an active automation trigger configured in this org.
   */
  async runOrgSweeps(orgId: string) {
    const activeTriggers = await this.prisma.automationTrigger.findMany({
      where: {
        type: { in: [...SWEEP_TRIGGERS] },
        automation: { orgId, isActive: true },
      },
      select: { type: true, config: true },
    })

    const activeTypes = new Set(activeTriggers.map(t => t.type))
    const now = new Date()
    const todayIso = now.toISOString().slice(0, 10)
    const summary: Record<string, number> = {
      QUOTATION_STALE: 0,
      INVOICE_OVERDUE: 0,
      PDC_MATURING_SOON: 0,
      DEAL_STALE: 0,
      LOW_STOCK_ALERT: 0,
      DOCUMENT_EXPIRING: 0,
    }

    if (!activeTypes.size) {
      return { checked: false, message: 'No active scheduled automation rules in this workspace', triggered: summary, totalTriggered: 0 }
    }

    // 1. Stale Sent Quotations
    if (activeTypes.has('QUOTATION_STALE')) {
      const sentQuotes = await this.prisma.quotation.findMany({
        where: { orgId, status: 'SENT' },
        select: { id: true, quoteNumber: true, contactId: true, total: true, currency: true, sentAt: true, updatedAt: true },
        take: 100,
      })
      for (const q of sentQuotes) {
        const refDate = q.sentAt || q.updatedAt
        const ageDays = Math.max(0, daysBetween(refDate, now))
        if (ageDays < 1) continue
        const runs = await this.engine.evaluate({
          type: 'QUOTATION_STALE',
          orgId,
          eventId: `sweep:QUOTATION_STALE:${q.id}:${todayIso}`,
          quotationId: q.id,
          contactId: q.contactId || undefined,
          reference: q.quoteNumber,
          amount: q.total,
          currency: q.currency || 'AED',
          daysOverdue: ageDays,
          status: 'SENT',
          entityType: 'QUOTATION',
          entityId: q.id,
        })
        summary.QUOTATION_STALE += runs.length
      }
    }

    // 2. Overdue Commercial Invoices
    if (activeTypes.has('INVOICE_OVERDUE')) {
      const invoices = await this.prisma.commercialInvoice.findMany({
        where: { orgId, status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: now } },
        select: { id: true, invoiceNumber: true, contactId: true, total: true, amountPaid: true, currency: true, dueDate: true },
        take: 100,
      })
      for (const inv of invoices) {
        const balance = Math.max(0, Number(((inv.total || 0) - (inv.amountPaid || 0)).toFixed(2)))
        if (balance <= 0 || !inv.dueDate) continue
        const overdueDays = Math.max(1, daysBetween(inv.dueDate, now))
        const runs = await this.engine.evaluate({
          type: 'INVOICE_OVERDUE',
          orgId,
          eventId: `sweep:INVOICE_OVERDUE:${inv.id}:${todayIso}`,
          invoiceId: inv.id,
          contactId: inv.contactId || undefined,
          reference: inv.invoiceNumber,
          amount: balance,
          currency: inv.currency || 'AED',
          daysOverdue: overdueDays,
          status: 'OVERDUE',
          entityType: 'INVOICE',
          entityId: inv.id,
        })
        summary.INVOICE_OVERDUE += runs.length
      }
    }

    // 3. Maturing Post-Dated Cheques (PDCs)
    if (activeTypes.has('PDC_MATURING_SOON')) {
      const pdcs = await this.prisma.postDatedCheque.findMany({
        where: { orgId, status: 'HOLDING' },
        select: { id: true, chequeNumber: true, contactId: true, bankName: true, amount: true, currency: true, maturityDate: true },
        take: 100,
      })
      for (const pdc of pdcs) {
        if (!pdc.maturityDate) continue
        const matDate = new Date(`${pdc.maturityDate}T00:00:00Z`)
        if (Number.isNaN(matDate.getTime())) continue
        const daysLeft = Math.ceil((matDate.getTime() - now.getTime()) / 86_400_000)
        if (daysLeft < -7 || daysLeft > 14) continue
        const runs = await this.engine.evaluate({
          type: 'PDC_MATURING_SOON',
          orgId,
          eventId: `sweep:PDC_MATURING_SOON:${pdc.id}:${todayIso}`,
          contactId: pdc.contactId || undefined,
          reference: pdc.chequeNumber,
          entityTitle: `${pdc.bankName} Cheque #${pdc.chequeNumber}`,
          amount: pdc.amount,
          currency: pdc.currency || 'AED',
          daysOverdue: Math.max(0, daysLeft),
          status: 'HOLDING',
        })
        summary.PDC_MATURING_SOON += runs.length
      }
    }

    // 4. Stale Open Pipeline Deals
    if (activeTypes.has('DEAL_STALE')) {
      const openDeals = await this.prisma.deal.findMany({
        where: { orgId, stage: { notIn: ['won', 'lost'] } },
        select: { id: true, title: true, leadId: true, stage: true, value: true, updatedAt: true },
        take: 100,
      })
      for (const d of openDeals) {
        const idleDays = Math.max(0, daysBetween(d.updatedAt, now))
        if (idleDays < 1) continue
        const runs = await this.engine.evaluate({
          type: 'DEAL_STALE',
          orgId,
          eventId: `sweep:DEAL_STALE:${d.id}:${todayIso}`,
          dealId: d.id,
          leadId: d.leadId,
          reference: d.title,
          entityTitle: d.title,
          amount: d.value ?? 0,
          currency: 'AED',
          daysOverdue: idleDays,
          status: d.stage,
          entityType: 'DEAL',
          entityId: d.id,
        })
        summary.DEAL_STALE += runs.length
      }
    }

    // 5. Low Warehouse Stock Alert
    if (activeTypes.has('LOW_STOCK_ALERT')) {
      const stocks = await this.prisma.warehouseStock.findMany({
        where: { orgId, reorderPoint: { gt: 0 } },
        include: {
          product: { select: { name: true, sku: true } },
          warehouse: { select: { name: true, code: true } },
        },
        take: 200,
      })
      for (const s of stocks) {
        const available = Math.max(0, (s.quantity || 0) - (s.reservedQuantity || 0))
        if (available > (s.reorderPoint || 0)) continue
        const runs = await this.engine.evaluate({
          type: 'LOW_STOCK_ALERT',
          orgId,
          eventId: `sweep:LOW_STOCK_ALERT:${s.id}:${todayIso}`,
          reference: `${s.warehouse?.name || 'Warehouse'} (${s.product?.sku || 'SKU'})`,
          entityTitle: s.product?.name || 'Equipment Item',
          amount: available,
          currency: 'units',
          status: 'LOW_STOCK',
        })
        summary.LOW_STOCK_ALERT += runs.length
      }
    }

    // 6. Expiring Employee Visas/EIDs & Company PRO Licenses
    if (activeTypes.has('DOCUMENT_EXPIRING')) {
      const [empDocs, proDocs] = await Promise.all([
        this.prisma.employeeDocument.findMany({
          where: { orgId },
          select: { id: true, title: true, docType: true, expiryDate: true },
          take: 150,
        }),
        this.prisma.companyComplianceDoc.findMany({
          where: { orgId, status: { not: 'ARCHIVED' } },
          select: { id: true, title: true, category: true, expiryDate: true },
          take: 150,
        }),
      ])
      const allDocs = [
        ...empDocs.map(d => ({ id: d.id, title: d.title, ref: d.docType, expiryDate: d.expiryDate })),
        ...proDocs.map(d => ({ id: d.id, title: d.title, ref: d.category, expiryDate: d.expiryDate })),
      ]
      for (const d of allDocs) {
        if (!d.expiryDate) continue
        const exp = new Date(`${d.expiryDate}T00:00:00Z`)
        if (Number.isNaN(exp.getTime())) continue
        const daysLeft = Math.ceil((exp.getTime() - now.getTime()) / 86_400_000)
        if (daysLeft < -30 || daysLeft > 60) continue
        const runs = await this.engine.evaluate({
          type: 'DOCUMENT_EXPIRING',
          orgId,
          eventId: `sweep:DOCUMENT_EXPIRING:${d.id}:${todayIso}`,
          reference: d.ref,
          entityTitle: d.title,
          daysOverdue: Math.max(0, daysLeft),
          status: daysLeft < 0 ? 'EXPIRED' : 'EXPIRING_SOON',
        })
        summary.DOCUMENT_EXPIRING += runs.length
      }
    }

    const totalTriggered = Object.values(summary).reduce((a, b) => a + b, 0)
    return {
      checked: true,
      date: todayIso,
      activeSweepTypes: [...activeTypes],
      triggered: summary,
      totalTriggered,
    }
  }
}
