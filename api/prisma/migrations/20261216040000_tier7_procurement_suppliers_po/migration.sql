-- Tier 7: Procurement, Suppliers Directory & Purchase Orders (PO + GRN)
-- Fully idempotent migration safe for Render production auto-migrate

CREATE TABLE IF NOT EXISTS "suppliers" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "supplier_type" TEXT NOT NULL DEFAULT 'OVERSEAS_FACTORY',
    "country" TEXT NOT NULL DEFAULT 'China',
    "city" TEXT,
    "contact_person" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "trn" TEXT,
    "payment_terms" TEXT,
    "default_currency" TEXT NOT NULL DEFAULT 'USD',
    "lead_time_days" INTEGER NOT NULL DEFAULT 30,
    "bank_details" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "purchase_orders" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "warehouse_id" TEXT,
    "po_number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "fx_rate_to_base" DOUBLE PRECISION NOT NULL DEFAULT 3.6725,
    "incoterms" TEXT NOT NULL DEFAULT 'FOB',
    "order_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expected_eta" TIMESTAMP(3),
    "received_at" TIMESTAMP(3),
    "container_number" TEXT,
    "vessel_or_carrier" TEXT,
    "port_of_discharge" TEXT,
    "fob_subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shipping_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "customs_duty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "other_landed_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_landed_base" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_org_id_code_key" ON "suppliers"("org_id", "code");
CREATE INDEX IF NOT EXISTS "suppliers_org_id_is_active_country_idx" ON "suppliers"("org_id", "is_active", "country");

CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_org_id_po_number_key" ON "purchase_orders"("org_id", "po_number");
CREATE INDEX IF NOT EXISTS "purchase_orders_org_id_status_expected_eta_idx" ON "purchase_orders"("org_id", "status", "expected_eta");
CREATE INDEX IF NOT EXISTS "purchase_orders_org_id_supplier_id_idx" ON "purchase_orders"("org_id", "supplier_id");

DO $$ BEGIN
    ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey"
        FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_warehouse_id_fkey"
        FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
