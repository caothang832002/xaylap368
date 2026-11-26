-- CreateEnum
CREATE TYPE "JvMemberRole" AS ENUM ('DUNG_DAU', 'THANH_VIEN');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI');

-- CreateTable
CREATE TABLE "JvMember" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "role" "JvMemberRole" NOT NULL,
    "value" BIGINT NOT NULL,
    "paymentContact" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JvMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JvPendingAllocation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JvPendingAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JvScopeItem" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "boqLineKey" UUID,
    "wbsNodeId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JvScopeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JvPeriodAllocation" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JvPeriodAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubcontractOverride" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "subcontractId" UUID NOT NULL,
    "parentLineKey" UUID NOT NULL,
    "approvedQuantity" DECIMAL(20,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubcontractOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JvMember_contractId_partnerId_key" ON "JvMember"("contractId", "partnerId");

-- CreateIndex
CREATE UNIQUE INDEX "JvPendingAllocation_contractId_key" ON "JvPendingAllocation"("contractId");

-- CreateIndex
CREATE INDEX "JvScopeItem_versionId_memberId_idx" ON "JvScopeItem"("versionId", "memberId");

-- CreateIndex
CREATE INDEX "SubcontractOverride_subcontractId_parentLineKey_idx" ON "SubcontractOverride"("subcontractId", "parentLineKey");

-- AddForeignKey
ALTER TABLE "JvMember" ADD CONSTRAINT "JvMember_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JvMember" ADD CONSTRAINT "JvMember_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JvPendingAllocation" ADD CONSTRAINT "JvPendingAllocation_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JvScopeItem" ADD CONSTRAINT "JvScopeItem_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "JvMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JvPeriodAllocation" ADD CONSTRAINT "JvPeriodAllocation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "JvMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
