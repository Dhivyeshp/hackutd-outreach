-- Team chat on any email in someone's own Gmail. Tagging a teammate lets them read that one conversation.
CREATE TABLE "MailChat" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailChat_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MailChat_ownerId_threadId_key" ON "MailChat"("ownerId", "threadId");

CREATE TABLE "MailComment" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MailComment_chatId_createdAt_idx" ON "MailComment"("chatId", "createdAt");

CREATE TABLE "MailNotice" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tagged" BOOLEAN NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "MailNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MailNotice_commentId_userId_key" ON "MailNotice"("commentId", "userId");
CREATE INDEX "MailNotice_userId_readAt_idx" ON "MailNotice"("userId", "readAt");
CREATE INDEX "MailNotice_chatId_userId_idx" ON "MailNotice"("chatId", "userId");

ALTER TABLE "MailChat" ADD CONSTRAINT "MailChat_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MailComment" ADD CONSTRAINT "MailComment_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "MailChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MailComment" ADD CONSTRAINT "MailComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MailNotice" ADD CONSTRAINT "MailNotice_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "MailComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MailNotice" ADD CONSTRAINT "MailNotice_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "MailChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MailNotice" ADD CONSTRAINT "MailNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
