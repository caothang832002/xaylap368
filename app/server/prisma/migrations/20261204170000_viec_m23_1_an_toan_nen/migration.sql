-- Việc M23-1 (docs/56 mục 3.1, 3.3, 5): an toàn lao động — nền. Vai trò cán bộ an toàn, người phụ trách an toàn có tài khoản và
-- khoảng ngày, tài liệu an toàn có phiên bản và ghi nhận chấp thuận bên ngoài, thư viện chủ đề họp, mối nguy, loại việc nguy hiểm.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CAN_BO_AN_TOAN';

-- CreateEnum
CREATE TYPE "SafetyDocumentStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'HET_HIEU_LUC');

-- CreateEnum
CREATE TYPE "SafetyExternalParty" AS ENUM ('TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'KHAC');

-- CreateEnum
CREATE TYPE "HazardGroup" AS ENUM ('NGA_CAO', 'VAT_ROI', 'SUT_LO', 'DIEN', 'MAY_MOC', 'GIAO_THONG', 'CHAY_NO', 'DUOI_NUOC', 'HOA_CHAT', 'BUI_ON', 'KHAC');

-- AlterTable
ALTER TABLE "KeyPersonnel" ADD COLUMN "userId" UUID,
ADD COLUMN "fromDate" DATE,
ADD COLUMN "toDate" DATE;

-- CreateIndex
CREATE INDEX "KeyPersonnel_userId_idx" ON "KeyPersonnel"("userId");

-- Khoảng ngày hợp lệ (từ ngày không sau đến ngày).
ALTER TABLE "KeyPersonnel" ADD CONSTRAINT "KeyPersonnel_khoang_ngay_check" CHECK ("fromDate" IS NULL OR "toDate" IS NULL OR "fromDate" <= "toDate");

-- CreateTable
CREATE TABLE "SafetyDocument" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "wbsNodeId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyDocumentVersion" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "SafetyDocumentStatus" NOT NULL DEFAULT 'NHAP',
    "summary" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "expiredAt" TIMESTAMP(3),

    CONSTRAINT "SafetyDocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyDocumentExternalApproval" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "party" "SafetyExternalParty" NOT NULL,
    "partyName" TEXT,
    "approvedOn" DATE NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "recordedById" UUID NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyDocumentExternalApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyTopic" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "hazardIds" UUID[],
    "workTypeIds" UUID[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hazard" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" "HazardGroup" NOT NULL,
    "suggestedControls" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hazard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HazardousWorkType" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "requiresJha" BOOLEAN NOT NULL DEFAULT true,
    "requiresPermit" BOOLEAN NOT NULL DEFAULT true,
    "permitIssuerRoles" "Role"[],
    "maxPermitHours" INTEGER,
    "checklistTemplateId" UUID,
    "requiredCertTypes" TEXT[],
    "requiresValidInspection" BOOLEAN NOT NULL DEFAULT true,
    "strictByLaw" BOOLEAN NOT NULL DEFAULT false,
    "strictByLawSetById" UUID,
    "strictByLawSetAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HazardousWorkType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SafetyDocument_projectId_seq_key" ON "SafetyDocument"("projectId", "seq");

-- CreateIndex
CREATE INDEX "SafetyDocument_projectId_docType_idx" ON "SafetyDocument"("projectId", "docType");

-- CreateIndex
CREATE UNIQUE INDEX "SafetyDocumentVersion_documentId_version_key" ON "SafetyDocumentVersion"("documentId", "version");

-- CreateIndex
CREATE INDEX "SafetyDocumentVersion_projectId_status_idx" ON "SafetyDocumentVersion"("projectId", "status");

-- Mỗi tài liệu có nhiều nhất một phiên bản đang soạn hoặc chờ duyệt, và nhiều nhất một phiên bản đang hiệu lực.
CREATE UNIQUE INDEX "SafetyDocumentVersion_mot_ban_dang_soan" ON "SafetyDocumentVersion"("documentId") WHERE "status" IN ('NHAP', 'CHO_DUYET');
CREATE UNIQUE INDEX "SafetyDocumentVersion_mot_ban_hieu_luc" ON "SafetyDocumentVersion"("documentId") WHERE "status" = 'DA_DUYET';

-- CreateIndex
CREATE INDEX "SafetyDocumentExternalApproval_versionId_idx" ON "SafetyDocumentExternalApproval"("versionId");

-- CreateIndex
CREATE INDEX "SafetyDocumentExternalApproval_projectId_idx" ON "SafetyDocumentExternalApproval"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "SafetyTopic_code_key" ON "SafetyTopic"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Hazard_code_key" ON "Hazard"("code");

-- CreateIndex
CREATE UNIQUE INDEX "HazardousWorkType_code_key" ON "HazardousWorkType"("code");

-- AddForeignKey
ALTER TABLE "SafetyDocumentVersion" ADD CONSTRAINT "SafetyDocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "SafetyDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyDocumentExternalApproval" ADD CONSTRAINT "SafetyDocumentExternalApproval_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "SafetyDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
