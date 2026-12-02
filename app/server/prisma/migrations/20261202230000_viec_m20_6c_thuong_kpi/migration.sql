-- Việc M20-6c (docs/53 mục 3.3, 4.6): gợi ý thưởng KPI cá nhân sang lương M19.
-- Thành phần lương cách tính KPI; mục dòng lương ghi bộ KPI đã dùng; bảng trình duyệt bảng thưởng (M14 loại BANG_THUONG_KPI).

-- AlterEnum
ALTER TYPE "PayCalcMethod" ADD VALUE 'KPI';

-- CreateEnum
CREATE TYPE "KpiBonusTableStatus" AS ENUM ('CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'THAY_THE');

-- AlterTable
ALTER TABLE "PayrollLineItem" ADD COLUMN "kpiScorecardId" UUID;

-- CreateIndex
CREATE INDEX "PayrollLineItem_kpiScorecardId_idx" ON "PayrollLineItem"("kpiScorecardId");

-- CreateTable
CREATE TABLE "KpiBonusTable" (
    "id" UUID NOT NULL,
    "content" JSONB NOT NULL,
    "status" "KpiBonusTableStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "returnReason" TEXT,

    CONSTRAINT "KpiBonusTable_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KpiBonusTable_status_idx" ON "KpiBonusTable"("status");
