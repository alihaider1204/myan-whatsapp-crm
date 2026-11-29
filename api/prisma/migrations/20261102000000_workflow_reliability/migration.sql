ALTER TABLE "subscriptions" ADD COLUMN "graceEndsAt" TIMESTAMP(3);
ALTER TABLE "sequence_enrollments" ADD COLUMN "lastOutcome" TEXT, ADD COLUMN "lastError" TEXT;

CREATE TABLE "automation_runs" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "automationId" TEXT NOT NULL,
  "name" TEXT NOT NULL, "version" TIMESTAMP(3) NOT NULL,
  "event" JSONB NOT NULL, "actions" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "nextAction" INTEGER NOT NULL DEFAULT 0,
  "nextRunAt" TIMESTAMP(3), "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "automation_runs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "automation_runs_status_nextRunAt_idx" ON "automation_runs"("status", "nextRunAt");
CREATE INDEX "automation_runs_orgId_createdAt_idx" ON "automation_runs"("orgId", "createdAt");

CREATE TABLE "webhook_deliveries" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "event" TEXT NOT NULL, "url" TEXT NOT NULL,
  "body" TEXT NOT NULL, "secretEnc" TEXT, "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0, "responseCode" INTEGER, "error" TEXT,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_deliveries_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "webhook_deliveries_status_nextAttemptAt_idx" ON "webhook_deliveries"("status", "nextAttemptAt");
CREATE INDEX "webhook_deliveries_orgId_createdAt_idx" ON "webhook_deliveries"("orgId", "createdAt");

CREATE TABLE "conversation_resolutions" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "conversationId" TEXT NOT NULL, "assigneeId" TEXT,
  "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "conversation_resolutions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conversation_resolutions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "conversation_resolutions_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "conversation_resolutions_orgId_resolvedAt_idx" ON "conversation_resolutions"("orgId", "resolvedAt");

CREATE TABLE "billing_events" (
  "id" TEXT NOT NULL, "type" TEXT NOT NULL, "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_usage" (
  "orgId" TEXT NOT NULL, "day" TEXT NOT NULL,
  "requests" INTEGER NOT NULL DEFAULT 0, "inputTokens" INTEGER NOT NULL DEFAULT 0, "outputTokens" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("orgId", "day"),
  CONSTRAINT "ai_usage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
