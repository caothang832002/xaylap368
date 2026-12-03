-- M21-7 (docs/54 mục 3.6, 4.8): hao hụt cho phép và kiểm kê hiện trường.

-- CreateTable
CREATE TABLE "MaterialLossAllowance" (
    "id" UUID NOT NULL,
    "materialId" UUID,
    "materialGroup" TEXT,
    "allowanceBp" INTEGER NOT NULL,
    "normIncludesLoss" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" DATE NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialLossAllowance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MaterialLossAllowance_target_check" CHECK (("materialId" IS NULL) <> ("materialGroup" IS NULL)),
    CONSTRAINT "MaterialLossAllowance_bp_check" CHECK ("allowanceBp" >= 0 AND "allowanceBp" <= 10000)
);

-- CreateTable
CREATE TABLE "SiteMaterialCount" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "materialId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteMaterialCount_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SiteMaterialCount_quantity_check" CHECK ("quantity" >= 0)
);

-- CreateIndex
CREATE INDEX "MaterialLossAllowance_materialId_idx" ON "MaterialLossAllowance"("materialId");

-- CreateIndex
CREATE INDEX "MaterialLossAllowance_materialGroup_idx" ON "MaterialLossAllowance"("materialGroup");

-- CreateIndex
CREATE INDEX "SiteMaterialCount_projectId_materialId_date_idx" ON "SiteMaterialCount"("projectId", "materialId", "date");
