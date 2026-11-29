-- Việc M15-2 (docs/51 mục M15.3, M15.4; INT-01, INT-03): nhật ký giao tiếp với phần mềm kế toán, danh sách chênh mã hạch toán.

-- CreateEnum
CREATE TYPE "AccountingExchangeDirection" AS ENUM ('XUAT', 'NHAP');

-- CreateEnum
CREATE TYPE "AccountingExchangeResult" AS ENUM ('THANH_CONG', 'CO_LOI', 'LOI');

-- CreateTable
CREATE TABLE "AccountingExchange" (
    "id" UUID NOT NULL,
    "direction" "AccountingExchangeDirection" NOT NULL,
    "connector" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "voucherCount" INTEGER NOT NULL,
    "errorCount" INTEGER NOT NULL,
    "result" "AccountingExchangeResult" NOT NULL,
    "summary" JSONB NOT NULL,
    "replayOfId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountingExchange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingRefMismatch" (
    "id" UUID NOT NULL,
    "outboxId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "businessKey" TEXT NOT NULL,
    "currentRef" TEXT NOT NULL,
    "importedRef" TEXT NOT NULL,
    "exchangeId" UUID NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "resolveNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountingRefMismatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountingExchange_createdAt_idx" ON "AccountingExchange"("createdAt");

-- CreateIndex
CREATE INDEX "AccountingRefMismatch_resolvedAt_idx" ON "AccountingRefMismatch"("resolvedAt");

-- CreateIndex
CREATE INDEX "AccountingRefMismatch_outboxId_idx" ON "AccountingRefMismatch"("outboxId");

-- AddForeignKey
ALTER TABLE "AccountingExchange" ADD CONSTRAINT "AccountingExchange_replayOfId_fkey" FOREIGN KEY ("replayOfId") REFERENCES "AccountingExchange"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingRefMismatch" ADD CONSTRAINT "AccountingRefMismatch_exchangeId_fkey" FOREIGN KEY ("exchangeId") REFERENCES "AccountingExchange"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
