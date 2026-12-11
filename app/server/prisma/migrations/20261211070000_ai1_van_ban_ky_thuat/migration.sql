-- Việc AI-1 (docs/75): kho Văn bản kỹ thuật (gắn tài liệu kho hồ sơ công ty), điều khoản theo trang, vết hỏi đáp tiêu chuẩn.

-- CreateEnum
CREATE TYPE "TechStandardValidity" AS ENUM ('CON_HIEU_LUC', 'HET_HIEU_LUC', 'BI_THAY_THE');

-- CreateTable
CREATE TABLE "TechnicalStandard" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "year" INTEGER,
    "kind" TEXT NOT NULL,
    "validity" "TechStandardValidity" NOT NULL DEFAULT 'CON_HIEU_LUC',
    "replacedBy" TEXT,
    "splitStyle" TEXT,
    "splitVersionId" UUID,
    "splitAt" TIMESTAMP(3),
    "clauseCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TechnicalStandard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnicalStandardClause" (
    "id" UUID NOT NULL,
    "standardId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "article" TEXT,
    "clause" TEXT,
    "heading" TEXT,
    "pageNumber" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "textFolded" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TechnicalStandardClause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnicalStandardQuery" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "includeExpired" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT NOT NULL,
    "resultCount" INTEGER NOT NULL,
    "cited" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TechnicalStandardQuery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalStandard_documentId_key" ON "TechnicalStandard"("documentId");

-- CreateIndex
CREATE INDEX "TechnicalStandard_validity_idx" ON "TechnicalStandard"("validity");

-- CreateIndex
CREATE INDEX "TechnicalStandard_code_idx" ON "TechnicalStandard"("code");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicalStandardClause_standardId_seq_key" ON "TechnicalStandardClause"("standardId", "seq");

-- CreateIndex
CREATE INDEX "TechnicalStandardQuery_userId_createdAt_idx" ON "TechnicalStandardQuery"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "TechnicalStandardClause" ADD CONSTRAINT "TechnicalStandardClause_standardId_fkey" FOREIGN KEY ("standardId") REFERENCES "TechnicalStandard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
