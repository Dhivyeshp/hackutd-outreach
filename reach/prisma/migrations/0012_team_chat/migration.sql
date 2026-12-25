-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "followUpBody" TEXT NOT NULL DEFAULT '{{greeting}},

I wanted to follow up on my last email about HackUTD. Is this something you''d be open to, or is there someone better for me to talk to?

Thanks,
{{sender_name}}';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "answeredAt" TIMESTAMP(3),
ADD COLUMN     "followUps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "followedUpAt" TIMESTAMP(3),
ADD COLUMN     "lastReply" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lastReplyAt" TIMESTAMP(3),
ADD COLUMN     "snoozedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Comment" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notice" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tagged" BOOLEAN NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Comment_contactId_createdAt_idx" ON "Comment"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "Notice_userId_readAt_idx" ON "Notice"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notice_contactId_userId_idx" ON "Notice"("contactId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Notice_commentId_userId_key" ON "Notice"("commentId", "userId");

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Replies already sorted by hand have been dealt with; the rest stay on their POC's list.
UPDATE "Contact" SET "lastReplyAt" = "repliedAt" WHERE "status" = 'REPLIED';
UPDATE "Contact" SET "answeredAt" = CURRENT_TIMESTAMP WHERE "status" = 'REPLIED' AND "stage" <> 'REACHED_OUT';
