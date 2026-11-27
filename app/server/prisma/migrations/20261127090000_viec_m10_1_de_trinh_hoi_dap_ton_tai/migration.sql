-- Việc M10-1 (docs/46): đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường.

-- CreateEnum
CREATE TYPE "SubmittalKind" AS ENUM ('BIEN_PHAP_THI_CONG', 'VAT_LIEU', 'BAN_VE_THI_CONG', 'NHA_THAU_PHU', 'KHAC');

-- CreateEnum
CREATE TYPE "SubmittalStatus" AS ENUM ('NHAP', 'CHO_TRA_LOI', 'CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'KHONG_CHAP_THUAN', 'TRINH_LAI', 'HUY');

-- CreateEnum
CREATE TYPE "SubmittalResult" AS ENUM ('CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'KHONG_CHAP_THUAN', 'TRINH_LAI');

-- CreateEnum
CREATE TYPE "RfiStatus" AS ENUM ('CHO_TRA_LOI', 'DA_TRA_LOI', 'DONG', 'HUY');

-- CreateEnum
CREATE TYPE "RfiEntryKind" AS ENUM ('HOI', 'TRA_LOI');

-- CreateEnum
CREATE TYPE "SiteIssueKind" AS ENUM ('CHAT_LUONG', 'AN_TOAN', 'MOI_TRUONG', 'KHAC');

-- CreateEnum
CREATE TYPE "SiteIssueSeverity" AS ENUM ('NHE', 'TRUNG_BINH', 'NGHIEM_TRONG');

-- CreateEnum
CREATE TYPE "SiteIssueStatus" AS ENUM ('MO', 'DA_SUA', 'DONG', 'HUY');

-- CreateTable
CREATE TABLE "Submittal" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "SubmittalKind" NOT NULL,
    "title" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientPartnerId" UUID,
    "wbsNodeId" UUID,
    "status" "SubmittalStatus" NOT NULL DEFAULT 'NHAP',
    "roundCount" INTEGER NOT NULL DEFAULT 0,
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Submittal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubmittalRound" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "submittalId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" "SubmittalResult",
    "responseNote" TEXT,
    "responderName" TEXT,
    "respondedById" UUID,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "SubmittalRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rfi" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "drawingRef" TEXT,
    "location" TEXT,
    "wbsNodeId" UUID,
    "assigneeName" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "RfiStatus" NOT NULL DEFAULT 'CHO_TRA_LOI',
    "costImpact" BOOLEAN,
    "scheduleImpact" BOOLEAN,
    "impactNote" TEXT,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Rfi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfiEntry" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "rfiId" UUID NOT NULL,
    "kind" "RfiEntryKind" NOT NULL,
    "content" TEXT NOT NULL,
    "authorName" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RfiEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteIssue" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "SiteIssueKind" NOT NULL,
    "severity" "SiteIssueSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT NOT NULL,
    "wbsNodeId" UUID,
    "responsibleName" TEXT NOT NULL,
    "responsiblePartnerId" UUID,
    "dueDate" DATE NOT NULL,
    "status" "SiteIssueStatus" NOT NULL DEFAULT 'MO',
    "fixNote" TEXT,
    "fixedById" UUID,
    "fixedAt" TIMESTAMP(3),
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "lastRejectNote" TEXT,
    "closeNote" TEXT,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Submittal_projectId_status_idx" ON "Submittal"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Submittal_projectId_seq_key" ON "Submittal"("projectId", "seq");

-- CreateIndex
CREATE INDEX "SubmittalRound_projectId_dueDate_idx" ON "SubmittalRound"("projectId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "SubmittalRound_submittalId_round_key" ON "SubmittalRound"("submittalId", "round");

-- CreateIndex
CREATE INDEX "Rfi_projectId_status_idx" ON "Rfi"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Rfi_projectId_seq_key" ON "Rfi"("projectId", "seq");

-- CreateIndex
CREATE INDEX "RfiEntry_rfiId_idx" ON "RfiEntry"("rfiId");

-- CreateIndex
CREATE INDEX "SiteIssue_projectId_status_idx" ON "SiteIssue"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SiteIssue_projectId_seq_key" ON "SiteIssue"("projectId", "seq");

-- AddForeignKey
ALTER TABLE "SubmittalRound" ADD CONSTRAINT "SubmittalRound_submittalId_fkey" FOREIGN KEY ("submittalId") REFERENCES "Submittal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfiEntry" ADD CONSTRAINT "RfiEntry_rfiId_fkey" FOREIGN KEY ("rfiId") REFERENCES "Rfi"("id") ON DELETE CASCADE ON UPDATE CASCADE;
