-- Việc M13-4 (docs/49 mục 3.3, 4.2, 10): máy thi công toàn công ty, đơn giá giờ máy có hiệu lực, đồng hồ giờ máy, kiểm định gắn máy
-- (bảng kiểm định của M7 thêm machineId, equipmentId thành tùy chọn — đúng một trong hai), giờ máy trên thẻ chấm công.

-- CreateEnum
CREATE TYPE "MachineOwnership" AS ENUM ('CUA_368', 'THUE');

-- CreateEnum
CREATE TYPE "MachineMeasure" AS ENUM ('GIO_MAY', 'CA', 'KM');

-- CreateEnum
CREATE TYPE "MachineStatus" AS ENUM ('SAN_SANG', 'DANG_LAM', 'HONG', 'DANG_SUA', 'NGUNG_DUNG', 'DA_TRA');

-- CreateEnum
CREATE TYPE "MachineRateUnit" AS ENUM ('GIO', 'CA');

-- CreateEnum
CREATE TYPE "MachineMeterSource" AS ENUM ('THE_CHAM_CONG', 'NHIEN_LIEU', 'SUA_CHUA', 'NHAP_TAY', 'THIET_BI');

-- AlterTable
ALTER TABLE "EquipmentInspection" ALTER COLUMN "equipmentId" DROP NOT NULL,
ADD COLUMN     "machineId" UUID;

-- CreateTable
CREATE TABLE "Machine" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "machineType" TEXT NOT NULL,
    "brand" TEXT,
    "modelYear" INTEGER,
    "plateNumber" TEXT,
    "serialNumber" TEXT,
    "ownership" "MachineOwnership" NOT NULL,
    "measure" "MachineMeasure" NOT NULL DEFAULT 'GIO_MAY',
    "fuelNorm" DECIMAL(20,4),
    "fuelMaterialId" UUID,
    "requiresInspection" BOOLEAN NOT NULL DEFAULT false,
    "status" "MachineStatus" NOT NULL DEFAULT 'SAN_SANG',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MachineRate" (
    "id" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "unit" "MachineRateUnit" NOT NULL,
    "includesFuel" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MachineRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MachineMeterReading" (
    "id" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "source" "MachineMeterSource" NOT NULL,
    "sourceId" UUID,
    "isReset" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "warning" TEXT,
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MachineMeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetMachineLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "timesheetId" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "operatorWorkerId" UUID,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "scheduleTaskId" UUID,
    "description" TEXT,
    "meterStart" DECIMAL(20,4),
    "meterEnd" DECIMAL(20,4),
    "runMinutes" INTEGER NOT NULL DEFAULT 0,
    "idleMinutes" INTEGER NOT NULL DEFAULT 0,
    "idleReason" TEXT,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TimesheetMachineLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EquipmentInspection_machineId_idx" ON "EquipmentInspection"("machineId");

-- CreateIndex
CREATE UNIQUE INDEX "Machine_code_key" ON "Machine"("code");

-- CreateIndex
CREATE INDEX "Machine_machineType_idx" ON "Machine"("machineType");

-- CreateIndex
CREATE INDEX "MachineRate_machineId_effectiveFrom_idx" ON "MachineRate"("machineId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "MachineMeterReading_machineId_readAt_idx" ON "MachineMeterReading"("machineId", "readAt");

-- CreateIndex
CREATE INDEX "TimesheetMachineLine_timesheetId_idx" ON "TimesheetMachineLine"("timesheetId");

-- CreateIndex
CREATE INDEX "TimesheetMachineLine_machineId_idx" ON "TimesheetMachineLine"("machineId");

-- AddForeignKey
ALTER TABLE "EquipmentInspection" ADD CONSTRAINT "EquipmentInspection_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MachineRate" ADD CONSTRAINT "MachineRate_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MachineMeterReading" ADD CONSTRAINT "MachineMeterReading_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetMachineLine" ADD CONSTRAINT "TimesheetMachineLine_timesheetId_fkey" FOREIGN KEY ("timesheetId") REFERENCES "Timesheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetMachineLine" ADD CONSTRAINT "TimesheetMachineLine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Kiểm định: đúng một trong hai (thiết bị công trường hoặc máy thi công).
ALTER TABLE "EquipmentInspection" ADD CONSTRAINT "EquipmentInspection_target_check" CHECK (("equipmentId" IS NULL) <> ("machineId" IS NULL));

-- Giờ không âm; đơn giá không âm.
ALTER TABLE "TimesheetMachineLine" ADD CONSTRAINT "TimesheetMachineLine_minutes_check" CHECK ("runMinutes" >= 0 AND "idleMinutes" >= 0);
ALTER TABLE "MachineRate" ADD CONSTRAINT "MachineRate_amount_check" CHECK ("amount" >= 0);
