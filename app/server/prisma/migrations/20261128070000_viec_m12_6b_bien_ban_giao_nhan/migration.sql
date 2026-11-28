-- Việc M12-6b (docs/48 mục 10, 17): biên bản giao nhận hàng giao thẳng công trình.

-- CreateEnum
CREATE TYPE "DeliveryNoteStatus" AS ENUM ('NHAP', 'DA_XAC_NHAN', 'HUY');

-- CreateTable
CREATE TABLE "DeliveryNote" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "purchaseOrderId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "DeliveryNoteStatus" NOT NULL DEFAULT 'NHAP',
    "documentRef" TEXT,
    "location" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "DeliveryNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryNoteLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "purchaseOrderLineId" UUID NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DeliveryNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryNote_projectId_seq_key" ON "DeliveryNote"("projectId", "seq");

-- CreateIndex
CREATE INDEX "DeliveryNote_purchaseOrderId_idx" ON "DeliveryNote"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "DeliveryNoteLine_noteId_idx" ON "DeliveryNoteLine"("noteId");

-- CreateIndex
CREATE INDEX "DeliveryNoteLine_purchaseOrderLineId_idx" ON "DeliveryNoteLine"("purchaseOrderLineId");

-- AddForeignKey
ALTER TABLE "DeliveryNoteLine" ADD CONSTRAINT "DeliveryNoteLine_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "DeliveryNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
