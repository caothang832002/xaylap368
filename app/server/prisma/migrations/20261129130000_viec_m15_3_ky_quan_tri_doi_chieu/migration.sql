-- M15-3 (docs/51 mục M15.3, M15.4; FIN-03): kỳ quản trị theo tháng và số dư công nợ nhập từ phần mềm kế toán.

-- CreateEnum
CREATE TYPE "ManagementPeriodStatus" AS ENUM ('MO', 'KHOA');

-- CreateEnum
CREATE TYPE "AccountingBalanceKind" AS ENUM ('CONG_NO_PHAI_THU', 'CONG_NO_PHAI_TRA');

-- CreateTable
CREATE TABLE "ManagementPeriod" (
    "id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "status" "ManagementPeriodStatus" NOT NULL,
    "lockedById" UUID,
    "lockedAt" TIMESTAMP(3),
    "reopenedById" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagementPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingBalanceImport" (
    "id" UUID NOT NULL,
    "balanceDate" DATE NOT NULL,
    "kind" "AccountingBalanceKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountingBalanceImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingBalanceLine" (
    "id" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "rowNo" INTEGER NOT NULL,
    "partnerCode" TEXT NOT NULL,
    "projectCode" TEXT,
    "balance" BIGINT NOT NULL,

    CONSTRAINT "AccountingBalanceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManagementPeriod_month_key" ON "ManagementPeriod"("month");

-- CreateIndex
CREATE INDEX "AccountingBalanceImport_balanceDate_idx" ON "AccountingBalanceImport"("balanceDate");

-- CreateIndex
CREATE INDEX "AccountingBalanceLine_importId_idx" ON "AccountingBalanceLine"("importId");

-- AddForeignKey
ALTER TABLE "AccountingBalanceLine" ADD CONSTRAINT "AccountingBalanceLine_importId_fkey" FOREIGN KEY ("importId") REFERENCES "AccountingBalanceImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
