-- Việc M3-2 (docs/42): nghiệm thu — luồng ký, vai trò ký bắt buộc, nghiệm thu lại, phiên bản, sự kiện cho M5.

-- CreateEnum
CREATE TYPE "AcceptanceSignRole" AS ENUM ('CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU');

-- CreateEnum
CREATE TYPE "AcceptanceSignDecision" AS ENUM ('KY', 'TRA_LAI');

-- CreateEnum
CREATE TYPE "SignatureForm" AS ENUM ('DUYET_NOI_BO', 'KY_DIEN_TU', 'BAN_GIAY_QUET');

-- DropIndex
DROP INDEX "AcceptanceRecord_contractId_number_key";

-- AlterTable
ALTER TABLE "AcceptanceRecord" ADD COLUMN     "round" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "signedAt" TIMESTAMP(3),
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "previousVersionId" UUID,
ADD COLUMN     "revisionReason" TEXT,
ADD COLUMN     "reacceptsId" UUID,
ADD COLUMN     "internalRecordId" UUID,
ADD COLUMN     "signedSnapshot" JSONB,
ADD COLUMN     "signedHash" TEXT;

-- CreateTable
CREATE TABLE "AcceptanceSignature" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "role" "AcceptanceSignRole" NOT NULL,
    "decision" "AcceptanceSignDecision" NOT NULL,
    "form" "SignatureForm",
    "signerName" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "onBehalf" BOOLEAN NOT NULL DEFAULT false,
    "attachmentId" UUID,
    "comment" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcceptanceSignature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcceptanceSetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "requiredSignRoles" JSONB NOT NULL,
    "internalFirst" BOOLEAN NOT NULL DEFAULT false,
    "basis" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcceptanceSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcceptanceEvent" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "acceptedDate" DATE NOT NULL,
    "contractVersionId" UUID,
    "amount" BIGINT NOT NULL,
    "pendingVariation" BOOLEAN NOT NULL DEFAULT false,
    "lines" JSONB NOT NULL,
    "replacesEventId" UUID,
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcceptanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcceptanceSignature_recordId_idx" ON "AcceptanceSignature"("recordId");

-- CreateIndex
CREATE UNIQUE INDEX "AcceptanceSetting_projectId_key" ON "AcceptanceSetting"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "AcceptanceEvent_recordId_key" ON "AcceptanceEvent"("recordId");

-- CreateIndex
CREATE INDEX "AcceptanceEvent_contractId_acceptedDate_idx" ON "AcceptanceEvent"("contractId", "acceptedDate");

-- CreateIndex
CREATE INDEX "AcceptanceRecord_previousVersionId_idx" ON "AcceptanceRecord"("previousVersionId");

-- CreateIndex
CREATE INDEX "AcceptanceRecord_reacceptsId_idx" ON "AcceptanceRecord"("reacceptsId");

-- CreateIndex
CREATE UNIQUE INDEX "AcceptanceRecord_contractId_number_version_key" ON "AcceptanceRecord"("contractId", "number", "version");

-- AddForeignKey
ALTER TABLE "AcceptanceSignature" ADD CONSTRAINT "AcceptanceSignature_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "AcceptanceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
