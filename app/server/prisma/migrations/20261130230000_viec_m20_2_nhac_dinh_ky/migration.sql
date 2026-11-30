-- M20-2 (docs/53 mục 3.1 định kỳ, 4.4): mẫu việc định kỳ và ngày sinh của việc.
-- ReminderNotification.projectId đã tùy chọn từ M16-1b — không đổi cột đó.
-- RecurringTask.projectId tùy chọn, miễn lớp lọc phạm vi (SCOPE_EXEMPT_MODELS). Khóa ngoại vẫn có.

-- CreateEnum
CREATE TYPE "RecurringRule" AS ENUM ('HANG_NGAY_LAM_VIEC', 'HANG_TUAN', 'HANG_THANG', 'HANG_QUY');

-- CreateTable
CREATE TABLE "RecurringTask" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assignerId" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "rule" "RecurringRule" NOT NULL,
    "weekday" INTEGER,
    "monthDay" INTEGER,
    "dueOffsetDays" INTEGER NOT NULL,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringTaskSkip" (
    "id" UUID NOT NULL,
    "recurringTaskId" UUID NOT NULL,
    "occurrenceOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurringTaskSkip_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN "occurrenceOn" DATE;

-- CreateIndex
CREATE INDEX "RecurringTask_assignerId_idx" ON "RecurringTask"("assignerId");

-- CreateIndex
CREATE INDEX "RecurringTask_assigneeId_idx" ON "RecurringTask"("assigneeId");

-- CreateIndex
CREATE INDEX "RecurringTask_enabled_idx" ON "RecurringTask"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringTaskSkip_recurringTaskId_occurrenceOn_key" ON "RecurringTaskSkip"("recurringTaskId", "occurrenceOn");

-- CreateIndex
CREATE INDEX "RecurringTaskSkip_recurringTaskId_idx" ON "RecurringTaskSkip"("recurringTaskId");

-- Cùng mẫu, cùng ngày sinh chỉ một việc. NULL không trùng nhau nên việc giao tay (cả hai cột trống) vẫn thêm được.
CREATE UNIQUE INDEX "WorkTask_recurringTaskId_occurrenceOn_key" ON "WorkTask"("recurringTaskId", "occurrenceOn");

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_assignerId_fkey" FOREIGN KEY ("assignerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTask" ADD CONSTRAINT "RecurringTask_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringTaskSkip" ADD CONSTRAINT "RecurringTaskSkip_recurringTaskId_fkey" FOREIGN KEY ("recurringTaskId") REFERENCES "RecurringTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_recurringTaskId_fkey" FOREIGN KEY ("recurringTaskId") REFERENCES "RecurringTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
