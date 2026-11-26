-- Việc M4-2 (docs/43): tổng hợp kỳ thanh toán, khấu trừ khác, sổ giữ lại thật, liên kết thu hồi tạm ứng với kỳ, duyệt và chốt.

-- AlterTable
ALTER TABLE "PaymentPeriod" ADD COLUMN     "variationAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "variationBasis" TEXT,
ADD COLUMN     "priceAdjustmentAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "priceAdjustmentBasis" TEXT,
ADD COLUMN     "applyVat" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manualRecoveryAmount" BIGINT,
ADD COLUMN     "manualRecoveryReason" TEXT,
ADD COLUMN     "manualRetentionAmount" BIGINT,
ADD COLUMN     "manualRetentionReason" TEXT,
ADD COLUMN     "reachedMilestones" JSONB,
ADD COLUMN     "summarySnapshot" JSONB,
ADD COLUMN     "proposedAmount" BIGINT,
ADD COLUMN     "acceptedAmount" BIGINT,
ADD COLUMN     "submittedById" UUID,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" UUID,
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "sentById" UUID,
ADD COLUMN     "sentDate" DATE,
ADD COLUMN     "acceptedById" UUID,
ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" UUID,
ADD COLUMN     "returnReason" TEXT,
ADD COLUMN     "unlockReason" TEXT,
ADD COLUMN     "cancelReason" TEXT;

-- AlterTable
ALTER TABLE "AdvanceRecovery" ADD COLUMN     "paymentPeriodId" UUID;

-- CreateTable
CREATE TABLE "PaymentDeduction" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentDeduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "paymentPeriodId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetentionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentDeduction_periodId_idx" ON "PaymentDeduction"("periodId");

-- CreateIndex
CREATE UNIQUE INDEX "RetentionEntry_paymentPeriodId_key" ON "RetentionEntry"("paymentPeriodId");

-- CreateIndex
CREATE INDEX "RetentionEntry_contractId_idx" ON "RetentionEntry"("contractId");

-- CreateIndex
CREATE INDEX "AdvanceRecovery_paymentPeriodId_idx" ON "AdvanceRecovery"("paymentPeriodId");

-- AddForeignKey
ALTER TABLE "PaymentDeduction" ADD CONSTRAINT "PaymentDeduction_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PaymentPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;
