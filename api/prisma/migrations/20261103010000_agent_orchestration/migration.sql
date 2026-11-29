ALTER TABLE "conversations"
  ADD COLUMN "automationMode" TEXT NOT NULL DEFAULT 'AUTO',
  ADD COLUMN "automationOwnerKind" TEXT,
  ADD COLUMN "automationOwnerId" TEXT,
  ADD COLUMN "automationPriority" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "automationGeneration" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "automationOwnerExpiresAt" TIMESTAMP(3),
  ADD COLUMN "automationUpdatedBy" TEXT,
  ADD COLUMN "automationChangedAt" TIMESTAMP(3);
ALTER TABLE "chatbot_flows" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "automations" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 50;
ALTER TABLE "automation_runs" ADD COLUMN "conversationId" TEXT, ADD COLUMN "generation" INTEGER;
ALTER TABLE "chatbot_sessions" ADD COLUMN "generation" INTEGER;
CREATE INDEX "automation_runs_orgId_conversationId_status_idx" ON "automation_runs"("orgId", "conversationId", "status");

UPDATE "automation_runs" SET "conversationId" = "event"->>'conversationId';
UPDATE "conversations" SET "automationMode" = CASE
  WHEN "metadata"->>'botEnabled' = 'false' THEN 'STOPPED'
  WHEN "metadata"->>'botPausedAt' IS NOT NULL OR "metadata"->>'botHandoverAt' IS NOT NULL THEN 'HUMAN'
  ELSE 'AUTO' END;
-- Preserve active guided sessions and their queued delivery across the upgrade.
UPDATE "conversations" c SET "automationOwnerKind" = 'GUIDED', "automationOwnerId" = s.id,
  "automationPriority" = 100, "automationGeneration" = 1
FROM "chatbot_sessions" s WHERE s."conversationId" = c.id AND s."orgId" = c."orgId" AND c."automationMode" = 'AUTO'
  AND (s.status = 'WAITING' OR EXISTS (SELECT 1 FROM "chatbot_turns" t WHERE t."conversationId" = c.id AND t.status = 'PENDING'));
UPDATE "chatbot_sessions" s SET "generation" = c."automationGeneration" FROM "conversations" c
  WHERE c."automationOwnerKind" = 'GUIDED' AND c."automationOwnerId" = s.id;
UPDATE "chatbot_turns" t SET result = t.result || jsonb_build_object('generation', c."automationGeneration", 'ownerId', c."automationOwnerId")
  FROM "conversations" c WHERE t."conversationId" = c.id AND c."automationOwnerKind" = 'GUIDED' AND t.status = 'PENDING';
UPDATE "chatbot_sessions" s SET status = 'CANCELLED' FROM "conversations" c
  WHERE s."conversationId" = c.id AND c."automationMode" <> 'AUTO' AND s.status = 'WAITING';
UPDATE "chatbot_turns" t SET status = 'CANCELLED' FROM "conversations" c
  WHERE t."conversationId" = c.id AND c."automationMode" <> 'AUTO' AND t.status = 'PENDING';
