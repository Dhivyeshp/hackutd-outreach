-- Relationship stage: what the POC tracks in the contacts sheet, separate from the delivery status.
CREATE TYPE "Stage" AS ENUM ('NEW', 'REACHED_OUT', 'INTERESTED', 'CONFIRMED', 'GHOSTED', 'REJECTED');

CREATE TABLE "Batch" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "ContactKind" NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD COLUMN "stage" "Stage" NOT NULL DEFAULT 'NEW',
  ADD COLUMN "pocName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "notes" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "lastFollowUp" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "nextFollowUp" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "repliedAt" TIMESTAMP(3),
  ADD COLUMN "bouncedAt" TIMESTAMP(3),
  ADD COLUMN "batchId" TEXT;
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Contact_batchId_idx" ON "Contact"("batchId");
CREATE INDEX "Contact_kind_stage_idx" ON "Contact"("kind", "stage");

ALTER TABLE "Campaign" ADD COLUMN "abStartedAt" TIMESTAMP(3);

-- Everyone already emailed has been reached out to; opt-outs are a no.
UPDATE "Contact" SET "stage" = 'REACHED_OUT' WHERE "status" IN ('SENDING', 'SENT', 'REPLIED', 'BOUNCED');
UPDATE "Contact" SET "stage" = 'REJECTED' WHERE "status" = 'OPTED_OUT';
