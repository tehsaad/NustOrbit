-- Sections: which section an LMS activity is for, the student's Qalam section per class, and an optional override.
ALTER TABLE "TimetableEntry" ADD COLUMN "section" TEXT;
ALTER TABLE "Assignment" ADD COLUMN "section" TEXT;
ALTER TABLE "Assignment" ADD COLUMN "opensAt" TIMESTAMP(3);
ALTER TABLE "UserPreference" ADD COLUMN "lmsSection" TEXT;

-- New course material on the LMS ("Lec-23 (PDF) added").
ALTER TYPE "ActivityKind" ADD VALUE 'NEW_MATERIAL';

CREATE TABLE "LmsMaterial" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lmsCourseId" TEXT NOT NULL,
    "cmid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "modname" TEXT NOT NULL,
    "section" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsMaterial_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LmsMaterial_userId_cmid_key" ON "LmsMaterial"("userId", "cmid");
CREATE INDEX "LmsMaterial_userId_lmsCourseId_idx" ON "LmsMaterial"("userId", "lmsCourseId");
ALTER TABLE "LmsMaterial" ADD CONSTRAINT "LmsMaterial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
