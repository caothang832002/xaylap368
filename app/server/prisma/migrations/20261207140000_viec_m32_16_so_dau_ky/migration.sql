-- Việc M32-16 (docs/66 mục 7; docs/67 mục 4.5): số liệu đầu kỳ khi chuyển sang dùng phần mềm.

-- CreateEnum
CREATE TYPE "OpeningBalanceStatus" AS ENUM ('NHAP', 'DA_DUYET');

-- CreateTable
CREATE TABLE "ProjectOpeningBalance" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "cutoffDate" DATE NOT NULL,
    "status" "OpeningBalanceStatus" NOT NULL DEFAULT 'NHAP',
    "outputBeforeYear" BIGINT NOT NULL DEFAULT 0,
    "outputInYear" BIGINT NOT NULL DEFAULT 0,
    "revenueBeforeYear" BIGINT NOT NULL DEFAULT 0,
    "revenueInYear" BIGINT NOT NULL DEFAULT 0,
    "advanceAgreedTotal" BIGINT NOT NULL DEFAULT 0,
    "advanceReceivedBeforeYear" BIGINT NOT NULL DEFAULT 0,
    "advanceRecoveredBeforeYear" BIGINT NOT NULL DEFAULT 0,
    "advanceReceivedInYear" BIGINT NOT NULL DEFAULT 0,
    "advanceRecoveredInYear" BIGINT NOT NULL DEFAULT 0,
    "paymentBeforeYear" BIGINT NOT NULL DEFAULT 0,
    "paymentInYear" BIGINT NOT NULL DEFAULT 0,
    "unpaidOnInvoices" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectOpeningBalance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectOpeningBalance_projectId_key" ON "ProjectOpeningBalance"("projectId");

-- CreateIndex
CREATE INDEX "ProjectOpeningBalance_status_idx" ON "ProjectOpeningBalance"("status");

-- AddForeignKey
ALTER TABLE "ProjectOpeningBalance" ADD CONSTRAINT "ProjectOpeningBalance_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
