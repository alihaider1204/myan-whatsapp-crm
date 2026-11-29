-- Production hardening: tables that were missing from migrations (automations, sequences,
-- assignment rules), cascading contact deletes, invite expiry, campaign reply tracking,
-- performance indexes, and phone-number normalisation.
-- Written to be idempotent so it also applies cleanly to databases created with `prisma db push`.

DO $$ BEGIN
  CREATE TYPE "SequenceEnrollmentStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'STOPPED', 'PAUSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "conversations" DROP CONSTRAINT IF EXISTS "conversations_contactId_fkey";

ALTER TABLE "campaign_contacts" DROP CONSTRAINT IF EXISTS "campaign_contacts_contactId_fkey";

ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "inviteExpiresAt" TIMESTAMP(3);

ALTER TABLE "campaign_contacts" ADD COLUMN IF NOT EXISTS "repliedAt" TIMESTAMP(3);

ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "remindedAt" TIMESTAMP(3);

ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assigneeId" TEXT;

ALTER TABLE "org_settings" ADD COLUMN IF NOT EXISTS "webhookSecret" TEXT;

CREATE TABLE IF NOT EXISTS "assignment_rules" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Default',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "strategy" TEXT NOT NULL DEFAULT 'ROUND_ROBIN',
    "userId" TEXT,
    "onlineOnly" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assignment_rules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "automations" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "automation_triggers" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_triggers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "automation_actions" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "delayMinutes" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "sequences" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "stopOnReply" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sequences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "sequence_steps" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "delayHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "templateId" TEXT,
    "bodyText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sequence_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "sequence_enrollments" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "status" "SequenceEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "nextRunAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sequence_enrollments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sequence_enrollments_status_nextRunAt_idx" ON "sequence_enrollments"("status", "nextRunAt");

CREATE UNIQUE INDEX IF NOT EXISTS "sequence_enrollments_sequenceId_contactId_key" ON "sequence_enrollments"("sequenceId", "contactId");

CREATE UNIQUE INDEX IF NOT EXISTS "memberships_inviteToken_key" ON "memberships"("inviteToken");

CREATE INDEX IF NOT EXISTS "webhook_events_orgId_createdAt_idx" ON "webhook_events"("orgId", "createdAt");

CREATE INDEX IF NOT EXISTS "contacts_orgId_createdAt_idx" ON "contacts"("orgId", "createdAt");

CREATE INDEX IF NOT EXISTS "conversations_orgId_status_lastMessageAt_idx" ON "conversations"("orgId", "status", "lastMessageAt");

CREATE INDEX IF NOT EXISTS "conversations_orgId_assigneeId_idx" ON "conversations"("orgId", "assigneeId");

CREATE INDEX IF NOT EXISTS "conversations_contactId_idx" ON "conversations"("contactId");

CREATE INDEX IF NOT EXISTS "messages_conversationId_createdAt_idx" ON "messages"("conversationId", "createdAt");

CREATE INDEX IF NOT EXISTS "messages_orgId_createdAt_idx" ON "messages"("orgId", "createdAt");

CREATE INDEX IF NOT EXISTS "campaign_contacts_campaignId_status_idx" ON "campaign_contacts"("campaignId", "status");

CREATE INDEX IF NOT EXISTS "campaign_contacts_waMessageId_idx" ON "campaign_contacts"("waMessageId");

CREATE INDEX IF NOT EXISTS "campaign_contacts_contactId_sentAt_idx" ON "campaign_contacts"("contactId", "sentAt");

CREATE INDEX IF NOT EXISTS "leads_orgId_status_idx" ON "leads"("orgId", "status");

CREATE INDEX IF NOT EXISTS "deals_orgId_stage_idx" ON "deals"("orgId", "stage");

CREATE INDEX IF NOT EXISTS "tasks_orgId_isDone_dueAt_idx" ON "tasks"("orgId", "isDone", "dueAt");

CREATE INDEX IF NOT EXISTS "notifications_userId_orgId_createdAt_idx" ON "notifications"("userId", "orgId", "createdAt");

CREATE INDEX IF NOT EXISTS "audit_logs_orgId_createdAt_idx" ON "audit_logs"("orgId", "createdAt");

ALTER TABLE "conversations" DROP CONSTRAINT IF EXISTS "conversations_contactId_fkey";
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "campaign_contacts" DROP CONSTRAINT IF EXISTS "campaign_contacts_contactId_fkey";
ALTER TABLE "campaign_contacts" ADD CONSTRAINT "campaign_contacts_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assignment_rules" DROP CONSTRAINT IF EXISTS "assignment_rules_orgId_fkey";
ALTER TABLE "assignment_rules" ADD CONSTRAINT "assignment_rules_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automations" DROP CONSTRAINT IF EXISTS "automations_orgId_fkey";
ALTER TABLE "automations" ADD CONSTRAINT "automations_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_triggers" DROP CONSTRAINT IF EXISTS "automation_triggers_automationId_fkey";
ALTER TABLE "automation_triggers" ADD CONSTRAINT "automation_triggers_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "automations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_actions" DROP CONSTRAINT IF EXISTS "automation_actions_automationId_fkey";
ALTER TABLE "automation_actions" ADD CONSTRAINT "automation_actions_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "automations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sequences" DROP CONSTRAINT IF EXISTS "sequences_orgId_fkey";
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sequence_steps" DROP CONSTRAINT IF EXISTS "sequence_steps_sequenceId_fkey";
ALTER TABLE "sequence_steps" ADD CONSTRAINT "sequence_steps_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "sequences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sequence_steps" DROP CONSTRAINT IF EXISTS "sequence_steps_templateId_fkey";
ALTER TABLE "sequence_steps" ADD CONSTRAINT "sequence_steps_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sequence_enrollments" DROP CONSTRAINT IF EXISTS "sequence_enrollments_orgId_fkey";
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sequence_enrollments" DROP CONSTRAINT IF EXISTS "sequence_enrollments_sequenceId_fkey";
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "sequences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sequence_enrollments" DROP CONSTRAINT IF EXISTS "sequence_enrollments_contactId_fkey";
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Normalise contact phone numbers to digits only (the format WhatsApp sends in webhooks)
WITH candidates AS (
  SELECT DISTINCT ON ("orgId", regexp_replace("phone", '\D', '', 'g'))
    "id", "orgId", regexp_replace("phone", '\D', '', 'g') AS normalized
  FROM "contacts"
  WHERE "phone" IS NOT NULL AND "phone" ~ '\D'
  ORDER BY "orgId", regexp_replace("phone", '\D', '', 'g'), "createdAt"
)
UPDATE "contacts" c
SET "phone" = candidates.normalized
FROM candidates
WHERE c."id" = candidates."id"
  AND length(candidates.normalized) >= 7
  AND NOT EXISTS (
    SELECT 1 FROM "contacts" o WHERE o."orgId" = candidates."orgId" AND o."phone" = candidates.normalized
  );

-- Every contact with a phone gets a WhatsApp identity so inbound messages match the existing contact
INSERT INTO "contact_identities" ("id", "orgId", "contactId", "channel", "externalId", "displayName", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || c."id"), c."orgId", c."id", 'WHATSAPP'::"ChannelType", c."phone", c."name", NOW(), NOW()
FROM "contacts" c
WHERE c."phone" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "contact_identities" i
    WHERE i."orgId" = c."orgId" AND i."channel" = 'WHATSAPP' AND i."externalId" = c."phone"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "contact_identities" i2
    WHERE i2."contactId" = c."id" AND i2."channel" = 'WHATSAPP'
  );

-- Old plain-text invite tokens can no longer be accepted (tokens are now stored hashed)
UPDATE "memberships" SET "inviteToken" = NULL WHERE "status" = 'INVITED' AND "inviteExpiresAt" IS NULL;
