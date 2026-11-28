-- Việc M13-5 (docs/49 mục 3.3, 4.5, 4.6): nhiên liệu (đối tượng xuất kho MAY_THI_CONG, lần đổ), kế hoạch bảo dưỡng, lệnh sửa chữa
-- và bảo dưỡng, phụ tùng gắn lệnh (dòng phiếu xuất có workOrderId).

-- AlterEnum
ALTER TYPE "StockIssueTarget" ADD VALUE 'MAY_THI_CONG';

-- CreateEnum
CREATE TYPE "FuelSource" AS ENUM ('KHO', 'NGOAI');

-- CreateEnum
CREATE TYPE "WorkOrderKind" AS ENUM ('SUA_CHUA', 'BAO_DUONG');

-- CreateEnum
CREATE TYPE "WorkOrderSeverity" AS ENUM ('DUNG_MAY', 'VAN_CHAY');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('MOI', 'DA_DUYET', 'DANG_SUA', 'CHO_PHU_TUNG', 'XONG', 'DONG', 'HUY');

-- AlterTable
ALTER TABLE "StockVoucher" ADD COLUMN     "machineId" UUID;

-- AlterTable
ALTER TABLE "StockVoucherLine" ADD COLUMN     "workOrderId" UUID;

-- CreateTable
CREATE TABLE "FuelLog" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "source" "FuelSource" NOT NULL,
    "stockVoucherId" UUID,
    "stockVoucherLineId" UUID,
    "documentRef" TEXT,
    "amount" BIGINT,
    "meterValue" DECIMAL(20,4),
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FuelLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenancePlan" (
    "id" UUID NOT NULL,
    "machineId" UUID,
    "machineType" TEXT,
    "name" TEXT NOT NULL,
    "intervalHours" DECIMAL(20,4),
    "intervalDays" INTEGER,
    "warnHours" DECIMAL(20,4),
    "warnDays" INTEGER,
    "lastDoneMeter" DECIMAL(20,4),
    "lastDoneDate" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenancePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "machineId" UUID NOT NULL,
    "kind" "WorkOrderKind" NOT NULL,
    "planId" UUID,
    "description" TEXT NOT NULL,
    "severity" "WorkOrderSeverity" NOT NULL,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'MOI',
    "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reportedById" UUID,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigneeUserId" UUID,
    "assigneePartnerId" UUID,
    "assigneeName" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "finishMeter" DECIMAL(20,4),
    "result" TEXT,
    "externalCost" BIGINT,
    "externalDocRef" TEXT,
    "downtimeFrom" TIMESTAMP(3),
    "machineStatusBefore" "MachineStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrderEvent" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "workOrderId" UUID NOT NULL,
    "fromStatus" "WorkOrderStatus",
    "toStatus" "WorkOrderStatus" NOT NULL,
    "userId" UUID,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "WorkOrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FuelLog_stockVoucherLineId_key" ON "FuelLog"("stockVoucherLineId");

-- CreateIndex
CREATE INDEX "FuelLog_machineId_date_idx" ON "FuelLog"("machineId", "date");

-- CreateIndex
CREATE INDEX "FuelLog_projectId_idx" ON "FuelLog"("projectId");

-- CreateIndex
CREATE INDEX "MaintenancePlan_machineId_idx" ON "MaintenancePlan"("machineId");

-- CreateIndex
CREATE INDEX "MaintenancePlan_machineType_idx" ON "MaintenancePlan"("machineType");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_number_key" ON "WorkOrder"("number");

-- CreateIndex
CREATE INDEX "WorkOrder_machineId_status_idx" ON "WorkOrder"("machineId", "status");

-- CreateIndex
CREATE INDEX "WorkOrder_projectId_idx" ON "WorkOrder"("projectId");

-- CreateIndex
CREATE INDEX "WorkOrder_planId_idx" ON "WorkOrder"("planId");

-- CreateIndex
CREATE INDEX "WorkOrderEvent_workOrderId_idx" ON "WorkOrderEvent"("workOrderId");

-- AddForeignKey
ALTER TABLE "FuelLog" ADD CONSTRAINT "FuelLog_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenancePlan" ADD CONSTRAINT "MaintenancePlan_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrderEvent" ADD CONSTRAINT "WorkOrderEvent_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kế hoạch: gắn đúng một trong hai (máy hoặc loại máy); phải có ít nhất một chu kỳ dương.
ALTER TABLE "MaintenancePlan" ADD CONSTRAINT "MaintenancePlan_target_check" CHECK (("machineId" IS NULL) <> ("machineType" IS NULL));
ALTER TABLE "MaintenancePlan" ADD CONSTRAINT "MaintenancePlan_interval_check" CHECK (("intervalHours" IS NOT NULL AND "intervalHours" > 0) OR ("intervalDays" IS NOT NULL AND "intervalDays" > 0));

-- Một kế hoạch chỉ một lệnh bảo dưỡng mở cho mỗi máy (docs/49 mục 4.6).
CREATE UNIQUE INDEX "WorkOrder_open_plan_machine_key" ON "WorkOrder"("planId", "machineId") WHERE "planId" IS NOT NULL AND "status" NOT IN ('XONG', 'DONG', 'HUY');
