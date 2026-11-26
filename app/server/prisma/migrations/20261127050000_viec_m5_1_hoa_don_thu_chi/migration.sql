-- Việc M5-1 (docs/44): nghĩa vụ hóa đơn (PL-10), hóa đơn, thu chi, phân bổ.

-- CreateEnum
CREATE TYPE "InvoiceObligationStatus" AS ENUM ('CHO_LAP', 'DA_LAP', 'MIEN');

-- CreateEnum
CREATE TYPE "InvoiceDirection" AS ENUM ('BAN_RA', 'MUA_VAO');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('GOC', 'DIEU_CHINH', 'THAY_THE');

-- CreateEnum
CREATE TYPE "CashDirection" AS ENUM ('THU', 'CHI');

-- CreateTable
CREATE TABLE "InvoiceObligation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "acceptanceEventId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "arisenDate" DATE NOT NULL,
    "dueDate" DATE,
    "ruleCode" TEXT,
    "ruleVersion" INTEGER,
    "status" "InvoiceObligationStatus" NOT NULL DEFAULT 'CHO_LAP',
    "exemptReason" TEXT,
    "exemptById" UUID,
    "exemptAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "direction" "InvoiceDirection" NOT NULL,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'GOC',
    "number" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "partnerId" UUID NOT NULL,
    "amountBeforeTax" BIGINT NOT NULL,
    "vatRateBp" INTEGER,
    "vatAmount" BIGINT NOT NULL,
    "totalAmount" BIGINT NOT NULL,
    "paymentPeriodId" UUID,
    "obligationId" UUID,
    "originalInvoiceId" UUID,
    "replacedById" UUID,
    "note" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "partnerId" UUID NOT NULL,
    "paymentPeriodId" UUID,
    "documentRef" TEXT NOT NULL,
    "note" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashAllocation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "cashEntryId" UUID NOT NULL,
    "invoiceId" UUID,
    "paymentPeriodId" UUID,
    "amount" BIGINT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceObligation_acceptanceEventId_key" ON "InvoiceObligation"("acceptanceEventId");

-- CreateIndex
CREATE INDEX "InvoiceObligation_contractId_status_idx" ON "InvoiceObligation"("contractId", "status");

-- CreateIndex
CREATE INDEX "Invoice_contractId_date_idx" ON "Invoice"("contractId", "date");

-- CreateIndex
CREATE INDEX "Invoice_originalInvoiceId_idx" ON "Invoice"("originalInvoiceId");

-- CreateIndex
CREATE INDEX "Invoice_obligationId_idx" ON "Invoice"("obligationId");

-- CreateIndex
CREATE INDEX "Invoice_paymentPeriodId_idx" ON "Invoice"("paymentPeriodId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_contractId_direction_series_number_key" ON "Invoice"("contractId", "direction", "series", "number");

-- CreateIndex
CREATE INDEX "CashEntry_contractId_date_idx" ON "CashEntry"("contractId", "date");

-- CreateIndex
CREATE INDEX "CashAllocation_cashEntryId_idx" ON "CashAllocation"("cashEntryId");

-- CreateIndex
CREATE INDEX "CashAllocation_invoiceId_idx" ON "CashAllocation"("invoiceId");

-- CreateIndex
CREATE INDEX "CashAllocation_paymentPeriodId_idx" ON "CashAllocation"("paymentPeriodId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "InvoiceObligation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashAllocation" ADD CONSTRAINT "CashAllocation_cashEntryId_fkey" FOREIGN KEY ("cashEntryId") REFERENCES "CashEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashAllocation" ADD CONSTRAINT "CashAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
