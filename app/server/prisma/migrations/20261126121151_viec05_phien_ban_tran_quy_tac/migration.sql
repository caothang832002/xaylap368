-- CreateEnum
CREATE TYPE "RegimeChoice" AS ENUM ('QUY_DINH_TRUOC_MOC_CHUYEN_TIEP', 'QUY_DINH_TU_MOC_CHUYEN_TIEP', 'THEO_THOA_THUAN_CAC_BEN');

-- CreateEnum
CREATE TYPE "RuleAction" AS ENUM ('CANH_BAO', 'CAN_DUYET', 'CHAN');

-- CreateEnum
CREATE TYPE "LegalStatus" AS ENUM ('CHUA_DOI_CHIEU', 'GPT_DE_XUAT', 'DA_DOI_CHIEU', 'PHAP_CHE_XAC_NHAN');

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "regimeAgreementDocument" TEXT,
ADD COLUMN     "regimeBasis" TEXT,
ADD COLUMN     "regimeChoice" "RegimeChoice",
ADD COLUMN     "regimeConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "regimeConfirmedById" UUID,
ADD COLUMN     "regimeFundingSource" "FundingSource",
ADD COLUMN     "regimeProposedAt" TIMESTAMP(3),
ADD COLUMN     "regimeProposedById" UUID,
ADD COLUMN     "regimeRuleCode" TEXT,
ADD COLUMN     "regimeRuleVersion" INTEGER,
ADD COLUMN     "regimeTransitionClause" TEXT;

-- CreateTable
CREATE TABLE "PaymentPeriod" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "periodNo" INTEGER NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingAdjustment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "PendingAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceRequest" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalRule" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "basisDocument" TEXT NOT NULL,
    "basisArticle" TEXT,
    "basisClause" TEXT,
    "basisPoint" TEXT,
    "basisAppendix" TEXT,
    "sourceUrl" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "fundingSources" "FundingSource"[],
    "directions" "ContractDirection"[],
    "workTypes" TEXT[],
    "params" JSONB NOT NULL,
    "action" "RuleAction" NOT NULL,
    "legalStatus" "LegalStatus" NOT NULL,
    "note" TEXT,
    "confirmedById" UUID,
    "confirmedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),

    CONSTRAINT "LegalRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalCheckResult" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "ruleCode" TEXT NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "details" JSONB,
    "checkedById" UUID,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalCheckResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentPeriod_contractId_periodNo_key" ON "PaymentPeriod"("contractId", "periodNo");

-- CreateIndex
CREATE INDEX "LegalRule_code_supersededAt_idx" ON "LegalRule"("code", "supersededAt");

-- CreateIndex
CREATE UNIQUE INDEX "LegalRule_code_version_key" ON "LegalRule"("code", "version");

-- CreateIndex
CREATE INDEX "LegalCheckResult_entityType_entityId_idx" ON "LegalCheckResult"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "PaymentPeriod" ADD CONSTRAINT "PaymentPeriod_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingAdjustment" ADD CONSTRAINT "PendingAdjustment_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PaymentPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRequest" ADD CONSTRAINT "InvoiceRequest_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
