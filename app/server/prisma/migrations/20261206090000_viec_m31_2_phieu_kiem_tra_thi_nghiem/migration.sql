-- M31-2 (docs/64 mục 3.2, 3.3, 4.2, 4.3, 10): phiếu kiểm tra dùng chung (đổi tên bảng M23), cột riêng chất lượng, thí nghiệm.

-- Giá trị enum mới
ALTER TYPE "ChecklistGroup" ADD VALUE 'CHAT_LUONG';
ALTER TYPE "PartnerRole" ADD VALUE 'PHONG_THI_NGHIEM';
ALTER TYPE "SiteIssueSourceType" ADD VALUE 'KIEM_TRA_CHAT_LUONG';
ALTER TYPE "SiteIssueSourceType" ADD VALUE 'THI_NGHIEM';

CREATE TYPE "InspectionDomain" AS ENUM ('AN_TOAN', 'MOI_TRUONG', 'CHAT_LUONG');
CREATE TYPE "QualityInspectionOutcome" AS ENUM ('DAT', 'DAT_CO_DIEU_KIEN', 'KHONG_DAT');
CREATE TYPE "QualityTestStatus" AS ENUM ('DA_LAY_MAU', 'DA_GUI', 'CO_KET_QUA', 'HUY');
CREATE TYPE "QualityTestConclusion" AS ENUM ('DAT', 'KHONG_DAT', 'CHO_DANH_GIA_THEM');

-- Đổi tên bảng phiếu kiểm tra của M23 thành bảng chung
ALTER TABLE "SafetyInspection" RENAME TO "FieldInspection";
ALTER TABLE "SafetyInspectionResult" RENAME TO "FieldInspectionResult";
ALTER TABLE "FieldInspection" RENAME CONSTRAINT "SafetyInspection_pkey" TO "FieldInspection_pkey";
ALTER TABLE "FieldInspection" RENAME CONSTRAINT "SafetyInspection_passRate_check" TO "FieldInspection_passRate_check";
ALTER TABLE "FieldInspectionResult" RENAME CONSTRAINT "SafetyInspectionResult_pkey" TO "FieldInspectionResult_pkey";
ALTER TABLE "FieldInspectionResult" RENAME CONSTRAINT "SafetyInspectionResult_inspectionId_fkey" TO "FieldInspectionResult_inspectionId_fkey";
ALTER INDEX "SafetyInspection_syncKey_key" RENAME TO "FieldInspection_syncKey_key";
ALTER INDEX "SafetyInspection_projectId_status_idx" RENAME TO "FieldInspection_projectId_status_idx";
ALTER INDEX "SafetyInspection_scheduleId_roundDate_idx" RENAME TO "FieldInspection_scheduleId_roundDate_idx";
ALTER INDEX "SafetyInspectionResult_siteIssueId_key" RENAME TO "FieldInspectionResult_siteIssueId_key";
ALTER INDEX "SafetyInspectionResult_inspectionId_itemId_key" RENAME TO "FieldInspectionResult_inspectionId_itemId_key";
ALTER INDEX "SafetyInspectionResult_projectId_idx" RENAME TO "FieldInspectionResult_projectId_idx";

-- Số phiếu theo dãy của miền: duy nhất theo (dự án, số phiếu) thay cho (dự án, thứ tự)
DROP INDEX "SafetyInspection_projectId_seq_key";
CREATE UNIQUE INDEX "FieldInspection_projectId_number_key" ON "FieldInspection"("projectId", "number");

ALTER TABLE "FieldInspection"
    ADD COLUMN "domain" "InspectionDomain" NOT NULL DEFAULT 'AN_TOAN',
    ADD COLUMN "qualityPlanItemId" UUID,
    ADD COLUMN "boqLineKey" UUID,
    ADD COLUMN "checkedQty" DECIMAL(20,4),
    ADD COLUMN "checkedQtyUnit" TEXT,
    ADD COLUMN "chainage" TEXT,
    ADD COLUMN "toolItemIds" UUID[] DEFAULT ARRAY[]::UUID[],
    ADD COLUMN "supervisorInvited" BOOLEAN,
    ADD COLUMN "outcome" "QualityInspectionOutcome",
    ADD COLUMN "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "ncrIssueId" UUID;
UPDATE "FieldInspection" SET "domain" = 'MOI_TRUONG' WHERE "group" = 'VE_SINH_MOI_TRUONG';
CREATE UNIQUE INDEX "FieldInspection_ncrIssueId_key" ON "FieldInspection"("ncrIssueId");
CREATE INDEX "FieldInspection_projectId_domain_status_idx" ON "FieldInspection"("projectId", "domain", "status");
CREATE INDEX "FieldInspection_qualityPlanItemId_idx" ON "FieldInspection"("qualityPlanItemId");

-- Chấp thuận điểm dừng gắn phiếu kiểm tra chất lượng
ALTER TABLE "QualityHoldRelease" ADD COLUMN "fieldInspectionId" UUID;

-- Thí nghiệm
CREATE TABLE "QualityTest" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "wbsNodeId" UUID,
    "planItemId" UUID,
    "testTypeId" UUID NOT NULL,
    "sampleCode" TEXT NOT NULL,
    "sampledOn" DATE NOT NULL,
    "sampleLocation" TEXT NOT NULL,
    "chainage" TEXT,
    "representativeQty" DECIMAL(20,4),
    "representativeUnit" TEXT,
    "materialDossierId" UUID,
    "mixRef" TEXT,
    "labPartnerId" UUID,
    "labInternal" BOOLEAN NOT NULL DEFAULT false,
    "samplerName" TEXT,
    "samplerUserId" UUID,
    "supervisorWitnessed" BOOLEAN NOT NULL DEFAULT false,
    "supervisorWitnessName" TEXT,
    "status" "QualityTestStatus" NOT NULL DEFAULT 'DA_LAY_MAU',
    "note" TEXT,
    "cancelReason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityTest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QualityTestResult" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "testId" UUID NOT NULL,
    "ageDays" INTEGER,
    "expectedDate" DATE NOT NULL,
    "resultDate" DATE,
    "value" DECIMAL(20,4),
    "requirementOp" TEXT,
    "requirementMin" DECIMAL(20,4),
    "requirementMax" DECIMAL(20,4),
    "conclusion" "QualityTestConclusion",
    "suggestionAtConclusion" TEXT,
    "labReportNo" TEXT,
    "attachmentId" UUID,
    "concludedById" UUID,
    "concludedAt" TIMESTAMP(3),
    "supersedesId" UUID,
    "supersededAt" TIMESTAMP(3),
    "correctionReason" TEXT,
    "enteredById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityTestResult_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "QualityTest_projectId_seq_key" ON "QualityTest"("projectId", "seq");
CREATE INDEX "QualityTest_projectId_status_idx" ON "QualityTest"("projectId", "status");
CREATE INDEX "QualityTest_planItemId_idx" ON "QualityTest"("planItemId");
CREATE INDEX "QualityTest_materialDossierId_idx" ON "QualityTest"("materialDossierId");
CREATE UNIQUE INDEX "QualityTestResult_supersedesId_key" ON "QualityTestResult"("supersedesId");
CREATE INDEX "QualityTestResult_testId_idx" ON "QualityTestResult"("testId");
CREATE INDEX "QualityTestResult_projectId_expectedDate_idx" ON "QualityTestResult"("projectId", "expectedDate");

ALTER TABLE "QualityTestResult" ADD CONSTRAINT "QualityTestResult_testId_fkey" FOREIGN KEY ("testId") REFERENCES "QualityTest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
