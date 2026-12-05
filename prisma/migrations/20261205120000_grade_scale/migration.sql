-- AlterTable
ALTER TABLE "UserPreference" ADD COLUMN     "gradeRepeatPolicy" TEXT NOT NULL DEFAULT 'latest',
ADD COLUMN     "gradeScale" TEXT,
ADD COLUMN     "gradeScaleNote" TEXT;
