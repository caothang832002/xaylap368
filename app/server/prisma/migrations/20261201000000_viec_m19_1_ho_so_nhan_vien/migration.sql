-- M19-1 (docs/52 mục 3.1, 4.1, 4.10, 5): hồ sơ nhân viên — chức danh, cột còn lại của Employee, dữ liệu riêng tư tách bảng (PL-17),
-- tệp hồ sơ, vai trò PHONG_NHAN_SU, nối Worker.employeeId (một nhân viên một công nhân).

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'PHONG_NHAN_SU';

-- AlterEnum
ALTER TYPE "Education" ADD VALUE 'PHO_THONG' BEFORE 'TRUNG_CAP';
ALTER TYPE "Education" ADD VALUE 'KHAC' BEFORE 'TRUNG_CAP';

-- CreateEnum
CREATE TYPE "JobTitleGroup" AS ENUM ('QUAN_LY', 'KY_THUAT', 'NGHIEP_VU', 'CONG_NHAN');

-- CreateEnum
CREATE TYPE "EmployeeKind" AS ENUM ('VAN_PHONG', 'GIAN_TIEP_CONG_TRUONG', 'TRUC_TIEP');

-- CreateTable
CREATE TABLE "JobTitle" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" "JobTitleGroup" NOT NULL,
    "trade" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobTitle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobTitle_code_key" ON "JobTitle"("code");

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "gender" TEXT,
ADD COLUMN "birthDate" DATE,
ADD COLUMN "jobTitleId" UUID,
ADD COLUMN "kind" "EmployeeKind" NOT NULL DEFAULT 'VAN_PHONG',
ADD COLUMN "education" "Education",
ADD COLUMN "major" TEXT,
ADD COLUMN "priorExperienceMonths" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "joinDate" DATE,
ADD COLUMN "leaveDate" DATE,
ADD COLUMN "leaveReason" TEXT,
ADD COLUMN "note" TEXT,
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Employee_jobTitleId_idx" ON "Employee"("jobTitleId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "JobTitle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "EmployeePrivate" (
    "employeeId" UUID NOT NULL,
    "idNumber" TEXT,
    "idIssueDate" DATE,
    "idIssuePlace" TEXT,
    "taxCode" TEXT,
    "socialInsuranceNo" TEXT,
    "bankName" TEXT,
    "bankAccountNo" TEXT,
    "phone" TEXT,
    "personalEmail" TEXT,
    "permanentAddress" TEXT,
    "currentAddress" TEXT,
    "emergencyName" TEXT,
    "emergencyRelation" TEXT,
    "emergencyPhone" TEXT,
    "dependentsCount" INTEGER,
    "dependentsFrom" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeePrivate_pkey" PRIMARY KEY ("employeeId")
);

-- AddForeignKey
ALTER TABLE "EmployeePrivate" ADD CONSTRAINT "EmployeePrivate_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "EmployeeFile" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "fileGroup" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeFile_employeeId_idx" ON "EmployeeFile"("employeeId");

-- AddForeignKey
ALTER TABLE "EmployeeFile" ADD CONSTRAINT "EmployeeFile_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE UNIQUE INDEX "Worker_employeeId_key" ON "Worker"("employeeId");

-- AddForeignKey
ALTER TABLE "Worker" ADD CONSTRAINT "Worker_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
