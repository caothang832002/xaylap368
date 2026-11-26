-- Việc M4-1 (docs/43): kỳ thanh toán — trạng thái, phiên bản hợp đồng áp dụng, dòng kỳ theo loại giá.

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT', 'HUY');

-- CreateEnum
CREATE TYPE "PaymentLineBasis" AS ENUM ('KHOI_LUONG', 'TY_LE');

-- AlterTable
ALTER TABLE "PaymentPeriod" ADD COLUMN     "status" "PaymentStatus" NOT NULL DEFAULT 'NHAP',
ADD COLUMN     "contractVersionId" UUID,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "PaymentLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "partId" UUID NOT NULL,
    "boqLineKey" UUID NOT NULL,
    "basis" "PaymentLineBasis" NOT NULL,
    "isSubcontract" BOOLEAN NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "quantity" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "percentBp" INTEGER,
    "amount" BIGINT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentLine_periodId_boqLineKey_key" ON "PaymentLine"("periodId", "boqLineKey");

-- CreateIndex
CREATE INDEX "PaymentLine_contractId_boqLineKey_idx" ON "PaymentLine"("contractId", "boqLineKey");

-- AddForeignKey
ALTER TABLE "PaymentLine" ADD CONSTRAINT "PaymentLine_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PaymentPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;
