-- Việc M9-3 (docs/45): đề xuất vật tư, duyệt, đơn mua; phiếu nhập theo đơn mua.

-- CreateEnum
CREATE TYPE "RequisitionStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'HUY');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_DONG', 'HUY');

-- AlterTable
ALTER TABLE "StockVoucher" ADD COLUMN     "purchaseOrderId" UUID;

-- AlterTable
ALTER TABLE "StockVoucherLine" ADD COLUMN     "purchaseOrderLineId" UUID;

-- CreateTable
CREATE TABLE "MaterialRequisition" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "status" "RequisitionStatus" NOT NULL DEFAULT 'NHAP',
    "date" DATE NOT NULL,
    "note" TEXT,
    "reason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "MaterialRequisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaterialRequisitionLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requisitionId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "approvedQuantity" DECIMAL(20,4),
    "neededDate" DATE,
    "wbsNodeId" UUID,
    "boqLineKey" UUID,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MaterialRequisitionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'NHAP',
    "date" DATE NOT NULL,
    "supplierId" UUID NOT NULL,
    "vatRateBp" INTEGER,
    "subtotal" BIGINT NOT NULL,
    "vatAmount" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "paymentTerms" TEXT,
    "deliveryTerms" TEXT,
    "expectedDate" DATE,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unitCost" BIGINT NOT NULL,
    "lineTotal" BIGINT NOT NULL,
    "requisitionLineId" UUID NOT NULL,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockVoucherLine_purchaseOrderLineId_idx" ON "StockVoucherLine"("purchaseOrderLineId");

-- CreateIndex
CREATE UNIQUE INDEX "MaterialRequisition_projectId_seq_key" ON "MaterialRequisition"("projectId", "seq");

-- CreateIndex
CREATE INDEX "MaterialRequisitionLine_requisitionId_idx" ON "MaterialRequisitionLine"("requisitionId");

-- CreateIndex
CREATE INDEX "MaterialRequisitionLine_projectId_materialId_idx" ON "MaterialRequisitionLine"("projectId", "materialId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_supplierId_idx" ON "PurchaseOrder"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_projectId_seq_key" ON "PurchaseOrder"("projectId", "seq");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_orderId_idx" ON "PurchaseOrderLine"("orderId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_requisitionLineId_idx" ON "PurchaseOrderLine"("requisitionLineId");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_projectId_materialId_idx" ON "PurchaseOrderLine"("projectId", "materialId");

-- AddForeignKey
ALTER TABLE "MaterialRequisitionLine" ADD CONSTRAINT "MaterialRequisitionLine_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "MaterialRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
