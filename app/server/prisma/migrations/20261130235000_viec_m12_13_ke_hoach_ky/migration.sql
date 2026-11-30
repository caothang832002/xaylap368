-- Việc M12-13 (docs/58 mục A.3, A.4.5): Kế hoạch kỳ (tháng, tuần) theo hợp đồng (nhận thầu và giao thầu),
-- có phiên bản, sinh từ tiến độ bằng hàm chia theo ngày làm việc dùng chung với M21, sinh tuần từ tháng đã giao,
-- giao, so thực hiện (nhật ký đã xác nhận hoặc kỳ thầu phụ đã duyệt), tự đóng sau 7 ngày (chụp số liệu so sánh).

-- CreateEnum
CREATE TYPE "PeriodPlanKind" AS ENUM ('THANG', 'TUAN');

-- CreateEnum
CREATE TYPE "PeriodPlanStatus" AS ENUM ('NHAP', 'DA_GIAO', 'DA_DONG');

-- CreateTable
CREATE TABLE "PeriodPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "kind" "PeriodPlanKind" NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PeriodPlanStatus" NOT NULL DEFAULT 'NHAP',
    "sourceScheduleId" UUID,
    "sourceMonthlyPlanId" UUID,
    "subtractPriorActual" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "issuedById" UUID,
    "issuedAt" TIMESTAMP(3),
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "autoClosed" BOOLEAN NOT NULL DEFAULT false,
    "supersededById" UUID,
    "comparisonSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PeriodPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodPlanLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "taskKey" UUID,
    "boqLineKey" UUID,
    "wbsNodeId" UUID,
    "description" TEXT,
    "unit" TEXT,
    "plannedQuantity" DECIMAL(20,4) NOT NULL,
    "crewId" UUID,
    "subcontractId" UUID,
    "responsibleUserId" UUID,
    "outsideSchedule" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PeriodPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PeriodPlan_contractId_kind_fromDate_toDate_version_key" ON "PeriodPlan"("contractId", "kind", "fromDate", "toDate", "version");

-- CreateIndex: một hợp đồng, một kỳ tối đa một bản DA_GIAO (docs/58 mục A.3).
CREATE UNIQUE INDEX "PeriodPlan_contract_period_issued_key" ON "PeriodPlan"("contractId", "kind", "fromDate", "toDate") WHERE "status" = 'DA_GIAO';

-- CreateIndex
CREATE INDEX "PeriodPlan_projectId_idx" ON "PeriodPlan"("projectId");

-- CreateIndex
CREATE INDEX "PeriodPlan_projectId_kind_status_fromDate_toDate_idx" ON "PeriodPlan"("projectId", "kind", "status", "fromDate", "toDate");

-- CreateIndex
CREATE INDEX "PeriodPlan_contractId_kind_fromDate_toDate_idx" ON "PeriodPlan"("contractId", "kind", "fromDate", "toDate");

-- CreateIndex
CREATE INDEX "PeriodPlanLine_projectId_idx" ON "PeriodPlanLine"("projectId");

-- CreateIndex
CREATE INDEX "PeriodPlanLine_planId_sortOrder_idx" ON "PeriodPlanLine"("planId", "sortOrder");

-- CreateIndex
CREATE INDEX "PeriodPlanLine_boqLineKey_idx" ON "PeriodPlanLine"("boqLineKey");

-- CreateIndex
CREATE INDEX "PeriodPlanLine_crewId_idx" ON "PeriodPlanLine"("crewId");

-- CreateIndex
CREATE INDEX "PeriodPlanLine_subcontractId_idx" ON "PeriodPlanLine"("subcontractId");

-- AddForeignKey
ALTER TABLE "PeriodPlanLine" ADD CONSTRAINT "PeriodPlanLine_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PeriodPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ràng buộc toàn vẹn dữ liệu
ALTER TABLE "PeriodPlan" ADD CONSTRAINT "PeriodPlan_date_range_check" CHECK ("toDate" >= "fromDate");
ALTER TABLE "PeriodPlan" ADD CONSTRAINT "PeriodPlan_version_positive_check" CHECK ("version" >= 1);
ALTER TABLE "PeriodPlanLine" ADD CONSTRAINT "PeriodPlanLine_quantity_nonnegative_check" CHECK ("plannedQuantity" >= 0);
