-- Recent notifications, for the desktop app to collect. Browsers get theirs pushed. Cleared after two days.
CREATE TABLE "PushNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PushNote_userId_createdAt_idx" ON "PushNote"("userId", "createdAt");

ALTER TABLE "PushNote" ADD CONSTRAINT "PushNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
