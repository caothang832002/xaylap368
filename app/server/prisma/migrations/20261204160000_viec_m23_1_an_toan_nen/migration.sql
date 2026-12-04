-- Việc M23-1 (docs/56 mục 3.1, 3.3, 5): nền an toàn — vai trò cán bộ an toàn, KeyPersonnel thêm tài khoản và khoảng ngày,
-- tài liệu an toàn có phiên bản và ghi nhận chấp thuận bên ngoài, thư viện chủ đề họp, mối nguy, loại việc nguy hiểm.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CAN_BO_AN_TOAN';

-- AlterTable
ALTER TABLE "KeyPersonnel" ADD COLUMN "userId" UUID,
ADD COLUMN "fromDate" DATE,
ADD COLUMN "toDate" DATE;

-- CreateIndex
CREATE INDEX "KeyPersonnel_userId_idx" ON "KeyPersonnel"("userId");

-- CreateEnum
CREATE TYPE "SafetyDocumentStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'HET_HIEU_LUC');

-- CreateEnum
CREATE TYPE "SafetyAcceptanceParty" AS ENUM ('TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'KHAC');

-- CreateEnum
CREATE TYPE "HazardGroup" AS ENUM ('NGA_CAO', 'VAT_ROI', 'SUT_LO', 'DIEN', 'MAY_MOC', 'GIAO_THONG', 'CHAY_NO', 'DUOI_NUOC', 'HOA_CHAT', 'BUI_ON', 'KHAC');

-- CreateTable
CREATE TABLE "SafetyDocument" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "docType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "SafetyDocumentStatus" NOT NULL DEFAULT 'NHAP',
    "wbsNodeId" UUID,
    "note" TEXT,
    "previousId" UUID,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyDocumentAcceptance" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "party" "SafetyAcceptanceParty" NOT NULL,
    "partyName" TEXT NOT NULL,
    "acceptedOn" DATE NOT NULL,
    "reference" TEXT,
    "attachmentId" UUID,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyDocumentAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyTopic" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "hazardIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "workTypeIds" UUID[] DEFAULT ARRAY[]::UUID[],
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
    "suggestedControls" TEXT[] DEFAULT ARRAY[]::TEXT[],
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
    "needsJha" BOOLEAN NOT NULL DEFAULT true,
    "needsPermit" BOOLEAN NOT NULL DEFAULT true,
    "issuerRoles" "Role"[] DEFAULT ARRAY[]::"Role"[],
    "maxPermitHours" INTEGER,
    "preCheckTemplateId" UUID,
    "requiredCertTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "needsInspectedEquipment" BOOLEAN NOT NULL DEFAULT true,
    "strictRegulated" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HazardousWorkType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SafetyDocument_projectId_seq_version_key" ON "SafetyDocument"("projectId", "seq", "version");
CREATE INDEX "SafetyDocument_projectId_status_idx" ON "SafetyDocument"("projectId", "status");
CREATE INDEX "SafetyDocumentAcceptance_documentId_idx" ON "SafetyDocumentAcceptance"("documentId");
CREATE UNIQUE INDEX "SafetyTopic_code_key" ON "SafetyTopic"("code");
CREATE UNIQUE INDEX "Hazard_code_key" ON "Hazard"("code");
CREATE UNIQUE INDEX "HazardousWorkType_code_key" ON "HazardousWorkType"("code");

-- AddForeignKey
ALTER TABLE "SafetyDocumentAcceptance" ADD CONSTRAINT "SafetyDocumentAcceptance_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "SafetyDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
