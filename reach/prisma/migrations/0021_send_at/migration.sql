-- When an approved send goes out. Empty means right away.
ALTER TABLE "Batch" ADD COLUMN "sendAt" TIMESTAMP(3);
