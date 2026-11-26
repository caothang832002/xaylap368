-- CreateEnum
CREATE TYPE "ContractDirection" AS ENUM ('NHAN_THAU', 'GIAO_THAU');

-- CreateEnum
CREATE TYPE "PriceType" AS ENUM ('TRON_GOI', 'DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN');

-- CreateEnum
CREATE TYPE "RoundingMode" AS ENUM ('HALF_UP', 'DOWN', 'UP');

-- CreateEnum
CREATE TYPE "RegimeStatus" AS ENUM ('CHUA_XAC_DINH', 'DANG_XEM_XET', 'DA_XAC_NHAN');

-- CreateEnum
CREATE TYPE "VersionKind" AS ENUM ('GOC', 'PHU_LUC');

-- CreateEnum
CREATE TYPE "VersionStatus" AS ENUM ('NHAP', 'CHO_KY', 'HIEU_LUC', 'HUY');

-- CreateTable
CREATE TABLE "Contract" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "bidPackageId" UUID,
    "direction" "ContractDirection" NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT,
    "signedDate" DATE NOT NULL,
    "effectiveDate" DATE,
    "partyAId" UUID NOT NULL,
    "partyBId" UUID NOT NULL,
    "value" BIGINT NOT NULL,
    "vatRateBp" INTEGER,
    "durationDays" INTEGER,
    "paymentTerms" TEXT,
    "parentContractId" UUID,
    "roundingMode" "RoundingMode" NOT NULL DEFAULT 'HALF_UP',
    "roundingUnit" BIGINT NOT NULL DEFAULT 1,
    "regimeStatus" "RegimeStatus" NOT NULL DEFAULT 'CHUA_XAC_DINH',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractPart" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceType" "PriceType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContractPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractVersion" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "VersionKind" NOT NULL,
    "number" TEXT,
    "status" "VersionStatus" NOT NULL DEFAULT 'NHAP',
    "signedDate" DATE,
    "effectiveDate" DATE,
    "value" BIGINT NOT NULL,
    "note" TEXT,
    "basedOnVersionId" UUID,
    "createdById" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelledReason" TEXT,
    "cancelledDocument" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoqLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "partId" UUID NOT NULL,
    "lineKey" UUID NOT NULL,
    "code" TEXT,
    "description" TEXT NOT NULL,
    "unit" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "wbsNodeId" UUID,
    "isSubcontract" BOOLEAN NOT NULL,
    "parentLineKey" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "section" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoqLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Contract_projectId_idx" ON "Contract"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_projectId_number_key" ON "Contract"("projectId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ContractPart_contractId_code_key" ON "ContractPart"("contractId", "code");

-- CreateIndex
CREATE INDEX "ContractVersion_contractId_status_effectiveDate_idx" ON "ContractVersion"("contractId", "status", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "ContractVersion_contractId_seq_key" ON "ContractVersion"("contractId", "seq");

-- CreateIndex
CREATE INDEX "BoqLine_contractId_lineKey_idx" ON "BoqLine"("contractId", "lineKey");

-- CreateIndex
CREATE UNIQUE INDEX "BoqLine_versionId_lineKey_key" ON "BoqLine"("versionId", "lineKey");

-- CreateIndex
CREATE INDEX "Attachment_entityType_entityId_idx" ON "Attachment"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_bidPackageId_fkey" FOREIGN KEY ("bidPackageId") REFERENCES "BidPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_partyAId_fkey" FOREIGN KEY ("partyAId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_partyBId_fkey" FOREIGN KEY ("partyBId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_parentContractId_fkey" FOREIGN KEY ("parentContractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractPart" ADD CONSTRAINT "ContractPart_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractVersion" ADD CONSTRAINT "ContractVersion_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLine" ADD CONSTRAINT "BoqLine_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLine" ADD CONSTRAINT "BoqLine_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ContractVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLine" ADD CONSTRAINT "BoqLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "ContractPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoqLine" ADD CONSTRAINT "BoqLine_wbsNodeId_fkey" FOREIGN KEY ("wbsNodeId") REFERENCES "WbsNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
