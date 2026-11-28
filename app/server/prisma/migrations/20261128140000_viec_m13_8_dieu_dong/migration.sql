-- Việc M13-8 (docs/49 mục 3.4, 4.10): điều động máy, tổ đội, công nhân theo khoảng ngày; nơi đang ở tính từ điều động đã xác nhận.

-- CreateEnum
CREATE TYPE "ResourceKind" AS ENUM ('MAY', 'TO_DOI', 'CONG_NHAN');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('KE_HOACH', 'XAC_NHAN', 'DANG_O', 'KET_THUC', 'HUY');

-- CreateTable
CREATE TABLE "ResourceAssignment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "kind" "ResourceKind" NOT NULL,
    "machineId" UUID,
    "crewId" UUID,
    "workerId" UUID,
    "fromDate" DATE NOT NULL,
    "toDate" DATE,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'KE_HOACH',
    "note" TEXT,
    "transportCost" BIGINT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourceAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResourceAssignment_projectId_idx" ON "ResourceAssignment"("projectId");

-- CreateIndex
CREATE INDEX "ResourceAssignment_machineId_idx" ON "ResourceAssignment"("machineId");

-- CreateIndex
CREATE INDEX "ResourceAssignment_crewId_idx" ON "ResourceAssignment"("crewId");

-- CreateIndex
CREATE INDEX "ResourceAssignment_workerId_idx" ON "ResourceAssignment"("workerId");

-- Đúng một đối tượng, khớp loại; đến ngày không trước từ ngày (prisma không diễn tả được, viết tay).
ALTER TABLE "ResourceAssignment" ADD CONSTRAINT "ResourceAssignment_target_check" CHECK (
    ("kind" = 'MAY' AND "machineId" IS NOT NULL AND "crewId" IS NULL AND "workerId" IS NULL)
    OR ("kind" = 'TO_DOI' AND "crewId" IS NOT NULL AND "machineId" IS NULL AND "workerId" IS NULL)
    OR ("kind" = 'CONG_NHAN' AND "workerId" IS NOT NULL AND "machineId" IS NULL AND "crewId" IS NULL)
);
ALTER TABLE "ResourceAssignment" ADD CONSTRAINT "ResourceAssignment_dates_check" CHECK ("toDate" IS NULL OR "toDate" >= "fromDate");
