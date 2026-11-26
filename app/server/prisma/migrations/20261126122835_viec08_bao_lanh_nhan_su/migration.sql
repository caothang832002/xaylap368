-- CreateEnum
CREATE TYPE "GuaranteeType" AS ENUM ('DU_THAU', 'THUC_HIEN_HD', 'TAM_UNG', 'BAO_HANH');

-- CreateEnum
CREATE TYPE "GuaranteeStatus" AS ENUM ('HIEU_LUC', 'DA_THU_HOI', 'HET_HAN');

-- CreateEnum
CREATE TYPE "Education" AS ENUM ('TRUNG_CAP', 'CAO_DANG', 'DAI_HOC', 'THAC_SI', 'TIEN_SI');

-- CreateEnum
CREATE TYPE "CapabilityGrade" AS ENUM ('I', 'II', 'III');

-- CreateEnum
CREATE TYPE "KeyRole" AS ENUM ('CHI_HUY_TRUONG', 'PHU_TRACH_AN_TOAN', 'PHU_TRACH_KY_THUAT', 'PHU_TRACH_CHAT_LUONG', 'KHAC');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('CHO_DANH_GIA', 'DAT', 'KHONG_DAT');

-- CreateTable
CREATE TABLE "Guarantee" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "contractId" UUID,
    "type" "GuaranteeType" NOT NULL,
    "bankId" UUID NOT NULL,
    "letterNumber" TEXT NOT NULL,
    "beneficiaryId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "issueDate" DATE NOT NULL,
    "expiryDate" DATE NOT NULL,
    "status" "GuaranteeStatus" NOT NULL DEFAULT 'HIEU_LUC',
    "revokedAt" DATE,
    "revokeDocument" TEXT,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Guarantee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuaranteeAmendment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "guaranteeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "oldExpiryDate" DATE NOT NULL,
    "newExpiryDate" DATE,
    "oldAmount" BIGINT NOT NULL,
    "newAmount" BIGINT,
    "document" TEXT NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuaranteeAmendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankCreditLine" (
    "id" UUID NOT NULL,
    "bankId" UUID NOT NULL,
    "limitAmount" BIGINT NOT NULL,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankCreditLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "KeyPersonnel" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "personName" TEXT NOT NULL,
    "role" "KeyRole" NOT NULL,
    "assignmentDecision" TEXT,
    "education" "Education",
    "major" TEXT,
    "experienceMonths" INTEGER,
    "pastProjects" JSONB,
    "certField" TEXT,
    "certGrade" "CapabilityGrade",
    "certNumber" TEXT,
    "certExpiry" DATE,
    "assessedGrade" "CapabilityGrade",
    "requiredGrade" "CapabilityGrade",
    "bidPersonName" TEXT,
    "assessment" "AssessmentStatus" NOT NULL DEFAULT 'CHO_DANH_GIA',
    "assessorId" UUID,
    "assessedAt" TIMESTAMP(3),
    "evidence" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeyPersonnel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Guarantee_projectId_expiryDate_idx" ON "Guarantee"("projectId", "expiryDate");

-- CreateIndex
CREATE INDEX "Guarantee_bankId_status_idx" ON "Guarantee"("bankId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BankCreditLine_bankId_key" ON "BankCreditLine"("bankId");

-- CreateIndex
CREATE INDEX "KeyPersonnel_projectId_idx" ON "KeyPersonnel"("projectId");

-- AddForeignKey
ALTER TABLE "Guarantee" ADD CONSTRAINT "Guarantee_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guarantee" ADD CONSTRAINT "Guarantee_beneficiaryId_fkey" FOREIGN KEY ("beneficiaryId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuaranteeAmendment" ADD CONSTRAINT "GuaranteeAmendment_guaranteeId_fkey" FOREIGN KEY ("guaranteeId") REFERENCES "Guarantee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankCreditLine" ADD CONSTRAINT "BankCreditLine_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
