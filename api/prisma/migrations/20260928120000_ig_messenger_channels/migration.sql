-- CreateEnum
CREATE TYPE "ChannelType" AS ENUM ('WHATSAPP', 'INSTAGRAM', 'MESSENGER');

-- AlterTable Contact: phone optional
ALTER TABLE "contacts" ALTER COLUMN "phone" DROP NOT NULL;

-- CreateTable MetaPageAccount
CREATE TABLE "meta_page_accounts" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "pageName" TEXT,
    "instagramBusinessAccountId" TEXT,
    "instagramUsername" TEXT,
    "accessTokenEnc" TEXT NOT NULL,
    "status" "WabaStatus" NOT NULL DEFAULT 'PENDING',
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_page_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable ContactIdentity
CREATE TABLE "contact_identities" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "channel" "ChannelType" NOT NULL,
    "externalId" TEXT NOT NULL,
    "displayName" TEXT,
    "username" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_identities_pkey" PRIMARY KEY ("id")
);

-- AlterTable Conversation
ALTER TABLE "conversations" ADD COLUMN "metaPageAccountId" TEXT;
ALTER TABLE "conversations" ADD COLUMN "lastInboundAt" TIMESTAMP(3);

-- AlterTable Message
ALTER TABLE "messages" ADD COLUMN "providerMessageId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "meta_page_accounts_pageId_key" ON "meta_page_accounts"("pageId");
CREATE INDEX "meta_page_accounts_orgId_idx" ON "meta_page_accounts"("orgId");
CREATE UNIQUE INDEX "contact_identities_orgId_channel_externalId_key" ON "contact_identities"("orgId", "channel", "externalId");
CREATE INDEX "contact_identities_contactId_idx" ON "contact_identities"("contactId");
CREATE INDEX "conversations_orgId_channel_idx" ON "conversations"("orgId", "channel");
CREATE UNIQUE INDEX "messages_providerMessageId_key" ON "messages"("providerMessageId");

-- AddForeignKey
ALTER TABLE "meta_page_accounts" ADD CONSTRAINT "meta_page_accounts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contact_identities" ADD CONSTRAINT "contact_identities_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_metaPageAccountId_fkey" FOREIGN KEY ("metaPageAccountId") REFERENCES "meta_page_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill providerMessageId from waMessageId
UPDATE "messages" SET "providerMessageId" = "waMessageId" WHERE "waMessageId" IS NOT NULL AND "providerMessageId" IS NULL;

-- Backfill WhatsApp contact identities from existing contacts with phone
INSERT INTO "contact_identities" ("id", "orgId", "contactId", "channel", "externalId", "displayName", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || c."id"), c."orgId", c."id", 'WHATSAPP'::"ChannelType", c."phone", c."name", NOW(), NOW()
FROM "contacts" c
WHERE c."phone" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "contact_identities" i
    WHERE i."orgId" = c."orgId" AND i."channel" = 'WHATSAPP' AND i."externalId" = c."phone"
  );
