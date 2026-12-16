-- Tier 5: Customer Statement of Account (SOA), Credit Limits, Tax Credit Notes & PDC Cheque Vault

ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "credit_limit" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "commercial_invoices" ADD COLUMN IF NOT EXISTS "credited_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "credit_notes" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "credit_note_number" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "vat_rate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "vat_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT 'RETURN',
    "notes" TEXT,
    "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "credit_notes_org_id_credit_note_number_key" ON "credit_notes"("org_id", "credit_note_number");
CREATE INDEX IF NOT EXISTS "credit_notes_org_id_invoice_id_idx" ON "credit_notes"("org_id", "invoice_id");
CREATE INDEX IF NOT EXISTS "credit_notes_org_id_contact_id_issue_date_idx" ON "credit_notes"("org_id", "contact_id", "issue_date");

DO $$ BEGIN
    ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_id_fkey"
        FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_contact_id_fkey"
        FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "post_dated_cheques" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "invoice_id" TEXT,
    "cheque_number" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "drawer_name" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "maturity_date" TIMESTAMP(3) NOT NULL,
    "deposit_date" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'HOLDING',
    "payment_id" TEXT,
    "bounce_reason" TEXT,
    "notes" TEXT,
    "reminder_sent_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "post_dated_cheques_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "post_dated_cheques_org_id_cheque_number_bank_name_key" ON "post_dated_cheques"("org_id", "cheque_number", "bank_name");
CREATE INDEX IF NOT EXISTS "post_dated_cheques_org_id_status_maturity_date_idx" ON "post_dated_cheques"("org_id", "status", "maturity_date");
CREATE INDEX IF NOT EXISTS "post_dated_cheques_org_id_contact_id_idx" ON "post_dated_cheques"("org_id", "contact_id");

DO $$ BEGIN
    ALTER TABLE "post_dated_cheques" ADD CONSTRAINT "post_dated_cheques_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "post_dated_cheques" ADD CONSTRAINT "post_dated_cheques_contact_id_fkey"
        FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE "post_dated_cheques" ADD CONSTRAINT "post_dated_cheques_invoice_id_fkey"
        FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
