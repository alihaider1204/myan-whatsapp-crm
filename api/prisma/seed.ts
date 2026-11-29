import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import 'reflect-metadata'
import { ChatbotService } from '../src/modules/chatbot/chatbot.service'

const prisma = new PrismaClient()

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error('Refusing to seed demo data in production (set ALLOW_PRODUCTION_SEED=true to override)')
  }
  console.log('Seeding database...')

  const passwordHash = await bcrypt.hash('Admin1234!', 12)

  const user = await prisma.user.upsert({
    where: { email: 'admin@chatflow.ai' },
    update: {},
    create: {
      email: 'admin@chatflow.ai',
      passwordHash,
      firstName: 'Admin',
      lastName: 'User',
      emailVerified: true,
    },
  })

  const org = await prisma.organization.upsert({
    where: { slug: 'demo-workspace' },
    update: {},
    create: {
      name: 'Demo Workspace',
      slug: 'demo-workspace',
      timezone: 'UTC',
      language: 'en',
      businessHours: {
        timezone: 'UTC',
        days: {
          mon: [{ start: '09:00', end: '18:00' }],
          tue: [{ start: '09:00', end: '18:00' }],
          wed: [{ start: '09:00', end: '18:00' }],
          thu: [{ start: '09:00', end: '18:00' }],
          fri: [{ start: '09:00', end: '18:00' }],
        },
        oooMessage: "Thanks for reaching out! We're currently outside business hours and will reply soon.",
      },
    },
  })

  await prisma.membership.upsert({
    where: { userId_orgId: { userId: user.id, orgId: org.id } },
    update: {},
    create: { userId: user.id, orgId: org.id, role: 'OWNER', status: 'ACTIVE' },
  })

  await prisma.orgSettings.upsert({
    where: { orgId: org.id },
    update: {},
    create: { orgId: org.id, aiEnabled: true, maxAgents: 10, maxPhoneNumbers: 5 },
  })

  await prisma.subscription.upsert({
    where: { orgId: org.id },
    update: {},
    create: { orgId: org.id, plan: 'GROWTH', status: 'TRIALING', trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) },
  })

  for (const { name, color } of [
    { name: 'VIP', color: '#F59E0B' },
    { name: 'Support', color: '#3B82F6' },
    { name: 'Sales', color: '#25D366' },
  ]) {
    await prisma.label.upsert({ where: { orgId_name: { orgId: org.id, name } }, update: {}, create: { orgId: org.id, name, color } })
  }

  await prisma.wabaAccount.upsert({
    where: { phoneNumberId: 'mock_phone_number_id_123' },
    update: { status: 'DISCONNECTED' },
    create: { orgId: org.id, phoneNumber: '+1234567890', phoneNumberId: 'mock_phone_number_id_123', wabaId: 'mock_waba_id', accessTokenEnc: 'mock:enc', status: 'DISCONNECTED', displayName: 'ChatFlow Demo' },
  })

  // Welcome chatbot (all / first message)
  const welcomeNodes = [
    { id: 'start', type: 'start', data: {} },
    { id: 'welcome', type: 'text', data: { text: 'Hi! Welcome to Demo Workspace. How can we help you today? Reply with "hours", "price", or "agent".' } },
  ]
  const welcomeEdges = [{ id: 'e1', source: 'start', target: 'welcome' }]

  const existingWelcome = await prisma.chatbotFlow.findFirst({ where: { orgId: org.id, name: 'Welcome' } })
  if (existingWelcome) {
    await prisma.chatbotFlow.update({
      where: { id: existingWelcome.id },
      data: { triggerType: 'all', nodes: welcomeNodes, edges: welcomeEdges, hasDraft: true, draftRevision: { increment: 1 } },
    })
  } else {
    await prisma.chatbotFlow.create({
      data: {
        orgId: org.id,
        name: 'Welcome',
        description: 'Greet new conversations',
        triggerType: 'all',
        nodes: welcomeNodes,
        edges: welcomeEdges,
        isPublished: false,
      },
    })
  }

  // FAQ chatbot
  const faqNodes = [
    { id: 'start', type: 'start', data: {} },
    { id: 'check', type: 'condition', data: { keyword: 'agent', yesNodeId: 'agent', noNodeId: 'faq' } },
    { id: 'faq', type: 'text', data: { text: 'Quick answers: Hours Mon–Fri 9–18 UTC. Plans from $29/mo. Reply "agent" anytime to talk to a human.' } },
    { id: 'agent', type: 'handover', data: { text: 'Connecting you to a human agent now…' } },
  ]
  const faqEdges = [
    { id: 'e1', source: 'start', target: 'check' },
    { id: 'e2', source: 'check', target: 'agent', sourceHandle: 'yes' },
    { id: 'e3', source: 'check', target: 'faq', sourceHandle: 'no' },
  ]

  const existingFaq = await prisma.chatbotFlow.findFirst({ where: { orgId: org.id, name: 'FAQ' } })
  if (existingFaq) {
    await prisma.chatbotFlow.update({
      where: { id: existingFaq.id },
      data: { triggerType: 'keyword', triggerValue: 'hours,price,agent,help', nodes: faqNodes, edges: faqEdges, hasDraft: true, draftRevision: { increment: 1 } },
    })
  } else {
    await prisma.chatbotFlow.create({
      data: {
        orgId: org.id,
        name: 'FAQ',
        description: 'Keyword FAQ + human handover',
        triggerType: 'keyword',
        triggerValue: 'hours,price,agent,help',
        nodes: faqNodes,
        edges: faqEdges,
        isPublished: false,
      },
    })
  }

  const chatbot = new ChatbotService(prisma as any)
  for (const name of ['Welcome', 'FAQ']) {
    const draft = await prisma.chatbotFlow.findFirst({ where: { orgId: org.id, name } })
    await chatbot.publish(org.id, draft.id, draft.draftRevision)
  }

  // Default round-robin assignment rule
  const ruleCount = await prisma.assignmentRule.count({ where: { orgId: org.id } })
  if (!ruleCount) {
    await prisma.assignmentRule.create({
      data: { orgId: org.id, name: 'Round robin online', strategy: 'ROUND_ROBIN', onlineOnly: true, priority: 10, enabled: true },
    })
  }

  console.log('✓ Seeded successfully')
  console.log('  Email: admin@chatflow.ai')
  console.log('  Password: Admin1234!')
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
