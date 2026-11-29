-- TQ-3 (docs/58 mục D.2): chốt tháng đủ dữ liệu chi phí. Bảng gọn để việc M21-4 bổ sung dòng lãi và người chốt.

-- CreateEnum
CREATE TYPE "ProfitSnapshotStatus" AS ENUM ('DA_CHOT', 'HUY_CHOT');

-- CreateTable
CREATE TABLE "ProfitSnapshot" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "status" "ProfitSnapshotStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfitSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProfitSnapshot_projectId_month_key" ON "ProfitSnapshot"("projectId", "month");

-- CreateIndex
CREATE INDEX "ProfitSnapshot_projectId_status_idx" ON "ProfitSnapshot"("projectId", "status");
