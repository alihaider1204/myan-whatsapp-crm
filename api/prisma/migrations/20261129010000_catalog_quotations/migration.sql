-- Phase 3: Product catalog, company quotation templates, quotations & revision history

CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SENT');

CREATE TABLE "quotation_templates" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "companyDisplayName" TEXT NOT NULL,
  "tagline" TEXT,
  "primaryColor" TEXT NOT NULL DEFAULT '#0F172A',
  "accentColor" TEXT NOT NULL DEFAULT '#D97706',
  "logoUrl" TEXT,
  "coverTitle" TEXT NOT NULL DEFAULT 'COMMERCIAL QUOTATION',
  "coverSubtitle" TEXT,
  "termsAndConditions" TEXT NOT NULL DEFAULT '',
  "backCoverTitle" TEXT NOT NULL DEFAULT 'Thank You for Your Business',
  "backCoverContact" TEXT,
  "footerText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "quotation_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "quotation_templates_orgId_key" ON "quotation_templates"("orgId");

CREATE TABLE "products" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "description" TEXT,
  "specs" JSONB NOT NULL DEFAULT '[]',
  "imageUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "sellingPrice" DOUBLE PRECISION NOT NULL,
  "purchaseCost" DOUBLE PRECISION,
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "products_orgId_sku_key" ON "products"("orgId", "sku");
CREATE INDEX "products_orgId_isActive_idx" ON "products"("orgId", "isActive");

CREATE TABLE "quotations" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "quoteNumber" TEXT NOT NULL,
  "contactId" TEXT,
  "leadId" TEXT,
  "conversationId" TEXT,
  "createdById" TEXT NOT NULL,
  "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'AED',
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "discountPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "totalCost" DOUBLE PRECISION,
  "profitMargin" DOUBLE PRECISION,
  "validUntil" TIMESTAMP(3),
  "notes" TEXT,
  "currentRevision" INTEGER NOT NULL DEFAULT 1,
  "items" JSONB NOT NULL DEFAULT '[]',
  "pdfStorageKey" TEXT,
  "pdfUrl" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "quotations_orgId_quoteNumber_key" ON "quotations"("orgId", "quoteNumber");
CREATE INDEX "quotations_orgId_createdAt_idx" ON "quotations"("orgId", "createdAt");
CREATE INDEX "quotations_orgId_createdById_idx" ON "quotations"("orgId", "createdById");

CREATE TABLE "quotation_revisions" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "quotationId" TEXT NOT NULL,
  "revisionNumber" INTEGER NOT NULL,
  "items" JSONB NOT NULL,
  "subtotal" DOUBLE PRECISION NOT NULL,
  "discountPercent" DOUBLE PRECISION NOT NULL,
  "discountAmount" DOUBLE PRECISION NOT NULL,
  "total" DOUBLE PRECISION NOT NULL,
  "totalCost" DOUBLE PRECISION,
  "profitMargin" DOUBLE PRECISION,
  "notes" TEXT,
  "pdfStorageKey" TEXT,
  "pdfUrl" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "quotation_revisions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "quotation_revisions_quotationId_revisionNumber_key" ON "quotation_revisions"("quotationId", "revisionNumber");
CREATE INDEX "quotation_revisions_orgId_quotationId_idx" ON "quotation_revisions"("orgId", "quotationId");

ALTER TABLE "quotation_templates"
  ADD CONSTRAINT "quotation_templates_orgId_fkey"
  FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "products"
  ADD CONSTRAINT "products_orgId_fkey"
  FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_orgId_fkey"
  FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_contactId_fkey"
  FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_leadId_fkey"
  FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "quotation_revisions"
  ADD CONSTRAINT "quotation_revisions_quotationId_fkey"
  FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
