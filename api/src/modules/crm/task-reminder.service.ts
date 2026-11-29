import { Injectable, Logger } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { PrismaService } from '../../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { withAdvisoryLock } from '../../common/utils/lock.util'

@Injectable()
export class TaskReminderService {
  private readonly logger = new Logger(TaskReminderService.name)

  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async remindDueTasks() {
    await withAdvisoryLock(this.prisma, 'cron:task-reminders', async () => {
      const due = await this.prisma.task.findMany({
        where: { isDone: false, dueAt: { lte: new Date() }, remindedAt: null, assigneeId: { not: null } },
        take: 200,
      })
      for (const task of due) {
        try {
          await this.notifications.create(task.orgId, task.assigneeId!, 'SYSTEM', 'Task due', task.title, { taskId: task.id })
          await this.prisma.task.update({ where: { id: task.id }, data: { remindedAt: new Date() } })
        } catch (err: any) {
          this.logger.warn(`Reminder for task ${task.id} failed: ${err?.message}`)
        }
      }
      if (due.length) this.logger.log(`Sent ${due.length} task reminders`)
    }).catch(err => this.logger.error(`Task reminder job failed: ${err?.message}`))
  }
}
