-- Emails people wrote themselves and set for later. A row goes away once its email is out.
CREATE TABLE "ScheduledMail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "draft" TEXT NOT NULL,
    "who" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "mail" JSONB NOT NULL,
    "files" TEXT[],
    "at" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "problem" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduledMail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScheduledMail_userId_draft_key" ON "ScheduledMail"("userId", "draft");
CREATE INDEX "ScheduledMail_at_idx" ON "ScheduledMail"("at");
ALTER TABLE "ScheduledMail" ADD CONSTRAINT "ScheduledMail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
