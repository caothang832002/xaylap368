-- VC-7 (docs/74): kiểm xung đột giữa hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại ghim trên mô hình.
-- Kết quả kiểm theo hộp bao chỉ là gợi ý để kỹ sư xem lại.

-- AlterEnum
ALTER TYPE "SiteIssueSourceType" ADD VALUE 'XUNG_DOT_BIM';

-- CreateEnum
CREATE TYPE "BimClashItemStatus" AS ENUM ('CHO_XEM', 'DA_TAO_TON_TAI', 'BO_QUA');

-- CreateTable
CREATE TABLE "BimClashRun" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "modelAId" UUID NOT NULL,
    "modelBId" UUID NOT NULL,
    "modelAName" TEXT NOT NULL,
    "modelBName" TEXT NOT NULL,
    "toleranceMm" INTEGER NOT NULL DEFAULT 0,
    "boxCountA" INTEGER NOT NULL DEFAULT 0,
    "boxCountB" INTEGER NOT NULL DEFAULT 0,
    "clashCount" INTEGER NOT NULL DEFAULT 0,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BimClashRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BimClashItem" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "expressIdA" INTEGER NOT NULL,
    "globalIdA" TEXT,
    "typeA" TEXT NOT NULL,
    "nameA" TEXT,
    "expressIdB" INTEGER NOT NULL,
    "globalIdB" TEXT,
    "typeB" TEXT NOT NULL,
    "nameB" TEXT,
    "penetrationMm" INTEGER NOT NULL,
    "overlapXMm" INTEGER NOT NULL,
    "overlapYMm" INTEGER NOT NULL,
    "overlapZMm" INTEGER NOT NULL,
    "centerXM" DOUBLE PRECISION NOT NULL,
    "centerYM" DOUBLE PRECISION NOT NULL,
    "centerZM" DOUBLE PRECISION NOT NULL,
    "status" "BimClashItemStatus" NOT NULL DEFAULT 'CHO_XEM',
    "siteIssueId" UUID,
    "pinAId" UUID,
    "pinBId" UUID,
    "ignoreReason" TEXT,
    "ignoredById" UUID,
    "ignoredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BimClashItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BimClashRun_projectId_createdAt_idx" ON "BimClashRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "BimClashRun_modelAId_idx" ON "BimClashRun"("modelAId");

-- CreateIndex
CREATE INDEX "BimClashRun_modelBId_idx" ON "BimClashRun"("modelBId");

-- CreateIndex
CREATE UNIQUE INDEX "BimClashItem_runId_seq_key" ON "BimClashItem"("runId", "seq");

-- CreateIndex
CREATE INDEX "BimClashItem_projectId_runId_idx" ON "BimClashItem"("projectId", "runId");

-- CreateIndex
CREATE INDEX "BimClashItem_siteIssueId_idx" ON "BimClashItem"("siteIssueId");

-- AddForeignKey
ALTER TABLE "BimClashItem" ADD CONSTRAINT "BimClashItem_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BimClashRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
