import {
  Injectable, BadRequestException, UnauthorizedException,
  ConflictException, NotFoundException, Logger, ForbiddenException,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { ConfigService } from '@nestjs/config'
import { Membership, Organization, User } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { EmailService } from '../email/email.service'
import { invalidateMembershipCache } from './strategies/jwt.strategy'
import * as bcrypt from 'bcryptjs'
import { randomBytes, randomUUID } from 'crypto'
import { hashToken, randomToken } from '../../common/utils/crypto.util'
import {
  RegisterDto, LoginDto, ForgotPasswordDto, ResetPasswordDto, VerifyEmailDto, AcceptInviteDto,
  ChangePasswordDto, PASSWORD_RULE, PASSWORD_MESSAGE,
} from './dto/auth.dto'

const DAY_MS = 24 * 60 * 60 * 1000
/** Rotated refresh tokens stay valid briefly so parallel tabs refreshing at once don't log each other out. */
const REFRESH_GRACE_MS = 60 * 1000

function parseDurationMs(value: string | undefined, fallbackMs: number) {
  if (!value) return fallbackMs
  const m = /^(\d+)\s*([smhd])?$/.exec(value.trim())
  if (!m) return fallbackMs
  const n = Number(m[1])
  const unit = m[2] || 's'
  return n * ({ s: 1000, m: 60_000, h: 3_600_000, d: DAY_MS } as Record<string, number>)[unit]
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name)
  private readonly dummyHash = bcrypt.hashSync('timing-safe-placeholder', 12)

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private email: EmailService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase()
    const existing = await this.prisma.user.findUnique({ where: { email } })
    if (existing) throw new ConflictException('An account with this email already exists. Try signing in instead.')

    const passwordHash = await bcrypt.hash(dto.password, 12)
    const verifyToken = randomToken()
    const slug = await this.generateOrgSlug(dto.orgName)

    const { user, org } = await this.prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          verifyToken: hashToken(verifyToken),
          verifyTokenExpiry: new Date(Date.now() + DAY_MS),
        },
      })
      const org = await tx.organization.create({ data: { name: dto.orgName, slug } })
      await tx.membership.create({ data: { userId: user.id, orgId: org.id, role: 'OWNER', status: 'ACTIVE' } })
      await tx.orgSettings.create({ data: { orgId: org.id, maxAgents: 3, maxPhoneNumbers: 2 } })
      await tx.subscription.create({
        data: { orgId: org.id, plan: 'STARTER', status: 'TRIALING', trialEndsAt: new Date(Date.now() + 14 * DAY_MS) },
      })
      return { user, org }
    })

    this.email.sendVerificationEmail(user.email, user.firstName, verifyToken).catch(err => {
      this.logger.warn(`Failed to send verification email: ${err.message}`)
    })

    this.logger.log(`New workspace registered: ${org.name}`)
    return { message: 'Account created. Please check your email to verify your address, then sign in.' }
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } })
    // Always run bcrypt so response time doesn't reveal whether the email exists
    const valid = await bcrypt.compare(dto.password, user?.passwordHash || this.dummyHash)
    if (!user || !user.passwordHash || !valid) throw new UnauthorizedException('Incorrect email or password')

    const membership = await this.prisma.membership.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      include: { org: true },
      orderBy: { createdAt: 'asc' },
    })
    if (!membership) throw new UnauthorizedException('Your account is not a member of any active workspace')

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
    return this.issueSession(user, membership)
  }

  async listOrgs(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { org: { select: { id: true, name: true, slug: true, logoUrl: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return memberships.map(m => ({ ...m.org, role: m.role }))
  }

  async switchOrg(userId: string, orgId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, orgId, status: 'ACTIVE' },
      include: { org: true },
    })
    if (!membership) throw new ForbiddenException('You are not a member of this workspace')
    const user = await this.prisma.user.findUnique({ where: { id: userId } })
    return this.issueSession(user, membership)
  }

  async refresh(token: string) {
    if (!token) throw new UnauthorizedException('Refresh token missing')
    let payload: any
    try {
      payload = await this.jwt.verifyAsync(token, { secret: this.config.get('JWT_REFRESH_SECRET') })
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token')
    }

    const stored = await this.prisma.refreshToken.findFirst({
      where: { OR: [{ token: hashToken(token) }, { token }] },
    })
    if (!stored || stored.expiresAt < new Date()) throw new UnauthorizedException('Invalid or expired refresh token')

    const membership = await this.prisma.membership.findFirst({
      where: { userId: stored.userId, orgId: payload.orgId, status: 'ACTIVE' },
      include: { org: true },
    })
    if (!membership) throw new UnauthorizedException('Your access to this workspace was removed')

    // Rotate: the old token keeps working for a short grace period only
    const graceEnd = new Date(Date.now() + REFRESH_GRACE_MS)
    if (stored.expiresAt > graceEnd) {
      await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { expiresAt: graceEnd } })
    }
    const tokens = await this.generateTokens(stored.userId, membership.orgId, membership.role)
    await this.storeRefreshToken(stored.userId, tokens.refreshToken)

    // Opportunistic cleanup of expired tokens for this user
    this.prisma.refreshToken.deleteMany({ where: { userId: stored.userId, expiresAt: { lt: new Date() } } }).catch(() => undefined)

    return tokens
  }

  async logout(userId: string, orgId: string, refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.deleteMany({
        where: { userId, OR: [{ token: hashToken(refreshToken) }, { token: refreshToken }] },
      })
    }
    await this.prisma.membership.updateMany({ where: { userId, orgId }, data: { presence: 'OFFLINE' } })
    invalidateMembershipCache(userId, orgId)
    return { message: 'Logged out successfully' }
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const user = await this.prisma.user.findFirst({
      where: { verifyToken: hashToken(dto.token), verifyTokenExpiry: { gt: new Date() } },
    })
    if (!user) throw new BadRequestException('This verification link is invalid or has expired. Request a new one from your account.')

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, verifyToken: null, verifyTokenExpiry: null },
    })
    invalidateMembershipCache(user.id)
    return { message: 'Email verified successfully' }
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } })
    if (!user) throw new NotFoundException('User not found')
    if (user.emailVerified) return { message: 'Your email is already verified' }
    const token = randomToken()
    await this.prisma.user.update({
      where: { id: user.id },
      data: { verifyToken: hashToken(token), verifyTokenExpiry: new Date(Date.now() + DAY_MS) },
    })
    await this.email.sendVerificationEmail(user.email, user.firstName, token)
    return { message: 'Verification email sent' }
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const generic = { message: 'If an account exists for that email, a reset link has been sent.' }
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } })
    if (!user || !user.passwordHash) return generic

    const token = randomToken()
    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetToken: hashToken(token), resetTokenExpiry: new Date(Date.now() + 60 * 60 * 1000) },
    })

    this.email.sendPasswordReset(user.email, user.firstName, token).catch(err => {
      this.logger.warn(`Failed to send reset email: ${err.message}`)
    })
    return generic
  }

  async resetPassword(dto: ResetPasswordDto) {
    const user = await this.prisma.user.findFirst({
      where: { resetToken: hashToken(dto.token), resetTokenExpiry: { gt: new Date() } },
    })
    if (!user) throw new BadRequestException('This reset link is invalid or has expired. Please request a new one.')

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(dto.password, 12),
          resetToken: null,
          resetTokenExpiry: null,
          // Completing a reset proves ownership of the inbox
          emailVerified: true,
        },
      }),
      this.prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
    ])
    return { message: 'Password updated. You can now sign in.' }
  }

  async changePassword(userId: string, orgId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } })
    if (!user) throw new NotFoundException('User not found')
    const valid = user.passwordHash && (await bcrypt.compare(dto.currentPassword, user.passwordHash))
    if (!valid) throw new BadRequestException('Current password is incorrect')
    if (dto.currentPassword === dto.newPassword) throw new BadRequestException('New password must be different')
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(dto.newPassword, 12) } }),
      this.prisma.refreshToken.deleteMany({ where: { userId } }),
    ])
    // Other devices are signed out; this device gets a fresh session
    const membership = await this.prisma.membership.findFirst({ where: { userId, orgId, status: 'ACTIVE' }, include: { org: true } })
    const session = await this.issueSession(await this.prisma.user.findUnique({ where: { id: userId } }), membership)
    return { ...session, message: 'Password changed. Other devices have been signed out.' }
  }

  async getInvite(token: string) {
    const membership = await this.findPendingInvite(token)
    return {
      email: membership.inviteEmail || membership.user.email,
      orgName: membership.org.name,
      role: membership.role,
      hasAccount: !!membership.user.passwordHash,
      firstName: membership.user.passwordHash ? membership.user.firstName : '',
    }
  }

  async acceptInvite(dto: AcceptInviteDto) {
    const membership = await this.findPendingInvite(dto.token)
    const user = membership.user

    if (user.passwordHash) {
      // Existing account: confirm identity with their current password
      const valid = await bcrypt.compare(dto.password, user.passwordHash)
      if (!valid) throw new UnauthorizedException('Incorrect password for this account')
    } else {
      if (!PASSWORD_RULE.test(dto.password)) throw new BadRequestException(PASSWORD_MESSAGE)
      if (!dto.firstName) throw new BadRequestException('First name is required')
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(dto.password, 12),
          firstName: dto.firstName,
          lastName: dto.lastName || '',
          emailVerified: true, // they received the invite at this address
        },
      })
    }

    const active = await this.prisma.membership.update({
      where: { id: membership.id },
      data: { status: 'ACTIVE', inviteToken: null, inviteExpiresAt: null },
      include: { org: true },
    })
    const fresh = await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
    return this.issueSession(fresh, active)
  }

  private async findPendingInvite(token: string) {
    if (!token) throw new BadRequestException('Invitation token missing')
    const membership = await this.prisma.membership.findFirst({
      where: { inviteToken: hashToken(token), status: 'INVITED' },
      include: { org: true, user: true },
    })
    if (!membership) throw new BadRequestException('This invitation is invalid or has already been used')
    if (membership.inviteExpiresAt && membership.inviteExpiresAt < new Date()) {
      throw new BadRequestException('This invitation has expired. Ask your admin to send a new one.')
    }
    return membership
  }

  private async issueSession(user: User, membership: Membership & { org: Organization }) {
    const tokens = await this.generateTokens(user.id, membership.orgId, membership.role)
    await this.storeRefreshToken(user.id, tokens.refreshToken)
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        avatarUrl: user.avatarUrl,
        emailVerified: user.emailVerified,
        role: membership.role,
        orgId: membership.orgId,
        orgName: membership.org.name,
        orgSlug: membership.org.slug,
      },
    }
  }

  private async storeRefreshToken(userId: string, refreshToken: string) {
    const ttl = parseDurationMs(this.config.get('JWT_REFRESH_EXPIRES_IN'), 7 * DAY_MS)
    await this.prisma.refreshToken.create({
      data: { userId, token: hashToken(refreshToken), expiresAt: new Date(Date.now() + ttl) },
    })
  }

  private async generateTokens(userId: string, orgId: string, role: string) {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(
        { sub: userId, orgId, role },
        { secret: this.config.get('JWT_SECRET'), expiresIn: this.config.get('JWT_EXPIRES_IN', '15m') },
      ),
      this.jwt.signAsync(
        // jti makes every refresh token unique even when issued in the same second
        { sub: userId, orgId, jti: randomUUID() },
        { secret: this.config.get('JWT_REFRESH_SECRET'), expiresIn: this.config.get('JWT_REFRESH_EXPIRES_IN', '7d') },
      ),
    ])
    return { accessToken, refreshToken }
  }

  private async generateOrgSlug(name: string): Promise<string> {
    let base = name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
    if (!base) base = `workspace-${randomBytes(3).toString('hex')}`
    for (let suffix = 0; suffix < 50; suffix++) {
      const candidate = suffix === 0 ? base : `${base}-${suffix}`
      const existing = await this.prisma.organization.findUnique({ where: { slug: candidate } })
      if (!existing) return candidate
    }
    return `${base}-${randomBytes(4).toString('hex')}`
  }
}
