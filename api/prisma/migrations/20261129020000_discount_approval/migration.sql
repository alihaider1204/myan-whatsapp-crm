-- Phase 4: Configurable salesman discount limits & CEO discount approval workflow

ALTER TABLE "memberships"
  ADD COLUMN "maxDiscountPercent" DOUBLE PRECISION NOT NULL DEFAULT 5;

ALTER TABLE "quotations"
  ADD COLUMN "requestedDiscountPercent" DOUBLE PRECISION,
  ADD COLUMN "approvedDiscountPercent" DOUBLE PRECISION,
  ADD COLUMN "approvedById" TEXT,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "approvalNote" TEXT;

CREATE INDEX "quotations_status_createdAt_idx" ON "quotations"("status", "createdAt");
