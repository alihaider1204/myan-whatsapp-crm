import 'dotenv/config'
import { Worker } from 'bullmq'
import { PrismaClient } from '@prisma/client'

/**
 * Standalone worker for contacts-import only.
 * Campaign send, webhook ingest, and automation-actions run inside the NestJS API processors.
 */
const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
}

const prisma = new PrismaClient()

const importWorker = new Worker(
  'contacts-import',
  async job => {
    console.log(`[contacts-import] Processing job ${job.id}: ${job.data.rows?.length} rows`)
    const { orgId, rows, updateExisting, invalid = 0 } = job.data
    const totals = { created: 0, updated: 0, skipped: 0 }
    for (const row of rows) {
      try {
        // Queue rows have already been normalised and validated by the API.
        const result = await prisma.$transaction(async tx => {
          const existing = await tx.contact.findUnique({ where: { orgId_phone: { orgId, phone: row.phone } } })
          if (existing) {
            if (!updateExisting && !row.tags.length) return 'skipped' as const
            await tx.contact.update({
              where: { id: existing.id },
              data: {
                ...(updateExisting ? {
                  name: row.name ?? existing.name,
                  email: row.email ?? existing.email,
                  city: row.city ?? existing.city,
                  country: row.country ?? existing.country,
                } : {}),
                tags: [...new Set<string>([...existing.tags, ...row.tags])],
              },
            })
            return 'updated' as const
          }
          const contact = await tx.contact.create({ data: { orgId, ...row } })
          const identity = await tx.contactIdentity.findUnique({
            where: { orgId_channel_externalId: { orgId, channel: 'WHATSAPP', externalId: row.phone } },
          })
          if (identity && identity.contactId !== contact.id) throw new Error('Phone is linked to another contact')
          if (!identity) await tx.contactIdentity.create({
            data: { orgId, contactId: contact.id, channel: 'WHATSAPP', externalId: row.phone, displayName: row.name },
          })
          return 'created' as const
        })
        totals[result]++
      } catch {
        totals.skipped++
      }
    }
    await job.updateProgress(100)
    const summary = `${totals.created} created, ${totals.updated} updated, ${totals.skipped + invalid} skipped`
    const admins = await prisma.membership.findMany({ where: { orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } } })
    for (const member of admins) await prisma.notification.create({
      data: { orgId, userId: member.userId, type: 'SYSTEM', title: 'Contact import finished', body: summary },
    })
    console.log(`Import done: ${summary}`)
    return totals
  },
  { connection, concurrency: 1 },
)

importWorker.on('completed', job => console.log(`Import job ${job.id} done`))
importWorker.on('failed', (job, err) => console.error(`Import job ${job?.id} failed:`, err.message))

console.log('ChatFlow Worker running (contacts-import). Campaign/webhook/automation jobs are handled by the API.')

let shuttingDown = false
async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  await importWorker.close()
  await prisma.$disconnect()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
