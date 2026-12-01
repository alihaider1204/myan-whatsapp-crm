import {
  Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException, Optional,
} from '@nestjs/common'
import { Role } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { EmailService } from '../email/email.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { ROLE_HIERARCHY } from '../../common/guards/roles.guard'
import { hashToken, randomToken } from '../../common/utils/crypto.util'
import { assertSafeUrl } from '../../common/utils/safe-url.util'
import { optionalString, optionalBoolean } from '../../common/utils/pick.util'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { PLANS, isBillingEnabled } from '../billing/plans'

const ASSIGNABLE_ROLES: Role[] = ['ADMIN', 'MANAGER', 'AGENT']
const PRESENCE_VALUES = ['ONLINE', 'OFFLINE', 'BUSY', 'AWAY'] as const
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

type Requester = { id: string; role: Role; firstName?: string; lastName?: string }

function isValidTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

@Injectable()
export class OrgsService {
  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    @Optional() private gateway?: ChatGateway,
  ) {}

  async getOrg(orgId: string, role?: Role) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      include: { settings: true, subscription: true },
    })
    if (!org) throw new NotFoundException('Organization not found')
    const isAdmin = role ? ROLE_HIERARCHY[role] >= ROLE_HIERARCHY.ADMIN : false
    if (org.settings) {
      ;(org.settings as any).hasWebhookSecret = !!org.settings.webhookSecret
      if (!isAdmin) {
        org.settings.webhookSecret = null
        org.settings.webhookUrl = org.settings.webhookUrl ? '••••••' : null
      } else if (org.settings.webhookSecret) {
        org.settings.webhookSecret = '••••••••'
      }
    }
    return org
  }

  async updateOrg(orgId: string, body: any, role: Role) {
    const data: Record<string, any> = {}
    const name = optionalString(body?.name, 120)
    if (name) data.name = name
    if (body?.website !== undefined) data.website = optionalString(body.website, 300)
    if (body?.logoUrl !== undefined) {
      const logo = optionalString(body.logoUrl, 1000)
      data.logoUrl = logo && /^https?:\/\//.test(logo) ? logo : null
    }
    if (body?.timezone !== undefined) {
      if (!isValidTimezone(String(body.timezone))) throw new BadRequestException('Invalid timezone')
      data.timezone = String(body.timezone)
    }
    if (body?.language !== undefined) data.language = String(body.language).slice(0, 10)
    if (body?.currency !== undefined) {
      const currency = String(body.currency).toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Currency must be a 3-letter ISO code')
      data.currency = currency
    }
    if (body?.businessHours !== undefined) data.businessHours = this.validateBusinessHours(body.businessHours)

    if (Object.keys(data).length) {
      await this.prisma.organization.update({ where: { id: orgId }, data })
    }

    const settings: Record<string, any> = {}
    if (body?.webhookUrl !== undefined) {
      const url = optionalString(body.webhookUrl, 1000)
      if (url && url !== '••••••') {
        await assertSafeUrl(url)
        settings.webhookUrl = url
      } else if (!url) settings.webhookUrl = null
    }
    if (body?.webhookSecret !== undefined && body.webhookSecret !== '••••••••') {
      settings.webhookSecret = optionalString(body.webhookSecret, 200)
    }
    const aiEnabled = optionalBoolean(body?.aiEnabled)
    if (aiEnabled !== undefined) {
      if (aiEnabled && isBillingEnabled()) {
        const sub = await this.prisma.subscription.findUnique({ where: { orgId } })
        if (sub && !PLANS[sub.plan].aiEnabled) throw new ForbiddenException('AI features are not included in your plan')
      }
      settings.aiEnabled = aiEnabled
    }
    if (Object.keys(settings).length) {
      await this.prisma.orgSettings.upsert({ where: { orgId }, create: { orgId, ...settings }, update: settings })
    }

    return this.getOrg(orgId, role)
  }

  private validateBusinessHours(raw: any) {
    if (raw === null) return null
    if (typeof raw !== 'object') throw new BadRequestException('Invalid business hours')
    const hm = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/
    const days: Record<string, Array<{ start: string; end: string }>> = {}
    for (const day of DAY_KEYS) {
      const slots = raw.days?.[day]
      if (!Array.isArray(slots)) continue
      days[day] = slots.slice(0, 4).map((s: any) => {
        if (!hm.test(String(s?.start)) || !hm.test(String(s?.end)) || String(s.start) >= String(s.end)) {
          throw new BadRequestException(`Invalid hours for ${day}. Use HH:MM and make sure the end is after the start.`)
        }
        return { start: String(s.start), end: String(s.end) }
      })
    }
    const timezone = raw.timezone ? String(raw.timezone) : 'UTC'
    if (!isValidTimezone(timezone)) throw new BadRequestException('Invalid timezone')
    return {
      enabled: raw.enabled !== false,
      timezone,
      days,
      oooMessage: optionalString(raw.oooMessage, 1000) || undefined,
    }
  }

  async getMembers(orgId: string) {
    const members = await this.prisma.membership.findMany({
      where: { orgId },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, lastLoginAt: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return members.map(({ inviteToken, ...m }) => ({ ...m, inviteExpired: !!m.inviteExpiresAt && m.inviteExpiresAt < new Date() }))
  }

  async inviteMember(orgId: string, requester: Requester, emailRaw: string, roleRaw: string) {
    const email = String(emailRaw || '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid email address')
    const role = this.parseAssignableRole(roleRaw)
    this.assertCanGrant(requester.role, role)

    const existing = await this.prisma.user.findUnique({ where: { email } })
    if (existing) {
      const membership = await this.prisma.membership.findUnique({ where: { userId_orgId: { userId: existing.id, orgId } } })
      if (membership?.status === 'ACTIVE') throw new ConflictException('This person is already a member of your team')
      if (membership?.status === 'INVITED') return this.resendInvite(orgId, requester, membership.id, role)
    }

    await this.assertSeatAvailable(orgId)

    const token = randomToken()
    const user = existing ?? (await this.prisma.user.create({
      data: { email, passwordHash: '', firstName: email.split('@')[0], lastName: '' },
    }))
    const membership = await this.prisma.membership.upsert({
      where: { userId_orgId: { userId: user.id, orgId } },
      create: {
        orgId,
        userId: user.id,
        role,
        status: 'INVITED',
        inviteToken: hashToken(token),
        inviteEmail: email,
        inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
      update: {
        role,
        status: 'INVITED',
        inviteToken: hashToken(token),
        inviteEmail: email,
        inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    })
    const emailResult = await this.sendInviteEmail(orgId, requester, email, role, token)
    const { inviteToken, ...safe } = membership
    return {
      ...safe,
      emailSent: emailResult.emailSent,
      ...(emailResult.inviteUrl ? { inviteUrl: emailResult.inviteUrl } : {}),
      message: emailResult.emailSent
        ? `Invitation sent to ${email}`
        : `Invitation created for ${email}. SMTP is not configured yet — copy and share the invite link directly.`,
    }
  }

  async resendInvite(orgId: string, requester: Requester, memberId: string, role?: Role) {
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId }, include: { user: true } })
    if (!membership) throw new NotFoundException('Member not found')
    if (membership.status !== 'INVITED') throw new BadRequestException('This member has already joined')
    if (role) this.assertCanGrant(requester.role, role)
    const token = randomToken()
    const updated = await this.prisma.membership.update({
      where: { id: memberId },
      data: {
        ...(role ? { role } : {}),
        inviteToken: hashToken(token),
        inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    })
    const email = membership.inviteEmail || membership.user.email
    const emailResult = await this.sendInviteEmail(orgId, requester, email, updated.role, token)
    const { inviteToken, ...safe } = updated
    return {
      ...safe,
      emailSent: emailResult.emailSent,
      ...(emailResult.inviteUrl ? { inviteUrl: emailResult.inviteUrl } : {}),
      message: emailResult.emailSent
        ? `Invitation re-sent to ${email}`
        : `New invite link created for ${email}. SMTP is not configured yet — share the invite link directly.`,
    }
  }

  private async sendInviteEmail(orgId: string, requester: Requester, email: string, role: Role, token: string): Promise<{ emailSent: boolean; inviteUrl?: string }> {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } })
    const inviter = `${requester.firstName || ''} ${requester.lastName || ''}`.trim() || 'A teammate'
    try {
      await this.email.sendInvite(email, org?.name || 'a workspace', inviter, role, token)
      return { emailSent: true }
    } catch {
      const base = (process.env.FRONTEND_URL || 'https://myan-whatsapp-crm.vercel.app').replace(/\/$/, '')
      return { emailSent: false, inviteUrl: `${base}/accept-invite?token=${token}` }
    }
  }

  async removeMember(orgId: string, memberId: string, requester: Requester) {
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId }, include: { user: true } })
    if (!membership) throw new NotFoundException('Member not found')
    if (membership.role === 'OWNER') throw new ForbiddenException('The workspace owner cannot be removed. Transfer ownership first.')
    if (membership.userId === requester.id) throw new BadRequestException('You cannot remove yourself')
    if (requester.role !== 'OWNER' && ROLE_HIERARCHY[membership.role] >= ROLE_HIERARCHY[requester.role]) {
      throw new ForbiddenException('You can only remove members with a lower role than yours')
    }

    await this.prisma.$transaction([
      this.prisma.conversation.updateMany({
        where: { orgId, assigneeId: membership.userId, status: { in: ['OPEN', 'PENDING'] } },
        data: { assigneeId: null },
      }),
      this.prisma.membership.delete({ where: { id: memberId } }),
    ])

    // Clean up placeholder accounts created for invitations that were never accepted
    if (!membership.user.passwordHash) {
      const others = await this.prisma.membership.count({ where: { userId: membership.userId } })
      if (!others) await this.prisma.user.delete({ where: { id: membership.userId } }).catch(() => undefined)
    }

    this.gateway?.emitToUser(membership.userId, 'session:revoked', { orgId })
    this.gateway?.disconnectUser(membership.userId, orgId).catch(() => undefined)
    return { message: 'Member removed' }
  }

  async updateMemberRole(orgId: string, memberId: string, roleRaw: string, requester: Requester) {
    const role = this.parseAssignableRole(roleRaw)
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId } })
    if (!membership) throw new NotFoundException('Member not found')
    if (membership.userId === requester.id) throw new BadRequestException('You cannot change your own role')
    if (membership.role === 'OWNER') throw new ForbiddenException("The owner's role can only change by transferring ownership")
    if (requester.role !== 'OWNER' && ROLE_HIERARCHY[membership.role] >= ROLE_HIERARCHY[requester.role]) {
      throw new ForbiddenException('You can only change roles of members below you')
    }
    this.assertCanGrant(requester.role, role)
    const { inviteToken, ...updated } = await this.prisma.membership.update({ where: { id: memberId }, data: { role } })
    return updated
  }

  async updateMemberDiscountLimit(orgId: string, memberId: string, rawLimit: unknown) {
    const limit = Number(rawLimit)
    if (!Number.isFinite(limit) || limit < 0 || limit > 100) {
      throw new BadRequestException('Max discount limit must be between 0 and 100')
    }
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId } })
    if (!membership) throw new NotFoundException('Member not found')
    const { inviteToken: _t, ...updated } = await this.prisma.membership.update({
      where: { id: memberId },
      data: { maxDiscountPercent: Number(limit.toFixed(2)) },
    })
    return updated
  }

  async transferOwnership(orgId: string, memberId: string, requester: Requester) {
    if (requester.role !== 'OWNER') throw new ForbiddenException('Only the owner can transfer ownership')
    const target = await this.prisma.membership.findFirst({ where: { id: memberId, orgId, status: 'ACTIVE' } })
    if (!target) throw new NotFoundException('Member not found')
    if (target.userId === requester.id) throw new BadRequestException('You already own this workspace')
    await this.prisma.$transaction([
      this.prisma.membership.update({ where: { id: target.id }, data: { role: 'OWNER' } }),
      this.prisma.membership.updateMany({ where: { orgId, userId: requester.id }, data: { role: 'ADMIN' } }),
    ])
    return { message: 'Ownership transferred' }
  }

  async updatePresence(userId: string, orgId: string, presenceRaw: string) {
    const presence = String(presenceRaw || '').toUpperCase()
    if (!PRESENCE_VALUES.includes(presence as any)) throw new BadRequestException('Invalid presence')
    await this.prisma.membership.updateMany({ where: { userId, orgId }, data: { presence: presence as any } })
    this.gateway?.emitToOrg(orgId, 'presence:updated', { userId, presence })
    return { presence }
  }

  async auditLogs(orgId: string, query: any) {
    const { skip, take } = paginate(query)
    const where = { orgId }
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.auditLog.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  private parseAssignableRole(roleRaw: string): Role {
    const role = String(roleRaw || '').toUpperCase() as Role
    if (!ASSIGNABLE_ROLES.includes(role)) throw new BadRequestException('Role must be ADMIN, MANAGER or AGENT')
    return role
  }

  private assertCanGrant(requesterRole: Role, role: Role) {
    if (requesterRole !== 'OWNER' && ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[requesterRole]) {
      throw new ForbiddenException('You can only grant roles lower than your own')
    }
  }

  private async assertSeatAvailable(orgId: string) {
    const settings = await this.prisma.orgSettings.findUnique({ where: { orgId } })
    const limit = settings?.maxAgents ?? 5
    const used = await this.prisma.membership.count({ where: { orgId, status: { in: ['ACTIVE', 'INVITED'] } } })
    if (used >= limit) {
      throw new ForbiddenException(`Your plan allows ${limit} team members. Upgrade your plan to invite more.`)
    }
  }
}
