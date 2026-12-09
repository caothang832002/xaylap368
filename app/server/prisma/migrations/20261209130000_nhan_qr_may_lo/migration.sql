-- Tem QR máy thi công và lô vật tư. Mã QR là chuỗi ngẫu nhiên.
ALTER TABLE "Machine" ADD COLUMN "qrCode" TEXT;
CREATE UNIQUE INDEX "Machine_qrCode_key" ON "Machine"("qrCode");

CREATE TYPE "MachineLabelEventKind" AS ENUM ('CAP_TEM', 'BAN_GIAO', 'GHI_CHU');

CREATE TABLE "MachineLabelEvent" (
    "id" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "kind" "MachineLabelEventKind" NOT NULL,
    "note" TEXT,
    "siteProjectId" UUID,
    "holderName" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MachineLabelEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MachineLabelEvent_machineId_createdAt_idx" ON "MachineLabelEvent"("machineId", "createdAt");
ALTER TABLE "MachineLabelEvent" ADD CONSTRAINT "MachineLabelEvent_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "MaterialLotStatus" AS ENUM ('TON', 'DA_BAN_GIAO', 'HUY');
CREATE TYPE "MaterialLotEventKind" AS ENUM ('NHAP', 'BAN_GIAO', 'KIEM_TRA', 'GHI_CHU');

CREATE TABLE "MaterialLot" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "qrCode" TEXT NOT NULL,
    "lotNumber" TEXT,
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "warehouseId" UUID,
    "receivedOn" DATE NOT NULL,
    "inspectionExpiry" DATE,
    "supplierName" TEXT,
    "status" "MaterialLotStatus" NOT NULL DEFAULT 'TON',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaterialLot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MaterialLot_qrCode_key" ON "MaterialLot"("qrCode");
CREATE UNIQUE INDEX "MaterialLot_projectId_code_key" ON "MaterialLot"("projectId", "code");
CREATE INDEX "MaterialLot_projectId_idx" ON "MaterialLot"("projectId");
CREATE INDEX "MaterialLot_materialId_idx" ON "MaterialLot"("materialId");

CREATE TABLE "MaterialLotEvent" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "kind" "MaterialLotEventKind" NOT NULL,
    "note" TEXT,
    "holderName" TEXT,
    "inspectionExpiry" DATE,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MaterialLotEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MaterialLotEvent_lotId_createdAt_idx" ON "MaterialLotEvent"("lotId", "createdAt");
CREATE INDEX "MaterialLotEvent_projectId_idx" ON "MaterialLotEvent"("projectId");
ALTER TABLE "MaterialLotEvent" ADD CONSTRAINT "MaterialLotEvent_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "MaterialLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
