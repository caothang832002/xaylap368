-- CreateEnum
CREATE TYPE "AdvanceRecoveryMethod" AS ENUM ('THEO_TY_LE', 'THEO_MOC', 'NHAP_TAY');

-- CreateEnum
CREATE TYPE "RetentionReleaseType" AS ENUM ('KHI_BAN_GIAO', 'KHI_HET_BAO_HANH', 'KHI_NOP_BAO_LANH_BAO_HANH');

-- CreateTable
CREATE TABLE "Advance" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "agreedAmount" BIGINT NOT NULL,
    "recoveryMethod" "AdvanceRecoveryMethod" NOT NULL,
    "recoveryRateBp" INTEGER,
    "recoveryStartBp" INTEGER,
    "recoveryEndBp" INTEGER,
    "recoveryStartDate" DATE,
    "recoveryEndDate" DATE,
    "milestones" JSONB,
    "manualSchedule" JSONB,
    "guaranteeId" UUID,
    "exceptionDecision" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Advance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdvanceDisbursement" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "advanceId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "document" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'CHO_DUYET',
    "createdById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdvanceDisbursement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdvanceRecovery" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "advanceId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "periodRef" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdvanceRecovery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Retention" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "rateBp" INTEGER NOT NULL,
    "capAmount" BIGINT,
    "capRateBp" INTEGER,
    "releaseType" "RetentionReleaseType" NOT NULL,
    "releaseConditionText" TEXT NOT NULL,
    "releaseConfirmedById" UUID,
    "releaseConfirmedAt" TIMESTAMP(3),
    "releaseEvidence" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Retention_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Retention_contractId_key" ON "Retention"("contractId");

-- AddForeignKey
ALTER TABLE "Advance" ADD CONSTRAINT "Advance_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdvanceDisbursement" ADD CONSTRAINT "AdvanceDisbursement_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "Advance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdvanceRecovery" ADD CONSTRAINT "AdvanceRecovery_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "Advance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Retention" ADD CONSTRAINT "Retention_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
