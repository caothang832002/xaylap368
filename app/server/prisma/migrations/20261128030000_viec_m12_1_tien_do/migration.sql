-- Việc M12-1 (docs/48 mục 3.1, 4.4): tiến độ thi công — bản tiến độ, công việc dạng cây, dòng khối lượng, lịch sử % tay, phụ thuộc, baseline, ngày nghỉ riêng của dự án.

-- CreateEnum
CREATE TYPE "ScheduleStatus" AS ENUM ('NHAP', 'DANG_DUNG', 'LUU_TRU');

-- CreateEnum
CREATE TYPE "ScheduleTaskKind" AS ENUM ('TOM_TAT', 'CONG_VIEC', 'MOC');

-- CreateEnum
CREATE TYPE "ScheduleProgressMode" AS ENUM ('THEO_KHOI_LUONG', 'NHAP_TAY', 'THEO_VIEC_CON');

-- CreateEnum
CREATE TYPE "ScheduleDependencyKind" AS ENUM ('FS', 'SS', 'FF', 'SF');

-- CreateEnum
CREATE TYPE "ScheduleBaselineStatus" AS ENUM ('NHAP', 'DA_DUYET');

-- CreateTable
CREATE TABLE "Schedule" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID,
    "name" TEXT NOT NULL,
    "status" "ScheduleStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID,
    "activatedById" UUID,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleTask" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "taskKey" UUID NOT NULL,
    "wbsCode" TEXT,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "kind" "ScheduleTaskKind" NOT NULL DEFAULT 'CONG_VIEC',
    "plannedStart" DATE NOT NULL,
    "plannedEnd" DATE NOT NULL,
    "wbsNodeId" UUID,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "externalUid" TEXT,
    "progressMode" "ScheduleProgressMode" NOT NULL,
    "manualPercentBp" INTEGER,
    "manualPercentDate" DATE,
    "actualStart" DATE,
    "actualEnd" DATE,
    "milestoneId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleTaskQuantity" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "boqLineKey" UUID NOT NULL,
    "plannedQuantity" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "ScheduleTaskQuantity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleTaskManualProgress" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "percentBp" INTEGER NOT NULL,
    "recordedDate" DATE NOT NULL,
    "note" TEXT,
    "recordedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleTaskManualProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleDependency" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "predecessorId" UUID NOT NULL,
    "successorId" UUID NOT NULL,
    "kind" "ScheduleDependencyKind" NOT NULL DEFAULT 'FS',
    "lagDays" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ScheduleDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBaseline" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "capturedDate" DATE NOT NULL,
    "capturedById" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "reason" TEXT,
    "basisChangeId" UUID,
    "status" "ScheduleBaselineStatus" NOT NULL DEFAULT 'NHAP',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBaselineTask" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "baselineId" UUID NOT NULL,
    "taskKey" UUID NOT NULL,
    "plannedStart" DATE NOT NULL,
    "plannedEnd" DATE NOT NULL,
    "quantities" JSONB NOT NULL,

    CONSTRAINT "ScheduleBaselineTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleSetting" (
    "projectId" UUID NOT NULL,
    "holidays" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleSetting_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE INDEX "Schedule_projectId_idx" ON "Schedule"("projectId");

-- CreateIndex
CREATE INDEX "Schedule_contractId_idx" ON "Schedule"("contractId");

-- CreateIndex
CREATE INDEX "ScheduleTask_projectId_idx" ON "ScheduleTask"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleTask_scheduleId_parentId_sortOrder_idx" ON "ScheduleTask"("scheduleId", "parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "ScheduleTask_milestoneId_idx" ON "ScheduleTask"("milestoneId");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleTask_scheduleId_taskKey_key" ON "ScheduleTask"("scheduleId", "taskKey");

-- CreateIndex
CREATE INDEX "ScheduleTaskQuantity_projectId_idx" ON "ScheduleTaskQuantity"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleTaskQuantity_boqLineKey_idx" ON "ScheduleTaskQuantity"("boqLineKey");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleTaskQuantity_taskId_boqLineKey_key" ON "ScheduleTaskQuantity"("taskId", "boqLineKey");

-- CreateIndex
CREATE INDEX "ScheduleTaskManualProgress_taskId_createdAt_idx" ON "ScheduleTaskManualProgress"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "ScheduleTaskManualProgress_projectId_idx" ON "ScheduleTaskManualProgress"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleDependency_projectId_idx" ON "ScheduleDependency"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleDependency_scheduleId_idx" ON "ScheduleDependency"("scheduleId");

-- CreateIndex
CREATE INDEX "ScheduleDependency_successorId_idx" ON "ScheduleDependency"("successorId");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleDependency_predecessorId_successorId_key" ON "ScheduleDependency"("predecessorId", "successorId");

-- CreateIndex
CREATE INDEX "ScheduleBaseline_projectId_idx" ON "ScheduleBaseline"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleBaseline_scheduleId_seq_key" ON "ScheduleBaseline"("scheduleId", "seq");

-- CreateIndex
CREATE INDEX "ScheduleBaselineTask_projectId_idx" ON "ScheduleBaselineTask"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleBaselineTask_baselineId_taskKey_key" ON "ScheduleBaselineTask"("baselineId", "taskKey");

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTask" ADD CONSTRAINT "ScheduleTask_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ScheduleTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTaskQuantity" ADD CONSTRAINT "ScheduleTaskQuantity_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleTaskManualProgress" ADD CONSTRAINT "ScheduleTaskManualProgress_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleDependency" ADD CONSTRAINT "ScheduleDependency_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleDependency" ADD CONSTRAINT "ScheduleDependency_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleDependency" ADD CONSTRAINT "ScheduleDependency_successorId_fkey" FOREIGN KEY ("successorId") REFERENCES "ScheduleTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBaseline" ADD CONSTRAINT "ScheduleBaseline_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Schedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBaselineTask" ADD CONSTRAINT "ScheduleBaselineTask_baselineId_fkey" FOREIGN KEY ("baselineId") REFERENCES "ScheduleBaseline"("id") ON DELETE CASCADE ON UPDATE CASCADE;
