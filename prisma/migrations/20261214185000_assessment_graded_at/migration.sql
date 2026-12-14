-- When Orbit first saw an assessment's marks. Used to list recent marks, since
-- every sync rewrites the row and updatedAt no longer means "new".
ALTER TABLE "Assessment" ADD COLUMN "gradedAt" TIMESTAMP(3);

-- Backfill from "What's new" events (the time the mark appeared or changed),
-- falling back to when the row was created.
UPDATE "Assessment" a
SET "gradedAt" = COALESCE(
  (SELECT MAX(e."createdAt") FROM "ActivityEvent" e
    WHERE e."userId" = a."userId"
      AND e."kind" IN ('NEW_MARK', 'MARK_CHANGED')
      AND e."entityKey" = a."source"::text || ':' || COALESCE(a."externalId", a."id")),
  a."createdAt")
WHERE a."obtainedMarks" IS NOT NULL;
