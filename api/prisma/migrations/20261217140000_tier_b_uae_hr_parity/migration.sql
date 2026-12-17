-- Tier B: UAE HR Parity (Letters, Leave Accrual & Air Tickets, Company PRO Vault, Shift Roster)
-- Fully idempotent migration safe for live Render/Neon PostgreSQL deployments.

-- 1. Extend employee_profiles with UAE Leave Accrual, Air Ticket & Identity fields
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "air_ticket_eligible" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "air_ticket_frequency_months" INTEGER NOT NULL DEFAULT 12;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "air_ticket_allowance" DOUBLE PRECISION NOT NULL DEFAULT 1500;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "air_ticket_last_issued_at" TIMESTAMP(3);
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "leave_carry_forward_days" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "leave_encashed_days" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "nationality" TEXT;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "passport_number" TEXT;
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "emirates_id_number" TEXT;

-- 2. HR Letters (Salary Certificate, NOC, Offer Letter, Experience, Termination)
CREATE TABLE IF NOT EXISTS "hr_letters" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "letter_number" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'EN',
    "user_id" TEXT,
    "candidate_id" TEXT,
    "recipient_name" TEXT NOT NULL,
    "recipient_email" TEXT,
    "addressed_to" TEXT,
    "noc_purpose" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "basic_salary" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "housing_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "transport_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "other_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "monthly_salary" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "joining_date" TEXT,
    "last_working_date" TEXT,
    "probation_months" INTEGER NOT NULL DEFAULT 6,
    "passport_number" TEXT,
    "emirates_id_number" TEXT,
    "nationality" TEXT,
    "custom_body" TEXT,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hr_letters_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "hr_letters_org_id_letter_number_key" ON "hr_letters"("org_id", "letter_number");
CREATE INDEX IF NOT EXISTS "hr_letters_org_id_type_issued_at_idx" ON "hr_letters"("org_id", "type", "issued_at");
CREATE INDEX IF NOT EXISTS "hr_letters_org_id_user_id_idx" ON "hr_letters"("org_id", "user_id");
CREATE INDEX IF NOT EXISTS "hr_letters_org_id_candidate_id_idx" ON "hr_letters"("org_id", "candidate_id");

DO $$ BEGIN
    ALTER TABLE "hr_letters" ADD CONSTRAINT "hr_letters_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "hr_letters" ADD CONSTRAINT "hr_letters_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "hr_letters" ADD CONSTRAINT "hr_letters_candidate_id_fkey"
        FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Air Ticket Allowance & Issuance Tracker
CREATE TABLE IF NOT EXISTS "air_ticket_records" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "cycle_year" INTEGER NOT NULL,
    "entitlement_type" TEXT NOT NULL DEFAULT 'ANNUAL',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "payout_mode" TEXT NOT NULL DEFAULT 'TICKET_BOOKED',
    "destination" TEXT,
    "travel_date" TEXT,
    "booking_ref" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "notes" TEXT,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "air_ticket_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "air_ticket_records_org_id_user_id_cycle_year_idx" ON "air_ticket_records"("org_id", "user_id", "cycle_year");
CREATE INDEX IF NOT EXISTS "air_ticket_records_org_id_issued_at_idx" ON "air_ticket_records"("org_id", "issued_at");

DO $$ BEGIN
    ALTER TABLE "air_ticket_records" ADD CONSTRAINT "air_ticket_records_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "air_ticket_records" ADD CONSTRAINT "air_ticket_records_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Company-level PRO & License Compliance Vault
CREATE TABLE IF NOT EXISTS "company_compliance_docs" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "document_number" TEXT,
    "issuing_authority" TEXT,
    "branch_location" TEXT,
    "issue_date" TEXT,
    "expiry_date" TEXT NOT NULL,
    "renewal_cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "file_data_url" TEXT,
    "file_name" TEXT,
    "notes" TEXT,
    "reminder_sent_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_compliance_docs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "company_compliance_docs_org_id_expiry_date_idx" ON "company_compliance_docs"("org_id", "expiry_date");
CREATE INDEX IF NOT EXISTS "company_compliance_docs_org_id_category_status_idx" ON "company_compliance_docs"("org_id", "category", "status");

DO $$ BEGIN
    ALTER TABLE "company_compliance_docs" ADD CONSTRAINT "company_compliance_docs_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Shift Templates & Weekly Technician / Team Roster Assignments
CREATE TABLE IF NOT EXISTS "shift_templates" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shift_type" TEXT NOT NULL DEFAULT 'MORNING',
    "department" TEXT,
    "start_time" TEXT NOT NULL DEFAULT '09:00',
    "end_time" TEXT NOT NULL DEFAULT '18:00',
    "split_start_time" TEXT,
    "split_end_time" TEXT,
    "grace_minutes" INTEGER NOT NULL DEFAULT 15,
    "color" TEXT NOT NULL DEFAULT '#059669',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shift_templates_org_id_is_active_idx" ON "shift_templates"("org_id", "is_active");

DO $$ BEGIN
    ALTER TABLE "shift_templates" ADD CONSTRAINT "shift_templates_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "shift_roster_assignments" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "shift_template_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "location_note" TEXT,
    "notes" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_roster_assignments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shift_roster_assignments_org_id_user_id_date_key" ON "shift_roster_assignments"("org_id", "user_id", "date");
CREATE INDEX IF NOT EXISTS "shift_roster_assignments_org_id_date_idx" ON "shift_roster_assignments"("org_id", "date");
CREATE INDEX IF NOT EXISTS "shift_roster_assignments_org_id_user_id_date_idx" ON "shift_roster_assignments"("org_id", "user_id", "date");

DO $$ BEGIN
    ALTER TABLE "shift_roster_assignments" ADD CONSTRAINT "shift_roster_assignments_org_id_fkey"
        FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "shift_roster_assignments" ADD CONSTRAINT "shift_roster_assignments_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "shift_roster_assignments" ADD CONSTRAINT "shift_roster_assignments_shift_template_id_fkey"
        FOREIGN KEY ("shift_template_id") REFERENCES "shift_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
