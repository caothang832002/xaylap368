-- Việc M12-2 (docs/48 mục 3.1, 4.1): lần nhập tệp tiến độ; đánh dấu công việc không còn trong tệp ở lần nhập lại.

-- CreateEnum
CREATE TYPE "ScheduleImportKind" AS ENUM ('MSP_XML', 'EXCEL');

-- AlterTable
ALTER TABLE "ScheduleTask" ADD COLUMN "missingFromFile" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ScheduleImport" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "kind" "ScheduleImportKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "attachmentId" UUID,
    "added" INTEGER NOT NULL,
    "updated" INTEGER NOT NULL,
    "deleted" INTEGER NOT NULL,
    "keptMissing" INTEGER NOT NULL,
    "warnings" JSONB NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScheduleImport_projectId_idx" ON "ScheduleImport"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleImport_scheduleId_createdAt_idx" ON "ScheduleImport"("scheduleId", "createdAt");

-- AddForeignKey
ALTER TABLE "ScheduleImport" ADD CONSTRAINT "ScheduleImport_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
