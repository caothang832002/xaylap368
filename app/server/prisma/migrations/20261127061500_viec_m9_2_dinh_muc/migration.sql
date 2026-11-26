-- Việc M9-2 (docs/45): định mức vật tư theo dòng BOQ, ngưỡng cảnh báo vượt định mức.

-- CreateEnum
CREATE TYPE "StockNormBasis" AS ENUM ('NHAT_KY_XAC_NHAN', 'KHOI_LUONG_HOP_DONG');

-- AlterTable
ALTER TABLE "StockVoucher" ADD COLUMN     "overNormApprovedById" UUID,
ADD COLUMN     "overNormApprovedAt" TIMESTAMP(3),
ADD COLUMN     "overNormNote" TEXT;

-- AlterTable
ALTER TABLE "StockVoucherLine" ADD COLUMN     "normLevel" INTEGER,
ADD COLUMN     "normAllowed" DECIMAL(20,4),
ADD COLUMN     "normCumulative" DECIMAL(20,4);

-- CreateTable
CREATE TABLE "MaterialNorm" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "lineKey" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "rate" DECIMAL(20,6) NOT NULL,
    "source" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialNorm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockNormSetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "warnBp" INTEGER NOT NULL DEFAULT 10000,
    "approveBp" INTEGER NOT NULL DEFAULT 10500,
    "basis" "StockNormBasis" NOT NULL DEFAULT 'NHAT_KY_XAC_NHAN',
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockNormSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialNorm_contractId_lineKey_idx" ON "MaterialNorm"("contractId", "lineKey");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialNorm_versionId_lineKey_materialId_key" ON "MaterialNorm"("versionId", "lineKey", "materialId");

-- CreateIndex
CREATE UNIQUE INDEX "StockNormSetting_projectId_key" ON "StockNormSetting"("projectId");
