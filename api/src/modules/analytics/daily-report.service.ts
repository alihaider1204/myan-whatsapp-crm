import { Injectable, Logger, Optional } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { AnalyticsService } from './analytics.service'
import { NotificationsService } from '../notifications/notifications.service'
import { EmailService } from '../email/email.service'
import { withAdvisoryLock } from '../../common/utils/lock.util'
import { escapeHtml } from '../../common/utils/html.util'

@Injectable()
export class DailyReportService {
  private readonly logger = new Logger(DailyReportService.name)

  constructor(
    private prisma: PrismaService,
    private analytics: AnalyticsService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private email?: EmailService,
  ) {}

  /** Runs daily at 18:00 to deliver company-wise reports to Branch Managers and a consolidated report to the CEO. */
  @Cron('0 18 * * *')
  async scheduledDailyReports() {
    await withAdvisoryLock(this.prisma, 'daily-ceo-reports', async () => {
      await this.sendDailyReports()
    })
  }

  private renderCompanyRowHtml(c: Awaited<ReturnType<AnalyticsService['getCompanyMetrics']>>) {
    const m = c.metrics
    return `<tr>
      <td style="padding:8px;border:1px solid #e2e8f0;font-weight:600">${escapeHtml(c.companyName)}</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.newConversations} / ${m.openConversations}</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.avgFirstResponseMinutes != null ? `${m.avgFirstResponseMinutes}m` : '—'}</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.missedLeads}</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.openFollowUps} (${m.overdueFollowUps} overdue)</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.quotationsCount}</td>
      <td style="padding:8px;border:1px solid #e2e8f0;text-align:right">${m.closedSalesCount} (${escapeHtml(c.currency)} ${m.closedSalesValue.toLocaleString('en-US')})</td>
    </tr>`
  }

  async sendDailyReports(targetCeoUserId?: string) {
    const today = new Date().toISOString().slice(0, 10)
    const ownerMemberships = await this.prisma.membership.findMany({
      where: {
        role: 'OWNER',
        status: 'ACTIVE',
        ...(targetCeoUserId ? { userId: targetCeoUserId } : {}),
      },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    })

    // Group owned orgIds by CEO user
    const ceoOrgs = new Map<string, { email: string; orgIds: string[] }>()
    const allOrgIds = new Set<string>()
    for (const m of ownerMemberships) {
      allOrgIds.add(m.orgId)
      const entry = ceoOrgs.get(m.userId) || { email: m.user.email, orgIds: [] }
      if (!entry.orgIds.includes(m.orgId)) entry.orgIds.push(m.orgId)
      ceoOrgs.set(m.userId, entry)
    }

    const metricsByOrg = new Map<string, Awaited<ReturnType<AnalyticsService['getCompanyMetrics']>>>()
    for (const orgId of allOrgIds) {
      metricsByOrg.set(orgId, await this.analytics.getCompanyMetrics(orgId, 'today'))
    }

    let managerReportsSent = 0
    let ceoReportsSent = 0

    // 1. Company-wise reports to Branch Managers
    for (const [orgId, company] of metricsByOrg) {
      const managers = await this.prisma.membership.findMany({
        where: { orgId, role: 'MANAGER', status: 'ACTIVE' },
        include: { user: { select: { id: true, email: true } } },
      })
      const m = company.metrics
      const title = `Daily Report (${today}) — ${company.companyName}`
      const summary = `New/Open chats: ${m.newConversations}/${m.openConversations} · Avg reply: ${m.avgFirstResponseMinutes ?? '—'}m · Missed SLAs: ${m.missedLeads} · Follow-ups: ${m.openFollowUps} (${m.overdueFollowUps} overdue) · Quotations: ${m.quotationsCount} · Closed sales: ${m.closedSalesCount} (${company.currency} ${m.closedSalesValue})`
      const html = `<h3>${escapeHtml(title)}</h3><table style="border-collapse:collapse;width:100%;font-family:Arial,sans-serif;font-size:13px">
        <thead><tr style="background:#f8fafc">
          <th style="padding:8px;border:1px solid #e2e8f0;text-align:left">Company</th>
          <th style="padding:8px;border:1px solid #e2e8f0">New / Open</th>
          <th style="padding:8px;border:1px solid #e2e8f0">Avg Reply</th>
          <th style="padding:8px;border:1px solid #e2e8f0">Missed SLAs</th>
          <th style="padding:8px;border:1px solid #e2e8f0">Follow-ups</th>
          <th style="padding:8px;border:1px solid #e2e8f0">Quotations</th>
          <th style="padding:8px;border:1px solid #e2e8f0">Closed Sales</th>
        </tr></thead>
        <tbody>${this.renderCompanyRowHtml(company)}</tbody>
      </table>`

      for (const mgr of managers) {
        await this.notifications?.create(orgId, mgr.userId, 'SYSTEM', title, summary, { date: today, reportType: 'company_daily' })
        if (this.email?.isConfigured && mgr.user?.email) {
          await this.email.send(mgr.user.email, title, html).catch(err =>
            this.logger.warn(`Failed sending company daily report to ${mgr.user.email}: ${err?.message || err}`),
          )
        }
        managerReportsSent++
      }
    }

    // 2. Consolidated multi-company report to each CEO (OWNER)
    for (const [ceoUserId, info] of ceoOrgs) {
      const companies = info.orgIds.map(id => metricsByOrg.get(id)).filter(Boolean) as Array<Awaited<ReturnType<AnalyticsService['getCompanyMetrics']>>>
      if (!companies.length) continue
      const totalMissed = companies.reduce((s, c) => s + c.metrics.missedLeads, 0)
      const totalQuotes = companies.reduce((s, c) => s + c.metrics.quotationsCount, 0)
      const totalClosed = companies.reduce((s, c) => s + c.metrics.closedSalesCount, 0)
      const title = `Consolidated CEO Daily Report (${today}) — ${companies.length} Companies`
      const summary = `Companies: ${companies.length} · Missed SLAs: ${totalMissed} · Quotations: ${totalQuotes} · Closed Sales: ${totalClosed}`
      const html = `<h3>${escapeHtml(title)}</h3><table style="border-collapse:collapse;width:100%;font-family:Arial,sans-serif;font-size:13px">
        <thead><tr style="background:#0f172a;color:#fff">
          <th style="padding:8px;border:1px solid #334155;text-align:left">Company</th>
          <th style="padding:8px;border:1px solid #334155">New / Open</th>
          <th style="padding:8px;border:1px solid #334155">Avg Reply</th>
          <th style="padding:8px;border:1px solid #334155">Missed SLAs</th>
          <th style="padding:8px;border:1px solid #334155">Follow-ups</th>
          <th style="padding:8px;border:1px solid #334155">Quotations</th>
          <th style="padding:8px;border:1px solid #334155">Closed Sales</th>
        </tr></thead>
        <tbody>${companies.map(c => this.renderCompanyRowHtml(c)).join('')}</tbody>
      </table>`

      await this.notifications?.create(companies[0].orgId, ceoUserId, 'SYSTEM', title, summary, { date: today, reportType: 'ceo_consolidated' })
      if (this.email?.isConfigured && info.email) {
        await this.email.send(info.email, title, html).catch(err =>
          this.logger.warn(`Failed sending CEO consolidated report to ${info.email}: ${err?.message || err}`),
        )
      }
      ceoReportsSent++
    }

    return { date: today, companiesReported: metricsByOrg.size, managerReportsSent, ceoReportsSent }
  }
}
