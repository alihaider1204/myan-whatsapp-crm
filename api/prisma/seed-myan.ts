import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import { encrypt } from '../src/common/utils/crypto.util'

const prisma = new PrismaClient()

type CompanySpec = {
  name: string
  slug: string
  timezone: string
  currency: string
  placeholderPhone: string
  placeholderPhoneNumberId: string
  manager: { email: string; firstName: string; lastName: string }
  salesmen: Array<{ email: string; firstName: string; lastName: string }>
}

const MYAN_COMPANIES: CompanySpec[] = [
  {
    name: 'MYQ Equipment Machinery Trading LLC',
    slug: 'myq-equipment-uae',
    timezone: 'Asia/Dubai',
    currency: 'AED',
    placeholderPhone: '+971500000001',
    placeholderPhoneNumberId: 'myan_waba_myq_equipment',
    manager: { email: 'manager.myq@myangroup.com', firstName: 'MYQ', lastName: 'Manager' },
    salesmen: [
      { email: 'sales1.myq@myangroup.com', firstName: 'MYQ', lastName: 'Salesman 1' },
      { email: 'sales2.myq@myangroup.com', firstName: 'MYQ', lastName: 'Salesman 2' },
    ],
  },
  {
    name: 'MYAN General Trading LLC',
    slug: 'myan-general-uae',
    timezone: 'Asia/Dubai',
    currency: 'AED',
    placeholderPhone: '+971500000002',
    placeholderPhoneNumberId: 'myan_waba_myan_general',
    manager: { email: 'manager.myan@myangroup.com', firstName: 'MYAN', lastName: 'Manager' },
    salesmen: [
      { email: 'sales1.myan@myangroup.com', firstName: 'MYAN', lastName: 'Salesman 1' },
      { email: 'sales2.myan@myangroup.com', firstName: 'MYAN', lastName: 'Salesman 2' },
    ],
  },
  {
    name: 'REMACH Services & Maintenance LLC',
    slug: 'remach-services-uae',
    timezone: 'Asia/Dubai',
    currency: 'AED',
    placeholderPhone: '+971500000003',
    placeholderPhoneNumberId: 'myan_waba_remach',
    manager: { email: 'manager.remach@myangroup.com', firstName: 'REMACH', lastName: 'Manager' },
    salesmen: [
      { email: 'sales1.remach@myangroup.com', firstName: 'REMACH', lastName: 'Salesman 1' },
      { email: 'sales2.remach@myangroup.com', firstName: 'REMACH', lastName: 'Salesman 2' },
    ],
  },
  {
    name: 'SA Trading',
    slug: 'sa-trading-oman',
    timezone: 'Asia/Muscat',
    currency: 'OMR',
    placeholderPhone: '+96890000004',
    placeholderPhoneNumberId: 'myan_waba_sa_trading',
    manager: { email: 'manager.sa@myangroup.com', firstName: 'SA Trading', lastName: 'Manager' },
    salesmen: [
      { email: 'sales1.sa@myangroup.com', firstName: 'SA Trading', lastName: 'Salesman 1' },
      { email: 'sales2.sa@myangroup.com', firstName: 'SA Trading', lastName: 'Salesman 2' },
    ],
  },
  {
    name: 'Asmach Traders',
    slug: 'asmach-traders-pk',
    timezone: 'Asia/Karachi',
    currency: 'PKR',
    placeholderPhone: '+923000000005',
    placeholderPhoneNumberId: 'myan_waba_asmach',
    manager: { email: 'manager.asmach@myangroup.com', firstName: 'Asmach', lastName: 'Manager' },
    salesmen: [
      { email: 'sales1.asmach@myangroup.com', firstName: 'Asmach', lastName: 'Salesman 1' },
      { email: 'sales2.asmach@myangroup.com', firstName: 'Asmach', lastName: 'Salesman 2' },
    ],
  },
]

async function upsertUser(email: string, firstName: string, lastName: string, passwordHash: string) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, firstName, lastName, passwordHash, emailVerified: true },
  })
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error('Refusing to seed MYAN starter accounts in production without ALLOW_PRODUCTION_SEED=true')
  }

  const defaultPassword = process.env.MYAN_SEED_PASSWORD || 'MyanGroup1234!'
  const passwordHash = await bcrypt.hash(defaultPassword, 12)

  console.log('Seeding MYAN Group (5 companies, 1 CEO, 5 managers, 10 salesmen)...')

  const ceo = await upsertUser('ceo@myangroup.com', 'MYAN', 'CEO', passwordHash)

  for (const company of MYAN_COMPANIES) {
    const org = await prisma.organization.upsert({
      where: { slug: company.slug },
      update: { name: company.name, timezone: company.timezone, currency: company.currency },
      create: {
        name: company.name,
        slug: company.slug,
        timezone: company.timezone,
        language: 'en',
        currency: company.currency,
        businessHours: {
          timezone: company.timezone,
          days: {
            mon: [{ start: '09:00', end: '18:00' }],
            tue: [{ start: '09:00', end: '18:00' }],
            wed: [{ start: '09:00', end: '18:00' }],
            thu: [{ start: '09:00', end: '18:00' }],
            fri: [{ start: '09:00', end: '18:00' }],
            sat: [{ start: '09:00', end: '14:00' }],
          },
        },
      },
    })

    await prisma.orgSettings.upsert({
      where: { orgId: org.id },
      update: {},
      create: { orgId: org.id, maxAgents: 25, maxPhoneNumbers: 5, aiEnabled: false },
    })

    await prisma.subscription.upsert({
      where: { orgId: org.id },
      update: {},
      create: { orgId: org.id, plan: 'ENTERPRISE', status: 'ACTIVE' },
    })

    // CEO has OWNER access across all 5 companies
    await prisma.membership.upsert({
      where: { userId_orgId: { userId: ceo.id, orgId: org.id } },
      update: { role: 'OWNER', status: 'ACTIVE' },
      create: { userId: ceo.id, orgId: org.id, role: 'OWNER', status: 'ACTIVE' },
    })

    // Branch Manager
    const mgr = await upsertUser(company.manager.email, company.manager.firstName, company.manager.lastName, passwordHash)
    await prisma.membership.upsert({
      where: { userId_orgId: { userId: mgr.id, orgId: org.id } },
      update: { role: 'MANAGER', status: 'ACTIVE' },
      create: { userId: mgr.id, orgId: org.id, role: 'MANAGER', status: 'ACTIVE' },
    })

    // 2 Salesmen (AGENT)
    for (const s of company.salesmen) {
      const user = await upsertUser(s.email, s.firstName, s.lastName, passwordHash)
      await prisma.membership.upsert({
        where: { userId_orgId: { userId: user.id, orgId: org.id } },
        update: { role: 'AGENT', status: 'ACTIVE' },
        create: { userId: user.id, orgId: org.id, role: 'AGENT', status: 'ACTIVE' },
      })
    }

    // Default labels
    for (const { name, color } of [
      { name: 'Hot Lead', color: '#EF4444' },
      { name: 'Quotation Sent', color: '#3B82F6' },
      { name: 'Follow-up', color: '#F59E0B' },
      { name: 'Closed Won', color: '#22C55E' },
    ]) {
      await prisma.label.upsert({ where: { orgId_name: { orgId: org.id, name } }, update: {}, create: { orgId: org.id, name, color } })
    }

    // Alternating Round-Robin assignment rule (onlineOnly: false, 15m human-reply SLA auto-transfer)
    const existingRule = await prisma.assignmentRule.findFirst({ where: { orgId: org.id, name: 'Alternating Salesmen' } })
    if (!existingRule) {
      await prisma.assignmentRule.create({
        data: {
          orgId: org.id,
          name: 'Alternating Salesmen',
          priority: 100,
          strategy: 'ROUND_ROBIN',
          onlineOnly: false,
          slaMinutes: 15,
          enabled: true,
        },
      })
    } else if (existingRule.slaMinutes === 0) {
      await prisma.assignmentRule.update({ where: { id: existingRule.id }, data: { slaMinutes: 15 } })
    }

    // WABA record (CONNECTED with encrypted mock token in dev/mock mode; PENDING until live Meta credentials are added in meta mode)
    const mockStatus = process.env.WHATSAPP_PROVIDER === 'meta' ? 'PENDING' : 'CONNECTED'
    await prisma.wabaAccount.upsert({
      where: { phoneNumberId: company.placeholderPhoneNumberId },
      update: {
        accessTokenEnc: encrypt('mock-dev-token'),
        ...(mockStatus === 'CONNECTED' ? { status: 'CONNECTED' } : {}),
      },
      create: {
        orgId: org.id,
        displayName: company.name,
        phoneNumber: company.placeholderPhone,
        phoneNumberId: company.placeholderPhoneNumberId,
        wabaId: `waba_${company.slug}`,
        accessTokenEnc: encrypt('mock-dev-token'),
        status: mockStatus,
      },
    })

    // Company-specific multi-page PDF quotation template
    const brandColors: Record<string, { primary: string; accent: string; tagline: string; contact: string }> = {
      'myq-equipment-uae': {
        primary: '#0F172A',
        accent: '#D97706',
        tagline: 'Heavy Equipment & Industrial Machinery Trading — UAE',
        contact: 'Dubai, United Arab Emirates · sales@myangroup.com',
      },
      'myan-general-uae': {
        primary: '#1E293B',
        accent: '#0284C7',
        tagline: 'General Trading & Industrial Supply — UAE',
        contact: 'Dubai, United Arab Emirates · trading@myangroup.com',
      },
      'remach-services-uae': {
        primary: '#14532D',
        accent: '#16A34A',
        tagline: 'Equipment Services, Overhaul & Maintenance — UAE',
        contact: 'Sharjah / Dubai, UAE · service@myangroup.com',
      },
      'sa-trading-oman': {
        primary: '#312E81',
        accent: '#EAB308',
        tagline: 'Machinery & Commercial Trading — Sultanate of Oman',
        contact: 'Muscat, Oman · oman@myangroup.com',
      },
      'asmach-traders-pk': {
        primary: '#7C2D12',
        accent: '#F59E0B',
        tagline: 'Industrial Machinery & Equipment Solutions — Pakistan',
        contact: 'Lahore / Karachi, Pakistan · pk@myangroup.com',
      },
    }
    const brand = brandColors[company.slug] || brandColors['myq-equipment-uae']
    await prisma.quotationTemplate.upsert({
      where: { orgId: org.id },
      update: {},
      create: {
        orgId: org.id,
        companyDisplayName: company.name,
        tagline: brand.tagline,
        primaryColor: brand.primary,
        accentColor: brand.accent,
        coverTitle: 'COMMERCIAL QUOTATION',
        coverSubtitle: `Prepared exclusively by ${company.name}`,
        termsAndConditions: [
          '1. Validity: This quotation is valid for 15 calendar days from the date of issue.',
          '2. Payment Terms: 50% advance payment upon order confirmation; 50% balance prior to dispatch/delivery.',
          '3. Delivery: Ex-works / as agreed in writing, subject to prior sale and stock availability.',
          '4. Warranty: Standard manufacturer warranty covers manufacturing defects only.',
          `5. Governing Currency: All prices are quoted in ${company.currency} excluding applicable VAT/customs duties unless stated.`,
        ].join('\n'),
        backCoverTitle: 'Thank You for Your Business',
        backCoverContact: `${company.name}\n${brand.contact}`,
        footerText: `${company.name} · Official Commercial Quotation`,
      },
    })

    // Starter machinery catalog item (with purchaseCost hidden from salesmen)
    await prisma.product.upsert({
      where: { orgId_sku: { orgId: org.id, sku: 'EXC-210D' } },
      update: {},
      create: {
        orgId: org.id,
        sku: 'EXC-210D',
        name: '21-Ton Hydraulic Crawler Excavator',
        category: 'Earthmoving',
        description: 'Heavy-duty crawler excavator engineered for quarry, roadwork, and high-output earthmoving.',
        specs: [
          { label: 'Operating Weight', value: '21,500 kg' },
          { label: 'Engine Power', value: '122 kW / 164 HP' },
          { label: 'Bucket Capacity', value: '1.05 m3' },
          { label: 'Max Digging Depth', value: '6,620 mm' },
        ],
        sellingPrice: company.currency === 'OMR' ? 28500 : company.currency === 'PKR' ? 21500000 : 275000,
        purchaseCost: company.currency === 'OMR' ? 22800 : company.currency === 'PKR' ? 17200000 : 220000,
        currency: company.currency,
      },
    })
  }

  console.log('MYAN Group seed complete!')
  console.log(`  CEO login: ceo@myangroup.com / ${defaultPassword}`)
  console.log('  Companies:', MYAN_COMPANIES.map(c => c.name).join(', '))
}

main()
  .catch(err => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
