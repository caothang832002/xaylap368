-- Việc M16-1 (docs/51 mục M16.3, M16.4, M16.5; MIX-01): vai trò trưởng trạm, trạm trộn, cấp phối có phiên bản, đơn giá chuyển nội bộ,
-- mẻ trộn và thành phần thực cân.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'TRAM_TRUONG';

-- CreateEnum
CREATE TYPE "MixDesignStatus" AS ENUM ('NHAP', 'DA_DUYET', 'HET_HIEU_LUC');

-- CreateEnum
CREATE TYPE "MixProductUnit" AS ENUM ('M3', 'TAN');

-- CreateEnum
CREATE TYPE "MixBatchSource" AS ENUM ('NHAP_TAY', 'TEP_TRAM');

-- CreateEnum
CREATE TYPE "MixBatchStatus" AS ENUM ('BINH_THUONG', 'CAN_XU_LY', 'DA_XU_LY');

-- CreateTable
CREATE TABLE "MixingPlant" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productKind" TEXT NOT NULL,
    "locationText" TEXT,
    "warehouseId" UUID NOT NULL,
    "scaleMachineId" UUID,
    "managerId" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MixingPlant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixDesign" (
    "id" UUID NOT NULL,
    "plantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "unit" "MixProductUnit" NOT NULL,
    "status" "MixDesignStatus" NOT NULL DEFAULT 'NHAP',
    "approvalRef" TEXT,
    "approvalDate" DATE,
    "approvalParty" TEXT,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MixDesign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixDesignComponent" (
    "id" UUID NOT NULL,
    "mixDesignId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantityPerUnit" DECIMAL(20,4) NOT NULL,
    "toleranceBp" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MixDesignComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixTransferPrice" (
    "id" UUID NOT NULL,
    "plantId" UUID NOT NULL,
    "designCode" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MixTransferPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixBatch" (
    "id" UUID NOT NULL,
    "plantId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "mixedAt" TIMESTAMP(3) NOT NULL,
    "mixDay" DATE NOT NULL,
    "mixDesignId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "moisture" DECIMAL(10,4),
    "source" "MixBatchSource" NOT NULL DEFAULT 'NHAP_TAY',
    "status" "MixBatchStatus" NOT NULL DEFAULT 'BINH_THUONG',
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMP(3),
    "consumptionVoucherId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MixBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MixBatchComponent" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "targetQuantity" DECIMAL(20,4) NOT NULL,
    "actualQuantity" DECIMAL(20,4) NOT NULL,
    "lotNumber" TEXT,
    "toleranceBp" INTEGER,
    "deviationBp" INTEGER,
    "exceeded" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MixBatchComponent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MixingPlant_code_key" ON "MixingPlant"("code");

-- CreateIndex
CREATE INDEX "MixDesign_plantId_code_status_idx" ON "MixDesign"("plantId", "code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MixDesign_plantId_code_version_key" ON "MixDesign"("plantId", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "MixDesignComponent_mixDesignId_materialId_key" ON "MixDesignComponent"("mixDesignId", "materialId");

-- CreateIndex
CREATE INDEX "MixTransferPrice_plantId_designCode_effectiveFrom_idx" ON "MixTransferPrice"("plantId", "designCode", "effectiveFrom");

-- CreateIndex
CREATE INDEX "MixBatch_plantId_status_idx" ON "MixBatch"("plantId", "status");

-- CreateIndex
CREATE INDEX "MixBatch_consumptionVoucherId_idx" ON "MixBatch"("consumptionVoucherId");

-- CreateIndex
CREATE UNIQUE INDEX "MixBatch_plantId_mixDay_number_key" ON "MixBatch"("plantId", "mixDay", "number");

-- CreateIndex
CREATE INDEX "MixBatchComponent_batchId_idx" ON "MixBatchComponent"("batchId");

-- AddForeignKey
ALTER TABLE "MixDesign" ADD CONSTRAINT "MixDesign_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "MixingPlant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixDesignComponent" ADD CONSTRAINT "MixDesignComponent_mixDesignId_fkey" FOREIGN KEY ("mixDesignId") REFERENCES "MixDesign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixTransferPrice" ADD CONSTRAINT "MixTransferPrice_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "MixingPlant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixBatch" ADD CONSTRAINT "MixBatch_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "MixingPlant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixBatch" ADD CONSTRAINT "MixBatch_mixDesignId_fkey" FOREIGN KEY ("mixDesignId") REFERENCES "MixDesign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MixBatchComponent" ADD CONSTRAINT "MixBatchComponent_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MixBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
