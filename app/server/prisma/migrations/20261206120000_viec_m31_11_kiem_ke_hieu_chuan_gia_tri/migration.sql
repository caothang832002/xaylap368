-- M31-11 (docs/64 mục 3.7, 4.7; kiểm thử số 13, 14): công cụ dụng cụ — kiểm kê, xác nhận biên bản hỏng – mất (tìm thấy, sửa xong, thanh lý),
-- hiệu chuẩn (chỉ thêm), giá trị ghi nhận và phân bổ tham khảo (chỉ ghi nhận, không sinh CostEntry).

ALTER TABLE "ToolType" ADD COLUMN "unitValue" BIGINT;
ALTER TABLE "ToolType" ADD COLUMN "amortizationMonths" INTEGER;
ALTER TABLE "ToolType" ADD CONSTRAINT "ToolType_gia_tri_check"
  CHECK (("unitValue" IS NULL OR "unitValue" >= 0) AND ("amortizationMonths" IS NULL OR "amortizationMonths" > 0));

ALTER TABLE "ToolItem" ADD COLUMN "recordedValue" BIGINT;
ALTER TABLE "ToolItem" ADD CONSTRAINT "ToolItem_gia_tri_check" CHECK ("recordedValue" IS NULL OR "recordedValue" >= 0);

ALTER TABLE "ToolIncidentReport" ADD COLUMN "locationKey" TEXT;
ALTER TABLE "ToolIncidentReport" ADD COLUMN "closedAction" TEXT;
ALTER TABLE "ToolIncidentReport" ADD COLUMN "closedById" UUID;
ALTER TABLE "ToolIncidentReport" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "ToolIncidentReport" ADD COLUMN "cancelReason" TEXT;

CREATE TYPE "ToolStocktakeStatus" AS ENUM ('DANG_DEM', 'CHO_DUYET', 'DA_DUYET', 'HUY');
CREATE TYPE "ToolCalibrationResult" AS ENUM ('DAT', 'KHONG_DAT');

-- CreateTable: ToolStocktake
CREATE TABLE "ToolStocktake" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "scopeKey" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "warehouseId" UUID,
  "locationProjectId" UUID,
  "date" DATE NOT NULL,
  "status" "ToolStocktakeStatus" NOT NULL DEFAULT 'DANG_DEM',
  "counterUserIds" UUID[],
  "submittedById" UUID,
  "submittedAt" TIMESTAMP(3),
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolStocktake_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ToolStocktake_scopeKey_seq_key" ON "ToolStocktake"("scopeKey", "seq");
CREATE INDEX "ToolStocktake_projectId_status_idx" ON "ToolStocktake"("projectId", "status");
CREATE INDEX "ToolStocktake_warehouseId_idx" ON "ToolStocktake"("warehouseId");
-- Phạm vi kiểm kê là đúng một kho hoặc một dự án.
ALTER TABLE "ToolStocktake" ADD CONSTRAINT "ToolStocktake_mot_pham_vi_check"
  CHECK (("warehouseId" IS NULL) <> ("locationProjectId" IS NULL));
ALTER TABLE "ToolStocktake" ADD CONSTRAINT "ToolStocktake_warehouseId_fkey"
  FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable: ToolStocktakeLine
CREATE TABLE "ToolStocktakeLine" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "stocktakeId" UUID NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "toolItemId" UUID,
  "locationKey" TEXT,
  "expectedQuantity" DECIMAL(20,4) NOT NULL DEFAULT 0,
  "expectedCondition" "ToolCondition",
  "isExtra" BOOLEAN NOT NULL DEFAULT false,
  "present" BOOLEAN,
  "actualCondition" "ToolCondition",
  "countedQuantity" DECIMAL(20,4),
  "countedById" UUID,
  "countedAt" TIMESTAMP(3),
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ToolStocktakeLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ToolStocktakeLine_stocktakeId_idx" ON "ToolStocktakeLine"("stocktakeId");
CREATE INDEX "ToolStocktakeLine_toolItemId_idx" ON "ToolStocktakeLine"("toolItemId");
ALTER TABLE "ToolStocktakeLine" ADD CONSTRAINT "ToolStocktakeLine_stocktakeId_fkey"
  FOREIGN KEY ("stocktakeId") REFERENCES "ToolStocktake"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ToolStocktakeLine" ADD CONSTRAINT "ToolStocktakeLine_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolStocktakeLine" ADD CONSTRAINT "ToolStocktakeLine_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolStocktakeLine" ADD CONSTRAINT "ToolStocktakeLine_so_luong_check"
  CHECK ("expectedQuantity" >= 0 AND ("countedQuantity" IS NULL OR "countedQuantity" >= 0));

-- CreateTable: ToolCalibration (chỉ thêm)
CREATE TABLE "ToolCalibration" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "toolItemId" UUID NOT NULL,
  "date" DATE NOT NULL,
  "performerPartnerId" UUID,
  "performerName" TEXT,
  "certificateNumber" TEXT,
  "result" "ToolCalibrationResult" NOT NULL,
  "nextDueDate" DATE NOT NULL,
  "attachmentId" UUID,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolCalibration_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ToolCalibration_toolItemId_date_idx" ON "ToolCalibration"("toolItemId", "date");
CREATE INDEX "ToolCalibration_projectId_idx" ON "ToolCalibration"("projectId");
ALTER TABLE "ToolCalibration" ADD CONSTRAINT "ToolCalibration_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolCalibration" ADD CONSTRAINT "ToolCalibration_han_check" CHECK ("nextDueDate" >= "date");

CREATE OR REPLACE FUNCTION "tool_calibration_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Lần hiệu chuẩn công cụ chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ToolCalibration_chi_them"
  BEFORE UPDATE OR DELETE ON "ToolCalibration"
  FOR EACH ROW EXECUTE FUNCTION "tool_calibration_chi_them"();
