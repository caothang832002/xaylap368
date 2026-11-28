-- Việc M13-2 (docs/49 mục 3.2, 4.1–4.4): thẻ chấm công theo tổ – ngày – ca, dòng công nhân, phân bổ giờ công, khối lượng trong ca.

-- CreateEnum
CREATE TYPE "TimesheetStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI');

-- CreateEnum
CREATE TYPE "AttendanceKind" AS ENUM ('CO_MAT', 'VANG_CO_PHEP', 'VANG_KHONG_PHEP', 'NGHI_OM', 'DIEU_DI');

-- CreateTable
CREATE TABLE "Timesheet" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "shift" "DiaryShift" NOT NULL,
    "crewId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "status" "TimesheetStatus" NOT NULL DEFAULT 'NHAP',
    "syncKey" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "rejectedById" UUID,
    "rejectedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "correctsTimesheetId" UUID,
    "correctionReason" TEXT,
    "supersededAt" TIMESTAMP(3),
    "minutesPerWorkday" INTEGER,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Timesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetWorker" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "timesheetId" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "attendance" "AttendanceKind" NOT NULL,
    "timeIn" TEXT,
    "timeOut" TEXT,
    "regularMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "workdaysRegular" DECIMAL(20,4),
    "workdaysOvertime" DECIMAL(20,4),
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TimesheetWorker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetLaborLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "timesheetId" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "scheduleTaskId" UUID,
    "description" TEXT,
    "regularMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TimesheetLaborLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetQuantity" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "timesheetId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "scheduleTaskId" UUID,
    "description" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TimesheetQuantity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Timesheet_syncKey_key" ON "Timesheet"("syncKey");

-- CreateIndex
CREATE INDEX "Timesheet_projectId_date_idx" ON "Timesheet"("projectId", "date");

-- CreateIndex
CREATE INDEX "Timesheet_crewId_date_idx" ON "Timesheet"("crewId", "date");

-- CreateIndex
CREATE INDEX "Timesheet_date_shift_idx" ON "Timesheet"("date", "shift");

-- CreateIndex
CREATE INDEX "Timesheet_correctsTimesheetId_idx" ON "Timesheet"("correctsTimesheetId");

-- CreateIndex
CREATE UNIQUE INDEX "TimesheetWorker_timesheetId_workerId_key" ON "TimesheetWorker"("timesheetId", "workerId");

-- CreateIndex
CREATE INDEX "TimesheetWorker_workerId_idx" ON "TimesheetWorker"("workerId");

-- CreateIndex
CREATE INDEX "TimesheetLaborLine_timesheetId_idx" ON "TimesheetLaborLine"("timesheetId");

-- CreateIndex
CREATE INDEX "TimesheetLaborLine_boqLineKey_idx" ON "TimesheetLaborLine"("boqLineKey");

-- CreateIndex
CREATE INDEX "TimesheetQuantity_timesheetId_idx" ON "TimesheetQuantity"("timesheetId");

-- AddForeignKey
ALTER TABLE "TimesheetWorker" ADD CONSTRAINT "TimesheetWorker_timesheetId_fkey" FOREIGN KEY ("timesheetId") REFERENCES "Timesheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLaborLine" ADD CONSTRAINT "TimesheetLaborLine_timesheetId_fkey" FOREIGN KEY ("timesheetId") REFERENCES "Timesheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetQuantity" ADD CONSTRAINT "TimesheetQuantity_timesheetId_fkey" FOREIGN KEY ("timesheetId") REFERENCES "Timesheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Giờ không âm.
ALTER TABLE "TimesheetWorker" ADD CONSTRAINT "TimesheetWorker_minutes_check" CHECK ("regularMinutes" >= 0 AND "overtimeMinutes" >= 0);
ALTER TABLE "TimesheetLaborLine" ADD CONSTRAINT "TimesheetLaborLine_minutes_check" CHECK ("regularMinutes" >= 0 AND "overtimeMinutes" >= 0);
