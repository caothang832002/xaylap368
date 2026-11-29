-- Việc M16-2 (docs/51 mục M16.3, M16.4; MIX-02, EQP-04): phiếu cân, vé giao duy nhất, nhận ở công trường, nguồn chi phí TRAM_TRON,
-- khoản cấp hộ thầu phụ từ vé giao.

-- AlterEnum
ALTER TYPE "CostEntrySource" ADD VALUE 'TRAM_TRON';

-- AlterTable
ALTER TABLE "PaymentDeduction" ADD COLUMN "deliveryTicketId" UUID;
CREATE INDEX "PaymentDeduction_deliveryTicketId_idx" ON "PaymentDeduction"("deliveryTicketId");

-- CreateEnum
CREATE TYPE "WeighTicketSource" AS ENUM ('NHAP_TAY', 'TEP_CAN');

-- CreateEnum
CREATE TYPE "DeliveryTicketStatus" AS ENUM ('DA_XUAT', 'DA_NHAN', 'NHAN_THIEU', 'HUY');

-- CreateTable
CREATE TABLE "WeighTicket" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "scaleMachineId" UUID NOT NULL,
    "plantId" UUID,
    "machineId" UUID,
    "plateNumber" TEXT,
    "carrierPartnerId" UUID,
    "materialId" UUID,
    "grossQuantity" DECIMAL(20,4) NOT NULL,
    "tareQuantity" DECIMAL(20,4) NOT NULL,
    "netQuantity" DECIMAL(20,4) NOT NULL,
    "weighedInAt" TIMESTAMP(3) NOT NULL,
    "weighedOutAt" TIMESTAMP(3),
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
    "seq" INTEGER,
    "mixDesignId" UUID NOT NULL,
    "designCode" TEXT NOT NULL,
    "projectId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "location" TEXT,
    "boqLineKey" UUID,
    "machineId" UUID,
    "plateNumber" TEXT,
    "driverWorkerId" UUID,
    "driverName" TEXT,
    "weighTicketId" UUID,
    "departedAt" TIMESTAMP(3) NOT NULL,
    "departDay" DATE NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "issuedQuantity" DECIMAL(20,4) NOT NULL,
    "receivedQuantity" DECIMAL(20,4),
    "rejectedQuantity" DECIMAL(20,4),
    "rejectReason" TEXT,
    "rejectNote" TEXT,
    "receivedById" UUID,
    "receivedAt" TIMESTAMP(3),
    "receivedDay" DATE,
    "sampleCode" TEXT,
    "subcontractId" UUID,
    "status" "DeliveryTicketStatus" NOT NULL DEFAULT 'DA_XUAT',
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryTicketBatch" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DeliveryTicketBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WeighTicket_scaleMachineId_number_key" ON "WeighTicket"("scaleMachineId", "number");
CREATE INDEX "WeighTicket_usedById_idx" ON "WeighTicket"("usedById");
CREATE UNIQUE INDEX "DeliveryTicket_weighTicketId_key" ON "DeliveryTicket"("weighTicketId");
CREATE UNIQUE INDEX "DeliveryTicket_plantId_number_key" ON "DeliveryTicket"("plantId", "number");
CREATE INDEX "DeliveryTicket_projectId_status_idx" ON "DeliveryTicket"("projectId", "status");
CREATE INDEX "DeliveryTicket_plantId_departDay_idx" ON "DeliveryTicket"("plantId", "departDay");
CREATE INDEX "DeliveryTicket_subcontractId_idx" ON "DeliveryTicket"("subcontractId");
CREATE UNIQUE INDEX "DeliveryTicketBatch_ticketId_batchId_key" ON "DeliveryTicketBatch"("ticketId", "batchId");
CREATE INDEX "DeliveryTicketBatch_batchId_idx" ON "DeliveryTicketBatch"("batchId");
CREATE INDEX "DeliveryTicketBatch_projectId_idx" ON "DeliveryTicketBatch"("projectId");

-- AddForeignKey
ALTER TABLE "DeliveryTicketBatch" ADD CONSTRAINT "DeliveryTicketBatch_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "DeliveryTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
