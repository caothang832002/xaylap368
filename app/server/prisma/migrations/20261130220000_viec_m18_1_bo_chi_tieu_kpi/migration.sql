-- Việc M18-1 (docs/51 mục M18.3–M18.5): bộ chỉ tiêu KPI dự án và đơn vị.
-- Chỉ tiêu tự động khai trong mã; KpiDefinition chỉ giữ chỉ tiêu nhập tay. KpiScorecard có projectId tùy chọn (bộ đơn vị) và miễn lớp lọc phạm vi.

-- CreateEnum
CREATE TYPE "KpiObjectKind" AS ENUM ('DU_AN', 'DON_VI');

-- CreateEnum
CREATE TYPE "KpiPeriodKind" AS ENUM ('THANG', 'QUY', 'NAM');

-- CreateEnum
CREATE TYPE "KpiScorecardStatus" AS ENUM ('NHAP', 'DANG_THEO_DOI', 'CHO_DUYET', 'DA_DUYET');

-- CreateTable
CREATE TABLE "KpiDefinition" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "appliesTo" "KpiObjectKind"[],
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiTemplate" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "objectKind" "KpiObjectKind" NOT NULL,
    "lines" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiScorecard" (
    "id" UUID NOT NULL,
    "objectKind" "KpiObjectKind" NOT NULL,
    "projectId" UUID,
    "orgUnitId" UUID,
    "periodKind" "KpiPeriodKind" NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "status" "KpiScorecardStatus" NOT NULL DEFAULT 'NHAP',
    "templateId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "totalScore" DECIMAL(12,4),

    CONSTRAINT "KpiScorecard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KpiScorecardLine" (
    "id" UUID NOT NULL,
    "scorecardId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "kpiCode" TEXT NOT NULL,
    "target" BIGINT,
    "weightBp" INTEGER NOT NULL,
    "bands" JSONB NOT NULL,
    "computedValue" BIGINT,
    "computedDetail" JSONB,
    "computedAt" TIMESTAMP(3),
    "manualValue" BIGINT,
    "evidenceNote" TEXT,
    "evidenceAttachmentId" UUID,
    "manualEnteredById" UUID,
    "manualEnteredAt" TIMESTAMP(3),
    "adjustedValue" BIGINT,
    "adjustReason" TEXT,
    "adjustedById" UUID,
    "adjustedAt" TIMESTAMP(3),
    "score" DECIMAL(12,4),

    CONSTRAINT "KpiScorecardLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KpiDefinition_code_key" ON "KpiDefinition"("code");

-- CreateIndex
CREATE INDEX "KpiScorecard_projectId_fromDate_idx" ON "KpiScorecard"("projectId", "fromDate");

-- CreateIndex
CREATE INDEX "KpiScorecard_orgUnitId_fromDate_idx" ON "KpiScorecard"("orgUnitId", "fromDate");

-- CreateIndex
CREATE INDEX "KpiScorecardLine_scorecardId_idx" ON "KpiScorecardLine"("scorecardId");

-- AddForeignKey
ALTER TABLE "KpiScorecard" ADD CONSTRAINT "KpiScorecard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiScorecard" ADD CONSTRAINT "KpiScorecard_orgUnitId_fkey" FOREIGN KEY ("orgUnitId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiScorecardLine" ADD CONSTRAINT "KpiScorecardLine_scorecardId_fkey" FOREIGN KEY ("scorecardId") REFERENCES "KpiScorecard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
