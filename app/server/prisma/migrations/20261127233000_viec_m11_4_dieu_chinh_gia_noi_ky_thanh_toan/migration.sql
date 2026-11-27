-- Việc M11-4 (docs/47 mục 3, 4.5, 10; PL-26 — CHUA-DOI-CHIEU; TC-PL-018): dòng điều chỉnh giá và nối thay đổi hợp đồng sang kỳ thanh toán.

-- CreateEnum
CREATE TYPE "ContractChangePriceMode" AS ENUM ('DON_GIA', 'SO_TIEN');

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN "payBeforeAmendment" BOOLEAN;

-- AlterTable
ALTER TABLE "PaymentPeriod" ADD COLUMN "priceAdjustmentChangeId" UUID;

-- AlterTable
ALTER TABLE "PendingAdjustment" ALTER COLUMN "versionId" DROP NOT NULL,
ADD COLUMN "changeId" UUID,
ADD COLUMN "priceLineId" UUID,
ADD COLUMN "amount" BIGINT,
ADD COLUMN "includedPeriodId" UUID;

-- CreateTable
CREATE TABLE "PaymentPeriodChange" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentPeriodChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractChangePriceLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "changeId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "mode" "ContractChangePriceMode" NOT NULL,
    "partId" UUID,
    "boqLineKey" UUID,
    "description" TEXT NOT NULL,
    "fromDate" DATE,
    "toDate" DATE,
    "baseUnitPrice" BIGINT,
    "unitPrice" BIGINT,
    "approvedUnitPrice" BIGINT,
    "amount" BIGINT,
    "approvedAmount" BIGINT,
    "paymentPeriodId" UUID,
    "isSubcontract" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContractChangePriceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PendingAdjustment_contractId_resolvedAt_idx" ON "PendingAdjustment"("contractId", "resolvedAt");

-- CreateIndex
CREATE INDEX "PendingAdjustment_includedPeriodId_idx" ON "PendingAdjustment"("includedPeriodId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentPeriodChange_periodId_changeId_key" ON "PaymentPeriodChange"("periodId", "changeId");

-- CreateIndex
CREATE INDEX "PaymentPeriodChange_changeId_idx" ON "PaymentPeriodChange"("changeId");

-- CreateIndex
CREATE INDEX "ContractChangePriceLine_changeId_idx" ON "ContractChangePriceLine"("changeId");

-- CreateIndex
CREATE INDEX "ContractChangePriceLine_contractId_boqLineKey_idx" ON "ContractChangePriceLine"("contractId", "boqLineKey");

-- CreateIndex
CREATE INDEX "ContractChangePriceLine_paymentPeriodId_idx" ON "ContractChangePriceLine"("paymentPeriodId");

-- AddForeignKey
ALTER TABLE "PaymentPeriodChange" ADD CONSTRAINT "PaymentPeriodChange_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PaymentPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractChangePriceLine" ADD CONSTRAINT "ContractChangePriceLine_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ContractChange"("id") ON DELETE CASCADE ON UPDATE CASCADE;
