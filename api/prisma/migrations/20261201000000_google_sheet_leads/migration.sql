-- CreateTable
CREATE TABLE "lead_sheet_sources" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sheet_url" TEXT NOT NULL,
    "column_mapping" JSONB NOT NULL DEFAULT '{}',
    "greeting_template" TEXT NOT NULL,
    "webhook_secret" TEXT,
    "auto_start_whatsapp" BOOLEAN NOT NULL DEFAULT true,
    "auto_assign" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_synced_at" TIMESTAMP(3),
    "last_sync_error" TEXT,
    "total_imported" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_sheet_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_sheet_rows" (
    "id" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "row_hash" TEXT NOT NULL,
    "external_row_index" INTEGER,
    "name" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "interest" TEXT,
    "raw_payload" JSONB NOT NULL,
    "contact_id" TEXT,
    "lead_id" TEXT,
    "conversation_id" TEXT,
    "assigned_user_id" TEXT,
    "whatsapp_sent" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_sheet_rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_sheet_sources_org_id_is_active_idx" ON "lead_sheet_sources"("org_id", "is_active");

-- CreateIndex
CREATE INDEX "lead_sheet_rows_org_id_created_at_idx" ON "lead_sheet_rows"("org_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "lead_sheet_rows_source_id_row_hash_key" ON "lead_sheet_rows"("source_id", "row_hash");

-- AddForeignKey
ALTER TABLE "lead_sheet_sources" ADD CONSTRAINT "lead_sheet_sources_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_sheet_rows" ADD CONSTRAINT "lead_sheet_rows_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "lead_sheet_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
