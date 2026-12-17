-- Tier A (UAE 2026): Multi-Currency FX, Payment Links, Sales Orders, Delivery Orders / Gate Pass / POD, and Portal Bank-Slip Proofs

ALTER TABLE "quotations"
  ADD COLUMN IF NOT EXISTS "exchange_rate_to_aed" DOUBLE PRECISION NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "payment_link_url" TEXT;

ALTER TABLE "commercial_invoices"
  ADD COLUMN IF NOT EXISTS "sales_order_id" TEXT,
  ADD COLUMN IF NOT EXISTS "exchange_rate_to_aed" DOUBLE PRECISION NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "payment_link_url" TEXT;

CREATE TABLE IF NOT EXISTS "sales_orders" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "so_number" TEXT NOT NULL,
  "quotation_id" TEXT,
  "contact_id" TEXT,
  "warehouse_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "exchange_rate_to_aed" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "language" TEXT NOT NULL DEFAULT 'EN',
  "customer_name" TEXT,
  "customer_company" TEXT,
  "customer_phone" TEXT,
  "customer_email" TEXT,
  "customer_trn" TEXT,
  "customer_address" TEXT,
  "lpo_number" TEXT,
  "lpo_file_url" TEXT,
  "lpo_received_at" TIMESTAMP(3),
  "advance_percent" DOUBLE PRECISION NOT NULL DEFAULT 30,
  "advance_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "discount_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_excl_vat" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "vat_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "stock_reserved" BOOLEAN NOT NULL DEFAULT false,
  "expected_delivery_date" TIMESTAMP(3),
  "payment_terms" TEXT,
  "notes" TEXT,
  "items" JSONB NOT NULL DEFAULT '[]',
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "delivery_orders" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "do_number" TEXT NOT NULL,
  "gate_pass_number" TEXT,
  "sales_order_id" TEXT NOT NULL,
  "warehouse_id" TEXT,
  "contact_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
  "vehicle_plate" TEXT,
  "driver_name" TEXT,
  "driver_phone" TEXT,
  "delivery_address" TEXT,
  "dispatched_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "items" JSONB NOT NULL DEFAULT '[]',
  "pod_token" TEXT NOT NULL,
  "pod_signed_by_name" TEXT,
  "pod_signed_by_phone" TEXT,
  "pod_signature_data_url" TEXT,
  "pod_photo_data_url" TEXT,
  "pod_notes" TEXT,
  "pod_signed_at" TIMESTAMP(3),
  "pod_ip" TEXT,
  "notes" TEXT,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "delivery_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "portal_payment_proofs" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "quotation_id" TEXT,
  "invoice_id" TEXT,
  "contact_id" TEXT,
  "payer_name" TEXT NOT NULL,
  "payer_email" TEXT,
  "payment_method" TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
  "amount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "transfer_reference" TEXT,
  "bank_name" TEXT,
  "transfer_date" TIMESTAMP(3),
  "slip_data_url" TEXT NOT NULL,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "verified_by_id" TEXT,
  "verified_at" TIMESTAMP(3),
  "rejection_reason" TEXT,
  "linked_payment_id" TEXT,
  "submitted_ip" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "portal_payment_proofs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "sales_orders_org_id_so_number_key" ON "sales_orders"("org_id", "so_number");
CREATE INDEX IF NOT EXISTS "sales_orders_org_id_status_created_at_idx" ON "sales_orders"("org_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "sales_orders_org_id_quotation_id_idx" ON "sales_orders"("org_id", "quotation_id");
CREATE INDEX IF NOT EXISTS "sales_orders_org_id_contact_id_idx" ON "sales_orders"("org_id", "contact_id");

CREATE UNIQUE INDEX IF NOT EXISTS "delivery_orders_pod_token_key" ON "delivery_orders"("pod_token");
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_orders_org_id_do_number_key" ON "delivery_orders"("org_id", "do_number");
CREATE INDEX IF NOT EXISTS "delivery_orders_org_id_sales_order_id_idx" ON "delivery_orders"("org_id", "sales_order_id");
CREATE INDEX IF NOT EXISTS "delivery_orders_org_id_status_created_at_idx" ON "delivery_orders"("org_id", "status", "created_at");

CREATE INDEX IF NOT EXISTS "portal_payment_proofs_org_id_status_created_at_idx" ON "portal_payment_proofs"("org_id", "status", "created_at");
CREATE INDEX IF NOT EXISTS "portal_payment_proofs_org_id_quotation_id_idx" ON "portal_payment_proofs"("org_id", "quotation_id");
CREATE INDEX IF NOT EXISTS "portal_payment_proofs_org_id_invoice_id_idx" ON "portal_payment_proofs"("org_id", "invoice_id");

DO $$ BEGIN
  ALTER TABLE "commercial_invoices" ADD CONSTRAINT "commercial_invoices_sales_order_id_fkey"
    FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_org_id_fkey"
    FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_quotation_id_fkey"
    FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_contact_id_fkey"
    FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_warehouse_id_fkey"
    FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_org_id_fkey"
    FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_sales_order_id_fkey"
    FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_warehouse_id_fkey"
    FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_contact_id_fkey"
    FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "portal_payment_proofs" ADD CONSTRAINT "portal_payment_proofs_org_id_fkey"
    FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "portal_payment_proofs" ADD CONSTRAINT "portal_payment_proofs_quotation_id_fkey"
    FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "portal_payment_proofs" ADD CONSTRAINT "portal_payment_proofs_invoice_id_fkey"
    FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "portal_payment_proofs" ADD CONSTRAINT "portal_payment_proofs_contact_id_fkey"
    FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
