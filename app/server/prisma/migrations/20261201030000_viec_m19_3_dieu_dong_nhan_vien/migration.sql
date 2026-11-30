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

-- Đúng một đối tượng, khớp loại (viết lại ràng buộc của M13-8 để thêm NHAN_VIEN; prisma không diễn tả được, viết tay).
-- So sánh "kind"::text vì giá trị enum vừa thêm chưa dùng được dạng hằng trong cùng giao dịch.
ALTER TABLE "ResourceAssignment" DROP CONSTRAINT "ResourceAssignment_target_check";
ALTER TABLE "ResourceAssignment" ADD CONSTRAINT "ResourceAssignment_target_check" CHECK (
    ("kind"::text = 'MAY' AND "machineId" IS NOT NULL AND "crewId" IS NULL AND "workerId" IS NULL AND "employeeId" IS NULL)
    OR ("kind"::text = 'TO_DOI' AND "crewId" IS NOT NULL AND "machineId" IS NULL AND "workerId" IS NULL AND "employeeId" IS NULL)
    OR ("kind"::text = 'CONG_NHAN' AND "workerId" IS NOT NULL AND "machineId" IS NULL AND "crewId" IS NULL AND "employeeId" IS NULL)
    OR ("kind"::text = 'NHAN_VIEN' AND "employeeId" IS NOT NULL AND "machineId" IS NULL AND "crewId" IS NULL AND "workerId" IS NULL)
);
-- Tỷ lệ thời gian 1..10.000 phần vạn.
ALTER TABLE "ResourceAssignment" ADD CONSTRAINT "ResourceAssignment_time_share_check" CHECK ("timeShareBp" BETWEEN 1 AND 10000);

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
