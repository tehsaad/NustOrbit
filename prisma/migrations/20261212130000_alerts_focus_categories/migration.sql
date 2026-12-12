-- Qalam gradebook categories (weight and Qalam's own category total), alert bookkeeping,
-- weekly digest / post-class prompt preferences, and focus sessions.
ALTER TABLE "Assessment" ADD COLUMN "categoryName" TEXT,
ADD COLUMN "categoryWeightPct" DOUBLE PRECISION,
ADD COLUMN "categoryShownPct" DOUBLE PRECISION;

ALTER TABLE "UserPreference" ADD COLUMN "weeklyDigest" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "classReflection" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "AlertLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlertLog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AlertLog_userId_key_key" ON "AlertLog"("userId", "key");
ALTER TABLE "AlertLog" ADD CONSTRAINT "AlertLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FocusSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taskId" TEXT,
    "courseId" TEXT,
    "plannedMin" INTEGER NOT NULL,
    "focusedMin" INTEGER NOT NULL DEFAULT 0,
    "lockIn" BOOLEAN NOT NULL DEFAULT false,
    "leftCount" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FocusSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FocusSession_userId_startedAt_idx" ON "FocusSession"("userId", "startedAt");
ALTER TABLE "FocusSession" ADD CONSTRAINT "FocusSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FocusSession" ADD CONSTRAINT "FocusSession_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FocusSession" ADD CONSTRAINT "FocusSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;
