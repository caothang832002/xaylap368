-- Việc M31-1 (docs/64 mục 3.1, 4.1, 5): kế hoạch kiểm tra – thử nghiệm — vai trò cán bộ chất lượng, loại thí nghiệm,
-- mẫu kế hoạch có phiên bản, kế hoạch và mục kế hoạch của dự án.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CAN_BO_CHAT_LUONG';

-- CreateEnum
CREATE TYPE "QualityCheckKind" AS ENUM ('KIEM_TRA_HIEN_TRUONG', 'THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG', 'NGHIEM_THU_CONG_VIEC', 'XEM_HO_SO');

-- CreateEnum
CREATE TYPE "QualityFrequency" AS ENUM ('MOI_LAN', 'THEO_KHOI_LUONG', 'THEO_SO_LAN', 'KHI_CAN');

-- CreateEnum
CREATE TYPE "QualityPointType" AS ENUM ('DIEM_DUNG', 'CHUNG_KIEN', 'XEM_HO_SO', 'NOI_BO');

-- CreateEnum
CREATE TYPE "QualityPerformer" AS ENUM ('NHA_THAU', 'THAU_PHU', 'PHONG_THI_NGHIEM', 'TU_VAN_GIAM_SAT');

-- CreateEnum
CREATE TYPE "QualityPlanStatus" AS ENUM ('NHAP', 'HIEU_LUC');

-- CreateTable
CREATE TABLE "QualityTestType" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "resultUnit" TEXT,
    "agesDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "samplesPerSet" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityTestType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityPlanTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "previousId" UUID,
    "name" TEXT NOT NULL,
    "workType" TEXT,
    "status" "ChecklistTemplateStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID NOT NULL,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityPlanTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityPlanTemplateLine" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT NOT NULL,
    "kind" "QualityCheckKind" NOT NULL,
    "standardRef" TEXT,
    "standardDocumentId" UUID,
    "standardStatus" TEXT NOT NULL DEFAULT 'CHUA-DOI-CHIEU',
    "frequency" "QualityFrequency" NOT NULL,
    "qtyPerCheck" DECIMAL(20,4),
    "qtyUnit" TEXT,
    "fixedCount" INTEGER,
    "pointType" "QualityPointType" NOT NULL,
    "performer" "QualityPerformer" NOT NULL,
    "checklistTemplateCode" TEXT,
    "testTypeId" UUID,
    "needsAcceptance" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "QualityPlanTemplateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "QualityPlanStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityPlanItem" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "templateLineId" UUID,
    "templateCode" TEXT,
    "templateVersion" INTEGER,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT NOT NULL,
    "kind" "QualityCheckKind" NOT NULL,
    "standardRef" TEXT,
    "frequency" "QualityFrequency" NOT NULL,
    "qtyPerCheck" DECIMAL(20,4),
    "qtyUnit" TEXT,
    "fixedCount" INTEGER,
    "pointType" "QualityPointType" NOT NULL,
    "performer" "QualityPerformer" NOT NULL,
    "testTypeId" UUID,
    "needsAcceptance" BOOLEAN NOT NULL DEFAULT false,
    "designQty" DECIMAL(20,4),
    "designQtySource" TEXT,
    "responsibleUserId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QualityTestType_code_key" ON "QualityTestType"("code");

-- CreateIndex
CREATE INDEX "QualityPlanTemplate_status_idx" ON "QualityPlanTemplate"("status");

-- CreateIndex
CREATE UNIQUE INDEX "QualityPlanTemplate_code_version_key" ON "QualityPlanTemplate"("code", "version");

-- CreateIndex
CREATE INDEX "QualityPlanTemplateLine_templateId_idx" ON "QualityPlanTemplateLine"("templateId");

-- CreateIndex
CREATE INDEX "QualityPlan_projectId_idx" ON "QualityPlan"("projectId");

-- CreateIndex
CREATE INDEX "QualityPlanItem_planId_idx" ON "QualityPlanItem"("planId");

-- CreateIndex
CREATE INDEX "QualityPlanItem_projectId_wbsNodeId_idx" ON "QualityPlanItem"("projectId", "wbsNodeId");

-- AddForeignKey
ALTER TABLE "QualityPlanTemplateLine" ADD CONSTRAINT "QualityPlanTemplateLine_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "QualityPlanTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityPlanTemplateLine" ADD CONSTRAINT "QualityPlanTemplateLine_testTypeId_fkey" FOREIGN KEY ("testTypeId") REFERENCES "QualityTestType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityPlanItem" ADD CONSTRAINT "QualityPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "QualityPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityPlanItem" ADD CONSTRAINT "QualityPlanItem_templateLineId_fkey" FOREIGN KEY ("templateLineId") REFERENCES "QualityPlanTemplateLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
