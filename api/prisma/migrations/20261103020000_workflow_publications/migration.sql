ALTER TABLE "chatbot_flows" ADD COLUMN "draftRevision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "hasDraft" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "publishedVersionId" TEXT,
  ADD COLUMN "publishedVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "automations" ADD COLUMN "draftRevision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "hasDraft" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "publishedVersionId" TEXT,
  ADD COLUMN "publishedVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "automation_runs" ADD COLUMN "publishedVersionId" TEXT, ADD COLUMN "versionNumber" INTEGER;
ALTER TABLE "chatbot_sessions" ADD COLUMN "publishedVersionId" TEXT, ADD COLUMN "versionNumber" INTEGER;
CREATE TABLE "workflow_versions" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "kind" TEXT NOT NULL, "entityId" TEXT NOT NULL,
  "number" INTEGER NOT NULL, "name" TEXT NOT NULL, "definition" JSONB NOT NULL, "checksum" TEXT NOT NULL,
  "authorId" TEXT, "restoredFromId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workflow_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_versions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "workflow_versions_orgId_kind_entityId_number_key" ON "workflow_versions"("orgId", "kind", "entityId", "number");
CREATE INDEX "workflow_versions_orgId_kind_entityId_createdAt_idx" ON "workflow_versions"("orgId", "kind", "entityId", "createdAt");

INSERT INTO "workflow_versions" (id, "orgId", kind, "entityId", number, name, definition, checksum, "createdAt")
SELECT gen_random_uuid()::text, f."orgId", 'FLOW', f.id, 1, f.name, d.definition,
  encode(sha256(convert_to(d.definition::text, 'UTF8')), 'hex'), f."updatedAt"
FROM "chatbot_flows" f CROSS JOIN LATERAL (SELECT jsonb_build_object('schemaVersion', 1, 'name', f.name, 'description', f.description,
  'priority', f.priority, 'triggerType', f."triggerType", 'triggerValue', f."triggerValue", 'nodes', f.nodes, 'edges', f.edges) AS definition) d
WHERE f."isPublished" = true;
INSERT INTO "workflow_versions" (id, "orgId", kind, "entityId", number, name, definition, checksum, "createdAt")
SELECT gen_random_uuid()::text, a."orgId", 'RULE', a.id, 1, a.name, d.definition,
  encode(sha256(convert_to(d.definition::text, 'UTF8')), 'hex'), a."updatedAt"
FROM "automations" a CROSS JOIN LATERAL (SELECT jsonb_build_object('schemaVersion', 1, 'name', a.name, 'description', a.description,
  'priority', a.priority, 'conditions', a.conditions, 'cooldownMinutes', a."cooldownMinutes", 'recheckConditions', a."recheckConditions",
  'triggers', COALESCE((SELECT jsonb_agg(jsonb_build_object('type', t.type, 'config', t.config) ORDER BY t."createdAt", t.id) FROM "automation_triggers" t WHERE t."automationId" = a.id), '[]'::jsonb),
  'actions', COALESCE((SELECT jsonb_agg(jsonb_build_object('type', x.type, 'config', x.config, 'delayMinutes', x."delayMinutes", 'sortOrder', x."sortOrder") ORDER BY x."sortOrder", x.id) FROM "automation_actions" x WHERE x."automationId" = a.id), '[]'::jsonb)) AS definition) d;

UPDATE "chatbot_flows" f SET "publishedVersionId" = v.id, "publishedVersion" = 1, "hasDraft" = false FROM "workflow_versions" v WHERE v.kind = 'FLOW' AND v."entityId" = f.id AND v."orgId" = f."orgId";
UPDATE "automations" a SET "publishedVersionId" = v.id, "publishedVersion" = 1, "hasDraft" = false FROM "workflow_versions" v WHERE v.kind = 'RULE' AND v."entityId" = a.id AND v."orgId" = a."orgId";
UPDATE "automation_runs" r SET "publishedVersionId" = a."publishedVersionId", "versionNumber" = 1 FROM "automations" a WHERE r."automationId" = a.id AND r."orgId" = a."orgId" AND r.version = a."updatedAt";
UPDATE "chatbot_sessions" s SET "publishedVersionId" = f."publishedVersionId", "versionNumber" = 1 FROM "chatbot_flows" f WHERE s."flowId" = f.id AND s."orgId" = f."orgId" AND s.version = f."updatedAt";
UPDATE "chatbot_turns" t SET result = t.result || jsonb_build_object('publishedVersionId', s."publishedVersionId", 'versionNumber', s."versionNumber")
  FROM "chatbot_sessions" s WHERE t."conversationId" = s."conversationId" AND t."orgId" = s."orgId" AND s."publishedVersionId" IS NOT NULL
    AND t.result->>'flowId' = s."flowId" AND ((t.result->>'version')::timestamptz AT TIME ZONE 'UTC') = s.version;
-- Unknown historical definitions cannot be reconstructed from a mutable draft.
UPDATE "automation_runs" SET status = 'CANCELLED', "nextRunAt" = NULL, error = 'Legacy publication cannot be reconstructed' WHERE "publishedVersionId" IS NULL AND status IN ('PENDING', 'WAITING', 'FAILED');
UPDATE "automation_waits" w SET status = 'CANCELLED', outcome = 'CANCELLED', "completedAt" = CURRENT_TIMESTAMP FROM "automation_runs" r WHERE w."runId" = r.id AND r.status = 'CANCELLED' AND w.status = 'WAITING';
UPDATE "chatbot_sessions" SET status = 'CANCELLED' WHERE "publishedVersionId" IS NULL AND status = 'WAITING';
UPDATE "chatbot_turns" SET status = 'CANCELLED' WHERE status = 'PENDING' AND result->>'publishedVersionId' IS NULL;

CREATE FUNCTION reject_workflow_version_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published workflow versions are immutable; append a new version';
END;
$$;
CREATE TRIGGER workflow_versions_immutable BEFORE UPDATE ON "workflow_versions" FOR EACH ROW EXECUTE FUNCTION reject_workflow_version_update();
