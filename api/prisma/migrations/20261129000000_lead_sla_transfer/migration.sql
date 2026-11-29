-- Phase 2: Alternating lead assignment & 15-minute SLA auto-transfer

ALTER TABLE "assignment_rules"
  ADD COLUMN "slaMinutes" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "conversations"
  ADD COLUMN "assignedAt" TIMESTAMP(3),
  ADD COLUMN "lastHumanReplyAt" TIMESTAMP(3),
  ADD COLUMN "slaDueAt" TIMESTAMP(3),
  ADD COLUMN "slaBreachCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "conversations_status_slaDueAt_idx" ON "conversations"("status", "slaDueAt");

CREATE TABLE "sla_transfer_logs" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "fromAssigneeId" TEXT NOT NULL,
  "toAssigneeId" TEXT,
  "reason" TEXT NOT NULL DEFAULT 'NO_HUMAN_REPLY',
  "slaMinutes" INTEGER NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "transferredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "sla_transfer_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sla_transfer_logs_orgId_transferredAt_idx" ON "sla_transfer_logs"("orgId", "transferredAt");
CREATE INDEX "sla_transfer_logs_conversationId_transferredAt_idx" ON "sla_transfer_logs"("conversationId", "transferredAt");

ALTER TABLE "sla_transfer_logs"
  ADD CONSTRAINT "sla_transfer_logs_orgId_fkey"
  FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sla_transfer_logs"
  ADD CONSTRAINT "sla_transfer_logs_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
