-- Việc M21-2 (docs/54 mục 3.2, 4.1): kế hoạch sản lượng dự án (phiên bản, duyệt qua M14 loại KE_HOACH_SAN_LUONG) và mục tiêu sản lượng công ty.

-- CreateEnum
CREATE TYPE "OutputPlanStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'HUY');

-- CreateEnum
CREATE TYPE "CompanyOutputTargetStatus" AS ENUM ('NHAP', 'DA_DUYET', 'HUY');

-- CreateTable
CREATE TABLE "OutputPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "OutputPlanStatus" NOT NULL DEFAULT 'NHAP',
    "effectiveDate" DATE NOT NULL,
    "reason" TEXT,
    "basisChangeId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutputPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutputPlanLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "month" INTEGER NOT NULL,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "quantity" DECIMAL(20,4),
    "amount" BIGINT NOT NULL,
    "crewId" UUID,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OutputPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyOutputTarget" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER,
    "amount" BIGINT NOT NULL,
    "status" "CompanyOutputTargetStatus" NOT NULL DEFAULT 'NHAP',
    "note" TEXT,
    "createdById" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyOutputTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutputPlan_projectId_contractId_year_version_key" ON "OutputPlan"("projectId", "contractId", "year", "version");

-- CreateIndex
CREATE INDEX "OutputPlan_projectId_year_status_idx" ON "OutputPlan"("projectId", "year", "status");

-- CreateIndex
CREATE INDEX "OutputPlan_contractId_idx" ON "OutputPlan"("contractId");

-- CreateIndex
CREATE INDEX "OutputPlanLine_planId_month_idx" ON "OutputPlanLine"("planId", "month");

-- CreateIndex
CREATE INDEX "OutputPlanLine_projectId_idx" ON "OutputPlanLine"("projectId");

-- CreateIndex
CREATE INDEX "OutputPlanLine_boqLineKey_idx" ON "OutputPlanLine"("boqLineKey");

-- CreateIndex
CREATE INDEX "CompanyOutputTarget_year_status_idx" ON "CompanyOutputTarget"("year", "status");

-- AddForeignKey
ALTER TABLE "OutputPlanLine" ADD CONSTRAINT "OutputPlanLine_planId_fkey" FOREIGN KEY ("planId") REFERENCES "OutputPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
