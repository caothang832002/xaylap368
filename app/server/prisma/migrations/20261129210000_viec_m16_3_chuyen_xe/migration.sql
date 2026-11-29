-- Việc M16-3 (docs/51 mục M16.3, M16.4; EQP-04): địa điểm, tuyến và cự ly, chuyến xe theo phiếu cân hoặc thùng xe, dung tích thùng ở
-- hồ sơ máy, đơn vị thuê CHUYEN, M3, TAN, TAN_KM, giải trình khi duyệt trả hóa đơn thuê xe lệch bảng kê.

-- AlterEnum
ALTER TYPE "MachineRentalUnit" ADD VALUE 'CHUYEN';
ALTER TYPE "MachineRentalUnit" ADD VALUE 'M3';
ALTER TYPE "MachineRentalUnit" ADD VALUE 'TAN';
ALTER TYPE "MachineRentalUnit" ADD VALUE 'TAN_KM';

-- CreateEnum
CREATE TYPE "HaulLocationKind" AS ENUM ('TRAM', 'MO', 'BAI_THAI', 'KHO', 'CONG_TRUONG');

-- CreateEnum
CREATE TYPE "HaulQuantityMethod" AS ENUM ('PHIEU_CAN', 'THUNG_XE');

-- CreateEnum
CREATE TYPE "HaulTripStatus" AS ENUM ('NHAP', 'DA_XAC_NHAN', 'HUY');

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN "bodyVolume" DECIMAL(20,4);

-- AlterTable
ALTER TABLE "SupplierInvoice" ADD COLUMN "rentalExplanation" TEXT;

-- CreateTable
CREATE TABLE "HaulLocation" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "HaulLocationKind" NOT NULL,
    "projectId" UUID,
    "chainage" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HaulLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HaulRoute" (
    "id" UUID NOT NULL,
    "fromId" UUID NOT NULL,
    "toId" UUID NOT NULL,
    "distanceKm" DECIMAL(20,4) NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "roundTrip" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HaulRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HaulTrip" (
    "id" UUID NOT NULL,
    "clientKey" TEXT,
    "vehicleMachineId" UUID NOT NULL,
    "driverWorkerId" UUID,
    "driverName" TEXT,
    "tripDate" DATE NOT NULL,
    "pickupAt" TIMESTAMP(3),
    "dumpAt" TIMESTAMP(3),
    "fromLocationId" UUID NOT NULL,
    "toLocationId" UUID NOT NULL,
    "routeId" UUID,
    "distanceKm" DECIMAL(20,4),
    "roundTrip" BOOLEAN NOT NULL DEFAULT true,
    "materialId" UUID,
    "method" "HaulQuantityMethod" NOT NULL,
    "weighTicketId" UUID,
    "bodyVolume" DECIMAL(20,4),
    "fillFactor" DECIMAL(10,4),
    "quantity" DECIMAL(20,4) NOT NULL,
    "unit" "MixProductUnit" NOT NULL,
    "deliveryTicketId" UUID,
    "projectId" UUID,
    "status" "HaulTripStatus" NOT NULL DEFAULT 'NHAP',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "HaulTrip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HaulLocation_code_key" ON "HaulLocation"("code");

-- CreateIndex
CREATE INDEX "HaulLocation_projectId_idx" ON "HaulLocation"("projectId");

-- CreateIndex
CREATE INDEX "HaulRoute_fromId_toId_effectiveFrom_idx" ON "HaulRoute"("fromId", "toId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "HaulTrip_clientKey_key" ON "HaulTrip"("clientKey");

-- CreateIndex
CREATE UNIQUE INDEX "HaulTrip_weighTicketId_key" ON "HaulTrip"("weighTicketId");

-- CreateIndex
CREATE INDEX "HaulTrip_vehicleMachineId_tripDate_idx" ON "HaulTrip"("vehicleMachineId", "tripDate");

-- CreateIndex
CREATE INDEX "HaulTrip_projectId_tripDate_idx" ON "HaulTrip"("projectId", "tripDate");

-- AddForeignKey
ALTER TABLE "HaulRoute" ADD CONSTRAINT "HaulRoute_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "HaulLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HaulRoute" ADD CONSTRAINT "HaulRoute_toId_fkey" FOREIGN KEY ("toId") REFERENCES "HaulLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HaulTrip" ADD CONSTRAINT "HaulTrip_weighTicketId_fkey" FOREIGN KEY ("weighTicketId") REFERENCES "WeighTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;
