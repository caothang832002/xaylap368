-- M19-4 (docs/52 mục 3.4, 4.4): chấm công văn phòng, ngày lễ, đơn nghỉ, phép năm, bảng công tháng hợp nhất.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('NHAP_TAY', 'DON_NGHI', 'NHAP_TEP');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'HUY');

-- CreateEnum
CREATE TYPE "AttendancePeriodStatus" AS ENUM ('MO', 'CHO_DUYET', 'DA_CHOT');

-- CreateTable
CREATE TABLE "Holiday" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceEntry" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "symbol" TEXT NOT NULL,
    "unitsBp" INTEGER NOT NULL,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "projectId" UUID,
    "source" "AttendanceSource" NOT NULL DEFAULT 'NHAP_TAY',
    "leaveRequestId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "symbol" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "halfStart" BOOLEAN NOT NULL DEFAULT false,
    "halfEnd" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "employeeFileId" UUID,
    "status" "LeaveStatus" NOT NULL DEFAULT 'NHAP',
    "daysBp" INTEGER NOT NULL DEFAULT 0,
    "overBalance" BOOLEAN NOT NULL DEFAULT false,
    "approverId" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveBalance" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "entitledBp" INTEGER NOT NULL,
    "carriedBp" INTEGER NOT NULL DEFAULT 0,
    "basis" TEXT NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendancePeriod" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "orgUnitId" UUID,
    "projectId" UUID,
    "status" "AttendancePeriodStatus" NOT NULL DEFAULT 'MO',
    "round" INTEGER NOT NULL DEFAULT 0,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "reopenedById" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendancePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceSummary" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "employeeId" UUID NOT NULL,
    "actualBp" INTEGER NOT NULL,
    "paidLeave" JSONB NOT NULL,
    "unpaidBp" INTEGER NOT NULL,
    "overtimeRegularMin" INTEGER NOT NULL,
    "overtimeRestDayMin" INTEGER NOT NULL,
    "overtimeHolidayMin" INTEGER NOT NULL,
    "standardBp" INTEGER NOT NULL,
    "days" JSONB NOT NULL,

    CONSTRAINT "AttendanceSummary_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_date_key" ON "Holiday"("date");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceEntry_employeeId_date_key" ON "AttendanceEntry"("employeeId", "date");

-- CreateIndex
CREATE INDEX "AttendanceEntry_date_idx" ON "AttendanceEntry"("date");

-- CreateIndex
CREATE INDEX "AttendanceEntry_projectId_date_idx" ON "AttendanceEntry"("projectId", "date");

-- CreateIndex
CREATE INDEX "AttendanceEntry_leaveRequestId_idx" ON "AttendanceEntry"("leaveRequestId");

-- CreateIndex
CREATE INDEX "LeaveRequest_employeeId_fromDate_idx" ON "LeaveRequest"("employeeId", "fromDate");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveBalance_employeeId_year_key" ON "LeaveBalance"("employeeId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePeriod_month_scopeKey_key" ON "AttendancePeriod"("month", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSummary_periodId_round_employeeId_key" ON "AttendanceSummary"("periodId", "round", "employeeId");

-- CreateIndex
CREATE INDEX "AttendanceSummary_employeeId_idx" ON "AttendanceSummary"("employeeId");

-- AddForeignKey
ALTER TABLE "AttendanceSummary" ADD CONSTRAINT "AttendanceSummary_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "AttendancePeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Giờ làm thêm, công không âm (ràng buộc dữ liệu, viết tay).
ALTER TABLE "AttendanceEntry" ADD CONSTRAINT "AttendanceEntry_nonnegative_check" CHECK ("overtimeMinutes" >= 0 AND "unitsBp" >= 0);
