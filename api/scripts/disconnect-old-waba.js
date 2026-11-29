require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const p = new PrismaClient()
p.wabaAccount.updateMany({
  where: { phoneNumberId: '1182888838252082' },
  data: { status: 'DISCONNECTED' },
}).then(r => console.log('old disconnected', r.count)).finally(() => p.$disconnect())
