-- M17-1 (docs/51 mục M17.3, M17.5): vai trò phòng kế hoạch – đấu thầu; kho hồ sơ năng lực (danh mục toàn công ty, không lọc phạm vi dự án).

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'PHONG_KE_HOACH';

-- CreateEnum
CREATE TYPE "ReferenceProjectRole" AS ENUM ('THAU_CHINH', 'THANH_VIEN_LIEN_DANH', 'THAU_PHU');

-- CreateEnum
CREATE TYPE "ReferenceProjectStatus" AS ENUM ('DANG_THI_CONG', 'HOAN_THANH');

-- CreateTable
CREATE TABLE "ReferenceProject" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "investorId" UUID,
    "investorName" TEXT,
    "workType" TEXT NOT NULL,
    "workGrade" "WorkGrade",
    "location" TEXT,
    "role" "ReferenceProjectRole" NOT NULL,
    "contractValue" BIGINT NOT NULL,
    "shareValue" BIGINT NOT NULL,
    "startYear" INTEGER,
    "completionYear" INTEGER,
    "status" "ReferenceProjectStatus" NOT NULL,
    "projectId" UUID,
    "usableForBid" BOOLEAN NOT NULL DEFAULT false,
    "usableById" UUID,
    "usableAt" TIMESTAMP(3),
    "usableNote" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyCertificate" (
    "id" UUID NOT NULL,
    "certType" TEXT NOT NULL,
    "field" TEXT,
    "grade" TEXT,
    "number" TEXT NOT NULL,
    "issuer" TEXT,
    "issuedDate" DATE,
    "expiryDate" DATE,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialYear" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "audited" BOOLEAN NOT NULL DEFAULT false,
    "revenue" BIGINT,
    "profitAfterTax" BIGINT,
    "totalAssets" BIGINT,
    "liabilities" BIGINT,
    "equity" BIGINT,
    "currentAssets" BIGINT,
    "currentLiabilities" BIGINT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CapabilityFile" (
    "id" UUID NOT NULL,
    "ownerType" TEXT NOT NULL,
    "ownerId" UUID NOT NULL,
    "fileGroup" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CapabilityFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceProject_code_key" ON "ReferenceProject"("code");

-- CreateIndex
CREATE INDEX "ReferenceProject_workType_status_idx" ON "ReferenceProject"("workType", "status");

-- CreateIndex
CREATE INDEX "ReferenceProject_projectId_idx" ON "ReferenceProject"("projectId");

-- CreateIndex
CREATE INDEX "CompanyCertificate_expiryDate_idx" ON "CompanyCertificate"("expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialYear_year_key" ON "FinancialYear"("year");

-- CreateIndex
CREATE INDEX "CapabilityFile_ownerType_ownerId_idx" ON "CapabilityFile"("ownerType", "ownerId");
