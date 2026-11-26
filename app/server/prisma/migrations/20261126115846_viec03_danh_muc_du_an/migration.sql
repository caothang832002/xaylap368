-- CreateEnum
CREATE TYPE "OrgUnitType" AS ENUM ('PHAP_NHAN', 'CHI_NHANH', 'PHONG', 'BAN_CHI_HUY');

-- CreateEnum
CREATE TYPE "PartnerRole" AS ENUM ('CHU_DAU_TU', 'BAN_QUAN_LY', 'TU_VAN', 'THANH_VIEN_LIEN_DANH', 'THAU_PHU', 'NHA_CUNG_CAP', 'NGAN_HANG');

-- CreateEnum
CREATE TYPE "FundingSource" AS ENUM ('DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP');

-- CreateEnum
CREATE TYPE "WorkGrade" AS ENUM ('DAC_BIET', 'I', 'II', 'III', 'IV');

-- CreateEnum
CREATE TYPE "WbsKind" AS ENUM ('HANG_MUC', 'CAU', 'DUONG', 'TRU', 'MO', 'NHIP', 'DOAN_TUYEN', 'CAU_KIEN', 'KHAC');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "fundingSource" "FundingSource",
ADD COLUMN     "investmentDecisionDate" DATE,
ADD COLUMN     "investorId" UUID,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "pmuId" UUID,
ADD COLUMN     "supervisorId" UUID,
ADD COLUMN     "workGrade" "WorkGrade",
ADD COLUMN     "workType" TEXT;

-- CreateTable
CREATE TABLE "OrgUnit" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "OrgUnitType" NOT NULL,
    "parentId" UUID,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Partner" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxCode" TEXT,
    "roles" "PartnerRole"[],
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "address" TEXT,
    "mergedIntoId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidPackage" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "selectionMethod" TEXT,
    "hsmtApprovedDate" DATE,
    "hsmtIssuedDate" DATE,
    "bidClosingDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WbsNode" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "parentId" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "WbsKind" NOT NULL,
    "chainageFromM" INTEGER,
    "chainageToM" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WbsNode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgUnit_code_key" ON "OrgUnit"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Partner_code_key" ON "Partner"("code");

-- CreateIndex
CREATE INDEX "Partner_taxCode_idx" ON "Partner"("taxCode");

-- CreateIndex
CREATE UNIQUE INDEX "BidPackage_projectId_code_key" ON "BidPackage"("projectId", "code");

-- CreateIndex
CREATE INDEX "WbsNode_projectId_idx" ON "WbsNode"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "WbsNode_projectId_parentId_code_key" ON "WbsNode"("projectId", "parentId", "code");

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "OrgUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_investorId_fkey" FOREIGN KEY ("investorId") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_pmuId_fkey" FOREIGN KEY ("pmuId") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "Partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidPackage" ADD CONSTRAINT "BidPackage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WbsNode" ADD CONSTRAINT "WbsNode_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WbsNode" ADD CONSTRAINT "WbsNode_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "WbsNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
