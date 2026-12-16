-- Tier 8: Enterprise UAE HR Extensions (Company Assets, Public Holidays, Overtime & Payroll Overtime Columns)
-- Fully idempotent migration safe for Render production auto-migrate

ALTER TABLE "payroll_snapshots" ADD COLUMN IF NOT EXISTS "overtime_hours" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "payroll_snapshots" ADD COLUMN IF NOT EXISTS "overtime_pay" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "company_assets" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "asset_tag" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "name" TEXT NOT NULL,
    "serial_number" TEXT,
    "purchase_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "assigned_to_user_id" TEXT,
    "assigned_at" TIMESTAMP(3),
    "returned_at" TIMESTAMP(3),
    "condition_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "company_assets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "public_holidays" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'UAE',
    "is_paid" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "public_holidays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "overtime_entries" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "rate_type" TEXT NOT NULL DEFAULT 'NORMAL_125',
    "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.25,
    "hourly_base_rate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "overtime_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "company_assets_org_id_asset_tag_key" ON "company_assets"("org_id", "asset_tag");
CREATE INDEX IF NOT EXISTS "company_assets_org_id_assigned_to_user_id_status_idx" ON "company_assets"("org_id", "assigned_to_user_id", "status");
CREATE INDEX IF NOT EXISTS "company_assets_org_id_category_status_idx" ON "company_assets"("org_id", "category", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "public_holidays_org_id_date_name_key" ON "public_holidays"("org_id", "date", "name");
CREATE INDEX IF NOT EXISTS "public_holidays_org_id_date_idx" ON "public_holidays"("org_id", "date");

CREATE INDEX IF NOT EXISTS "overtime_entries_org_id_month_status_idx" ON "overtime_entries"("org_id", "month", "status");
CREATE INDEX IF NOT EXISTS "overtime_entries_org_id_user_id_month_idx" ON "overtime_entries"("org_id", "user_id", "month");

DO $$ BEGIN
    ALTER TABLE "company_assets" ADD CONSTRAINT "company_assets_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "company_assets" ADD CONSTRAINT "company_assets_assigned_to_user_id_fkey"
        FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "public_holidays" ADD CONSTRAINT "public_holidays_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
