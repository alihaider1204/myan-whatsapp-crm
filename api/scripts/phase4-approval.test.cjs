require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ROLES_KEY } = require('../src/common/decorators/roles.decorator')
const { QuotationPdfService } = require('../src/modules/quotations/quotation-pdf.service')
const { QuotationsService } = require('../src/modules/quotations/quotations.service')
const { QuotationsController } = require('../src/modules/quotations/quotations.controller')
const { OrgsController } = require('../src/modules/orgs/orgs.controller')

test('discount above salesman limit sets PENDING_APPROVAL, notifies CEO, and blocks WhatsApp send', async () => {
  const notifications = []
  let savedQuote = null
  const prisma = {
    organization: { findUnique: async () => ({ id: 'org-1', name: 'MYQ Equipment', slug: 'myq-equipment-uae', currency: 'AED' }) },
    quotationTemplate: { findUnique: async () => null },
    membership: {
      findUnique: async () => ({ role: 'AGENT', maxDiscountPercent: 5 }),
      findMany: async () => [{ userId: 'ceo-1', user: { id: 'ceo-1', email: 'ceo@myangroup.com' } }],
    },
    product: {
      findMany: async () => [{ id: 'p-1', sku: 'EXC-1', name: 'Excavator', sellingPrice: 100000, purchaseCost: 80000, specs: [], imageUrls: [] }],
    },
    user: { findUnique: async () => ({ firstName: 'MYQ', lastName: 'Salesman 1' }) },
    quotation: {
      count: async () => 0,
      create: async ({ data }) => {
        savedQuote = { id: 'q-1', ...data, revisions: [{ id: 'r-1', ...data.revisions.create }] }
        return savedQuote
      },
      findFirst: async () => savedQuote,
    },
  }
  const media = { store: async (_o, _b, _m, name) => ({ key: `k/${name}`, url: `/uploads/${name}` }) }
  const messages = { sendMedia: async () => assert.fail('must not send while PENDING_APPROVAL') }
  const notifSvc = { create: async (_o, userId, type, title, body) => notifications.push({ userId, type, title, body }) }

  const svc = new QuotationsService(prisma, new QuotationPdfService(), media, messages, notifSvc)

  // 12% discount > 5% limit → PENDING_APPROVAL + CEO notified
  const created = await svc.create('org-1', { items: [{ productId: 'p-1', quantity: 1 }], discountPercent: 12 }, 'sales-1', false, 'sales-1')
  assert.equal(created.status, 'PENDING_APPROVAL')
  assert.equal(created.requestedDiscountPercent, 12)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].userId, 'ceo-1')

  // Attempting to send via WhatsApp must fail before approval
  await assert.rejects(() => svc.sendViaWhatsApp('org-1', 'q-1', 'conv-1', 'sales-1', 'sales-1'), /CEO discount approval/)
})

test('CEO can approve, reject, or revise discount & regenerate PDF across owned companies', async () => {
  const notifications = []
  let current = {
    id: 'q-9',
    orgId: 'org-oman',
    quoteNumber: 'SATR-2026-0001',
    createdById: 'sales-oman-1',
    status: 'PENDING_APPROVAL',
    currency: 'OMR',
    subtotal: 20000,
    discountPercent: 15,
    discountAmount: 3000,
    total: 17000,
    totalCost: 14000,
    profitMargin: 3000,
    currentRevision: 1,
    items: [{ productId: 'p-oman', sku: 'LDR-1', name: 'Wheel Loader', quantity: 1, unitPrice: 20000, lineTotal: 20000, specs: [], imageUrls: [] }],
    contact: { id: 'c-1', name: 'Oman Infra LLC', phone: '+96890001122' },
  }
  const prisma = {
    organization: { findUnique: async () => ({ id: 'org-oman', name: 'SA Trading', slug: 'sa-trading-oman', currency: 'OMR' }) },
    quotationTemplate: { findUnique: async () => null },
    membership: {
      findFirst: async ({ where }) => (where.userId === 'ceo-1' && where.orgId === 'org-oman' && where.role === 'OWNER' ? { id: 'm-ceo' } : null),
    },
    product: {
      findMany: async () => [{ id: 'p-oman', sku: 'LDR-1', name: 'Wheel Loader', sellingPrice: 20000, purchaseCost: 14000, specs: [], imageUrls: [] }],
    },
    user: { findUnique: async () => ({ firstName: 'MYAN', lastName: 'CEO' }) },
    quotation: {
      findUnique: async () => current,
      update: async ({ data }) => {
        current = { ...current, ...data, revisions: data.revisions ? [{ id: 'r-2', ...data.revisions.create }] : [] }
        return current
      },
    },
  }
  const media = { store: async (_o, _b, _m, name) => ({ key: `k/${name}`, url: `/uploads/${name}` }) }
  const notifSvc = { create: async (_o, userId, type, title, body) => notifications.push({ userId, type, title, body }) }

  const svc = new QuotationsService(prisma, new QuotationPdfService(), media, undefined, notifSvc)

  // CEO logged into UAE org ('org-uae') revises Oman quotation to 8% discount
  const revised = await svc.decideApproval('org-uae', 'q-9', { action: 'REVISE', revisedDiscountPercent: 8, note: 'Max 8% approved' }, 'ceo-1')
  assert.equal(revised.status, 'APPROVED')
  assert.equal(revised.currentRevision, 2)
  assert.equal(revised.discountPercent, 8)
  assert.equal(revised.total, 18400)
  assert.equal(revised.profitMargin, 4400)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].userId, 'sales-oman-1')
})

test('Approval routes require OWNER (CEO) and discount-limit route requires ADMIN', () => {
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.listApprovals), ['OWNER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.approve), ['OWNER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, OrgsController.prototype.updateDiscountLimit), ['ADMIN'])
})
