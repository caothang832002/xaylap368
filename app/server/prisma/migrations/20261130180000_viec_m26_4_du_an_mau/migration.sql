-- Việc M26-4 (docs/58 mục C.3, C.4): dự án mẫu (toàn công ty) và cây thư mục hồ sơ của dự án.
-- Tạo dự án từ mẫu ghi cây thư mục. Tài liệu, phiên bản, tự gom là việc M27.

-- CreateEnum
CREATE TYPE "ProjectTemplateStatus" AS ENUM ('NHAP', 'DANG_DUNG', 'LUU_TRU');

-- CreateEnum
CREATE TYPE "ProjectTemplateSource" AS ENUM ('TU_DU_AN', 'NAP_SAN');

-- CreateEnum
CREATE TYPE "ProjectFolderKind" AS ENUM ('THUONG', 'TU_GOM');

-- CreateTable
CREATE TABLE "ProjectTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fieldCode" TEXT,
    "description" TEXT,
    "sourceKind" "ProjectTemplateSource" NOT NULL,
    "sourceProjectCode" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "ProjectTemplateStatus" NOT NULL DEFAULT 'NHAP',
    "createdById" UUID,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTemplate_code_key" ON "ProjectTemplate"("code");

-- CreateIndex
CREATE INDEX "ProjectTemplate_status_idx" ON "ProjectTemplate"("status");

-- CreateIndex
CREATE INDEX "ProjectTemplate_fieldCode_idx" ON "ProjectTemplate"("fieldCode");

-- CreateTable
CREATE TABLE "ProjectFolder" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "templateCode" TEXT,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "kind" "ProjectFolderKind" NOT NULL DEFAULT 'THUONG',
    "collectKind" TEXT,
    "externalRoles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "requiredPermission" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectFolder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectFolder_projectId_templateCode_key" ON "ProjectFolder"("projectId", "templateCode");

-- CreateIndex
CREATE INDEX "ProjectFolder_projectId_idx" ON "ProjectFolder"("projectId");

-- CreateIndex
CREATE INDEX "ProjectFolder_projectId_parentId_idx" ON "ProjectFolder"("projectId", "parentId");

-- AddForeignKey
ALTER TABLE "ProjectFolder" ADD CONSTRAINT "ProjectFolder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFolder" ADD CONSTRAINT "ProjectFolder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ProjectFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
