require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ROLES_KEY } = require('../src/common/decorators/roles.decorator')
const { AnalyticsService } = require('../src/modules/analytics/analytics.service')
const { DailyReportService } = require('../src/modules/analytics/daily-report.service')
const { AnalyticsController } = require('../src/modules/analytics/analytics.controller')

test('AnalyticsService.getCeoOverview consolidates metrics across all owned companies by currency', async () => {
  const orgs = {
    'org-uae': { id: 'org-uae', name: 'MYQ Equipment', slug: 'myq-equipment-uae', timezone: 'Asia/Dubai', currency: 'AED' },
    'org-oman': { id: 'org-oman', name: 'SA Trading', slug: 'sa-trading-oman', timezone: 'Asia/Muscat', currency: 'OMR' },
  }
  const prisma = {
    membership: {
      findMany: async ({ where }) => {
        if (where.userId === 'ceo-1') return [{ orgId: 'org-uae' }, { orgId: 'org-oman' }]
        return [{ userId: `sales-${where.orgId}`, user: { id: `sales-${where.orgId}`, firstName: 'Sales', lastName: '1' } }]
      },
    },
    organization: { findUnique: async ({ where }) => orgs[where.id] },
    conversation: { count: async ({ where }) => (where.orgId === 'org-uae' ? 10 : 4) },
    slaTransferLog: { count: async ({ where }) => (where.orgId === 'org-uae' ? 2 : 1) },
    task: { count: async ({ where }) => (where.dueAt ? 1 : 3) },
    quotation: {
      aggregate: async ({ where }) => ({ _count: { _all: 2 }, _sum: { total: where.orgId === 'org-uae' ? 500000 : 20000 } }),
      count: async () => 1,
    },
    deal: {
      aggregate: async ({ where }) => ({ _count: { _all: 1 }, _sum: { value: where.orgId === 'org-uae' ? 250000 : 12000 } }),
    },
    $queryRaw: async () => [{ avg: 6.5 }],
  }

  const svc = new AnalyticsService(prisma)
  const overview = await svc.getCeoOverview('ceo-1', 'org-uae', '7d')

  assert.equal(overview.companyCount, 2)
  assert.equal(overview.consolidated.missedLeads, 3)
  assert.equal(overview.consolidated.quotationsCount, 4)
  assert.equal(overview.consolidated.pendingApprovals, 2)
  assert.equal(overview.consolidated.closedSalesCount, 2)
  assert.equal(overview.consolidated.avgFirstResponseMinutes, 6.5)
  assert.deepEqual(overview.consolidated.closedSalesByCurrency, { AED: 250000, OMR: 12000 })
})

test('DailyReportService sends company-wise reports to Branch Managers and one consolidated report to CEO', async () => {
  const notifications = []
  const emails = []
  const prisma = {
    membership: {
      findMany: async ({ where }) => {
        if (where.role === 'OWNER') {
          return [
            { orgId: 'org-1', userId: 'ceo-1', user: { id: 'ceo-1', email: 'ceo@myangroup.com', firstName: 'MYAN', lastName: 'CEO' } },
            { orgId: 'org-2', userId: 'ceo-1', user: { id: 'ceo-1', email: 'ceo@myangroup.com', firstName: 'MYAN', lastName: 'CEO' } },
          ]
        }
        return [{ userId: `mgr-${where.orgId}`, user: { id: `mgr-${where.orgId}`, email: `mgr.${where.orgId}@myangroup.com` } }]
      },
    },
  }
  const fakeAnalytics = {
    getCompanyMetrics: async orgId => ({
      orgId,
      companyName: orgId === 'org-1' ? 'MYQ Equipment' : 'SA Trading',
      currency: orgId === 'org-1' ? 'AED' : 'OMR',
      metrics: {
        openConversations: 5,
        newConversations: 3,
        avgFirstResponseMinutes: 8,
        missedLeads: 1,
        openFollowUps: 2,
        overdueFollowUps: 1,
        quotationsCount: 2,
        quotationsValue: 100000,
        pendingApprovals: 1,
        closedSalesCount: 1,
        closedSalesValue: 50000,
      },
      salesmen: [],
    }),
  }
  const notifSvc = { create: async (_o, userId, _t, title, body, data) => notifications.push({ userId, title, body, data }) }
  const emailSvc = { isConfigured: true, send: async (to, subject, html) => emails.push({ to, subject, html }) }

  const daily = new DailyReportService(prisma, fakeAnalytics, notifSvc, emailSvc)
  const result = await daily.sendDailyReports()

  assert.equal(result.companiesReported, 2)
  assert.equal(result.managerReportsSent, 2)
  assert.equal(result.ceoReportsSent, 1)
  assert.ok(notifications.some(n => n.userId === 'mgr-org-1' && n.data.reportType === 'company_daily'))
  assert.ok(notifications.some(n => n.userId === 'mgr-org-2' && n.data.reportType === 'company_daily'))
  assert.ok(notifications.some(n => n.userId === 'ceo-1' && n.data.reportType === 'ceo_consolidated'))
  assert.equal(emails.length, 3)
  assert.ok(emails.find(e => e.to === 'ceo@myangroup.com').html.includes('MYQ Equipment'))
  assert.ok(emails.find(e => e.to === 'ceo@myangroup.com').html.includes('SA Trading'))
})

test('AnalyticsController restricts CEO overview to OWNER and team summary to MANAGER', () => {
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, AnalyticsController.prototype.ceoOverview), ['OWNER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, AnalyticsController.prototype.sendDailyReport), ['OWNER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, AnalyticsController.prototype.teamSummary), ['MANAGER'])
})
