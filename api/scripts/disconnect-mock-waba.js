require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const p = new PrismaClient()

async function main() {
  const r = await p.wabaAccount.updateMany({
    where: {
      OR: [
        { phoneNumberId: 'mock_phone_number_id_123' },
        { phoneNumber: '+1234567890' },
      ],
    },
    data: { status: 'DISCONNECTED' },
  })
  console.log('Disconnected mock accounts:', r.count)
  const all = await p.wabaAccount.findMany({
    select: { phoneNumber: true, phoneNumberId: true, status: true, displayName: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  })
  console.log(JSON.stringify(all, null, 2))
}

main().finally(() => p.$disconnect())
