-- Slim-down: removes Class hub, Notices, Fees, Tasks, Focus, Notes, Google
-- integrations and email reminders. Their data is deleted.

-- 1. Rows that point at removed sources or kinds.
DELETE FROM "CalendarEvent" WHERE "source" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB');
DELETE FROM "ClassSession" WHERE "source" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB');
DELETE FROM "Assignment" WHERE "source" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB');
DELETE FROM "Course" WHERE "source" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB');
DELETE FROM "ActivityEvent" WHERE "source" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB') OR "kind" IN ('NEW_NOTICE', 'INVOICE_POSTED', 'CLASS_POST');
UPDATE "Assessment" SET "classAverageSrc" = NULL WHERE "classAverageSrc" IN ('GOOGLE_CALENDAR', 'GMAIL', 'GOOGLE_TASKS', 'CLASS_HUB');
DELETE FROM "IntegrationConnection" WHERE "provider" IN ('google-calendar', 'gmail', 'google-tasks', 'google-keep', 'email', 'android-companion');
-- Email reminders: keep the reminder, drop the email channel.
DELETE FROM "NotificationDelivery" WHERE "channel" = 'EMAIL';
UPDATE "Reminder" SET "channels" = array_remove("channels", 'EMAIL') WHERE 'EMAIL' = ANY("channels");
UPDATE "Reminder" SET "channels" = ARRAY['PUSH'] WHERE cardinality("channels") = 0;

-- 2. Removed tables and columns.
-- DropForeignKey
ALTER TABLE "Notice" DROP CONSTRAINT "Notice_userId_fkey";

-- DropForeignKey
ALTER TABLE "Notice" DROP CONSTRAINT "Notice_courseId_fkey";

-- DropForeignKey
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_userId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_userId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_courseId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_assignmentId_fkey";

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_userId_fkey";

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_courseId_fkey";

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_assignmentId_fkey";

-- DropForeignKey
ALTER TABLE "Note" DROP CONSTRAINT "Note_calendarEventId_fkey";

-- DropForeignKey
ALTER TABLE "OAuthState" DROP CONSTRAINT "OAuthState_userId_fkey";

-- DropForeignKey
ALTER TABLE "FocusSession" DROP CONSTRAINT "FocusSession_userId_fkey";

-- DropForeignKey
ALTER TABLE "FocusSession" DROP CONSTRAINT "FocusSession_taskId_fkey";

-- DropForeignKey
ALTER TABLE "FocusSession" DROP CONSTRAINT "FocusSession_courseId_fkey";

-- DropForeignKey
ALTER TABLE "ClassMember" DROP CONSTRAINT "ClassMember_hubId_fkey";

-- DropForeignKey
ALTER TABLE "ClassMember" DROP CONSTRAINT "ClassMember_userId_fkey";

-- DropForeignKey
ALTER TABLE "ClassBan" DROP CONSTRAINT "ClassBan_hubId_fkey";

-- DropForeignKey
ALTER TABLE "ClassBan" DROP CONSTRAINT "ClassBan_userId_fkey";

-- DropForeignKey
ALTER TABLE "ClassPost" DROP CONSTRAINT "ClassPost_hubId_fkey";

-- DropForeignKey
ALTER TABLE "ClassPost" DROP CONSTRAINT "ClassPost_authorId_fkey";

-- DropForeignKey
ALTER TABLE "ClassPostReport" DROP CONSTRAINT "ClassPostReport_postId_fkey";

-- DropForeignKey
ALTER TABLE "ClassPostReport" DROP CONSTRAINT "ClassPostReport_userId_fkey";

-- AlterTable
ALTER TABLE "UserPreference" DROP COLUMN "classReflection",
DROP COLUMN "notifyEmail";

-- DropTable
DROP TABLE "Notice";

-- DropTable
DROP TABLE "Invoice";

-- DropTable
DROP TABLE "Task";

-- DropTable
DROP TABLE "Note";

-- DropTable
DROP TABLE "OAuthState";

-- DropTable
DROP TABLE "FocusSession";

-- DropTable
DROP TABLE "ClassHub";

-- DropTable
DROP TABLE "ClassMember";

-- DropTable
DROP TABLE "ClassBan";

-- DropTable
DROP TABLE "ClassPost";

-- DropTable
DROP TABLE "ClassPostReport";

-- DropEnum
DROP TYPE "NoticeKind";

-- DropEnum
DROP TYPE "TaskKind";

-- DropEnum
DROP TYPE "ClassRole";

-- DropEnum
DROP TYPE "ClassPostKind";

-- 3. Enums without the removed values.
-- AlterEnum
BEGIN;
CREATE TYPE "DataSource_new" AS ENUM ('MANUAL', 'LMS', 'QALAM', 'IMPORT', 'ORBIT');
ALTER TABLE "Course" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "CourseWeightage" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "Assessment" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "Grade" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "Assignment" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "TimetableEntry" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "ClassSession" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "AttendanceRecord" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "CalendarEvent" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "Course" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "CourseWeightage" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "Assessment" ALTER COLUMN "classAverageSrc" TYPE "DataSource_new" USING ("classAverageSrc"::text::"DataSource_new");
ALTER TABLE "Assessment" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "Grade" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "Assignment" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "Submission" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "TimetableEntry" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "ClassSession" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "AttendanceRecord" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "CalendarEvent" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TABLE "ActivityEvent" ALTER COLUMN "source" TYPE "DataSource_new" USING ("source"::text::"DataSource_new");
ALTER TYPE "DataSource" RENAME TO "DataSource_old";
ALTER TYPE "DataSource_new" RENAME TO "DataSource";
DROP TYPE "DataSource_old";
ALTER TABLE "Course" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "CourseWeightage" ALTER COLUMN "source" SET DEFAULT 'QALAM';
ALTER TABLE "Assessment" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "Grade" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "Assignment" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "TimetableEntry" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "ClassSession" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "AttendanceRecord" ALTER COLUMN "source" SET DEFAULT 'MANUAL';
ALTER TABLE "CalendarEvent" ALTER COLUMN "source" SET DEFAULT 'ORBIT';
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "ActivityKind_new" AS ENUM ('NEW_MARK', 'MARK_CHANGED', 'NEW_ASSIGNMENT', 'SUBMISSION_CHANGED', 'GRADE_POSTED', 'CLASS_CHANGED', 'NEW_MATERIAL');
ALTER TABLE "ActivityEvent" ALTER COLUMN "kind" TYPE "ActivityKind_new" USING ("kind"::text::"ActivityKind_new");
ALTER TYPE "ActivityKind" RENAME TO "ActivityKind_old";
ALTER TYPE "ActivityKind_new" RENAME TO "ActivityKind";
DROP TYPE "ActivityKind_old";
COMMIT;
