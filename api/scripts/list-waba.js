const { PrismaClient } = require('@prisma/client')
const p = new PrismaClient()

async function main() {
  const accounts = await p.wabaAccount.findMany({
    where: { status: 'CONNECTED' },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      phoneNumber: true,
      phoneNumberId: true,
      wabaId: true,
      status: true,
      displayName: true,
      accessTokenEnc: true,
      updatedAt: true,
    },
  })
  console.log(JSON.stringify(accounts.map(a => ({
    ...a,
    accessTokenEnc: a.accessTokenEnc ? '[present]' : null,
  })), null, 2))
}

main().finally(() => p.$disconnect())
