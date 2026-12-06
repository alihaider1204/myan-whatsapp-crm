require('ts-node/register/transpile-only')
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ROLES_KEY } = require('../src/common/decorators/roles.decorator')
const { QuotationPdfService } = require('../src/modules/quotations/quotation-pdf.service')
const { QuotationsService, canViewCostAndMargin } = require('../src/modules/quotations/quotations.service')
const { QuotationsController } = require('../src/modules/quotations/quotations.controller')

test('canViewCostAndMargin allows only OWNER and ADMIN and hides from AGENT/MANAGER', () => {
  assert.equal(canViewCostAndMargin('OWNER'), true)
  assert.equal(canViewCostAndMargin('ADMIN'), true)
  assert.equal(canViewCostAndMargin('MANAGER'), false)
  assert.equal(canViewCostAndMargin('AGENT'), false)
  assert.equal(canViewCostAndMargin(undefined), false)
})

test('QuotationPdfService renders a valid multi-page PDF with cover, specs, pricing, T&Cs, and back cover', async () => {
  const pdfSvc = new QuotationPdfService()
  const buffer = await pdfSvc.render({
    quoteNumber: 'MYQ-2026-0001',
    revisionNumber: 1,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    validUntil: new Date('2026-12-14T10:00:00Z'),
    currency: 'AED',
    subtotal: 275000,
    discountPercent: 5,
    discountAmount: 13750,
    total: 261250,
    notes: 'Delivery within 7 business days.',
    customer: { name: 'Al Noor Contracting', phone: '+971501234567', city: 'Dubai', country: 'UAE' },
    preparedBy: 'MYQ Salesman 1',
    template: {
      companyDisplayName: 'MYQ Equipment Machinery Trading LLC',
      tagline: 'Heavy Equipment & Industrial Machinery',
      primaryColor: '#0F172A',
      accentColor: '#D97706',
      coverTitle: 'COMMERCIAL QUOTATION',
      termsAndConditions: '1. 50% advance.\n2. Balance before dispatch.',
      backCoverTitle: 'Thank You for Your Business',
      backCoverContact: 'Dubai, UAE · sales@myangroup.com',
    },
    items: [
      {
        sku: 'EXC-210D',
        name: '21-Ton Hydraulic Crawler Excavator',
        category: 'Earthmoving',
        description: 'Heavy-duty quarry excavator.',
        specs: [
          { label: 'Operating Weight', value: '21,500 kg' },
          { label: 'Engine Power', value: '122 kW / 164 HP' },
        ],
        quantity: 1,
        unitPrice: 275000,
        lineTotal: 275000,
      },
    ],
  })

  assert.ok(Buffer.isBuffer(buffer) && buffer.length > 2000)
  assert.equal(buffer.subarray(0, 5).toString('ascii'), '%PDF-')
  // 5 pages: cover, specs, price schedule, terms & conditions, back cover
  const pageMarkers = buffer.toString('latin1').match(/\/Type \/Page\b/g) || []
  assert.ok(pageMarkers.length >= 5, `expected at least 5 pages, got ${pageMarkers.length}`)
})

test('QuotationsService strips purchaseCost and profitMargin for salesmen while preserving them for CEO/Admin', async () => {
  const storedFiles = []
  const products = [
    {
      id: 'prod-1',
      orgId: 'org-1',
      sku: 'EXC-210D',
      name: '21-Ton Excavator',
      category: 'Earthmoving',
      description: 'Heavy duty',
      specs: [{ label: 'Weight', value: '21,500 kg' }],
      imageUrls: [],
      sellingPrice: 200000,
      purchaseCost: 150000,
      currency: 'AED',
      isActive: true,
    },
  ]
  const prisma = {
    organization: { findUnique: async () => ({ id: 'org-1', name: 'MYQ Equipment', slug: 'myq-equipment-uae', currency: 'AED' }) },
    quotationTemplate: { findUnique: async () => null },
    product: {
      findMany: async () => products,
      count: async () => 1,
    },
    user: { findUnique: async () => ({ firstName: 'MYQ', lastName: 'Salesman 1' }) },
    quotation: {
      count: async () => 0,
      create: async ({ data }) => ({
        id: 'q-1',
        ...data,
        revisions: [{ id: 'rev-1', ...data.revisions.create }],
      }),
    },
  }
  const media = {
    store: async (orgId, buf, mime, name) => {
      storedFiles.push({ orgId, size: buf.length, mime, name })
      return { key: `k/${name}`, url: `/uploads/k/${name}` }
    },
  }
  const svc = new QuotationsService(prisma, new QuotationPdfService(), media)

  // Salesman listing products must NOT see purchaseCost or profitMarginPercent
  const agentProducts = await svc.listProducts('org-1', {}, false)
  assert.equal('purchaseCost' in agentProducts.data[0], false)
  assert.equal('profitMarginPercent' in agentProducts.data[0], false)

  // CEO listing products DOES see purchaseCost and profitMarginPercent (25%)
  const ceoProducts = await svc.listProducts('org-1', {}, true)
  assert.equal(ceoProducts.data[0].purchaseCost, 150000)
  assert.equal(ceoProducts.data[0].profitMarginPercent, 25)

  // Salesman creating quotation: PDF is stored, totals calculated, but totalCost & profitMargin are stripped
  const agentQuote = await svc.create('org-1', { items: [{ productId: 'prod-1', quantity: 1 }], discountPercent: 10 }, 'sales-1', false, 'sales-1')
  assert.equal(agentQuote.subtotal, 200000)
  assert.equal(agentQuote.discountAmount, 20000)
  assert.equal(agentQuote.total, 180000)
  assert.equal('totalCost' in agentQuote, false)
  assert.equal('profitMargin' in agentQuote, false)
  assert.equal('profitMargin' in agentQuote.revisions[0], false)
  assert.equal(storedFiles.length, 1)
  assert.equal(storedFiles[0].mime, 'application/pdf')

  // CEO creating quotation DOES see totalCost (150,000) and profitMargin (30,000)
  const ceoQuote = await svc.create('org-1', { items: [{ productId: 'prod-1', quantity: 1 }], discountPercent: 10 }, 'ceo-1', true)
  assert.equal(ceoQuote.totalCost, 150000)
  assert.equal(ceoQuote.profitMargin, 30000)
})

test('QuotationsController enforces RBAC on template, catalog, and deletion routes', () => {
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.upsertTemplate), ['ADMIN'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.createProduct), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.updateProduct), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.deleteProduct), ['ADMIN'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.delete), ['MANAGER'])
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, QuotationsController.prototype.importProducts), ['MANAGER'])
})

test('Product Excel/CSV import parses .xlsx workbooks, ERP CSVs, formatted prices, and deterministic SKUs', async () => {
  const {
    buildSampleProductsWorkbook,
    parseSpreadsheetBuffer,
    normalizeImportedProducts,
    parsePrice,
    generateDeterministicSku,
  } = require('../src/modules/quotations/product-import.util')

  assert.equal(parsePrice('AED 275,000.50'), 275000.5)
  assert.equal(parsePrice('PKR 4,500,000'), 4500000)
  assert.equal(parsePrice('OMR 12,350'), 12350)
  assert.equal(parsePrice('bad'), null)
  assert.equal(generateDeterministicSku('21-Ton Excavator'), generateDeterministicSku('21-ton excavator'))

  // Round-trip real .xlsx workbook
  const xlsxBuf = await buildSampleProductsWorkbook('PKR', 'Asmach Traders')
  const xlsxRows = await parseSpreadsheetBuffer(xlsxBuf, 'stock.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  const xlsxParsed = normalizeImportedProducts(xlsxRows, 'PKR')
  assert.equal(xlsxParsed.items.length, 3)
  assert.equal(xlsxParsed.items[0].currency, 'PKR')
  assert.equal(xlsxParsed.items[0].sellingPrice, 24500000)

  // ERP-style CSV without SKU column (only Item Name + Rate) + invalid row
  const csv = Buffer.from('Item Name,Rate,Group\nWheel Loader 5T,"AED 185,000",Earthmoving\nBroken Item,0,Misc\nTower Crane 10T,320000,Lifting\n', 'utf8')
  const csvRows = await parseSpreadsheetBuffer(csv, 'erp-export.csv', 'text/csv')
  const csvParsed = normalizeImportedProducts(csvRows, 'AED')
  assert.equal(csvParsed.items.length, 2)
  assert.equal(csvParsed.invalid, 1)
  assert.equal(csvParsed.items[0].sellingPrice, 185000)
  assert.equal(csvParsed.items[0].category, 'Earthmoving')
  assert.ok(csvParsed.items[0].sku.startsWith('WHEELL-'))
})
