-- Việc M16-2 (docs/51 mục M16.3, M16.4; MIX-02, EQP-04): phiếu cân, vé giao duy nhất, nhận ở công trường, nguồn chi phí TRAM_TRON,
-- khoản cấp hộ từ vé giao cho thầu phụ.

-- AlterEnum
ALTER TYPE "CostEntrySource" ADD VALUE 'TRAM_TRON';

-- CreateEnum
CREATE TYPE "WeighTicketSource" AS ENUM ('NHAP_TAY', 'TEP_CAN');

-- CreateEnum
CREATE TYPE "DeliveryTicketStatus" AS ENUM ('DA_XUAT', 'DA_NHAN', 'NHAN_THIEU', 'HUY');

-- CreateEnum
CREATE TYPE "DeliveryRejectReason" AS ENUM ('TRA_VE', 'HONG', 'QUA_GIO', 'KHAC');

-- AlterTable
ALTER TABLE "PaymentDeduction" ADD COLUMN "deliveryTicketId" UUID;

-- CreateTable
CREATE TABLE "WeighTicket" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "scaleMachineId" UUID NOT NULL,
    "vehicleMachineId" UUID,
    "vehiclePlate" TEXT,
    "carrierId" UUID,
    "materialId" UUID,
    "grossQuantity" DECIMAL(20,4) NOT NULL,
    "tareQuantity" DECIMAL(20,4) NOT NULL,
    "netQuantity" DECIMAL(20,4) NOT NULL,
    "inAt" TIMESTAMP(3),
    "outAt" TIMESTAMP(3),
    "source" "WeighTicketSource" NOT NULL DEFAULT 'NHAP_TAY',
    "usedByKind" TEXT,
    "usedById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeighTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryTicket" (
    "id" UUID NOT NULL,
    "plantId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "clientKey" TEXT,
    "designCode" TEXT NOT NULL,
    "unit" "MixProductUnit" NOT NULL,
    "vehicleMachineId" UUID,
    "vehiclePlate" TEXT,
    "driverWorkerId" UUID,
    "driverName" TEXT,
    "weighTicketId" UUID,
    "departedAt" TIMESTAMP(3) NOT NULL,
    "issueDay" DATE NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "projectId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "location" TEXT,
    "boqLineKey" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "receivedQuantity" DECIMAL(20,4),
    "rejectedQuantity" DECIMAL(20,4),
    "rejectReason" "DeliveryRejectReason",
    "rejectNote" TEXT,
    "receivedById" UUID,
    "receivedAt" TIMESTAMP(3),
    "receivedDay" DATE,
    "sampleCode" TEXT,
    "subcontractId" UUID,
    "status" "DeliveryTicketStatus" NOT NULL DEFAULT 'DA_XUAT',
    "cancelReason" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryTicketBatch" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,

    CONSTRAINT "DeliveryTicketBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentDeduction_deliveryTicketId_idx" ON "PaymentDeduction"("deliveryTicketId");

-- CreateIndex
CREATE UNIQUE INDEX "WeighTicket_scaleMachineId_number_key" ON "WeighTicket"("scaleMachineId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryTicket_weighTicketId_key" ON "DeliveryTicket"("weighTicketId");

-- CreateIndex
CREATE INDEX "DeliveryTicket_projectId_status_idx" ON "DeliveryTicket"("projectId", "status");

-- CreateIndex
CREATE INDEX "DeliveryTicket_plantId_issueDay_idx" ON "DeliveryTicket"("plantId", "issueDay");

-- CreateIndex
CREATE INDEX "DeliveryTicket_subcontractId_idx" ON "DeliveryTicket"("subcontractId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryTicket_plantId_number_key" ON "DeliveryTicket"("plantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryTicket_plantId_clientKey_key" ON "DeliveryTicket"("plantId", "clientKey");

-- CreateIndex
CREATE INDEX "DeliveryTicketBatch_batchId_idx" ON "DeliveryTicketBatch"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryTicketBatch_ticketId_batchId_key" ON "DeliveryTicketBatch"("ticketId", "batchId");

-- AddForeignKey
ALTER TABLE "DeliveryTicket" ADD CONSTRAINT "DeliveryTicket_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "MixingPlant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryTicket" ADD CONSTRAINT "DeliveryTicket_weighTicketId_fkey" FOREIGN KEY ("weighTicketId") REFERENCES "WeighTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryTicketBatch" ADD CONSTRAINT "DeliveryTicketBatch_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "DeliveryTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryTicketBatch" ADD CONSTRAINT "DeliveryTicketBatch_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "MixBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
