ALTER TABLE "automations"
  ADD COLUMN "conditions" JSONB NOT NULL DEFAULT '{"mode":"all","rules":[]}',
  ADD COLUMN "cooldownMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "recheckConditions" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "automation_runs"
  ADD COLUMN "eventKey" TEXT,
  ADD COLUMN "contextKey" TEXT NOT NULL DEFAULT '';
CREATE INDEX "automation_runs_automationId_contextKey_createdAt_idx" ON "automation_runs"("automationId", "contextKey", "createdAt");
CREATE UNIQUE INDEX "automation_runs_orgId_automationId_eventKey_key" ON "automation_runs"("orgId", "automationId", "eventKey");
