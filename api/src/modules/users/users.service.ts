import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { optionalString } from '../../common/utils/pick.util'

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, emailVerified: true, createdAt: true },
    })
    if (!user) throw new NotFoundException('User not found')
    return user
  }

  /** Only profile fields are editable here; email/password have dedicated, verified flows. */
  async updateProfile(id: string, body: any) {
    const data: Record<string, any> = {}
    const firstName = optionalString(body?.firstName, 80)
    const lastName = optionalString(body?.lastName, 80)
    const avatarUrl = optionalString(body?.avatarUrl, 1000)
    if (firstName) data.firstName = firstName
    if (lastName !== undefined) data.lastName = lastName ?? ''
    if (avatarUrl !== undefined) data.avatarUrl = avatarUrl && /^https?:\/\//.test(avatarUrl) ? avatarUrl : null
    return this.prisma.user.update({
      where: { id },
      data,
      select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, emailVerified: true },
    })
  }
}
