-- Per-company quotation PDF attachment pages (images) & ordered attachment IDs on quotations/revisions
CREATE TABLE IF NOT EXISTS "quotation_attachment_pages" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotation_attachment_pages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "quotation_attachment_pages_orgId_sortOrder_createdAt_idx"
    ON "quotation_attachment_pages"("orgId", "sortOrder", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'quotation_attachment_pages_orgId_fkey'
    ) THEN
        ALTER TABLE "quotation_attachment_pages"
            ADD CONSTRAINT "quotation_attachment_pages_orgId_fkey"
            FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "quotations"
    ADD COLUMN IF NOT EXISTS "attachmentPageIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "quotation_revisions"
    ADD COLUMN IF NOT EXISTS "attachmentPageIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
