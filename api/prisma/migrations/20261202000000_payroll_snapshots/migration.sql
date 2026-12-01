CREATE TABLE IF NOT EXISTS "payroll_snapshots" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "employee_code" TEXT,
  "designation" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "base_salary" DOUBLE PRECISION NOT NULL,
  "working_days" INTEGER NOT NULL DEFAULT 26,
  "present_days" INTEGER NOT NULL DEFAULT 0,
  "late_days" INTEGER NOT NULL DEFAULT 0,
  "paid_leave_days" INTEGER NOT NULL DEFAULT 0,
  "unpaid_leave_days" INTEGER NOT NULL DEFAULT 0,
  "unpaid_deduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "late_deduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_deductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "net_payable" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payroll_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payroll_snapshots_org_id_user_id_month_key" ON "payroll_snapshots"("org_id", "user_id", "month");
CREATE INDEX IF NOT EXISTS "payroll_snapshots_org_id_month_idx" ON "payroll_snapshots"("org_id", "month");
