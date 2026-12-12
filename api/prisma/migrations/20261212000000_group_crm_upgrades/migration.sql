-- Group CRM Enterprise Upgrades: VAT/TRN/Bank/FX, Cost/Stock/Machinery Specs,
-- Per-User Permission Overrides & Discount Limits, Quotation Accepted/Declined & VAT,
-- Enriched Follow-up Tasks & Customer B2B Fields.

-- 1. QuotationStatus enum values
ALTER TYPE "QuotationStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
ALTER TYPE "QuotationStatus" ADD VALUE IF NOT EXISTS 'DECLINED';

-- 2. Organizations: TRN, Trade License, VAT %, FX Rate to AED, Bank Details & Contact Info
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "trade_license_number" TEXT;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "trn" TEXT;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "vat_rate" DOUBLE PRECISION NOT NULL DEFAULT 5;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "exchange_rate_to_aed" DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "bank_details" TEXT;

-- 3. Memberships: Discount Rules & Per-User Permission Overrides
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "max_discount_amount" DOUBLE PRECISION;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "approval_required_above_percent" DOUBLE PRECISION;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "approver_level" TEXT NOT NULL DEFAULT 'OWNER';
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "can_view_cost_price" BOOLEAN;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "can_view_profit_margin" BOOLEAN;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "can_delete_records" BOOLEAN;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "employee_code" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "branch" TEXT;

-- 4. Contacts: B2B Customer Fields
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "trn" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "website" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "industry" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "customer_type" TEXT NOT NULL DEFAULT 'COMPANY';
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "customer_category" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "credit_terms" TEXT;
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "payment_terms" TEXT;

-- 5. Products: Brand, Condition, Stock, Min Stock & Machinery Technical Fields
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "brand" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "condition" TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "model_number" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "machine_type" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "manufacturer" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "origin_country" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "power_requirement" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "dimensions" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "weight_kg" DOUBLE PRECISION;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "warranty" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "video_url" TEXT;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "stock_quantity" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "min_stock" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "stock_availability" TEXT NOT NULL DEFAULT 'IN_STOCK';

-- 6. Quotations & Revisions: VAT, Payment Terms, Customer TRN/Address, Accepted/Declined tracking
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "customer_trn" TEXT;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "customer_address" TEXT;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "payment_terms" TEXT;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "total_excl_vat" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "vat_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "accepted_at" TIMESTAMP(3);
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "declined_at" TIMESTAMP(3);
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "decline_reason" TEXT;

ALTER TABLE "quotation_revisions" ADD COLUMN IF NOT EXISTS "total_excl_vat" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "quotation_revisions" ADD COLUMN IF NOT EXISTS "vat_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Backfill total_excl_vat for existing quotations where it is 0
UPDATE "quotations" SET "total_excl_vat" = "total" WHERE "total_excl_vat" = 0 AND "total" > 0;
UPDATE "quotation_revisions" SET "total_excl_vat" = "total" WHERE "total_excl_vat" = 0 AND "total" > 0;

-- 7. Tasks: Link to Contact & Quotation, Type, Priority, Status, Reminder & Completion Notes
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "contact_id" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "quotation_id" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "task_type" TEXT NOT NULL DEFAULT 'CALL';
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'MEDIUM';
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "reminder_at" TIMESTAMP(3);
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "completion_notes" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "tasks" SET "status" = 'COMPLETED' WHERE "isDone" = true AND "status" = 'PENDING';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_contact_id_fkey') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_quotation_id_fkey') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "tasks_orgId_status_dueAt_idx" ON "tasks"("orgId", "status", "dueAt");
