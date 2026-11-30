-- M19-3 (docs/52 mục 3.3, 4.3; PL-09, PL-43): điều động nhân viên trên bảng điều động của M13, nối nhân sự chủ chốt với hồ sơ,
-- công trình đã làm. Viết tay (máy chạy tự động không chạy được prisma migrate dev), khớp schema.prisma.

-- AlterEnum
ALTER TYPE "ResourceKind" ADD VALUE 'NHAN_VIEN';

-- CreateEnum
CREATE TYPE "EmployeeHistorySource" AS ENUM ('DIEU_DONG', 'NHAP_TAY');

-- AlterTable
ALTER TABLE "ResourceAssignment" ADD COLUMN "employeeId" UUID,
ADD COLUMN "timeShareBp" INTEGER NOT NULL DEFAULT 10000,
ADD COLUMN "keyRole" "KeyRole",
ADD COLUMN "roleText" TEXT,
ADD COLUMN "decisionNo" TEXT;

-- CreateIndex
CREATE INDEX "ResourceAssignment_employeeId_idx" ON "ResourceAssignment"("employeeId");

-- AlterTable
ALTER TABLE "KeyPersonnel" ADD COLUMN "employeeId" UUID;

-- CreateIndex
CREATE INDEX "KeyPersonnel_employeeId_idx" ON "KeyPersonnel"("employeeId");

-- CreateTable
CREATE TABLE "EmployeeProjectHistory" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "projectId" UUID,
    "projectName" TEXT,
    "workTypeCode" TEXT,
    "grade" "WorkGrade",
    "role" TEXT,
    "fromDate" DATE NOT NULL,
    "toDate" DATE,
    "investorName" TEXT,
    "source" "EmployeeHistorySource" NOT NULL,
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeProjectHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeProjectHistory_employeeId_idx" ON "EmployeeProjectHistory"("employeeId");

-- CreateIndex
CREATE INDEX "EmployeeProjectHistory_projectId_idx" ON "EmployeeProjectHistory"("projectId");

-- AddForeignKey
ALTER TABLE "EmployeeProjectHistory" ADD CONSTRAINT "EmployeeProjectHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
