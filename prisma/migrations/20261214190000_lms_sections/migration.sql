-- Sections: which section an LMS activity is for, the student's Qalam section per class, and an optional override.
ALTER TABLE "TimetableEntry" ADD COLUMN "section" TEXT;
ALTER TABLE "Assignment" ADD COLUMN "section" TEXT;
ALTER TABLE "UserPreference" ADD COLUMN "lmsSection" TEXT;
