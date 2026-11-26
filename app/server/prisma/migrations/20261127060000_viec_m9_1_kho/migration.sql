-- Việc M9-1 (docs/45): danh mục vật tư, kho, phiếu kho, sổ kho.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'THU_KHO';
ALTER TYPE "Role" ADD VALUE 'PHONG_VAT_TU';

-- CreateEnum
CREATE TYPE "WarehouseKind" AS ENUM ('CONG_TY', 'CONG_TRINH');

-- CreateEnum
CREATE TYPE "StockValuation" AS ENUM ('BINH_QUAN_GIA_QUYEN');

-- CreateEnum
CREATE TYPE "StockVoucherKind" AS ENUM ('PHIEU_NHAP', 'PHIEU_XUAT', 'PHIEU_HOAN', 'DIEU_CHUYEN', 'KIEM_KE', 'DIEU_CHINH');

-- CreateEnum
CREATE TYPE "StockVoucherStatus" AS ENUM ('NHAP', 'DA_GHI_SO');

-- CreateEnum
CREATE TYPE "StockIssueTarget" AS ENUM ('HANG_MUC', 'TO_DOI', 'THAU_PHU');

-- CreateTable
CREATE TABLE "Material" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "group" TEXT,
    "altUnit" TEXT,
    "altFactor" DECIMAL(20,4),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "WarehouseKind" NOT NULL,
    "valuation" "StockValuation" NOT NULL DEFAULT 'BINH_QUAN_GIA_QUYEN',
    "location" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockVoucher" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "warehouseId" UUID NOT NULL,
    "kind" "StockVoucherKind" NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "status" "StockVoucherStatus" NOT NULL DEFAULT 'NHAP',
    "date" DATE NOT NULL,
    "toWarehouseId" UUID,
    "partnerId" UUID,
    "documentRef" TEXT,
    "issueTarget" "StockIssueTarget",
    "wbsNodeId" UUID,
    "crewName" TEXT,
    "subcontractId" UUID,
    "sourceVoucherId" UUID,
    "reason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedById" UUID,
    "postedAt" TIMESTAMP(3),

    CONSTRAINT "StockVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockVoucherLine" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "voucherId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "documentQuantity" DECIMAL(20,4),
    "unitCost" BIGINT,
    "value" BIGINT,
    "bookQuantity" DECIMAL(20,4),
    "lotNumber" TEXT,
    "boqLineKey" UUID,
    "sourceLineId" UUID,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StockVoucherLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "warehouseId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "voucherId" UUID NOT NULL,
    "voucherLineId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "value" BIGINT NOT NULL,
    "seq" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Material_code_key" ON "Material"("code");

-- CreateIndex
CREATE INDEX "Material_group_idx" ON "Material"("group");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_code_key" ON "Warehouse"("code");

-- CreateIndex
CREATE INDEX "Warehouse_projectId_idx" ON "Warehouse"("projectId");

-- CreateIndex
CREATE INDEX "StockVoucher_warehouseId_date_idx" ON "StockVoucher"("warehouseId", "date");

-- CreateIndex
CREATE INDEX "StockVoucher_sourceVoucherId_idx" ON "StockVoucher"("sourceVoucherId");

-- CreateIndex
CREATE UNIQUE INDEX "StockVoucher_warehouseId_kind_seq_key" ON "StockVoucher"("warehouseId", "kind", "seq");

-- CreateIndex
CREATE INDEX "StockVoucherLine_voucherId_idx" ON "StockVoucherLine"("voucherId");

-- CreateIndex
CREATE INDEX "StockVoucherLine_sourceLineId_idx" ON "StockVoucherLine"("sourceLineId");

-- CreateIndex
CREATE INDEX "StockEntry_warehouseId_materialId_idx" ON "StockEntry"("warehouseId", "materialId");

-- CreateIndex
CREATE INDEX "StockEntry_voucherId_idx" ON "StockEntry"("voucherId");

-- CreateIndex
CREATE UNIQUE INDEX "StockEntry_warehouseId_seq_key" ON "StockEntry"("warehouseId", "seq");

-- AddForeignKey
ALTER TABLE "StockVoucherLine" ADD CONSTRAINT "StockVoucherLine_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "StockVoucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
