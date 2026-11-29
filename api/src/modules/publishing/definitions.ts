/** Read immutable definitions with tenant, entity and kind checks at every boundary. */
export type WorkflowKind = 'FLOW' | 'RULE'

export async function versionDefinition(db: any, orgId: string, kind: WorkflowKind, entityId: string, id: string) {
  if (!id) return null
  const version = await db.workflowVersion.findFirst({ where: { id, orgId, kind, entityId } })
  if (!version) return null
  return { ...version.definition, id: entityId, orgId, publishedVersionId: version.id, versionNumber: version.number, publishedAt: version.createdAt }
}

export async function liveDefinition(db: any, kind: WorkflowKind, parent: any) {
  if (!parent) return null
  // Undefined exists only in pre-migration in-memory callers. Real rows always contain this column.
  if (parent.publishedVersionId === undefined) return parent
  return versionDefinition(db, parent.orgId, kind, parent.id, parent.publishedVersionId)
}

export async function executionDefinition(db: any, kind: WorkflowKind, record: any, parent: any) {
  if (!parent) return null
  if (record.publishedVersionId === undefined) return parent.updatedAt.getTime() === record.version.getTime() ? parent : null
  return versionDefinition(db, record.orgId, kind, kind === 'FLOW' ? record.flowId : record.automationId, record.publishedVersionId)
}
