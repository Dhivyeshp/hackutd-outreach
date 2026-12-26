-- Files that go on every first email of a template, like the sponsorship packet.
ALTER TABLE "ChatFile" ADD COLUMN "campaignId" TEXT;
CREATE INDEX "ChatFile_campaignId_idx" ON "ChatFile"("campaignId");
ALTER TABLE "ChatFile" ADD CONSTRAINT "ChatFile_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Follow-up templates 2 and 3. The first stays in "followUpBody".
ALTER TABLE "Campaign" ADD COLUMN "followUpMore" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
