-- Việc M21-1 (docs/54 mục 3.1, 3.8, 4.5, 5): danh mục loại công việc (cây toàn công ty), gắn dòng BOQ với loại công việc
-- có hệ số quy đổi đơn vị, định mức hao phí nội bộ (giờ công, giờ máy theo loại máy trên một đơn vị) có hiệu lực, phiên bản và duyệt.
-- Ghi chú: định mức quản trị nội bộ của 368, không phải định mức dự toán của nhà nước (đề xuất PL-51, CHUA-DOI-CHIEU).

-- CreateEnum
CREATE TYPE "WorkTypeStatus" AS ENUM ('DANG_DUNG', 'NGUNG_DUNG');

-- CreateEnum
CREATE TYPE "ProductivityNormScope" AS ENUM ('LOAI_CONG_VIEC', 'DONG_BOQ');

-- CreateEnum
CREATE TYPE "ProductivityNormStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'HUY');

-- CreateEnum
CREATE TYPE "ProductivityNormSource" AS ENUM ('NHAP_TAY', 'BO_THAM_KHAO');

-- CreateEnum
CREATE TYPE "ProductivityMachineUnit" AS ENUM ('GIO_MAY', 'CA');

-- CreateTable
CREATE TABLE "WorkType" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "standardUnit" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "status" "WorkTypeStatus" NOT NULL DEFAULT 'DANG_DUNG',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoqLineWorkType" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "boqLineKey" UUID NOT NULL,
    "workTypeId" UUID NOT NULL,
    "conversionFactor" DECIMAL(20,6) NOT NULL DEFAULT 1,
    "note" TEXT,
    "assignedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoqLineWorkType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductivityNorm" (
    "id" UUID NOT NULL,
    "scope" "ProductivityNormScope" NOT NULL,
    "projectId" UUID,
    "contractId" UUID,
    "boqLineKey" UUID,
    "workTypeId" UUID,
    "version" INTEGER NOT NULL,
    "status" "ProductivityNormStatus" NOT NULL DEFAULT 'NHAP',
    "effectiveFrom" DATE NOT NULL,
    "laborHoursPerUnit" DECIMAL(20,6) NOT NULL,
    "source" "ProductivityNormSource" NOT NULL DEFAULT 'NHAP_TAY',
    "referenceSetCode" TEXT,
    "sourceNote" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductivityNorm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductivityNormMachine" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "normId" UUID NOT NULL,
    "machineType" TEXT NOT NULL,
    "unit" "ProductivityMachineUnit" NOT NULL DEFAULT 'GIO_MAY',
    "ratePerUnit" DECIMAL(20,6) NOT NULL,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductivityNormMachine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkType_code_key" ON "WorkType"("code");

-- CreateIndex
CREATE INDEX "WorkType_parentId_sortOrder_idx" ON "WorkType"("parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "WorkType_status_idx" ON "WorkType"("status");

-- CreateIndex
CREATE UNIQUE INDEX "BoqLineWorkType_contractId_boqLineKey_key" ON "BoqLineWorkType"("contractId", "boqLineKey");

-- CreateIndex
CREATE INDEX "BoqLineWorkType_projectId_idx" ON "BoqLineWorkType"("projectId");

-- CreateIndex
CREATE INDEX "BoqLineWorkType_workTypeId_idx" ON "BoqLineWorkType"("workTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductivityNorm_workType_version_key" ON "ProductivityNorm"("workTypeId", "version") WHERE "scope" = 'LOAI_CONG_VIEC';

-- CreateIndex
CREATE UNIQUE INDEX "ProductivityNorm_boqLine_version_key" ON "ProductivityNorm"("contractId", "boqLineKey", "version") WHERE "scope" = 'DONG_BOQ';

-- CreateIndex
CREATE INDEX "ProductivityNorm_scope_workTypeId_status_effectiveFrom_idx" ON "ProductivityNorm"("scope", "workTypeId", "status", "effectiveFrom");

-- CreateIndex
CREATE INDEX "ProductivityNorm_projectId_contractId_boqLineKey_status_effectiveFrom_idx" ON "ProductivityNorm"("projectId", "contractId", "boqLineKey", "status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "ProductivityNormMachine_normId_machineType_key" ON "ProductivityNormMachine"("normId", "machineType");

-- CreateIndex
CREATE INDEX "ProductivityNormMachine_projectId_idx" ON "ProductivityNormMachine"("projectId");

-- AddForeignKey
ALTER TABLE "WorkType" ADD CONSTRAINT "WorkType_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "WorkType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLineWorkType" ADD CONSTRAINT "BoqLineWorkType_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLineWorkType" ADD CONSTRAINT "BoqLineWorkType_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLineWorkType" ADD CONSTRAINT "BoqLineWorkType_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "WorkType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "WorkType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductivityNormMachine" ADD CONSTRAINT "ProductivityNormMachine_normId_fkey" FOREIGN KEY ("normId") REFERENCES "ProductivityNorm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ràng buộc toàn vẹn dữ liệu
ALTER TABLE "BoqLineWorkType" ADD CONSTRAINT "BoqLineWorkType_conversion_positive_check" CHECK ("conversionFactor" > 0);
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_scope_target_check" CHECK (
    ("scope" = 'LOAI_CONG_VIEC' AND "workTypeId" IS NOT NULL AND "projectId" IS NULL AND "contractId" IS NULL AND "boqLineKey" IS NULL)
    OR
    ("scope" = 'DONG_BOQ' AND "projectId" IS NOT NULL AND "contractId" IS NOT NULL AND "boqLineKey" IS NOT NULL)
);
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_labor_nonnegative_check" CHECK ("laborHoursPerUnit" >= 0);
ALTER TABLE "ProductivityNorm" ADD CONSTRAINT "ProductivityNorm_source_ref_check" CHECK ("source" <> 'BO_THAM_KHAO' OR ("referenceSetCode" IS NOT NULL AND length(trim("referenceSetCode")) > 0));
ALTER TABLE "ProductivityNormMachine" ADD CONSTRAINT "ProductivityNormMachine_rate_nonnegative_check" CHECK ("ratePerUnit" >= 0);

-- Bộ khung rỗng chỉ có các nhóm loại công việc làm ví dụ (docs/54 mục 3.1).
-- Danh sách loại công việc cụ thể do phòng kỹ thuật, phòng kế hoạch 368 nhập; không tự đặt danh mục định mức nhà nước.
INSERT INTO "WorkType" ("id", "code", "name", "isGroup", "sortOrder", "status", "updatedAt") VALUES
  (gen_random_uuid(), 'NEN_DUONG', 'Nền đường', true, 1, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MAT_DUONG', 'Mặt đường', true, 2, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CAU_MO_TRU', 'Cầu — mố trụ', true, 3, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CAU_NHIP', 'Cầu — kết cấu nhịp', true, 4, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CONG', 'Cống', true, 5, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ATGT', 'An toàn giao thông', true, 6, 'DANG_DUNG', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'KHAC', 'Khác', true, 7, 'DANG_DUNG', CURRENT_TIMESTAMP);
