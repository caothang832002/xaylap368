-- Việc M13-6 (docs/49 mục 3.3, 4.7): hợp đồng thuê máy (ngày nhận, ngày trả, đơn giá, mức tối thiểu); hóa đơn nhà cung cấp gắn hợp
-- đồng thuê và kỳ thuê để đối chiếu với giá trị theo chấm công.

-- CreateEnum
CREATE TYPE "MachineRentalUnit" AS ENUM ('GIO', 'CA', 'NGAY', 'THANG');

-- CreateEnum
CREATE TYPE "RentalMinimumPer" AS ENUM ('NGAY', 'THANG');

-- AlterTable
ALTER TABLE "SupplierInvoice" ADD COLUMN     "machineRentalId" UUID,
ADD COLUMN     "rentalFrom" DATE,
ADD COLUMN     "rentalTo" DATE;

-- CreateTable
CREATE TABLE "MachineRental" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "contractRef" TEXT,
    "purchaseOrderId" UUID,
    "receivedDate" DATE NOT NULL,
    "expectedReturnDate" DATE NOT NULL,
    "actualReturnDate" DATE,
    "unitPrice" BIGINT,
    "unit" "MachineRentalUnit" NOT NULL,
    "minQuantity" DECIMAL(20,4),
    "minPer" "RentalMinimumPer",
    "includesOperator" BOOLEAN NOT NULL DEFAULT false,
    "includesFuel" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "returnNote" TEXT,
    "returnedById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MachineRental_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MachineRental_machineId_idx" ON "MachineRental"("machineId");

-- CreateIndex
CREATE INDEX "MachineRental_projectId_idx" ON "MachineRental"("projectId");

-- AddForeignKey
ALTER TABLE "MachineRental" ADD CONSTRAINT "MachineRental_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ngày trả dự kiến không trước ngày nhận; đơn giá không âm; mức tối thiểu đi cùng đơn vị của nó.
ALTER TABLE "MachineRental" ADD CONSTRAINT "MachineRental_dates_check" CHECK ("expectedReturnDate" >= "receivedDate" AND ("actualReturnDate" IS NULL OR "actualReturnDate" >= "receivedDate"));
ALTER TABLE "MachineRental" ADD CONSTRAINT "MachineRental_price_check" CHECK ("unitPrice" IS NULL OR "unitPrice" >= 0);
ALTER TABLE "MachineRental" ADD CONSTRAINT "MachineRental_minimum_check" CHECK (("minQuantity" IS NULL) = ("minPer" IS NULL));
