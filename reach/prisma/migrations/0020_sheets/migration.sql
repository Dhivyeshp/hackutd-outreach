-- Each imported sheet by name, and which contacts were in it. A contact can be in more than one.
CREATE TABLE "Sheet" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ContactKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Sheet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Sheet_kind_name_key" ON "Sheet"("kind", "name");

CREATE TABLE "SheetContact" (
    "sheetId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    CONSTRAINT "SheetContact_pkey" PRIMARY KEY ("sheetId", "contactId")
);
CREATE INDEX "SheetContact_contactId_idx" ON "SheetContact"("contactId");
ALTER TABLE "SheetContact" ADD CONSTRAINT "SheetContact_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "Sheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SheetContact" ADD CONSTRAINT "SheetContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
