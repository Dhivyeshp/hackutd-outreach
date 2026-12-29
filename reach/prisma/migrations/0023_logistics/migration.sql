-- The Logistics team. Nothing here uses the new value, so it can be added in the same transaction.
ALTER TYPE "ContactKind" ADD VALUE 'LOGISTICS';

-- Some vendors only have a phone number or a form on their website.
ALTER TABLE "Contact" ALTER COLUMN "email" DROP NOT NULL;

ALTER TABLE "Contact" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN "quote" TEXT NOT NULL DEFAULT '',
ADD COLUMN "item" TEXT NOT NULL DEFAULT '',
ADD COLUMN "checks" TEXT[] DEFAULT ARRAY[]::TEXT[];
