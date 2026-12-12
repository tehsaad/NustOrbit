-- More Qalam data: official weightages, notices, invoices, make-up/cancelled classes, attendance fines.
-- CreateEnum
CREATE TYPE "NoticeKind" AS ENUM ('NOTIFICATION', 'COURSE_ANNOUNCEMENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityKind" ADD VALUE 'NEW_NOTICE';
ALTER TYPE "ActivityKind" ADD VALUE 'CLASS_CHANGED';
ALTER TYPE "ActivityKind" ADD VALUE 'INVOICE_POSTED';

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "outline" JSONB;

-- AlterTable
ALTER TABLE "ClassSession" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "room" TEXT,
ADD COLUMN     "syncedAt" TIMESTAMP(3),
ADD COLUMN     "title" TEXT;

-- AlterTable
ALTER TABLE "AttendanceRecord" ADD COLUMN     "fine" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "CourseWeightage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "weightPct" DOUBLE PRECISION,
    "rangeMinPct" DOUBLE PRECISION,
    "rangeMaxPct" DOUBLE PRECISION,
    "consideration" TEXT,
    "considerTop" INTEGER,
    "source" "DataSource" NOT NULL DEFAULT 'QALAM',
    "externalId" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3),

    CONSTRAINT "CourseWeightage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT,
    "kind" "NoticeKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "postedAt" TIMESTAMP(3),
    "attachmentUrl" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'QALAM',
    "externalId" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challanId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'FEE',
    "type" TEXT,
    "term" TEXT,
    "semester" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "paidDate" TIMESTAMP(3),
    "amount" DOUBLE PRECISION,
    "scholarshipPct" DOUBLE PRECISION,
    "statusText" TEXT,
    "state" TEXT NOT NULL,
    "source" "DataSource" NOT NULL DEFAULT 'QALAM',
    "externalId" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourseWeightage_userId_courseId_idx" ON "CourseWeightage"("userId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseWeightage_userId_source_externalId_key" ON "CourseWeightage"("userId", "source", "externalId");

-- CreateIndex
CREATE INDEX "Notice_userId_postedAt_idx" ON "Notice"("userId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notice_userId_source_externalId_key" ON "Notice"("userId", "source", "externalId");

-- CreateIndex
CREATE INDEX "Invoice_userId_dueDate_idx" ON "Invoice"("userId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_userId_source_externalId_key" ON "Invoice"("userId", "source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "ClassSession_userId_source_externalId_key" ON "ClassSession"("userId", "source", "externalId");

-- AddForeignKey
ALTER TABLE "CourseWeightage" ADD CONSTRAINT "CourseWeightage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseWeightage" ADD CONSTRAINT "CourseWeightage_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

