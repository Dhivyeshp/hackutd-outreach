-- A POC's send waits here until a lead approves it. The sender only ever picks up QUEUED, so nothing in review can go out.
ALTER TYPE "ContactStatus" ADD VALUE IF NOT EXISTS 'IN_REVIEW';
CREATE TYPE "Approval" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');

-- Existing sends were made before approvals existed, so they count as approved.
ALTER TABLE "Batch"
  ADD COLUMN "approval" "Approval" NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN "asked" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "approved" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "decidedById" TEXT,
  ADD COLUMN "decidedAt" TIMESTAMP(3);
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Batch_approval_idx" ON "Batch"("approval");

ALTER TABLE "Campaign" ADD COLUMN "needsApproval" BOOLEAN NOT NULL DEFAULT true;
