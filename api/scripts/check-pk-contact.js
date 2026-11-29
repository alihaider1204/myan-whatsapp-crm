const { PrismaClient } = require('@prisma/client')
const p = new PrismaClient()

async function main() {
  const contacts = await p.contact.findMany({
    where: { phone: { contains: '923048887011' } },
    include: {
      conversations: {
        include: {
          messages: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
      },
    },
  })
  console.log(JSON.stringify(contacts, null, 2))
}

main().finally(() => p.$disconnect())
