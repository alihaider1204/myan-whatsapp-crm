import {
  Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException, Optional,
} from '@nestjs/common'
import { Role } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { EmailService } from '../email/email.service'
import { ChatGateway } from '../../gateway/chat.gateway'
import { ROLE_HIERARCHY } from '../../common/guards/roles.guard'
import { invalidateMembershipCache } from '../auth/strategies/jwt.strategy'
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

  async getOrg(orgId: string, role?: Role, userId?: string) {
    const [org, membership] = await Promise.all([
      this.prisma.organization.findUnique({
        where: { id: orgId },
        include: { settings: true, subscription: true },
      }),
      userId
        ? this.prisma.membership.findUnique({
            where: { userId_orgId: { userId, orgId } },
            select: {
              role: true,
              maxDiscountPercent: true,
              maxDiscountAmount: true,
              approvalRequiredAbovePercent: true,
              approverLevel: true,
              canViewCostPrice: true,
              canViewProfitMargin: true,
              canDeleteRecords: true,
            },
          })
        : null,
    ])
    if (!org) throw new NotFoundException('Organization not found')
    const effectiveRole = membership?.role || role
    const isAdmin = effectiveRole ? ROLE_HIERARCHY[effectiveRole] >= ROLE_HIERARCHY.ADMIN : false
    if (org.settings) {
      ;(org.settings as any).hasWebhookSecret = !!org.settings.webhookSecret
      if (!isAdmin) {
        org.settings.webhookSecret = null
        org.settings.webhookUrl = org.settings.webhookUrl ? '••••••' : null
      } else if (org.settings.webhookSecret) {
        org.settings.webhookSecret = '••••••••'
      }
    }
    const defaultCostAccess = effectiveRole === 'OWNER' || effectiveRole === 'ADMIN'
    return {
      ...org,
      currentPermissions: {
        canViewCostPrice: membership?.canViewCostPrice ?? defaultCostAccess,
        canViewProfitMargin: membership?.canViewProfitMargin ?? defaultCostAccess,
        canDeleteRecords: membership?.canDeleteRecords ?? defaultCostAccess,
        maxDiscountPercent: membership?.maxDiscountPercent ?? 5,
        maxDiscountAmount: membership?.maxDiscountAmount ?? null,
        approvalRequiredAbovePercent: membership?.approvalRequiredAbovePercent ?? membership?.maxDiscountPercent ?? 5,
        approverLevel: membership?.approverLevel ?? 'OWNER',
      },
    }
  }

  async updateOrg(orgId: string, body: any, role: Role, userId?: string) {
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
    if (body?.tradeLicenseNumber !== undefined) data.tradeLicenseNumber = optionalString(body.tradeLicenseNumber, 120) ?? null
    if (body?.trn !== undefined) data.trn = optionalString(body.trn, 80) ?? null
    if (body?.phone !== undefined) data.phone = optionalString(body.phone, 40) ?? null
    if (body?.email !== undefined) data.email = optionalString(body.email, 254) ?? null
    if (body?.address !== undefined) data.address = optionalString(body.address, 500) ?? null
    if (body?.bankDetails !== undefined) data.bankDetails = optionalString(body.bankDetails, 2000) ?? null
    if (body?.vatRate !== undefined) {
      const v = Number(body.vatRate)
      if (!Number.isFinite(v) || v < 0 || v > 100) throw new BadRequestException('VAT rate must be between 0 and 100')
      data.vatRate = Number(v.toFixed(2))
    }
    if (body?.exchangeRateToAed !== undefined) {
      const fx = Number(body.exchangeRateToAed)
      if (!Number.isFinite(fx) || fx <= 0 || fx > 100000) throw new BadRequestException('Exchange rate to AED must be positive')
      data.exchangeRateToAed = Number(fx.toFixed(6))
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

    return this.getOrg(orgId, role, userId)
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
    invalidateMembershipCache(membership.userId, orgId)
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
    invalidateMembershipCache(membership.userId, orgId)
    return updated
  }

  async updateMemberDiscountLimit(orgId: string, memberId: string, bodyOrLimit: any) {
    const body = typeof bodyOrLimit === 'object' && bodyOrLimit !== null ? bodyOrLimit : { maxDiscountPercent: bodyOrLimit }
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId } })
    if (!membership) throw new NotFoundException('Member not found')
    const data: Record<string, any> = {}
    if (body.maxDiscountPercent !== undefined) {
      const limit = Number(body.maxDiscountPercent)
      if (!Number.isFinite(limit) || limit < 0 || limit > 100) {
        throw new BadRequestException('Max discount limit must be between 0 and 100')
      }
      data.maxDiscountPercent = Number(limit.toFixed(2))
    }
    if (body.maxDiscountAmount !== undefined) {
      if (body.maxDiscountAmount === null || body.maxDiscountAmount === '') {
        data.maxDiscountAmount = null
      } else {
        const amt = Number(body.maxDiscountAmount)
        if (!Number.isFinite(amt) || amt < 0) throw new BadRequestException('Max discount amount cannot be negative')
        data.maxDiscountAmount = Number(amt.toFixed(2))
      }
    }
    if (body.approvalRequiredAbovePercent !== undefined) {
      if (body.approvalRequiredAbovePercent === null || body.approvalRequiredAbovePercent === '') {
        data.approvalRequiredAbovePercent = null
      } else {
        const pct = Number(body.approvalRequiredAbovePercent)
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new BadRequestException('Approval threshold must be between 0 and 100')
        data.approvalRequiredAbovePercent = Number(pct.toFixed(2))
      }
    }
    if (body.approverLevel !== undefined) {
      const lvl = String(body.approverLevel).toUpperCase()
      if (!['MANAGER', 'ADMIN', 'OWNER'].includes(lvl)) throw new BadRequestException('Approver level must be MANAGER, ADMIN, or OWNER')
      data.approverLevel = lvl
    }
    if (!Object.keys(data).length) throw new BadRequestException('Provide at least one discount rule field to update')
    const { inviteToken: _t, ...updated } = await this.prisma.membership.update({
      where: { id: memberId },
      data,
    })
    return updated
  }

  async updateMemberPermissions(orgId: string, memberId: string, body: any, requester: Requester) {
    const membership = await this.prisma.membership.findFirst({ where: { id: memberId, orgId } })
    if (!membership) throw new NotFoundException('Member not found')
    if (membership.role === 'OWNER' && requester.role !== 'OWNER') {
      throw new ForbiddenException('Only the workspace owner can modify owner permissions')
    }
    const parseTriState = (v: unknown): boolean | null | undefined => {
      if (v === undefined) return undefined
      if (v === null || v === '' || v === 'default') return null
      if (typeof v === 'boolean') return v
      if (v === 'true') return true
      if (v === 'false') return false
      throw new BadRequestException('Permission override must be true, false, or null (role default)')
    }
    const data: Record<string, any> = {}
    const vCost = parseTriState(body?.canViewCostPrice)
    const vMargin = parseTriState(body?.canViewProfitMargin)
    const vDelete = parseTriState(body?.canDeleteRecords)
    if (vCost !== undefined) data.canViewCostPrice = vCost
    if (vMargin !== undefined) data.canViewProfitMargin = vMargin
    if (vDelete !== undefined) data.canDeleteRecords = vDelete
    if (body?.employeeCode !== undefined) data.employeeCode = optionalString(body.employeeCode, 40) ?? null
    if (body?.branch !== undefined) data.branch = optionalString(body.branch, 100) ?? null
    if (body?.maxDiscountPercent !== undefined || body?.maxDiscountAmount !== undefined || body?.approvalRequiredAbovePercent !== undefined || body?.approverLevel !== undefined) {
      await this.updateMemberDiscountLimit(orgId, memberId, body)
    }
    const { inviteToken: _t, ...updated } = Object.keys(data).length
      ? await this.prisma.membership.update({ where: { id: memberId }, data })
      : (await this.prisma.membership.findUniqueOrThrow({ where: { id: memberId } }))
    return updated
  }

  getPermissionsMatrix() {
    return {
      roles: ['OWNER', 'ADMIN', 'MANAGER', 'AGENT'],
      roleLabels: {
        OWNER: 'CEO / Owner',
        ADMIN: 'Admin / Accounts',
        MANAGER: 'Sales / Branch Manager',
        AGENT: 'Salesman / Agent',
      },
      rows: [
        { key: 'manage_companies', label: 'Manage company settings, TRN, VAT & bank details', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
        { key: 'manage_users', label: 'Invite users, assign roles & edit per-user permissions', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
        { key: 'discount_rules', label: 'Configure salesman discount limits & assignment rules', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: true, AGENT: false } },
        { key: 'approve_discounts', label: 'Approve / revise / reject quotation discount requests', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: true, AGENT: false } },
        { key: 'manage_products', label: 'Add, edit & bulk-import products & equipment catalog', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: true, AGENT: false } },
        { key: 'reports', label: 'Executive reports, analytics & sales insights', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: true, AGENT: false } },
        { key: 'all_companies_dashboard', label: 'All-Companies AED executive dashboard & CEO monitor', overridable: false, roles: { OWNER: true, ADMIN: false, MANAGER: false, AGENT: false } },
        { key: 'audit_logs', label: 'View activity & audit logs', overridable: false, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
        { key: 'view_cost_price', label: 'View product purchase cost (P.Price) & quotation total cost', overridable: true, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
        { key: 'view_profit_margin', label: 'View internal gross profit & margin % (never printed on PDF)', overridable: true, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
        { key: 'delete_records', label: 'Delete leads, deals, contacts, products & quotations', overridable: true, roles: { OWNER: true, ADMIN: true, MANAGER: false, AGENT: false } },
      ],
      scopingNotes: [
        'Permissions marked with * can be overridden per user (Yes / No / Role Default) in Team & Permissions.',
        'Salesmen (Agents) only see conversations, leads, contacts, quotations, and tasks assigned to them.',
        'All users only access companies they hold an active membership in.',
      ],
    }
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
    invalidateMembershipCache(target.userId, orgId)
    invalidateMembershipCache(requester.id, orgId)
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
    const where: Record<string, any> = { orgId }
    if (query?.entity) where.entity = { contains: String(query.entity).slice(0, 60), mode: 'insensitive' }
    if (query?.action) where.action = { contains: String(query.action).slice(0, 60), mode: 'insensitive' }
    if (query?.userId) where.userId = String(query.userId)
    if (query?.search) {
      const s = String(query.search).slice(0, 100)
      where.OR = [
        { entity: { contains: s, mode: 'insensitive' } },
        { action: { contains: s, mode: 'insensitive' } },
        { entityId: { contains: s, mode: 'insensitive' } },
        { user: { firstName: { contains: s, mode: 'insensitive' } } },
        { user: { lastName: { contains: s, mode: 'insensitive' } } },
        { user: { email: { contains: s, mode: 'insensitive' } } },
      ]
    }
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
