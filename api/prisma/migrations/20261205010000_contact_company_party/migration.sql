-- Add customer company name to contacts (parties) and quotations
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "company" TEXT;
ALTER TABLE "quotations" ADD COLUMN IF NOT EXISTS "customerCompany" TEXT;
