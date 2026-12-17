import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Job } from 'bullmq'
import { Logger } from '@nestjs/common'
import { ContactsService } from '../modules/contacts/contacts.service'
import { PrismaService } from '../prisma/prisma.service'
import { NotificationsService } from '../modules/notifications/notifications.service'

@Processor('contacts-import', { drainDelay: 30, stalledInterval: 120_000 })
export class ContactsImportProcessor extends WorkerHost {
  private readonly logger = new Logger(ContactsImportProcessor.name)

  constructor(
    private contacts: ContactsService,
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {
    super()
  }

  async process(job: Job) {
    const { orgId, rows, updateExisting, invalid = 0 } = job.data
    this.logger.log(`Importing ${rows.length} contacts for org ${orgId}`)
    const totals = { created: 0, updated: 0, skipped: 0 }
    const BATCH = 500
    for (let i = 0; i < rows.length; i += BATCH) {
      const r = await this.contacts.importRows(orgId, rows.slice(i, i + BATCH), !!updateExisting)
      totals.created += r.created
      totals.updated += r.updated
      totals.skipped += r.skipped
      await job.updateProgress(Math.round((Math.min(i + BATCH, rows.length) / rows.length) * 100))
    }

    const summary = `${totals.created} created, ${totals.updated} updated, ${totals.skipped + invalid} skipped`
    this.logger.log(`Import complete: ${summary}`)
    const admins = await this.prisma.membership.findMany({ where: { orgId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } } })
    for (const m of admins) {
      await this.notifications.create(orgId, m.userId, 'SYSTEM', 'Contact import finished', summary)
    }
    return totals
  }
}
