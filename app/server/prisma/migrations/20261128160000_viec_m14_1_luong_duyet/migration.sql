-- Việc M14-1 (docs/51 mục M14.3; IAM-02, QC-02): bộ luồng duyệt dùng chung — bảng hạn mức có phiên bản, bậc, cấp, phiên duyệt, bước, ủy quyền.

-- CreateEnum
CREATE TYPE "ApprovalPolicyStatus" AS ENUM ('NHAP', 'CHO_DUYET', 'HIEU_LUC', 'HET_HIEU_LUC');

-- CreateEnum
CREATE TYPE "ApprovalLevelScope" AS ENUM ('THEO_DU_AN', 'TOAN_CONG_TY');

-- CreateEnum
CREATE TYPE "ApprovalLevelMode" AS ENUM ('MOT_NGUOI', 'TAT_CA');

-- CreateEnum
CREATE TYPE "ApprovalRequestStatus" AS ENUM ('DANG_DUYET', 'DA_DUYET', 'TRA_LAI', 'HUY');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('DUYET', 'TRA_LAI');

-- CreateEnum
CREATE TYPE "ApprovalDelegationStatus" AS ENUM ('HIEU_LUC', 'THU_HOI', 'HET_HAN');

-- CreateTable
CREATE TABLE "ApprovalPolicy" (
    "id" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "status" "ApprovalPolicyStatus" NOT NULL DEFAULT 'NHAP',
    "basisNumber" TEXT,
    "basisNote" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalPolicyTier" (
    "id" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "conditions" JSONB NOT NULL,

    CONSTRAINT "ApprovalPolicyTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalPolicyLevel" (
    "id" UUID NOT NULL,
    "tierId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "roles" "Role"[],
    "scope" "ApprovalLevelScope" NOT NULL DEFAULT 'THEO_DU_AN',
    "mode" "ApprovalLevelMode" NOT NULL DEFAULT 'MOT_NGUOI',
    "remindAfterHours" INTEGER NOT NULL DEFAULT 24,

    CONSTRAINT "ApprovalPolicyLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" UUID NOT NULL,
    "docType" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "projectId" UUID,
    "contractId" UUID,
    "title" TEXT,
    "amount" BIGINT,
    "values" JSONB NOT NULL,
    "policyId" UUID,
    "policyVersion" INTEGER NOT NULL,
    "tierSeq" INTEGER NOT NULL,
    "levels" JSONB NOT NULL,
    "status" "ApprovalRequestStatus" NOT NULL DEFAULT 'DANG_DUYET',
    "currentLevel" INTEGER,
    "levelStartedAt" TIMESTAMP(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "creatorId" UUID,
    "submittedById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedDate" DATE NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelReason" TEXT,

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalStep" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "projectId" UUID,
    "level" INTEGER NOT NULL,
    "decision" "ApprovalDecision" NOT NULL,
    "userId" UUID NOT NULL,
    "onBehalfOfId" UUID,
    "delegationId" UUID,
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalDelegation" (
    "id" UUID NOT NULL,
    "delegatorId" UUID NOT NULL,
    "delegateId" UUID NOT NULL,
    "docTypes" TEXT[],
    "projectIds" UUID[],
    "maxAmount" BIGINT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "documentRef" TEXT,
    "status" "ApprovalDelegationStatus" NOT NULL DEFAULT 'HIEU_LUC',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedById" UUID,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ApprovalDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalPolicy_docType_version_key" ON "ApprovalPolicy"("docType", "version");

-- CreateIndex
CREATE INDEX "ApprovalPolicy_docType_status_effectiveFrom_idx" ON "ApprovalPolicy"("docType", "status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalPolicyTier_policyId_seq_key" ON "ApprovalPolicyTier"("policyId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalPolicyLevel_tierId_seq_key" ON "ApprovalPolicyLevel"("tierId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalRequest_docType_docId_round_key" ON "ApprovalRequest"("docType", "docId", "round");

-- CreateIndex
CREATE INDEX "ApprovalRequest_status_projectId_idx" ON "ApprovalRequest"("status", "projectId");

-- CreateIndex
CREATE INDEX "ApprovalStep_requestId_idx" ON "ApprovalStep"("requestId");

-- CreateIndex
CREATE INDEX "ApprovalDelegation_delegateId_status_idx" ON "ApprovalDelegation"("delegateId", "status");

-- CreateIndex
CREATE INDEX "ApprovalDelegation_delegatorId_status_idx" ON "ApprovalDelegation"("delegatorId", "status");

-- AddForeignKey
ALTER TABLE "ApprovalPolicyTier" ADD CONSTRAINT "ApprovalPolicyTier_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "ApprovalPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalPolicyLevel" ADD CONSTRAINT "ApprovalPolicyLevel_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "ApprovalPolicyTier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ApprovalRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc nghiệp vụ (docs/51 mục M14.4)
ALTER TABLE "ApprovalPolicyLevel" ADD CONSTRAINT "ApprovalPolicyLevel_remind_check" CHECK ("remindAfterHours" >= 1);
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_period_check" CHECK ("validTo" > "validFrom");
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_people_check" CHECK ("delegatorId" <> "delegateId");
ALTER TABLE "ApprovalDelegation" ADD CONSTRAINT "ApprovalDelegation_max_check" CHECK ("maxAmount" IS NULL OR "maxAmount" >= 0);
