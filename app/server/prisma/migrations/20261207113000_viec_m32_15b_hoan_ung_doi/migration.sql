-- Việc M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội — gom các khoản đội trưởng tự quyết, đi luồng duyệt thường.

-- CreateEnum
CREATE TYPE "TeamReimbursementStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'HUY');

-- CreateTable
CREATE TABLE "TeamReimbursement" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "status" "TeamReimbursementStatus" NOT NULL DEFAULT 'NHAP',
    "total" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamReimbursement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamReimbursementItem" (
    "id" UUID NOT NULL,
    "reimbursementId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "approvalRequestId" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "title" TEXT,
    "amount" BIGINT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamReimbursementItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TeamReimbursement_projectId_number_key" ON "TeamReimbursement"("projectId", "number");

-- CreateIndex
CREATE INDEX "TeamReimbursement_projectId_status_idx" ON "TeamReimbursement"("projectId", "status");

-- CreateIndex
CREATE INDEX "TeamReimbursement_createdById_idx" ON "TeamReimbursement"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "TeamReimbursementItem_approvalRequestId_key" ON "TeamReimbursementItem"("approvalRequestId");

-- CreateIndex
CREATE INDEX "TeamReimbursementItem_reimbursementId_idx" ON "TeamReimbursementItem"("reimbursementId");

-- CreateIndex
CREATE INDEX "TeamReimbursementItem_projectId_idx" ON "TeamReimbursementItem"("projectId");

-- AddForeignKey
ALTER TABLE "TeamReimbursementItem" ADD CONSTRAINT "TeamReimbursementItem_reimbursementId_fkey" FOREIGN KEY ("reimbursementId") REFERENCES "TeamReimbursement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
