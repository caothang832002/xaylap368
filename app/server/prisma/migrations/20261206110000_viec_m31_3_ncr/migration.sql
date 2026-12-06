-- M31-3 (docs/64 mục 3.4, 4.4, 10): NCR — phần mở rộng của tồn tại chất lượng, kiểm tra lại, nguồn NGHIEM_THU, trạng thái theo bên loại NCR,
-- cờ tư vấn giám sát xem chất lượng.

ALTER TYPE "SiteIssueSourceType" ADD VALUE 'NGHIEM_THU';
ALTER TYPE "PartyObjectType" ADD VALUE 'NCR';

CREATE TYPE "NcrDetectionSource" AS ENUM ('KIEM_TRA_NOI_BO', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THI_NGHIEM', 'NGHIEM_THU', 'KHAC');
CREATE TYPE "NcrDisposition" AS ENUM ('SUA_CHUA', 'LAM_LAI', 'CHAP_NHAN_NHUONG_BO', 'LOAI_BO');
CREATE TYPE "NcrConcessionParty" AS ENUM ('TU_VAN_GIAM_SAT', 'CHU_DAU_TU');
CREATE TYPE "NcrVerificationResult" AS ENUM ('DAT', 'KHONG_DAT');

ALTER TABLE "ExternalAccessSetting" ADD COLUMN "supervisorQuality" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "NonConformance" (
    "id" UUID NOT NULL,
    "siteIssueId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "detectedBy" "NcrDetectionSource" NOT NULL,
    "boqLineKey" UUID,
    "affectedQty" DECIMAL(20,4),
    "affectedQtyUnit" TEXT,
    "chainage" TEXT,
    "crewId" UUID,
    "handlerUserId" UUID NOT NULL,
    "causeGroups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "causeDescription" TEXT,
    "disposition" "NcrDisposition",
    "correctiveAction" TEXT,
    "preventiveAction" TEXT,
    "disposalNote" TEXT,
    "analysisById" UUID,
    "analysisAt" TIMESTAMP(3),
    "concessionParty" "NcrConcessionParty",
    "concessionApproverName" TEXT,
    "concessionAt" TIMESTAMP(3),
    "concessionAttachmentId" UUID,
    "concessionRecordedById" UUID,
    "siteDiaryId" UUID,
    "acceptanceRecordId" UUID,
    "qualityTestId" UUID,
    "fieldInspectionId" UUID,
    "contractId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NonConformance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NonConformance_siteIssueId_key" ON "NonConformance"("siteIssueId");
CREATE UNIQUE INDEX "NonConformance_projectId_seq_key" ON "NonConformance"("projectId", "seq");
CREATE INDEX "NonConformance_projectId_idx" ON "NonConformance"("projectId");
CREATE INDEX "NonConformance_handlerUserId_idx" ON "NonConformance"("handlerUserId");
ALTER TABLE "NonConformance" ADD CONSTRAINT "NonConformance_siteIssueId_fkey" FOREIGN KEY ("siteIssueId") REFERENCES "SiteIssue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "NonConformanceVerification" (
    "id" UUID NOT NULL,
    "nonConformanceId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "verifiedById" UUID NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" "NcrVerificationResult" NOT NULL,
    "note" TEXT,
    "fieldInspectionId" UUID,
    "qualityTestId" UUID,
    "acceptanceRecordId" UUID,
    "photoIds" UUID[] DEFAULT ARRAY[]::UUID[],

    CONSTRAINT "NonConformanceVerification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NonConformanceVerification_nonConformanceId_idx" ON "NonConformanceVerification"("nonConformanceId");
CREATE INDEX "NonConformanceVerification_projectId_idx" ON "NonConformanceVerification"("projectId");
ALTER TABLE "NonConformanceVerification" ADD CONSTRAINT "NonConformanceVerification_nonConformanceId_fkey" FOREIGN KEY ("nonConformanceId") REFERENCES "NonConformance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
