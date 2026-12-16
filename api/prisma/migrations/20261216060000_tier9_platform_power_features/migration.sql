-- Tier 9: Platform Power Features (@mentions Activity Timeline, Saved Filter Views, Custom Fields Builder)
-- Fully idempotent migration safe for Render production auto-migrate

CREATE TABLE IF NOT EXISTS "record_comments" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "mentioned_user_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "record_comments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "saved_filter_views" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "saved_filter_views_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "custom_field_definitions" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "field_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "field_type" TEXT NOT NULL DEFAULT 'TEXT',
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "placeholder" TEXT,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "custom_field_values" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "definition_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_by_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "custom_field_values_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "record_comments_org_id_entity_type_entity_id_created_at_idx" ON "record_comments"("org_id", "entity_type", "entity_id", "created_at");
CREATE INDEX IF NOT EXISTS "record_comments_org_id_created_at_idx" ON "record_comments"("org_id", "created_at");
CREATE INDEX IF NOT EXISTS "saved_filter_views_org_id_entity_type_user_id_idx" ON "saved_filter_views"("org_id", "entity_type", "user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_field_definitions_org_id_entity_type_field_key_key" ON "custom_field_definitions"("org_id", "entity_type", "field_key");
CREATE INDEX IF NOT EXISTS "custom_field_definitions_org_id_entity_type_is_active_idx" ON "custom_field_definitions"("org_id", "entity_type", "is_active");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_field_values_definition_id_entity_id_key" ON "custom_field_values"("definition_id", "entity_id");
CREATE INDEX IF NOT EXISTS "custom_field_values_org_id_entity_type_entity_id_idx" ON "custom_field_values"("org_id", "entity_type", "entity_id");

DO $$ BEGIN
    ALTER TABLE "record_comments" ADD CONSTRAINT "record_comments_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "record_comments" ADD CONSTRAINT "record_comments_author_id_fkey"
        FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "saved_filter_views" ADD CONSTRAINT "saved_filter_views_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "saved_filter_views" ADD CONSTRAINT "saved_filter_views_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "custom_field_definitions" ADD CONSTRAINT "custom_field_definitions_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "custom_field_values" ADD CONSTRAINT "custom_field_values_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "custom_field_values" ADD CONSTRAINT "custom_field_values_definition_id_fkey"
        FOREIGN KEY ("definition_id") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
