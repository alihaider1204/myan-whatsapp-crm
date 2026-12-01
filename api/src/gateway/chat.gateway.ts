import {
  WebSocketGateway, WebSocketServer, SubscribeMessage,
  OnGatewayConnection, OnGatewayDisconnect,
  MessageBody, ConnectedSocket,
} from '@nestjs/websockets'
import { Server, Socket } from 'socket.io'
import { Logger } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../prisma/prisma.service'

function allowedOrigins(): string[] {
  const list = [process.env.FRONTEND_URL || 'http://localhost:3000']
  list.push(...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean))
  if (process.env.NODE_ENV !== 'production') {
    for (const p of [3000, 3001, 3002]) list.push(`http://localhost:${p}`, `http://127.0.0.1:${p}`)
  }
  return list
}

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
      cb(null, !origin || allowedOrigins().includes(origin)),
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server
  private readonly logger = new Logger(ChatGateway.name)

  constructor(private jwt: JwtService, private config: ConfigService, private prisma: PrismaService) {}

  handleConnection(client: Socket) {
    const ready = (async () => {
      try {
        const raw = client.handshake.auth?.token || client.handshake.headers?.authorization?.split(' ')[1]
        if (!raw) throw new Error('missing token')
        const payload = this.jwt.verify(raw, { secret: this.config.get('JWT_SECRET') })
        if (typeof payload?.sub !== 'string' || !payload.sub || typeof payload?.orgId !== 'string' || !payload.orgId) {
          throw new Error('invalid session')
        }
        const membership = await this.prisma.membership.findFirst({
          where: { userId: payload.sub, orgId: payload.orgId, status: 'ACTIVE' },
          include: { user: { select: { firstName: true, lastName: true } } },
        })
        if (!membership) throw new Error('no membership')

        client.data.userId = payload.sub
        client.data.orgId = payload.orgId
        client.data.role = membership.role
        client.data.name = `${membership.user.firstName} ${membership.user.lastName}`.trim()
        const rooms = [`org:${payload.orgId}`, `user:${payload.sub}`]
        if (membership.role !== 'AGENT') rooms.push(`org:${payload.orgId}:managers`)
        await client.join(rooms)

        if (membership.presence === 'OFFLINE') {
          await this.prisma.membership.update({ where: { id: membership.id }, data: { presence: 'ONLINE' } })
          this.emitToOrg(payload.orgId, 'presence:updated', { userId: payload.sub, presence: 'ONLINE' })
        }
      } catch {
        client.emit('auth:error', { message: 'unauthorized' })
        client.disconnect(true)
      }
    })()
    if (client) {
      if (!client.data) client.data = {}
      client.data.ready = ready
    }
    return ready
  }

  async handleDisconnect(client: Socket) {
    const { userId, orgId } = client.data || {}
    if (!userId || !orgId) return
    try {
      const remaining = (await this.server.in(`user:${userId}`).fetchSockets()).filter(s => s.data?.orgId === orgId)
      if (remaining.length) return
      const result = await this.prisma.membership.updateMany({
        where: { userId, orgId, presence: { in: ['ONLINE', 'AWAY'] } },
        data: { presence: 'OFFLINE' },
      })
      if (result.count) this.emitToOrg(orgId, 'presence:updated', { userId, presence: 'OFFLINE' })
    } catch (err: any) {
      this.logger.warn(`Presence update on disconnect failed: ${err?.message}`)
    }
  }

  @SubscribeMessage('join:conversation')
  async handleJoinConversation(@MessageBody() data: { conversationId: string }, @ConnectedSocket() client: Socket) {
    if (client.data?.ready) await client.data.ready
    const conversationId = typeof data?.conversationId === 'string' ? data.conversationId : ''
    if (!conversationId || !client.data?.orgId) return { event: 'error', data: { message: 'invalid' } }
    const where: { id: string; orgId: string; assigneeId?: string } = { id: conversationId, orgId: client.data.orgId }
    if (client.data.role === 'AGENT') where.assigneeId = client.data.userId
    const conv = await this.prisma.conversation.findFirst({
      where,
      select: { id: true },
    })
    if (!conv) return { event: 'error', data: { message: 'not found' } }
    await client.join(`conversation:${conversationId}`)
    return { event: 'joined', data: { conversationId } }
  }

  @SubscribeMessage('leave:conversation')
  handleLeaveConversation(@MessageBody() data: { conversationId: string }, @ConnectedSocket() client: Socket) {
    if (typeof data?.conversationId === 'string') client.leave(`conversation:${data.conversationId}`)
  }

  @SubscribeMessage('typing')
  handleTyping(@MessageBody() data: { conversationId: string; isTyping?: boolean }, @ConnectedSocket() client: Socket) {
    const room = `conversation:${data?.conversationId}`
    if (!client.rooms.has(room)) return
    client.to(room).emit('typing', {
      conversationId: data.conversationId,
      isTyping: !!data.isTyping,
      userId: client.data.userId,
      name: client.data.name,
    })
  }

  // Emit helpers called by services
  emitToOrg(orgId: string, event: string, data: any) {
    this.server?.to(`org:${orgId}`).emit(event, data)
  }

  emitToManagers(orgId: string, event: string, data: any) {
    this.server?.to(`org:${orgId}:managers`).emit(event, data)
  }

  /** Emits to workspace managers/admins/owners plus the assigned agent (preventing cross-agent data leakage). */
  emitToConversationMembers(orgId: string, assigneeId: string | null | undefined, event: string, data: any) {
    if (!this.server) return
    const target = assigneeId
      ? this.server.to(`org:${orgId}:managers`).to(`user:${assigneeId}`)
      : this.server.to(`org:${orgId}:managers`)
    target.emit(event, data)
  }

  emitToConversation(conversationId: string, event: string, data: any) {
    this.server?.to(`conversation:${conversationId}`).emit(event, data)
  }

  emitToUser(userId: string, event: string, data: any) {
    this.server?.to(`user:${userId}`).emit(event, data)
  }

  /** Disconnects a user's sockets for an organisation (e.g. after they are removed from the team). */
  async disconnectUser(userId: string, orgId: string) {
    const sockets = await this.server.in(`user:${userId}`).fetchSockets()
    for (const s of sockets) if (s.data?.orgId === orgId) s.disconnect(true)
  }
}
