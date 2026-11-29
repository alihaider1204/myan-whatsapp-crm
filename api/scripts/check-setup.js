const { PrismaClient } = require('@prisma/client')
const p = new PrismaClient()

async function main() {
  const waba = await p.wabaAccount.findMany({
    select: { id: true, phoneNumber: true, phoneNumberId: true, wabaId: true, status: true, displayName: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  })
  const contacts = await p.contact.findMany({ select: { id: true, phone: true, name: true } })
  const convos = await p.conversation.findMany({
    select: { id: true, lastMessageText: true, contact: { select: { phone: true, name: true } } },
    orderBy: { lastMessageAt: 'desc' },
    take: 10,
  })
  console.log('WABA accounts:', JSON.stringify(waba, null, 2))
  console.log('Contacts:', JSON.stringify(contacts, null, 2))
  console.log('Conversations:', JSON.stringify(convos, null, 2))
}

main().finally(() => p.$disconnect())
