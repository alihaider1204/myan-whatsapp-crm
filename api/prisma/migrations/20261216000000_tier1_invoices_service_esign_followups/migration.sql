-- Tier 1: Commercial Invoices & AR Payments, After-Sales Service & AMC, Public Quotation E-Sign Portal, Automated Follow-ups

-- 1. Quotation E-Signature & Follow-up Tracking Columns
ALTER TABLE "quotations"
  ADD COLUMN IF NOT EXISTS "public_token" TEXT,
  ADD COLUMN IF NOT EXISTS "public_viewed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "public_view_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "signed_by_name" TEXT,
  ADD COLUMN IF NOT EXISTS "signed_by_title" TEXT,
  ADD COLUMN IF NOT EXISTS "signed_po_number" TEXT,
  ADD COLUMN IF NOT EXISTS "signature_data_url" TEXT,
  ADD COLUMN IF NOT EXISTS "signed_ip" TEXT,
  ADD COLUMN IF NOT EXISTS "signed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "revision_request_note" TEXT,
  ADD COLUMN IF NOT EXISTS "follow_up_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_follow_up_at" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_public_token_key" ON "quotations"("public_token");

-- 2. Commercial Invoices & Accounts Receivable
CREATE TABLE IF NOT EXISTS "commercial_invoices" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "quotation_id" TEXT,
  "contact_id" TEXT,
  "invoice_number" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'TAX_INVOICE',
  "status" TEXT NOT NULL DEFAULT 'UNPAID',
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "discount_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_excl_vat" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "vat_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "amount_paid" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "balance_due" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "issue_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "due_date" TIMESTAMP(3),
  "po_number" TEXT,
  "payment_terms" TEXT,
  "notes" TEXT,
  "customer_name" TEXT,
  "customer_company" TEXT,
  "customer_phone" TEXT,
  "customer_email" TEXT,
  "customer_trn" TEXT,
  "customer_address" TEXT,
  "items" JSONB NOT NULL DEFAULT '[]',
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commercial_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_invoices_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "commercial_invoices_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "commercial_invoices_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "commercial_invoices_org_id_invoice_number_key" ON "commercial_invoices"("org_id", "invoice_number");
CREATE INDEX IF NOT EXISTS "commercial_invoices_org_id_status_created_at_idx" ON "commercial_invoices"("org_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "commercial_invoices_org_id_contact_id_idx" ON "commercial_invoices"("org_id", "contact_id");

CREATE TABLE IF NOT EXISTS "invoice_payments" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "invoice_id" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "method" TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
  "reference" TEXT,
  "cheque_number" TEXT,
  "cheque_date" TIMESTAMP(3),
  "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notes" TEXT,
  "recorded_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoice_payments_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "invoice_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "invoice_payments_org_id_invoice_id_idx" ON "invoice_payments"("org_id", "invoice_id");

-- 3. After-Sales Service, Installed Machines, Warranty & AMC
CREATE TABLE IF NOT EXISTS "installed_assets" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "contact_id" TEXT,
  "product_id" TEXT,
  "quotation_id" TEXT,
  "serial_number" TEXT NOT NULL,
  "machine_name" TEXT NOT NULL,
  "model_number" TEXT,
  "brand" TEXT,
  "install_date" TIMESTAMP(3),
  "warranty_months" INTEGER NOT NULL DEFAULT 12,
  "warranty_expiry" TIMESTAMP(3),
  "location_address" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "installed_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "installed_assets_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "installed_assets_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "installed_assets_org_id_serial_number_key" ON "installed_assets"("org_id", "serial_number");
CREATE INDEX IF NOT EXISTS "installed_assets_org_id_contact_id_idx" ON "installed_assets"("org_id", "contact_id");
CREATE INDEX IF NOT EXISTS "installed_assets_org_id_warranty_expiry_idx" ON "installed_assets"("org_id", "warranty_expiry");

CREATE TABLE IF NOT EXISTS "amc_contracts" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "contact_id" TEXT,
  "asset_id" TEXT,
  "contract_number" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "start_date" TIMESTAMP(3) NOT NULL,
  "end_date" TIMESTAMP(3) NOT NULL,
  "annual_value" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "visits_included" INTEGER NOT NULL DEFAULT 4,
  "visits_completed" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes" TEXT,
  "renewal_alert_sent_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "amc_contracts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "amc_contracts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "amc_contracts_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "amc_contracts_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "installed_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "amc_contracts_org_id_contract_number_key" ON "amc_contracts"("org_id", "contract_number");
CREATE INDEX IF NOT EXISTS "amc_contracts_org_id_status_end_date_idx" ON "amc_contracts"("org_id", "status", "end_date");

CREATE TABLE IF NOT EXISTS "service_tickets" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "ticket_number" TEXT NOT NULL,
  "contact_id" TEXT,
  "asset_id" TEXT,
  "amc_id" TEXT,
  "assigned_to_id" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "issue_type" TEXT NOT NULL DEFAULT 'BREAKDOWN',
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "scheduled_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "gps_lat" DOUBLE PRECISION,
  "gps_lng" DOUBLE PRECISION,
  "gps_address" TEXT,
  "checked_in_at" TIMESTAMP(3),
  "spare_parts_used" JSONB NOT NULL DEFAULT '[]',
  "labor_charge" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "parts_charge" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "is_under_warranty" BOOLEAN NOT NULL DEFAULT false,
  "resolution_notes" TEXT,
  "customer_sign_name" TEXT,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_tickets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_tickets_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "service_tickets_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_tickets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "installed_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_tickets_amc_id_fkey" FOREIGN KEY ("amc_id") REFERENCES "amc_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "service_tickets_org_id_ticket_number_key" ON "service_tickets"("org_id", "ticket_number");
CREATE INDEX IF NOT EXISTS "service_tickets_org_id_status_priority_idx" ON "service_tickets"("org_id", "status", "priority");
CREATE INDEX IF NOT EXISTS "service_tickets_org_id_assigned_to_id_idx" ON "service_tickets"("org_id", "assigned_to_id");
