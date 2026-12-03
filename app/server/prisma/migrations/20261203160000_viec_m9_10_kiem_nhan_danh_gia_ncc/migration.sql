-- M9-10 (docs/58 mục E.2, E.3): biên bản kiểm nhận trên phiếu nhập nháp, chứng từ trả lại nhà cung cấp (TRA_NCC), đánh giá nhà cung cấp.

-- AlterEnum
ALTER TYPE "StockVoucherKind" ADD VALUE 'TRA_NCC';

-- CreateEnum
CREATE TYPE "InspectionOverallResult" AS ENUM ('DAT', 'DAT_MOT_PHAN', 'KHONG_DAT');

-- CreateEnum
CREATE TYPE "InspectionRejectReason" AS ENUM ('SAI_QUY_CACH', 'HU_HONG', 'THIEU_CHUNG_TU', 'KHAC');

-- CreateEnum
CREATE TYPE "InspectionQualityStatus" AS ENUM ('DAT', 'KHONG_DAT', 'CHUA_KIEM');

-- CreateEnum
CREATE TYPE "SupplierEvaluationScope" AS ENUM ('THEO_KY', 'THEO_DON_MUA');

-- AlterTable
ALTER TABLE "StockVoucher"
    ADD COLUMN "inspectionId" UUID;

-- CreateTable
CREATE TABLE "ReceiptInspection" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "warehouseId" UUID NOT NULL,
    "voucherId" UUID NOT NULL,
    "purchaseOrderId" UUID,
    "supplierId" UUID,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "inspectedAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "internalMemberIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "supplierRepName" TEXT,
    "supervisorName" TEXT,
    "overallResult" "InspectionOverallResult" NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiptInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptInspectionLine" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "inspectionId" UUID NOT NULL,
    "voucherLineId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "deliveredQuantity" DECIMAL(20,4) NOT NULL,
    "acceptedQuantity" DECIMAL(20,4) NOT NULL,
    "rejectedQuantity" DECIMAL(20,4) NOT NULL,
    "rejectReason" "InspectionRejectReason",
    "rejectNote" TEXT,
    "packagingCondition" TEXT,
    "qualityStatus" "InspectionQualityStatus" NOT NULL DEFAULT 'DAT',
    "materialDossierId" UUID,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReceiptInspectionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierEvaluation" (
    "id" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "projectId" UUID,
    "scope" "SupplierEvaluationScope" NOT NULL,
    "periodLabel" TEXT,
    "purchaseOrderId" UUID,
    "scores" JSONB NOT NULL,
    "averageScoreThousandths" INTEGER NOT NULL,
    "comment" TEXT,
    "evaluatedById" UUID NOT NULL,
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockVoucher_inspectionId_idx" ON "StockVoucher"("inspectionId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptInspection_voucherId_key" ON "ReceiptInspection"("voucherId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptInspection_warehouseId_seq_key" ON "ReceiptInspection"("warehouseId", "seq");

-- CreateIndex
CREATE INDEX "ReceiptInspection_projectId_idx" ON "ReceiptInspection"("projectId");

-- CreateIndex
CREATE INDEX "ReceiptInspection_purchaseOrderId_idx" ON "ReceiptInspection"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "ReceiptInspection_supplierId_idx" ON "ReceiptInspection"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptInspectionLine_voucherLineId_key" ON "ReceiptInspectionLine"("voucherLineId");

-- CreateIndex
CREATE INDEX "ReceiptInspectionLine_inspectionId_idx" ON "ReceiptInspectionLine"("inspectionId");

-- CreateIndex
CREATE INDEX "ReceiptInspectionLine_projectId_materialId_idx" ON "ReceiptInspectionLine"("projectId", "materialId");

-- CreateIndex
CREATE INDEX "ReceiptInspectionLine_materialDossierId_idx" ON "ReceiptInspectionLine"("materialDossierId");

-- CreateIndex
CREATE INDEX "SupplierEvaluation_supplierId_evaluatedAt_idx" ON "SupplierEvaluation"("supplierId", "evaluatedAt");

-- CreateIndex
CREATE INDEX "SupplierEvaluation_purchaseOrderId_idx" ON "SupplierEvaluation"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "SupplierEvaluation_projectId_idx" ON "SupplierEvaluation"("projectId");

-- AddForeignKey
ALTER TABLE "ReceiptInspectionLine" ADD CONSTRAINT "ReceiptInspectionLine_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "ReceiptInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
