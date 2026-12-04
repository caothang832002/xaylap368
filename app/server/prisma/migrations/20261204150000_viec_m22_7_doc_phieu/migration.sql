-- M22-7 (docs/55 mục 3.4, 4.6, 4.7): đọc phiếu giao hàng, phiếu cân, hóa đơn bằng ảnh — lần đọc, dòng trích, bí danh vật tư;
-- cờ bật/tắt chức năng trong sổ đăng ký AI.

ALTER TABLE "AiFunctionRegistration" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TYPE "DocumentExtractionKind" AS ENUM ('PHIEU_GIAO', 'PHIEU_CAN', 'HOA_DON', 'CHUA_RO');

CREATE TYPE "DocumentExtractionStatus" AS ENUM ('DANG_DOC', 'CHO_KIEM', 'DA_TAO_NHAP', 'BO_QUA', 'LOI');

CREATE TYPE "DocumentMatchMethod" AS ENUM ('MA', 'TEN_GAN_DUNG', 'BI_DANH', 'NGUOI_CHON');

CREATE TABLE "DocumentExtraction" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "kind" "DocumentExtractionKind" NOT NULL DEFAULT 'CHUA_RO',
  "status" "DocumentExtractionStatus" NOT NULL DEFAULT 'DANG_DOC',
  "providerCode" TEXT NOT NULL,
  "external" BOOLEAN NOT NULL DEFAULT false,
  "pageCount" INTEGER NOT NULL,
  "rawText" TEXT NOT NULL DEFAULT '',
  "fields" JSONB,
  "warnings" JSONB,
  "blocks" JSONB,
  "supplierId" UUID,
  "purchaseOrderId" UUID,
  "warehouseId" UUID,
  "errorMessage" TEXT,
  "voucherId" UUID,
  "invoiceId" UUID,
  "proposalId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentExtraction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocumentExtractionLine" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "extractionId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "name" TEXT NOT NULL,
  "unit" TEXT,
  "quantity" DECIMAL(20,4),
  "unitPrice" BIGINT,
  "amount" BIGINT,
  "confidence" JSONB NOT NULL,
  "materialId" UUID,
  "matchMethod" "DocumentMatchMethod",
  "purchaseOrderLineId" UUID,
  "conversionFactor" DECIMAL(20,4),
  "receivedQuantity" DECIMAL(20,4),
  CONSTRAINT "DocumentExtractionLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MaterialAlias" (
  "id" UUID NOT NULL,
  "materialId" UUID NOT NULL,
  "alias" TEXT NOT NULL,
  "normalized" TEXT NOT NULL,
  "partnerId" UUID,
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaterialAlias_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DocumentExtraction_projectId_status_createdAt_idx" ON "DocumentExtraction"("projectId", "status", "createdAt");
CREATE INDEX "DocumentExtraction_supplierId_idx" ON "DocumentExtraction"("supplierId");
CREATE INDEX "DocumentExtractionLine_extractionId_idx" ON "DocumentExtractionLine"("extractionId");
CREATE INDEX "MaterialAlias_normalized_idx" ON "MaterialAlias"("normalized");
CREATE INDEX "MaterialAlias_materialId_idx" ON "MaterialAlias"("materialId");

ALTER TABLE "DocumentExtractionLine"
  ADD CONSTRAINT "DocumentExtractionLine_extractionId_fkey"
  FOREIGN KEY ("extractionId") REFERENCES "DocumentExtraction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
