-- Teams this person leads: FACULTY is Marketing, SPONSOR is Industry. Admins lead both without being listed.
ALTER TABLE "User" ADD COLUMN "leads" "ContactKind"[] DEFAULT ARRAY[]::"ContactKind"[];
