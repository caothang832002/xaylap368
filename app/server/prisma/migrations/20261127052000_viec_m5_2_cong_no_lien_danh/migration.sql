-- Việc M5-2 (docs/44): công nợ, hạn thanh toán, phân bổ thu hộ liên danh (CON-04).

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "paymentTermDays" INTEGER;

-- AlterTable
ALTER TABLE "PaymentPeriod" ADD COLUMN     "paymentDueDate" DATE,
ADD COLUMN     "paymentDueNote" TEXT;

-- AlterTable
ALTER TABLE "JvPeriodAllocation" ADD COLUMN     "distributionId" UUID,
ADD COLUMN     "transferredAt" DATE,
ADD COLUMN     "transferRef" TEXT,
ADD COLUMN     "transferredById" UUID,
ALTER COLUMN "periodId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "JvDistribution" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "cashEntryId" UUID NOT NULL,
    "paymentPeriodId" UUID,
    "amount" BIGINT NOT NULL,
    "basis" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "JvDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JvPeriodAllocation_distributionId_idx" ON "JvPeriodAllocation"("distributionId");

-- CreateIndex
CREATE INDEX "JvDistribution_contractId_idx" ON "JvDistribution"("contractId");

-- CreateIndex
CREATE INDEX "JvDistribution_cashEntryId_idx" ON "JvDistribution"("cashEntryId");

-- AddForeignKey
ALTER TABLE "JvPeriodAllocation" ADD CONSTRAINT "JvPeriodAllocation_distributionId_fkey" FOREIGN KEY ("distributionId") REFERENCES "JvDistribution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
