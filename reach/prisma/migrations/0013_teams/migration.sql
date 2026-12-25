-- Teams this person is on: FACULTY is Marketing, SPONSOR is Industry. Admins are on both without being listed.
ALTER TABLE "User" ADD COLUMN "teams" "ContactKind"[] DEFAULT ARRAY[]::"ContactKind"[];

-- Everyone starts on the teams they lead or have contacts in. Anyone with neither waits for an admin to pick.
UPDATE "User" u SET "teams" = ARRAY(
  SELECT k FROM unnest(enum_range(NULL::"ContactKind")) AS k
  WHERE k = ANY(u."leads") OR EXISTS (SELECT 1 FROM "Contact" c WHERE c."assignedToId" = u."id" AND c."kind" = k)
);
