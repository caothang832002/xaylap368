-- M8-10 (docs/58 mục G.2): cổng nhà cung cấp — vai trò ngoài NHA_CUNG_CAP, cờ supplierPayables (mặc định tắt),
-- xác nhận đơn mua của nhà cung cấp, lịch giao do nhà cung cấp đề xuất.
ALTER TYPE "Role" ADD VALUE 'NHA_CUNG_CAP';

ALTER TABLE "ExternalAccessSetting" ADD COLUMN "supplierPayables" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PurchaseOrder" ADD COLUMN "supplierConfirmedAt" TIMESTAMP(3);
ALTER TABLE "PurchaseOrder" ADD COLUMN "supplierConfirmedById" UUID;
ALTER TABLE "PurchaseOrder" ADD COLUMN "supplierConfirmNote" TEXT;

-- CreateEnum
CREATE TYPE "DeliveryPlanStatus" AS ENUM ('DE_XUAT', 'CHAP_NHAN', 'TU_CHOI');

-- CreateTable
CREATE TABLE "PurchaseOrderDeliveryPlan" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "status" "DeliveryPlanStatus" NOT NULL DEFAULT 'DE_XUAT',
    "note" TEXT,
    "proposedById" UUID,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "PurchaseOrderDeliveryPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderDeliveryPlanLine" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "orderLineId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "PurchaseOrderDeliveryPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrderDeliveryPlan_orderId_seq_key" ON "PurchaseOrderDeliveryPlan"("orderId", "seq");
CREATE INDEX "PurchaseOrderDeliveryPlan_projectId_idx" ON "PurchaseOrderDeliveryPlan"("projectId");
CREATE UNIQUE INDEX "PurchaseOrderDeliveryPlanLine_planId_orderLineId_key" ON "PurchaseOrderDeliveryPlanLine"("planId", "orderLineId");
CREATE INDEX "PurchaseOrderDeliveryPlanLine_orderLineId_idx" ON "PurchaseOrderDeliveryPlanLine"("orderLineId");

-- AddForeignKey
ALTER TABLE "PurchaseOrderDeliveryPlan" ADD CONSTRAINT "PurchaseOrderDeliveryPlan_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderDeliveryPlanLine" ADD CONSTRAINT "PurchaseOrderDeliveryPlanLine_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PurchaseOrderDeliveryPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
