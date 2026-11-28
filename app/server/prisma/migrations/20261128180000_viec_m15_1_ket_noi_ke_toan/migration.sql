-- Việc M15-1 (docs/51 mục M15.3; FIN-01, INT-01): kết nối phần mềm kế toán — bảng ánh xạ, hộp thư đi chứng từ (khóa nghiệp vụ duy nhất).

-- CreateEnum
CREATE TYPE "AccountingMappingKind" AS ENUM ('DOI_TUONG', 'CONG_TRINH', 'KHOAN_MUC', 'VAT_TU', 'KHO', 'LOAI_CHUNG_TU');

-- CreateEnum
CREATE TYPE "AccountingSourceType" AS ENUM ('HOA_DON_RA', 'HOA_DON_VAO', 'THU', 'CHI', 'CHI_NCC', 'NHAP_KHO', 'XUAT_KHO', 'KY_THAU_PHU', 'CHI_PHI_GHI_TAY');

-- CreateEnum
CREATE TYPE "AccountingOutboxStatus" AS ENUM ('CHO_XUAT', 'LOI', 'DA_XUAT', 'DA_HACH_TOAN', 'CAN_HUY', 'DA_HUY');

-- CreateTable
CREATE TABLE "AccountingMapping" (
    "id" UUID NOT NULL,
    "kind" "AccountingMappingKind" NOT NULL,
    "internalId" TEXT NOT NULL,
    "externalCode" TEXT NOT NULL,
    "externalName" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingOutbox" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sourceType" "AccountingSourceType" NOT NULL,
    "sourceId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "businessKey" TEXT NOT NULL,
    "voucherDate" DATE NOT NULL,
    "voucherNo" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "mapped" JSONB NOT NULL,
    "errors" JSONB NOT NULL,
    "status" "AccountingOutboxStatus" NOT NULL,
    "accountingRef" TEXT,
    "exportCount" INTEGER NOT NULL DEFAULT 0,
    "lastExportedAt" TIMESTAMP(3),
    "lastExportedById" UUID,
    "postedAt" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountingMapping_kind_internalId_effectiveFrom_key" ON "AccountingMapping"("kind", "internalId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "AccountingMapping_kind_externalCode_idx" ON "AccountingMapping"("kind", "externalCode");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingOutbox_businessKey_key" ON "AccountingOutbox"("businessKey");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingOutbox_sourceType_sourceId_revision_key" ON "AccountingOutbox"("sourceType", "sourceId", "revision");

-- CreateIndex
CREATE INDEX "AccountingOutbox_status_projectId_idx" ON "AccountingOutbox"("status", "projectId");

-- CreateIndex
CREATE INDEX "AccountingOutbox_projectId_voucherDate_idx" ON "AccountingOutbox"("projectId", "voucherDate");
