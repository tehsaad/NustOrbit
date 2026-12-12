-- Class hub: class representatives post makeup classes, cancellations, quiz/test dates and notices to their section.
-- CreateEnum
CREATE TYPE "ClassRole" AS ENUM ('OWNER', 'CO_CR', 'MEMBER');

-- CreateEnum
CREATE TYPE "ClassPostKind" AS ENUM ('MAKEUP', 'CANCELLED', 'QUIZ', 'TEST', 'NOTICE');

-- AlterEnum
ALTER TYPE "ActivityKind" ADD VALUE 'CLASS_POST';

-- AlterEnum
ALTER TYPE "DataSource" ADD VALUE 'CLASS_HUB';

-- CreateTable
CREATE TABLE "ClassHub" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "section" TEXT,
    "joinCode" TEXT NOT NULL,
    "joinOpen" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClassHub_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassMember" (
    "id" TEXT NOT NULL,
    "hubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "ClassRole" NOT NULL DEFAULT 'MEMBER',
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassBan" (
    "hubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassBan_pkey" PRIMARY KEY ("hubId","userId")
);

-- CreateTable
CREATE TABLE "ClassPost" (
    "id" TEXT NOT NULL,
    "hubId" TEXT NOT NULL,
    "authorId" TEXT,
    "kind" "ClassPostKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "courseCode" TEXT,
    "courseName" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "room" TEXT,
    "editedAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassPostReport" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassPostReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClassHub_joinCode_key" ON "ClassHub"("joinCode");

-- CreateIndex
CREATE INDEX "ClassMember_userId_idx" ON "ClassMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ClassMember_hubId_userId_key" ON "ClassMember"("hubId", "userId");

-- CreateIndex
CREATE INDEX "ClassBan_userId_idx" ON "ClassBan"("userId");

-- CreateIndex
CREATE INDEX "ClassPost_hubId_createdAt_idx" ON "ClassPost"("hubId", "createdAt");

-- CreateIndex
CREATE INDEX "ClassPost_hubId_startsAt_idx" ON "ClassPost"("hubId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClassPostReport_postId_userId_key" ON "ClassPostReport"("postId", "userId");

-- AddForeignKey
ALTER TABLE "ClassMember" ADD CONSTRAINT "ClassMember_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "ClassHub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassMember" ADD CONSTRAINT "ClassMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassBan" ADD CONSTRAINT "ClassBan_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "ClassHub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassBan" ADD CONSTRAINT "ClassBan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassPost" ADD CONSTRAINT "ClassPost_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "ClassHub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassPost" ADD CONSTRAINT "ClassPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassPostReport" ADD CONSTRAINT "ClassPostReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ClassPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassPostReport" ADD CONSTRAINT "ClassPostReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

