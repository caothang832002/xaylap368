-- Việc M23-4 (docs/56 mục 3.4, 4.4): kiểm tra an toàn và vệ sinh môi trường — mẫu danh mục có phiên bản, kế hoạch kiểm tra,
-- phiếu kiểm tra, kết quả từng mục, chất thải, quan trắc; tồn tại hiện trường thêm nguồn sinh tự động.

-- CreateEnum
CREATE TYPE "SiteIssueSourceType" AS ENUM ('KIEM_TRA_AN_TOAN');
CREATE TYPE "ChecklistGroup" AS ENUM ('AN_TOAN', 'VE_SINH_MOI_TRUONG', 'PCCC', 'THIET_BI', 'DIEN', 'GIAN_GIAO', 'TRUOC_KHI_LAM');
CREATE TYPE "InspectionFrequency" AS ENUM ('HANG_NGAY', 'HANG_TUAN', 'HANG_THANG', 'DOT_XUAT');
CREATE TYPE "ChecklistTemplateStatus" AS ENUM ('NHAP', 'HIEU_LUC', 'NGUNG');
CREATE TYPE "ChecklistAppliesTo" AS ENUM ('MOI_DU_AN', 'DANH_SACH_DU_AN', 'LOAI_MAY');
CREATE TYPE "InspectionScheduleStatus" AS ENUM ('HOAT_DONG', 'TAM_DUNG', 'KET_THUC');
CREATE TYPE "SafetyInspectionStatus" AS ENUM ('NHAP', 'DA_GUI');
CREATE TYPE "InspectionResultValue" AS ENUM ('DAT', 'KHONG_DAT', 'KHONG_AP_DUNG');

-- AlterTable
ALTER TABLE "SiteIssue" ADD COLUMN "sourceType" "SiteIssueSourceType",
ADD COLUMN "sourceId" UUID;

-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "previousId" UUID,
    "name" TEXT NOT NULL,
    "group" "ChecklistGroup" NOT NULL,
    "frequency" "InspectionFrequency" NOT NULL,
    "appliesTo" "ChecklistAppliesTo" NOT NULL DEFAULT 'MOI_DU_AN',
    "projectIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "machineType" TEXT,
    "status" "ChecklistTemplateStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID NOT NULL,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistItem" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "subgroup" TEXT,
    "content" TEXT NOT NULL,
    "severity" "SiteIssueSeverity" NOT NULL,
    "photoRequired" BOOLEAN NOT NULL DEFAULT true,
    "legalCode" TEXT,

    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionSchedule" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "templateCode" TEXT NOT NULL,
    "frequency" "InspectionFrequency" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "assigneeUserId" UUID,
    "assigneeRole" "Role",
    "status" "InspectionScheduleStatus" NOT NULL DEFAULT 'HOAT_DONG',
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyInspection" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "templateId" UUID NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "group" "ChecklistGroup" NOT NULL,
    "scheduleId" UUID,
    "roundDate" DATE,
    "inspectedAt" TIMESTAMP(3) NOT NULL,
    "inspectorId" UUID NOT NULL,
    "coInspectorUserIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "coInspectorNames" TEXT,
    "area" TEXT,
    "wbsNodeId" UUID,
    "machineId" UUID,
    "equipmentId" UUID,
    "note" TEXT,
    "passRate" INTEGER,
    "status" "SafetyInspectionStatus" NOT NULL DEFAULT 'NHAP',
    "syncKey" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyInspection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyInspection_passRate_check" CHECK ("passRate" IS NULL OR ("passRate" >= 0 AND "passRate" <= 10000))
);

-- CreateTable
CREATE TABLE "SafetyInspectionResult" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "inspectionId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "result" "InspectionResultValue",
    "note" TEXT,
    "photoIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "responsibleName" TEXT,
    "responsiblePartnerId" UUID,
    "siteIssueId" UUID,

    CONSTRAINT "SafetyInspectionResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WasteRecord" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "wasteType" TEXT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "destination" TEXT,
    "partnerId" UUID,
    "docNumber" TEXT,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WasteRecord_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WasteRecord_quantity_check" CHECK ("quantity" >= 0)
);

-- CreateTable
CREATE TABLE "EnvironmentalMeasurement" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "location" TEXT NOT NULL,
    "parameter" TEXT NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "threshold" DECIMAL(20,4),
    "exceeded" BOOLEAN NOT NULL DEFAULT false,
    "partnerId" UUID,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnvironmentalMeasurement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteIssue_sourceType_sourceId_key" ON "SiteIssue"("sourceType", "sourceId");
CREATE UNIQUE INDEX "ChecklistTemplate_code_version_key" ON "ChecklistTemplate"("code", "version");
CREATE INDEX "ChecklistTemplate_status_idx" ON "ChecklistTemplate"("status");
CREATE INDEX "ChecklistItem_templateId_idx" ON "ChecklistItem"("templateId");
CREATE INDEX "InspectionSchedule_projectId_status_idx" ON "InspectionSchedule"("projectId", "status");
CREATE UNIQUE INDEX "SafetyInspection_syncKey_key" ON "SafetyInspection"("syncKey");
CREATE UNIQUE INDEX "SafetyInspection_projectId_seq_key" ON "SafetyInspection"("projectId", "seq");
CREATE INDEX "SafetyInspection_projectId_status_idx" ON "SafetyInspection"("projectId", "status");
CREATE INDEX "SafetyInspection_scheduleId_roundDate_idx" ON "SafetyInspection"("scheduleId", "roundDate");
CREATE UNIQUE INDEX "SafetyInspectionResult_siteIssueId_key" ON "SafetyInspectionResult"("siteIssueId");
CREATE UNIQUE INDEX "SafetyInspectionResult_inspectionId_itemId_key" ON "SafetyInspectionResult"("inspectionId", "itemId");
CREATE INDEX "SafetyInspectionResult_projectId_idx" ON "SafetyInspectionResult"("projectId");
CREATE INDEX "WasteRecord_projectId_date_idx" ON "WasteRecord"("projectId", "date");
CREATE INDEX "EnvironmentalMeasurement_projectId_date_idx" ON "EnvironmentalMeasurement"("projectId", "date");

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SafetyInspectionResult" ADD CONSTRAINT "SafetyInspectionResult_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "SafetyInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
