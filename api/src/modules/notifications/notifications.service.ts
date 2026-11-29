import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService, private gateway: ChatGateway) {}

  async create(orgId: string, userId: string, type: string, title: string, body?: string, data?: any) {
    const notif = await this.prisma.notification.create({
      data: { orgId, userId, type: type as any, title: title.slice(0, 200), body: body?.slice(0, 500), data },
    })
    this.gateway.emitToUser(userId, 'notification:new', notif)
    return notif
  }

  async list(orgId: string, userId: string, query: any) {
    const { skip, take } = paginate(query)
    const where: any = { orgId, userId }
    if (query.unread === 'true') where.isRead = false
    const [data, total, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { orgId, userId, isRead: false } }),
    ])
    return { ...buildPaginatedResult(data, total, query), unread }
  }

  async markRead(userId: string, orgId: string, id: string) {
    const res = await this.prisma.notification.updateMany({ where: { id, userId, orgId }, data: { isRead: true } })
    if (!res.count) throw new NotFoundException('Notification not found')
    return { id, isRead: true }
  }

  async markAllRead(userId: string, orgId: string) {
    await this.prisma.notification.updateMany({ where: { userId, orgId, isRead: false }, data: { isRead: true } })
    return { message: 'All notifications marked as read' }
  }
}
