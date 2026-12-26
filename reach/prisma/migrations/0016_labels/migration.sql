-- Coloured tags for emails. On a contact everyone who can open the contact sees them; on someone's own mail only they do.
CREATE TABLE "Label" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Label_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Label_name_key" ON "Label"("name");

CREATE TABLE "Labelled" (
    "id" TEXT NOT NULL,
    "labelId" TEXT NOT NULL,
    "contactId" TEXT,
    "userId" TEXT,
    "threadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Labelled_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Labelled_labelId_contactId_key" ON "Labelled"("labelId", "contactId");
CREATE UNIQUE INDEX "Labelled_labelId_userId_threadId_key" ON "Labelled"("labelId", "userId", "threadId");
CREATE INDEX "Labelled_contactId_idx" ON "Labelled"("contactId");
CREATE INDEX "Labelled_userId_idx" ON "Labelled"("userId");

ALTER TABLE "Label" ADD CONSTRAINT "Label_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Labelled" ADD CONSTRAINT "Labelled_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "Label"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Labelled" ADD CONSTRAINT "Labelled_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Labelled" ADD CONSTRAINT "Labelled_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
