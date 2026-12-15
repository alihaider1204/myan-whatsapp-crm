-- Tier 2: UAE Statutory Salary Split (Basic + Housing + Transport + Other + IBAN/Labor Card),
-- PayrollSnapshot Allowance/Expense/Loan Columns, Expense Claims & Salary Advances

ALTER TABLE "employee_profiles"
  ADD COLUMN IF NOT EXISTS "housing_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "transport_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "other_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "bank_iban" TEXT,
  ADD COLUMN IF NOT EXISTS "labor_card_number" TEXT;

ALTER TABLE "payroll_snapshots"
  ADD COLUMN IF NOT EXISTS "housing_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "transport_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "other_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "gross_salary" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "expense_reimbursement" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loan_deduction" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "expense_claims" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "claim_number" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'OTHER',
  "title" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "expense_date" TEXT NOT NULL,
  "receipt_url" TEXT,
  "notes" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "payroll_month" TEXT,
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "review_note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "expense_claims_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expense_claims_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "expense_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "expense_claims_org_id_claim_number_key" ON "expense_claims"("org_id", "claim_number");
CREATE INDEX IF NOT EXISTS "expense_claims_org_id_status_payroll_month_idx" ON "expense_claims"("org_id", "status", "payroll_month");
CREATE INDEX IF NOT EXISTS "expense_claims_org_id_user_id_created_at_idx" ON "expense_claims"("org_id", "user_id", "created_at");

CREATE TABLE IF NOT EXISTS "salary_advances" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "advance_number" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "monthly_installment" DOUBLE PRECISION NOT NULL,
  "total_repaid" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "remaining_balance" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "start_month" TEXT NOT NULL,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "review_note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "salary_advances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "salary_advances_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "salary_advances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "salary_advances_org_id_advance_number_key" ON "salary_advances"("org_id", "advance_number");
CREATE INDEX IF NOT EXISTS "salary_advances_org_id_status_start_month_idx" ON "salary_advances"("org_id", "status", "start_month");
CREATE INDEX IF NOT EXISTS "salary_advances_org_id_user_id_idx" ON "salary_advances"("org_id", "user_id");
