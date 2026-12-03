-- Việc M21-4 (docs/54 mục 3.3, 4.3): hiệu quả kinh doanh — số chụp khi chốt tháng, dòng chốt, cấu hình thuế của hợp đồng.

-- AlterTable
ALTER TABLE "ProfitSnapshot" ADD COLUMN "revenueBasis" TEXT,
ADD COLUMN "revenueAmount" BIGINT,
ADD COLUMN "costAmount" BIGINT,
ADD COLUMN "outputDiaryAmount" BIGINT,
ADD COLUMN "vatNotSplit" BOOLEAN,
ADD COLUMN "lockedById" UUID,
ADD COLUMN "lockedAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" UUID,
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelReason" TEXT;

-- CreateTable
CREATE TABLE "ProfitSnapshotLine" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "snapshotId" UUID NOT NULL,
    "wbsNodeId" UUID,
    "costCodeId" UUID,
    "amount" BIGINT NOT NULL,
    "cumulativeAmount" BIGINT NOT NULL,

    CONSTRAINT "ProfitSnapshotLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractRevenueSetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "priceIncludesVat" BOOLEAN,
    "vatRateBp" INTEGER,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractRevenueSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProfitSnapshotLine_snapshotId_idx" ON "ProfitSnapshotLine"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "ContractRevenueSetting_contractId_key" ON "ContractRevenueSetting"("contractId");

-- AddForeignKey
ALTER TABLE "ProfitSnapshotLine" ADD CONSTRAINT "ProfitSnapshotLine_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "ProfitSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
