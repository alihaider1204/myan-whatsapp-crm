-- Add Snooze support to Conversations and Lost Reason to Deals
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "snoozed_until" TIMESTAMP(3);
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "lost_reason" TEXT;

-- Create EmployeeDocument table (Emirates ID, Passport, Residence Visa, Health Insurance expiry tracking)
CREATE TABLE IF NOT EXISTS "employee_documents" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "doc_type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "doc_number" TEXT,
  "issue_date" TEXT,
  "expiry_date" TEXT NOT NULL,
  "reminder_days" INTEGER NOT NULL DEFAULT 60,
  "file_name" TEXT,
  "mime_type" TEXT,
  "file_data" BYTEA,
  "file_size" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "last_reminded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_documents_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "employee_documents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "employee_documents_org_id_expiry_date_idx" ON "employee_documents"("org_id", "expiry_date");
CREATE INDEX IF NOT EXISTS "employee_documents_org_id_user_id_idx" ON "employee_documents"("org_id", "user_id");

-- Create JobOpening table (Recruitment / ATS)
CREATE TABLE IF NOT EXISTS "job_openings" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "department" TEXT,
  "location" TEXT,
  "employment_type" TEXT NOT NULL DEFAULT 'FULL_TIME',
  "salary_range" TEXT,
  "requirements" TEXT,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "job_openings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "job_openings_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "job_openings_org_id_status_idx" ON "job_openings"("org_id", "status");

-- Create Candidate table (Hiring Board + AI CV Screening + Talent Pool)
CREATE TABLE IF NOT EXISTS "candidates" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "job_id" TEXT,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "city" TEXT,
  "stage" TEXT NOT NULL DEFAULT 'NEW',
  "rating" DOUBLE PRECISION,
  "ai_score" INTEGER,
  "ai_summary" TEXT,
  "matched_skills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "cv_file_name" TEXT,
  "cv_mime_type" TEXT,
  "cv_data" BYTEA,
  "cv_text" TEXT,
  "source" TEXT NOT NULL DEFAULT 'DIRECT',
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "candidates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "candidates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "candidates_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "job_openings"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "candidates_org_id_stage_idx" ON "candidates"("org_id", "stage");
CREATE INDEX IF NOT EXISTS "candidates_org_id_job_id_idx" ON "candidates"("org_id", "job_id");

-- Create IncomingLead table (AI Lead Triage Queue)
CREATE TABLE IF NOT EXISTS "incoming_leads" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'WHATSAPP',
  "source_label" TEXT,
  "contact_name" TEXT,
  "contact_phone" TEXT,
  "contact_email" TEXT,
  "company" TEXT,
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ON_HOLD',
  "ai_confidence" INTEGER NOT NULL DEFAULT 50,
  "ai_verdict" TEXT NOT NULL DEFAULT 'UNCERTAIN',
  "ai_reason" TEXT,
  "contact_id" TEXT,
  "lead_id" TEXT,
  "deal_id" TEXT,
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "incoming_leads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "incoming_leads_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "incoming_leads_org_id_status_created_at_idx" ON "incoming_leads"("org_id", "status", "created_at");

-- Create SalesTarget table (Monthly quota per salesman)
CREATE TABLE IF NOT EXISTS "sales_targets" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "target_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "target_deals" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_targets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_targets_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_targets_org_id_user_id_month_key" ON "sales_targets"("org_id", "user_id", "month");
CREATE INDEX IF NOT EXISTS "sales_targets_org_id_month_idx" ON "sales_targets"("org_id", "month");
