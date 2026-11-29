ALTER TABLE "automation_runs" ADD COLUMN "mustRecheck" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "automation_waits" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "actionIndex" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "subjectKey" TEXT NOT NULL,
  "config" JSONB NOT NULL,
  "cursor" BIGINT NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'WAITING',
  "outcome" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deadline" TIMESTAMP(3) NOT NULL,
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "automation_waits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "automation_waits_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "automation_waits_runId_fkey" FOREIGN KEY ("runId") REFERENCES "automation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "automation_waits_runId_actionIndex_key" ON "automation_waits"("runId", "actionIndex");
CREATE INDEX "automation_waits_status_nextCheckAt_idx" ON "automation_waits"("status", "nextCheckAt");
CREATE INDEX "automation_waits_orgId_subjectKey_status_idx" ON "automation_waits"("orgId", "subjectKey", "status");

CREATE TABLE "automation_signals" (
  "id" BIGSERIAL NOT NULL,
  "orgId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "subjectKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "automation_signals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "automation_signals_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "automation_signals_orgId_eventKey_key" ON "automation_signals"("orgId", "eventKey");
CREATE INDEX "automation_signals_orgId_subjectKey_id_idx" ON "automation_signals"("orgId", "subjectKey", "id");
CREATE INDEX "automation_signals_createdAt_idx" ON "automation_signals"("createdAt");
