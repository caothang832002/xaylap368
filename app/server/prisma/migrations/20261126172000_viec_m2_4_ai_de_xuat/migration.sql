-- Việc M2-4 (docs/41 mục 3, PL-18, PL-17): lớp AI đề xuất và lưu vết.

-- CreateEnum
CREATE TYPE "AiItemStatus" AS ENUM ('DE_XUAT', 'DA_CHAP_NHAN', 'DA_SUA');

-- AlterTable
ALTER TABLE "SiteDiaryWorkLine" ADD COLUMN     "aiProposalId" UUID,
ADD COLUMN     "aiStatus" "AiItemStatus";

-- AlterTable
ALTER TABLE "SiteDiaryIncident" ADD COLUMN     "aiProposalId" UUID,
ADD COLUMN     "aiStatus" "AiItemStatus";

-- CreateTable
CREATE TABLE "AiProposal" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "feature" TEXT NOT NULL,
    "providerCode" TEXT NOT NULL,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "requestedById" UUID NOT NULL,
    "inputText" TEXT NOT NULL,
    "output" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diaryId" UUID,
    "reviewed" JSONB,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "AiProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectAiSetting" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "allowExternal" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectAiSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiProposal_projectId_createdAt_idx" ON "AiProposal"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AiProposal_diaryId_idx" ON "AiProposal"("diaryId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectAiSetting_projectId_key" ON "ProjectAiSetting"("projectId");
