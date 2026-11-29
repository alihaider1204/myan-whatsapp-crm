import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { createHash, randomBytes } from 'crypto'
import { optionalDate } from '../../common/utils/pick.util'

@Injectable()
export class ApiKeysService {
  constructor(private prisma: PrismaService) {}

  async list(orgId: string) {
    return this.prisma.apiKey.findMany({
      where: { orgId },
      select: { id: true, name: true, keyPrefix: true, scopes: true, lastUsedAt: true, expiresAt: true, isActive: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    })
  }

  async create(orgId: string, nameRaw: string, expiresAtRaw?: string) {
    const name = String(nameRaw || '').trim().slice(0, 100)
    if (!name) throw new BadRequestException('Give the key a name')
    const expiresAt = optionalDate(expiresAtRaw) ?? null
    if (expiresAtRaw && !expiresAt) throw new BadRequestException('Invalid expiry date')
    if (expiresAt && expiresAt < new Date()) throw new BadRequestException('Expiry must be in the future')
    const count = await this.prisma.apiKey.count({ where: { orgId, isActive: true } })
    if (count >= 25) throw new BadRequestException('You can have at most 25 active API keys')

    const raw = `cfk_${randomBytes(24).toString('hex')}`
    const hash = createHash('sha256').update(raw).digest('hex')
    const prefix = `${raw.slice(0, 10)}…${raw.slice(-4)}`
    const created = await this.prisma.apiKey.create({ data: { orgId, name, keyHash: hash, keyPrefix: prefix, scopes: [], expiresAt } })
    return { id: created.id, key: raw, prefix, message: 'Copy this key now — it will not be shown again.' }
  }

  async revoke(orgId: string, id: string) {
    const res = await this.prisma.apiKey.updateMany({ where: { id, orgId }, data: { isActive: false } })
    if (!res.count) throw new NotFoundException('API key not found')
    return { message: 'API key revoked' }
  }

  async delete(orgId: string, id: string) {
    const res = await this.prisma.apiKey.deleteMany({ where: { id, orgId } })
    if (!res.count) throw new NotFoundException('API key not found')
    return { message: 'API key deleted' }
  }
}
