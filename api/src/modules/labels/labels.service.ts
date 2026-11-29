import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'

@Injectable()
export class LabelsService {
  constructor(private prisma: PrismaService) {}

  list(orgId: string) {
    return this.prisma.label.findMany({
      where: { orgId },
      include: { _count: { select: { conversations: true } } },
      orderBy: { name: 'asc' },
    })
  }

  private parse(data: { name?: string; color?: string }) {
    const name = String(data?.name || '').trim().slice(0, 40)
    if (!name) throw new BadRequestException('Label name is required')
    const color = /^#[0-9a-fA-F]{6}$/.test(String(data?.color || '')) ? String(data.color) : '#6366F1'
    return { name, color }
  }

  async create(orgId: string, data: { name: string; color?: string }) {
    const parsed = this.parse(data)
    const exists = await this.prisma.label.findFirst({ where: { orgId, name: { equals: parsed.name, mode: 'insensitive' } } })
    if (exists) throw new ConflictException('A label with this name already exists')
    return this.prisma.label.create({ data: { orgId, ...parsed } })
  }

  async update(orgId: string, id: string, data: { name?: string; color?: string }) {
    const label = await this.prisma.label.findFirst({ where: { id, orgId } })
    if (!label) throw new NotFoundException('Label not found')
    const parsed = this.parse({ name: data?.name ?? label.name, color: data?.color ?? label.color })
    const exists = await this.prisma.label.findFirst({
      where: { orgId, id: { not: id }, name: { equals: parsed.name, mode: 'insensitive' } },
    })
    if (exists) throw new ConflictException('A label with this name already exists')
    return this.prisma.label.update({ where: { id }, data: parsed })
  }

  async delete(orgId: string, id: string) {
    const label = await this.prisma.label.findFirst({ where: { id, orgId } })
    if (!label) throw new NotFoundException('Label not found')
    await this.prisma.label.delete({ where: { id } })
    return { message: 'Label deleted' }
  }
}
