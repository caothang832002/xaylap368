-- M19-6 (docs/52 mục 3.5, 4.6, 4.8): bảng lương — nối sổ chi phí M12 (nguồn BANG_LUONG), phân bổ chi phí theo điều động, ghi nhận đã chi.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- AlterEnum
ALTER TYPE "CostEntrySource" ADD VALUE 'BANG_LUONG';

-- AlterTable
ALTER TABLE "PayrollPeriod" ADD COLUMN "paidDate" DATE,
ADD COLUMN "paidRef" TEXT,
ADD COLUMN "paidById" UUID,
ADD COLUMN "paidRecordedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PayrollCostSplit" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "shareBp" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,
    "timesheetWork" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollCostSplit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollCostSplit_periodId_projectId_idx" ON "PayrollCostSplit"("periodId", "projectId");

-- CreateIndex
CREATE INDEX "PayrollCostSplit_lineId_idx" ON "PayrollCostSplit"("lineId");

-- CreateIndex
CREATE INDEX "PayrollCostSplit_projectId_idx" ON "PayrollCostSplit"("projectId");

-- AddForeignKey
ALTER TABLE "PayrollCostSplit" ADD CONSTRAINT "PayrollCostSplit_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollCostSplit" ADD CONSTRAINT "PayrollCostSplit_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "PayrollLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

