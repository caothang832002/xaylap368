-- M21-5 (docs/54 mục 3.4, 4.4, 10): giá thành theo ngày.

-- Sổ chi phí M12: thêm dòng BOQ của dòng chứng từ nguồn.
ALTER TABLE "CostEntry" ADD COLUMN "boqLineKey" UUID;
CREATE INDEX "CostEntry_projectId_boqLineKey_entryDate_idx" ON "CostEntry"("projectId", "boqLineKey", "entryDate");

-- Điền dòng BOQ cho bút toán tự gom đã có (KHO_XUAT, CHAM_CONG, CA_MAY) từ dòng chứng từ gốc: mã nguồn dạng `<chứng từ>/<dòng>`.
-- Chỉ điền cột thuộc tính mới, không đổi số tiền; sổ chỉ thêm nên tạm tắt trigger chặn sửa trong lúc điền rồi bật lại ngay.
ALTER TABLE "CostEntry" DISABLE TRIGGER "CostEntry_chi_them";
UPDATE "CostEntry" ce SET "boqLineKey" = COALESCE(l."boqLineKey", src."boqLineKey")
  FROM "StockVoucherLine" l LEFT JOIN "StockVoucherLine" src ON src."id" = l."sourceLineId"
  WHERE ce."source" = 'KHO_XUAT' AND l."id"::text = split_part(ce."sourceId", '/', 2) AND COALESCE(l."boqLineKey", src."boqLineKey") IS NOT NULL;
UPDATE "CostEntry" ce SET "boqLineKey" = l."boqLineKey"
  FROM "TimesheetLaborLine" l
  WHERE ce."source" = 'CHAM_CONG' AND l."id"::text = split_part(ce."sourceId", '/', 2) AND l."boqLineKey" IS NOT NULL;
UPDATE "CostEntry" ce SET "boqLineKey" = l."boqLineKey"
  FROM "TimesheetMachineLine" l
  WHERE ce."source" = 'CA_MAY' AND l."id"::text = split_part(ce."sourceId", '/', 2) AND l."boqLineKey" IS NOT NULL;
ALTER TABLE "CostEntry" ENABLE TRIGGER "CostEntry_chi_them";

-- CreateTable
CREATE TABLE "DailyUnitCost" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "boqLineKey" UUID NOT NULL,
    "contractId" UUID,
    "wbsNodeId" UUID,
    "workTypeId" UUID,
    "quantity" DECIMAL(20,4) NOT NULL,
    "standardQuantity" DECIMAL(20,4) NOT NULL,
    "laborMinutes" INTEGER NOT NULL,
    "workdays" DECIMAL(20,4) NOT NULL,
    "machineMinutes" JSONB NOT NULL,
    "materials" JSONB NOT NULL,
    "laborAmount" BIGINT NOT NULL,
    "machineAmount" BIGINT NOT NULL,
    "materialAmount" BIGINT NOT NULL,
    "flags" TEXT[],
    "evaluation" JSONB NOT NULL,
    "consumptionLevel" TEXT,
    "costLevel" TEXT,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyUnitCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DailyUnitCost_projectId_date_boqLineKey_key" ON "DailyUnitCost"("projectId", "date", "boqLineKey");
CREATE INDEX "DailyUnitCost_projectId_boqLineKey_date_idx" ON "DailyUnitCost"("projectId", "boqLineKey", "date");
