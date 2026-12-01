-- M20-4 (docs/53 mục 3.4, 4.7; PL-17): báo cáo định kỳ — mẫu, phần, kỳ báo cáo, người nhận, nhận xét, tệp.
-- PeriodicReport.projectId tùy chọn (chỉ có khi đối tượng DU_AN), miễn lớp lọc phạm vi (SCOPE_EXEMPT_MODELS). Khóa ngoại vẫn có ở SQL.

-- CreateEnum
CREATE TYPE "PeriodicReportSubject" AS ENUM ('CA_NHAN', 'DON_VI', 'DU_AN');

-- CreateEnum
CREATE TYPE "PeriodicReportCycle" AS ENUM ('TUAN', 'THANG', 'QUY');

-- CreateEnum
CREATE TYPE "ReportSectionKind" AS ENUM ('VIEC_TRONG_KY', 'CHI_TIEU', 'SO_LIEU_DU_AN', 'VIET_TAY', 'KE_HOACH_KY_SAU');

-- CreateEnum
CREATE TYPE "PeriodicReportStatus" AS ENUM ('CHUA_LAP', 'NHAP', 'DA_NOP', 'DA_XEM', 'TRA_LAI');

-- CreateEnum
CREATE TYPE "PeriodicReportCommentKind" AS ENUM ('NHAN_XET', 'TRA_LAI');

-- CreateTable
CREATE TABLE "ReportTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subjectType" "PeriodicReportSubject" NOT NULL,
    "cycle" "PeriodicReportCycle" NOT NULL,
    "dueDay" INTEGER NOT NULL,
    "dueTime" TEXT NOT NULL DEFAULT '17:00',
    "reviewWaitDays" INTEGER NOT NULL DEFAULT 3,
    "appliesTo" JSONB NOT NULL DEFAULT '{}',
    "recipients" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportTemplateSection" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "kind" "ReportSectionKind" NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB,

    CONSTRAINT "ReportTemplateSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodicReport" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "periodKey" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "subjectType" "PeriodicReportSubject" NOT NULL,
    "subjectId" UUID NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "authorId" UUID NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "PeriodicReportStatus" NOT NULL DEFAULT 'CHUA_LAP',
    "submittedAt" TIMESTAMP(3),
    "firstSubmittedAt" TIMESTAMP(3),
    "late" BOOLEAN NOT NULL DEFAULT false,
    "autoSnapshot" JSONB,
    "autoCalculatedAt" TIMESTAMP(3),
    "manualContent" JSONB NOT NULL DEFAULT '{}',
    "nextPlanItems" JSONB NOT NULL DEFAULT '[]',
    "viewedById" UUID,
    "viewedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "returnedById" UUID,
    "returnedAt" TIMESTAMP(3),
    "returnCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PeriodicReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodicReportRecipient" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "viewedAt" TIMESTAMP(3),

    CONSTRAINT "PeriodicReportRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodicReportComment" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "kind" "PeriodicReportCommentKind" NOT NULL DEFAULT 'NHAN_XET',
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeriodicReportComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodicReportFile" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeriodicReportFile_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN "periodicReportId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "ReportTemplate_code_key" ON "ReportTemplate"("code");

-- CreateIndex
CREATE INDEX "ReportTemplate_subjectType_enabled_idx" ON "ReportTemplate"("subjectType", "enabled");

-- CreateIndex
CREATE INDEX "ReportTemplateSection_templateId_sortOrder_idx" ON "ReportTemplateSection"("templateId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodicReport_templateId_subjectType_subjectId_periodFrom_periodTo_key"
    ON "PeriodicReport"("templateId", "subjectType", "subjectId", "periodFrom", "periodTo");

-- CreateIndex
CREATE INDEX "PeriodicReport_authorId_status_idx" ON "PeriodicReport"("authorId", "status");

-- CreateIndex
CREATE INDEX "PeriodicReport_subjectType_orgUnitId_periodFrom_periodTo_idx"
    ON "PeriodicReport"("subjectType", "orgUnitId", "periodFrom", "periodTo");

-- CreateIndex
CREATE INDEX "PeriodicReport_projectId_idx" ON "PeriodicReport"("projectId");

-- CreateIndex
CREATE INDEX "PeriodicReport_dueAt_idx" ON "PeriodicReport"("dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodicReportRecipient_reportId_userId_key" ON "PeriodicReportRecipient"("reportId", "userId");

-- CreateIndex
CREATE INDEX "PeriodicReportRecipient_userId_idx" ON "PeriodicReportRecipient"("userId");

-- CreateIndex
CREATE INDEX "PeriodicReportComment_reportId_createdAt_idx" ON "PeriodicReportComment"("reportId", "createdAt");

-- CreateIndex
CREATE INDEX "PeriodicReportFile_reportId_idx" ON "PeriodicReportFile"("reportId");

-- CreateIndex
CREATE INDEX "WorkTask_periodicReportId_idx" ON "WorkTask"("periodicReportId");

-- AddForeignKey
ALTER TABLE "ReportTemplate" ADD CONSTRAINT "ReportTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportTemplateSection" ADD CONSTRAINT "ReportTemplateSection_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ReportTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ReportTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_viewedById_fkey" FOREIGN KEY ("viewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReport" ADD CONSTRAINT "PeriodicReport_returnedById_fkey" FOREIGN KEY ("returnedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportRecipient" ADD CONSTRAINT "PeriodicReportRecipient_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "PeriodicReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportRecipient" ADD CONSTRAINT "PeriodicReportRecipient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportComment" ADD CONSTRAINT "PeriodicReportComment_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "PeriodicReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportComment" ADD CONSTRAINT "PeriodicReportComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportFile" ADD CONSTRAINT "PeriodicReportFile_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "PeriodicReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeriodicReportFile" ADD CONSTRAINT "PeriodicReportFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_periodicReportId_fkey" FOREIGN KEY ("periodicReportId") REFERENCES "PeriodicReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;
