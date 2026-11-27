-- Việc M6-1 (docs/46 mục M6; PL-05): danh mục hồ sơ hoàn thành theo dự án.

-- CreateEnum
CREATE TYPE "CompletionItemStatus" AS ENUM ('CHUA_CO', 'DANG_LAP', 'DU', 'KHONG_AP_DUNG');

-- CreateEnum
CREATE TYPE "CompletionParty" AS ENUM ('NHA_THAU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT', 'TU_VAN_THIET_KE', 'THAU_PHU', 'KHAC');

-- CreateEnum
CREATE TYPE "CompletionSource" AS ENUM ('HOP_DONG', 'NHAT_KY', 'BIEN_BAN_NGHIEM_THU', 'CHUNG_CHI_VAT_LIEU', 'BAN_VE_HOAN_CONG');

-- CreateTable
CREATE TABLE "CompletionItem" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "parentId" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "responsible" "CompletionParty" NOT NULL DEFAULT 'NHA_THAU',
    "responsibleNote" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "status" "CompletionItemStatus" NOT NULL DEFAULT 'CHUA_CO',
    "naReason" TEXT,
    "autoSource" "CompletionSource",
    "wbsNodeId" UUID,
    "note" TEXT,
    "statusById" UUID,
    "statusAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompletionItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompletionItem_projectId_parentId_idx" ON "CompletionItem"("projectId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "CompletionItem_projectId_code_key" ON "CompletionItem"("projectId", "code");

-- AddForeignKey
ALTER TABLE "CompletionItem" ADD CONSTRAINT "CompletionItem_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "CompletionItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
