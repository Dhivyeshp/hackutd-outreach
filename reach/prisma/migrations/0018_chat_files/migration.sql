-- Pictures and documents attached to a team chat message. Not attached to one yet while it is being written.
CREATE TABLE "ChatFile" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT,
    "commentId" TEXT,
    "mailCommentId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ChatFile_commentId_idx" ON "ChatFile"("commentId");
CREATE INDEX "ChatFile_mailCommentId_idx" ON "ChatFile"("mailCommentId");
CREATE INDEX "ChatFile_ownerId_createdAt_idx" ON "ChatFile"("ownerId", "createdAt");

ALTER TABLE "ChatFile" ADD CONSTRAINT "ChatFile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChatFile" ADD CONSTRAINT "ChatFile_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatFile" ADD CONSTRAINT "ChatFile_mailCommentId_fkey" FOREIGN KEY ("mailCommentId") REFERENCES "MailComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
