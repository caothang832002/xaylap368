-- M19-7b (docs/52 mục 3.7, 4.9): đào tạo — khóa, năng lực khóa bồi dưỡng, kế hoạch năm, buổi, người học.
-- Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- CreateEnum
CREATE TYPE "TrainingPlanStatus" AS ENUM ('DU_KIEN', 'DA_DUYET', 'HUY');

-- CreateEnum
CREATE TYPE "TrainingResult" AS ENUM ('DAT', 'KHONG_DAT', 'CHUA_CO');

-- CreateTable
CREATE TABLE "TrainingCourse" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "certType" TEXT,
    "certMachineType" TEXT,
    "certValidityMonths" INTEGER,
    "durationHours" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingCourseCompetency" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "competencyId" UUID NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "TrainingCourseCompetency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingPlanLine" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "courseId" UUID NOT NULL,
    "targetJobTitleId" UUID,
    "targetOrgUnitId" UUID,
    "targetEmployeeIds" JSONB NOT NULL DEFAULT '[]',
    "plannedCount" INTEGER NOT NULL,
    "plannedQuarter" INTEGER NOT NULL,
    "plannedBudget" BIGINT NOT NULL DEFAULT 0,
    "status" "TrainingPlanStatus" NOT NULL DEFAULT 'DU_KIEN',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "planLineId" UUID,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "projectId" UUID,
    "instructorEmployeeId" UUID,
    "instructorName" TEXT,
    "partnerId" UUID,
    "actualCost" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingAttendance" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "employeeId" UUID,
    "workerId" UUID,
    "present" BOOLEAN NOT NULL DEFAULT false,
    "result" "TrainingResult" NOT NULL DEFAULT 'CHUA_CO',
    "score" INTEGER,
    "certificateId" UUID,
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingAttendance_pkey" PRIMARY KEY ("id"),
    -- Đúng một trong nhân viên hoặc công nhân (docs/52 mục 3.7).
    CONSTRAINT "TrainingAttendance_person_check" CHECK (("employeeId" IS NULL) <> ("workerId" IS NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX "TrainingCourse_code_key" ON "TrainingCourse"("code");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingCourseCompetency_courseId_competencyId_key" ON "TrainingCourseCompetency"("courseId", "competencyId");

-- CreateIndex
CREATE INDEX "TrainingCourseCompetency_competencyId_idx" ON "TrainingCourseCompetency"("competencyId");

-- CreateIndex
CREATE INDEX "TrainingPlanLine_year_plannedQuarter_idx" ON "TrainingPlanLine"("year", "plannedQuarter");

-- CreateIndex
CREATE INDEX "TrainingPlanLine_courseId_idx" ON "TrainingPlanLine"("courseId");

-- CreateIndex
CREATE INDEX "TrainingSession_courseId_idx" ON "TrainingSession"("courseId");

-- CreateIndex
CREATE INDEX "TrainingSession_planLineId_idx" ON "TrainingSession"("planLineId");

-- CreateIndex
CREATE INDEX "TrainingSession_projectId_idx" ON "TrainingSession"("projectId");

-- CreateIndex
CREATE INDEX "TrainingSession_startAt_idx" ON "TrainingSession"("startAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAttendance_certificateId_key" ON "TrainingAttendance"("certificateId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAttendance_sessionId_employeeId_key" ON "TrainingAttendance"("sessionId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TrainingAttendance_sessionId_workerId_key" ON "TrainingAttendance"("sessionId", "workerId");

-- CreateIndex
CREATE INDEX "TrainingAttendance_employeeId_idx" ON "TrainingAttendance"("employeeId");

-- CreateIndex
CREATE INDEX "TrainingAttendance_workerId_idx" ON "TrainingAttendance"("workerId");

-- AddForeignKey
ALTER TABLE "TrainingCourseCompetency" ADD CONSTRAINT "TrainingCourseCompetency_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingCourseCompetency" ADD CONSTRAINT "TrainingCourseCompetency_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "Competency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingPlanLine" ADD CONSTRAINT "TrainingPlanLine_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingSession" ADD CONSTRAINT "TrainingSession_planLineId_fkey" FOREIGN KEY ("planLineId") REFERENCES "TrainingPlanLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrainingAttendance" ADD CONSTRAINT "TrainingAttendance_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
