import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { createHash } from 'crypto'
import { PrismaService } from '../../prisma/prisma.service'
import { buildPaginatedResult, paginate } from '../../common/utils/pagination.util'
import { WorkflowKind } from './definitions'

export function assertDraftRevision(row: any, expected: unknown) {
  if (row.draftRevision === undefined && expected === undefined) return // Legacy in-memory callers.
  if (!Number.isInteger(expected) || Number(expected) < 1) throw new BadRequestException('Provide the saved draft revision')
  if (row.draftRevision !== expected) throw new ConflictException('This draft changed. Reload before saving or publishing')
}

@Injectable()
export class PublishingService {
  constructor(private prisma: PrismaService) {}

  async lock(tx: any, kind: WorkflowKind, orgId: string, id: string) {
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext(${`automation-waits:${orgId}`}))`
    if (kind === 'FLOW') await tx.$queryRaw`SELECT id FROM chatbot_flows WHERE id = ${id} AND "orgId" = ${orgId} FOR UPDATE`
    else await tx.$queryRaw`SELECT id FROM automations WHERE id = ${id} AND "orgId" = ${orgId} FOR UPDATE`
    const row = kind === 'FLOW' ? await tx.chatbotFlow.findFirst({ where: { id, orgId } }) : await tx.automation.findFirst({ where: { id, orgId }, include: { triggers: true, actions: { orderBy: { sortOrder: 'asc' } } } })
    if (!row) throw new NotFoundException('Workflow not found')
    return row
  }

  async append(tx: any, kind: WorkflowKind, row: any, definition: any, authorId?: string, restoredFromId?: string) {
    const last = await tx.workflowVersion.findFirst({ where: { orgId: row.orgId, kind, entityId: row.id }, orderBy: { number: 'desc' } })
    const snapshot = JSON.parse(JSON.stringify(definition))
    const version = await tx.workflowVersion.create({ data: {
      orgId: row.orgId, kind, entityId: row.id, number: (last?.number || 0) + 1, name: snapshot.name, definition: snapshot,
      checksum: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), authorId: authorId || null, restoredFromId: restoredFromId || null,
    } })
    const data = { publishedVersionId: version.id, publishedVersion: version.number, hasDraft: !!restoredFromId, draftRevision: { increment: 1 }, ...(kind === 'FLOW' ? { isPublished: true } : { isActive: true }) }
    await (kind === 'FLOW' ? tx.chatbotFlow : tx.automation).update({ where: { id: row.id }, data })
    return version
  }

  async list(orgId: string, kind: WorkflowKind, entityId: string, query: any) {
    const where = { orgId, kind, entityId }
    const [data, total] = await Promise.all([
      this.prisma.workflowVersion.findMany({ where, ...paginate(query), orderBy: { number: 'desc' }, select: { id: true, number: true, name: true, checksum: true, authorId: true, restoredFromId: true, createdAt: true } }),
      this.prisma.workflowVersion.count({ where }),
    ])
    return buildPaginatedResult(data, total, query)
  }

  async get(orgId: string, kind: WorkflowKind, entityId: string, id: string, db: any = this.prisma) {
    if (typeof id !== 'string' || !id || id.length > 100) throw new BadRequestException('Choose a valid published version')
    const version = await db.workflowVersion.findFirst({ where: { id, orgId, kind, entityId } })
    if (!version) throw new NotFoundException('Published version not found')
    return version
  }
}
