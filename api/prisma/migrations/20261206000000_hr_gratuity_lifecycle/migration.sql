-- Add Contact lifecycleStage (NEW_LEAD, HOT_LEAD, PAYMENT, CUSTOMER) and EmployeeProfile joiningDate for UAE gratuity
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "lifecycleStage" TEXT NOT NULL DEFAULT 'NEW_LEAD';
ALTER TABLE "employee_profiles" ADD COLUMN IF NOT EXISTS "joining_date" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "contacts_orgId_lifecycleStage_idx" ON "contacts"("orgId", "lifecycleStage");
