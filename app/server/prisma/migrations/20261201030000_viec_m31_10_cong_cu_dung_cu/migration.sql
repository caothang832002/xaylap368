-- M31-10 (docs/64 mục 3.7, 4.7, 5): Công cụ dụng cụ — danh mục, từng cái (CHECK đúng một vị trí),
-- tồn lô, sổ biến động chỉ thêm (trigger chặn sửa/xóa), phiếu cấp phát – thu hồi (ba cách ký nhận),
-- phiếu điều chuyển hai bước, biên bản hỏng – mất (bản nháp).

-- CreateEnum
CREATE TYPE "ToolTrackingMode" AS ENUM ('THEO_CAI', 'THEO_LO');
CREATE TYPE "ToolCondition" AS ENUM ('TOT', 'CAN_SUA', 'DANG_SUA', 'HONG', 'MAT', 'THANH_LY');
CREATE TYPE "ToolLocationKind" AS ENUM ('KHO', 'DU_AN', 'NGUOI_DUNG', 'CONG_NHAN', 'TO_DOI', 'DANG_CHUYEN');
CREATE TYPE "ToolMovementKind" AS ENUM (
  'NHAP_DAU_KY', 'NHAP_TU_KHO', 'NHAP_KHAC', 'CAP_PHAT', 'THU_HOI',
  'DIEU_CHUYEN_DI', 'DIEU_CHUYEN_DEN', 'BAO_HONG', 'SUA_XONG',
  'BAO_MAT', 'TIM_THAY', 'THANH_LY', 'KIEM_KE_DIEU_CHINH'
);
CREATE TYPE "ToolIssueSlipKind" AS ENUM ('CAP_PHAT', 'THU_HOI');
CREATE TYPE "ToolIssueSlipStatus" AS ENUM ('NHAP', 'CHO_KY_NHAN', 'HOAN_TAT', 'HUY');
CREATE TYPE "ToolReceiptSignMethod" AS ENUM ('XAC_NHAN_TREN_UNG_DUNG', 'ANH_CHU_KY', 'DOI_TRUONG_XAC_NHAN_HO');
CREATE TYPE "ToolTransferStatus" AS ENUM ('NHAP', 'DANG_CHUYEN', 'DA_NHAN', 'NHAN_THIEU', 'HUY');
CREATE TYPE "ToolTransferShortageAction" AS ENUM ('BIEN_BAN_MAT', 'TRA_VE_NOI_GUI');
CREATE TYPE "ToolIncidentKind" AS ENUM ('HONG', 'MAT');
CREATE TYPE "ToolIncidentStatus" AS ENUM ('NHAP', 'DA_XAC_NHAN', 'HUY');
CREATE TYPE "ToolIncidentDisposition" AS ENUM ('SUA', 'THANH_LY', 'DE_NGHI_BOI_THUONG', 'KHONG_XU_LY');

-- CreateTable: ToolType
CREATE TABLE "ToolType" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "group" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "trackingMode" "ToolTrackingMode" NOT NULL,
  "requiresCalibration" BOOLEAN NOT NULL DEFAULT false,
  "calibrationCycleMonths" INTEGER,
  "materialId" UUID,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolType_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolType_code_key" ON "ToolType"("code");
CREATE INDEX "ToolType_group_idx" ON "ToolType"("group");
CREATE INDEX "ToolType_trackingMode_idx" ON "ToolType"("trackingMode");
CREATE INDEX "ToolType_materialId_idx" ON "ToolType"("materialId");

ALTER TABLE "ToolType" ADD CONSTRAINT "ToolType_calibration_cycle_check"
  CHECK ("calibrationCycleMonths" IS NULL OR "calibrationCycleMonths" > 0);

-- CreateTable: ToolItem
CREATE TABLE "ToolItem" (
  "id" UUID NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "qrCode" TEXT NOT NULL,
  "serialNumber" TEXT,
  "brand" TEXT,
  "putInUseDate" DATE,
  "condition" "ToolCondition" NOT NULL DEFAULT 'TOT',
  "locationKind" "ToolLocationKind" NOT NULL,
  "warehouseId" UUID,
  "locationProjectId" UUID,
  "holderUserId" UUID,
  "holderWorkerId" UUID,
  "holderCrewId" UUID,
  "projectId" UUID,
  "activeTransferId" UUID,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolItem_code_key" ON "ToolItem"("code");
CREATE UNIQUE INDEX "ToolItem_qrCode_key" ON "ToolItem"("qrCode");
CREATE INDEX "ToolItem_toolTypeId_idx" ON "ToolItem"("toolTypeId");
CREATE INDEX "ToolItem_projectId_idx" ON "ToolItem"("projectId");
CREATE INDEX "ToolItem_warehouseId_idx" ON "ToolItem"("warehouseId");
CREATE INDEX "ToolItem_locationProjectId_idx" ON "ToolItem"("locationProjectId");
CREATE INDEX "ToolItem_holderUserId_idx" ON "ToolItem"("holderUserId");
CREATE INDEX "ToolItem_holderWorkerId_idx" ON "ToolItem"("holderWorkerId");
CREATE INDEX "ToolItem_holderCrewId_idx" ON "ToolItem"("holderCrewId");
CREATE INDEX "ToolItem_condition_idx" ON "ToolItem"("condition");
CREATE INDEX "ToolItem_locationKind_idx" ON "ToolItem"("locationKind");
CREATE INDEX "ToolItem_activeTransferId_idx" ON "ToolItem"("activeTransferId");

ALTER TABLE "ToolItem" ADD CONSTRAINT "ToolItem_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc CHECK bắt buộc (docs/64 mục 3.7, kiểm thử số 11): mỗi cái công cụ luôn ở ĐÚNG MỘT vị trí.
ALTER TABLE "ToolItem" ADD CONSTRAINT "ToolItem_mot_vi_tri_check" CHECK (
  (
    (CASE WHEN "warehouseId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "locationProjectId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderUserId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderWorkerId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderCrewId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "locationKind" = 'DANG_CHUYEN' THEN 1 ELSE 0 END)
  ) = 1
  AND (
    ("locationKind" = 'KHO' AND "warehouseId" IS NOT NULL) OR
    ("locationKind" = 'DU_AN' AND "locationProjectId" IS NOT NULL) OR
    ("locationKind" = 'NGUOI_DUNG' AND "holderUserId" IS NOT NULL) OR
    ("locationKind" = 'CONG_NHAN' AND "holderWorkerId" IS NOT NULL) OR
    ("locationKind" = 'TO_DOI' AND "holderCrewId" IS NOT NULL) OR
    ("locationKind" = 'DANG_CHUYEN')
  )
);

-- CreateTable: ToolLotBalance
CREATE TABLE "ToolLotBalance" (
  "id" UUID NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "locationKey" TEXT NOT NULL,
  "locationKind" "ToolLocationKind" NOT NULL,
  "warehouseId" UUID,
  "locationProjectId" UUID,
  "holderUserId" UUID,
  "holderWorkerId" UUID,
  "holderCrewId" UUID,
  "transferId" UUID,
  "projectId" UUID,
  "quantity" DECIMAL(20,4) NOT NULL DEFAULT 0,
  "damagedQuantity" DECIMAL(20,4) NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolLotBalance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolLotBalance_toolTypeId_locationKey_key" ON "ToolLotBalance"("toolTypeId", "locationKey");
CREATE INDEX "ToolLotBalance_projectId_idx" ON "ToolLotBalance"("projectId");
CREATE INDEX "ToolLotBalance_warehouseId_idx" ON "ToolLotBalance"("warehouseId");
CREATE INDEX "ToolLotBalance_holderUserId_idx" ON "ToolLotBalance"("holderUserId");
CREATE INDEX "ToolLotBalance_holderWorkerId_idx" ON "ToolLotBalance"("holderWorkerId");
CREATE INDEX "ToolLotBalance_holderCrewId_idx" ON "ToolLotBalance"("holderCrewId");
CREATE INDEX "ToolLotBalance_transferId_idx" ON "ToolLotBalance"("transferId");

ALTER TABLE "ToolLotBalance" ADD CONSTRAINT "ToolLotBalance_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ToolLotBalance" ADD CONSTRAINT "ToolLotBalance_mot_vi_tri_check" CHECK (
  (
    (CASE WHEN "warehouseId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "locationProjectId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderUserId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderWorkerId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "holderCrewId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "locationKind" = 'DANG_CHUYEN' THEN 1 ELSE 0 END)
  ) = 1
  AND (
    ("locationKind" = 'KHO' AND "warehouseId" IS NOT NULL) OR
    ("locationKind" = 'DU_AN' AND "locationProjectId" IS NOT NULL) OR
    ("locationKind" = 'NGUOI_DUNG' AND "holderUserId" IS NOT NULL) OR
    ("locationKind" = 'CONG_NHAN' AND "holderWorkerId" IS NOT NULL) OR
    ("locationKind" = 'TO_DOI' AND "holderCrewId" IS NOT NULL) OR
    ("locationKind" = 'DANG_CHUYEN')
  )
);

ALTER TABLE "ToolLotBalance" ADD CONSTRAINT "ToolLotBalance_quantity_check"
  CHECK ("quantity" >= 0 AND "damagedQuantity" >= 0);

-- CreateTable: ToolMovement (CHỈ THÊM)
CREATE TABLE "ToolMovement" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "kind" "ToolMovementKind" NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "toolItemId" UUID,
  "quantity" DECIMAL(20,4) NOT NULL,
  "fromLocationKey" TEXT,
  "fromLocationKind" "ToolLocationKind",
  "fromWarehouseId" UUID,
  "fromProjectId" UUID,
  "fromHolderUserId" UUID,
  "fromHolderWorkerId" UUID,
  "fromHolderCrewId" UUID,
  "fromScopeProjectId" UUID,
  "toLocationKey" TEXT,
  "toLocationKind" "ToolLocationKind",
  "toWarehouseId" UUID,
  "toProjectId" UUID,
  "toHolderUserId" UUID,
  "toHolderWorkerId" UUID,
  "toHolderCrewId" UUID,
  "toScopeProjectId" UUID,
  "sourceType" TEXT,
  "sourceId" UUID,
  "conditionAfter" "ToolCondition",
  "performedById" UUID,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  CONSTRAINT "ToolMovement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ToolMovement_toolTypeId_occurredAt_idx" ON "ToolMovement"("toolTypeId", "occurredAt");
CREATE INDEX "ToolMovement_toolItemId_occurredAt_idx" ON "ToolMovement"("toolItemId", "occurredAt");
CREATE INDEX "ToolMovement_projectId_occurredAt_idx" ON "ToolMovement"("projectId", "occurredAt");
CREATE INDEX "ToolMovement_sourceType_sourceId_idx" ON "ToolMovement"("sourceType", "sourceId");

ALTER TABLE "ToolMovement" ADD CONSTRAINT "ToolMovement_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolMovement" ADD CONSTRAINT "ToolMovement_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolMovement" ADD CONSTRAINT "ToolMovement_quantity_check"
  CHECK ("quantity" > 0);

-- Sổ biến động công cụ CHỈ THÊM (docs/64 mục 3.7, 4.7, kiểm thử số 11): chặn sửa, xóa ở cơ sở dữ liệu.
CREATE OR REPLACE FUNCTION "tool_movement_chi_them"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Biến động công cụ dụng cụ chỉ được thêm, không sửa, không xóa.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ToolMovement_chi_them"
  BEFORE UPDATE OR DELETE ON "ToolMovement"
  FOR EACH ROW EXECUTE FUNCTION "tool_movement_chi_them"();

CREATE TRIGGER "ToolMovement_khong_xoa_trang"
  BEFORE TRUNCATE ON "ToolMovement"
  EXECUTE FUNCTION "tool_movement_chi_them"();

-- CreateTable: ToolIssueSlip
CREATE TABLE "ToolIssueSlip" (
  "id" UUID NOT NULL,
  "kind" "ToolIssueSlipKind" NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "projectId" UUID,
  "warehouseId" UUID,
  "issuerUserId" UUID NOT NULL,
  "recipientKind" "ToolLocationKind" NOT NULL,
  "recipientUserId" UUID,
  "recipientWorkerId" UUID,
  "recipientCrewId" UUID,
  "crewRepresentativeUserId" UUID,
  "date" DATE NOT NULL,
  "status" "ToolIssueSlipStatus" NOT NULL DEFAULT 'NHAP',
  "signMethod" "ToolReceiptSignMethod",
  "signedById" UUID,
  "signedAt" TIMESTAMP(3),
  "signatureAttachmentId" UUID,
  "signatureFileName" TEXT,
  "signatureMimeType" TEXT,
  "signatureStorageKey" TEXT,
  "signatureSha256" TEXT,
  "submittedAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolIssueSlip_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolIssueSlip_scopeKey_kind_seq_key" ON "ToolIssueSlip"("scopeKey", "kind", "seq");
CREATE INDEX "ToolIssueSlip_projectId_date_idx" ON "ToolIssueSlip"("projectId", "date");
CREATE INDEX "ToolIssueSlip_warehouseId_date_idx" ON "ToolIssueSlip"("warehouseId", "date");
CREATE INDEX "ToolIssueSlip_recipientUserId_status_idx" ON "ToolIssueSlip"("recipientUserId", "status");
CREATE INDEX "ToolIssueSlip_recipientWorkerId_status_idx" ON "ToolIssueSlip"("recipientWorkerId", "status");
CREATE INDEX "ToolIssueSlip_recipientCrewId_status_idx" ON "ToolIssueSlip"("recipientCrewId", "status");
CREATE INDEX "ToolIssueSlip_status_submittedAt_idx" ON "ToolIssueSlip"("status", "submittedAt");

ALTER TABLE "ToolIssueSlip" ADD CONSTRAINT "ToolIssueSlip_recipient_check" CHECK (
  (
    (CASE WHEN "recipientUserId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "recipientWorkerId" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "recipientCrewId" IS NOT NULL THEN 1 ELSE 0 END)
  ) = 1
  AND (
    ("recipientKind" = 'NGUOI_DUNG' AND "recipientUserId" IS NOT NULL) OR
    ("recipientKind" = 'CONG_NHAN' AND "recipientWorkerId" IS NOT NULL) OR
    ("recipientKind" = 'TO_DOI' AND "recipientCrewId" IS NOT NULL)
  )
);

-- CreateTable: ToolIssueSlipLine
CREATE TABLE "ToolIssueSlipLine" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "slipId" UUID NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "toolItemId" UUID,
  "quantity" DECIMAL(20,4) NOT NULL,
  "condition" "ToolCondition" NOT NULL DEFAULT 'TOT',
  "canSuaConfirmed" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ToolIssueSlipLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ToolIssueSlipLine_slipId_idx" ON "ToolIssueSlipLine"("slipId");
CREATE INDEX "ToolIssueSlipLine_toolItemId_idx" ON "ToolIssueSlipLine"("toolItemId");
CREATE INDEX "ToolIssueSlipLine_toolTypeId_idx" ON "ToolIssueSlipLine"("toolTypeId");

ALTER TABLE "ToolIssueSlipLine" ADD CONSTRAINT "ToolIssueSlipLine_slipId_fkey"
  FOREIGN KEY ("slipId") REFERENCES "ToolIssueSlip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ToolIssueSlipLine" ADD CONSTRAINT "ToolIssueSlipLine_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolIssueSlipLine" ADD CONSTRAINT "ToolIssueSlipLine_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolIssueSlipLine" ADD CONSTRAINT "ToolIssueSlipLine_quantity_check"
  CHECK ("quantity" > 0);

-- CreateTable: ToolTransfer
CREATE TABLE "ToolTransfer" (
  "id" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "fromLocationKind" "ToolLocationKind" NOT NULL,
  "fromWarehouseId" UUID,
  "fromProjectId" UUID,
  "toLocationKind" "ToolLocationKind" NOT NULL,
  "toWarehouseId" UUID,
  "toProjectId" UUID,
  "date" DATE NOT NULL,
  "status" "ToolTransferStatus" NOT NULL DEFAULT 'NHAP',
  "senderUserId" UUID,
  "sentAt" TIMESTAMP(3),
  "receiverUserId" UUID,
  "receivedAt" TIMESTAMP(3),
  "shortageAction" "ToolTransferShortageAction",
  "cancelReason" TEXT,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolTransfer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolTransfer_seq_key" ON "ToolTransfer"("seq");
CREATE UNIQUE INDEX "ToolTransfer_number_key" ON "ToolTransfer"("number");
CREATE INDEX "ToolTransfer_fromProjectId_status_idx" ON "ToolTransfer"("fromProjectId", "status");
CREATE INDEX "ToolTransfer_toProjectId_status_idx" ON "ToolTransfer"("toProjectId", "status");
CREATE INDEX "ToolTransfer_fromWarehouseId_idx" ON "ToolTransfer"("fromWarehouseId");
CREATE INDEX "ToolTransfer_toWarehouseId_idx" ON "ToolTransfer"("toWarehouseId");

ALTER TABLE "ToolTransfer" ADD CONSTRAINT "ToolTransfer_endpoints_check" CHECK (
  (
    ("fromLocationKind" = 'KHO' AND "fromWarehouseId" IS NOT NULL) OR
    ("fromLocationKind" = 'DU_AN' AND "fromWarehouseId" IS NULL AND "fromProjectId" IS NOT NULL)
  )
  AND (
    ("toLocationKind" = 'KHO' AND "toWarehouseId" IS NOT NULL) OR
    ("toLocationKind" = 'DU_AN' AND "toWarehouseId" IS NULL AND "toProjectId" IS NOT NULL)
  )
);

-- CreateTable: ToolTransferLine
CREATE TABLE "ToolTransferLine" (
  "id" UUID NOT NULL,
  "transferId" UUID NOT NULL,
  "toolTypeId" UUID NOT NULL,
  "toolItemId" UUID,
  "sentQuantity" DECIMAL(20,4) NOT NULL,
  "receivedQuantity" DECIMAL(20,4),
  "missingQuantity" DECIMAL(20,4),
  "note" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ToolTransferLine_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ToolTransferLine_transferId_idx" ON "ToolTransferLine"("transferId");
CREATE INDEX "ToolTransferLine_toolItemId_idx" ON "ToolTransferLine"("toolItemId");
CREATE INDEX "ToolTransferLine_toolTypeId_idx" ON "ToolTransferLine"("toolTypeId");

ALTER TABLE "ToolTransferLine" ADD CONSTRAINT "ToolTransferLine_transferId_fkey"
  FOREIGN KEY ("transferId") REFERENCES "ToolTransfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ToolTransferLine" ADD CONSTRAINT "ToolTransferLine_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolTransferLine" ADD CONSTRAINT "ToolTransferLine_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolTransferLine" ADD CONSTRAINT "ToolTransferLine_quantity_check"
  CHECK (
    "sentQuantity" > 0
    AND ("receivedQuantity" IS NULL OR ("receivedQuantity" >= 0 AND "receivedQuantity" <= "sentQuantity"))
    AND ("missingQuantity" IS NULL OR "missingQuantity" >= 0)
  );

-- CreateTable: ToolIncidentReport
CREATE TABLE "ToolIncidentReport" (
  "id" UUID NOT NULL,
  "projectId" UUID,
  "scopeKey" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "kind" "ToolIncidentKind" NOT NULL,
  "status" "ToolIncidentStatus" NOT NULL DEFAULT 'NHAP',
  "toolTypeId" UUID NOT NULL,
  "toolItemId" UUID,
  "quantity" DECIMAL(20,4) NOT NULL,
  "warehouseId" UUID,
  "holderUserId" UUID,
  "holderWorkerId" UUID,
  "holderCrewId" UUID,
  "discoveredDate" DATE NOT NULL,
  "description" TEXT NOT NULL,
  "cause" TEXT,
  "disposition" "ToolIncidentDisposition",
  "sourceType" TEXT,
  "sourceId" UUID,
  "createdById" UUID,
  "confirmedById" UUID,
  "confirmedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ToolIncidentReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ToolIncidentReport_scopeKey_seq_key" ON "ToolIncidentReport"("scopeKey", "seq");
CREATE INDEX "ToolIncidentReport_projectId_status_idx" ON "ToolIncidentReport"("projectId", "status");
CREATE INDEX "ToolIncidentReport_sourceType_sourceId_idx" ON "ToolIncidentReport"("sourceType", "sourceId");
CREATE INDEX "ToolIncidentReport_toolItemId_idx" ON "ToolIncidentReport"("toolItemId");

ALTER TABLE "ToolIncidentReport" ADD CONSTRAINT "ToolIncidentReport_toolTypeId_fkey"
  FOREIGN KEY ("toolTypeId") REFERENCES "ToolType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolIncidentReport" ADD CONSTRAINT "ToolIncidentReport_toolItemId_fkey"
  FOREIGN KEY ("toolItemId") REFERENCES "ToolItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ToolIncidentReport" ADD CONSTRAINT "ToolIncidentReport_quantity_check"
  CHECK ("quantity" > 0);
