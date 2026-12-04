-- Việc M23-3b (docs/56 mục 3.3, 4.3): giấy phép làm việc và gia hạn giấy phép.

-- CreateEnum
CREATE TYPE "WorkPermitStatus" AS ENUM ('NHAP', 'CHO_CAP', 'DA_CAP', 'TAM_DUNG', 'DONG', 'HET_HAN', 'TU_CHOI', 'HUY');

-- CreateTable
CREATE TABLE "WorkPermit" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "workTypeId" UUID NOT NULL,
    "jhaId" UUID,
    "location" TEXT NOT NULL,
    "wbsNodeId" UUID,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "crewId" UUID,
    "partnerId" UUID,
    "workerIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "employeeIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "supervisorUserId" UUID,
    "equipmentIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "machines" JSONB NOT NULL DEFAULT '[]',
    "preChecks" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "status" "WorkPermitStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "issuedById" UUID,
    "issuedAt" TIMESTAMP(3),
    "issueChecks" JSONB,
    "issueOverrideReason" TEXT,
    "rejectedById" UUID,
    "rejectedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "pausedById" UUID,
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "handledStopOrderIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "reopenedById" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "siteSafeConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "expiredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkPermit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkPermit_valid_check" CHECK ("validFrom" < "validTo")
);

-- CreateTable
CREATE TABLE "WorkPermitExtension" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "permitId" UUID NOT NULL,
    "previousTo" TIMESTAMP(3) NOT NULL,
    "newTo" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "approvedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkPermitExtension_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkPermitExtension_later_check" CHECK ("newTo" > "previousTo")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkPermit_projectId_seq_key" ON "WorkPermit"("projectId", "seq");
CREATE INDEX "WorkPermit_projectId_status_idx" ON "WorkPermit"("projectId", "status");
CREATE INDEX "WorkPermit_status_validTo_idx" ON "WorkPermit"("status", "validTo");
CREATE INDEX "WorkPermit_jhaId_idx" ON "WorkPermit"("jhaId");
CREATE INDEX "WorkPermitExtension_permitId_idx" ON "WorkPermitExtension"("permitId");

-- AddForeignKey
ALTER TABLE "WorkPermitExtension" ADD CONSTRAINT "WorkPermitExtension_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "WorkPermit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
