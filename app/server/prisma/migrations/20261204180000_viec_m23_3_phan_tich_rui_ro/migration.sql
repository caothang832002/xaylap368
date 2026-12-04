-- Việc M23-3 (docs/56 mục 3.3, 4.2): phân tích rủi ro công việc có phiên bản, bước công việc, mẫu dùng lại cấp công ty.

-- CreateEnum
CREATE TYPE "JhaStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'HET_HIEU_LUC');

-- CreateTable
CREATE TABLE "JobHazardAnalysis" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "previousId" UUID,
    "workTypeId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "description" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "crewId" UUID,
    "partnerId" UUID,
    "templateId" UUID,
    "status" "JhaStatus" NOT NULL DEFAULT 'NHAP',
    "residualLevel" TEXT,
    "needsSenior" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnedById" UUID,
    "returnedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobHazardAnalysis_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "JobHazardAnalysis_dates_check" CHECK ("fromDate" <= "toDate")
);

-- CreateTable
CREATE TABLE "JhaStep" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "jhaId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "step" TEXT NOT NULL,
    "hazardIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "hazardText" TEXT,
    "likelihoodBefore" INTEGER NOT NULL,
    "consequenceBefore" INTEGER NOT NULL,
    "controls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "likelihoodAfter" INTEGER,
    "consequenceAfter" INTEGER,
    "responsible" TEXT,

    CONSTRAINT "JhaStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JhaTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "workTypeId" UUID,
    "description" TEXT,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "sourceJhaId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JhaTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobHazardAnalysis_projectId_seq_version_key" ON "JobHazardAnalysis"("projectId", "seq", "version");
CREATE INDEX "JobHazardAnalysis_projectId_status_idx" ON "JobHazardAnalysis"("projectId", "status");
CREATE INDEX "JobHazardAnalysis_workTypeId_idx" ON "JobHazardAnalysis"("workTypeId");
CREATE INDEX "JhaStep_jhaId_idx" ON "JhaStep"("jhaId");
CREATE UNIQUE INDEX "JhaTemplate_code_key" ON "JhaTemplate"("code");

-- AddForeignKey
ALTER TABLE "JhaStep" ADD CONSTRAINT "JhaStep_jhaId_fkey" FOREIGN KEY ("jhaId") REFERENCES "JobHazardAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
