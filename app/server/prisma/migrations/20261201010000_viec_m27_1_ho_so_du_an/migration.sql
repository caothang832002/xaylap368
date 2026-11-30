-- Việc M27-1 (docs/58 mục F): hồ sơ dự án.
-- Cây mẫu nằm ở AppSetting khóa hoSoDuAn.cayMau (không có bảng riêng).
-- Tệp của một phiên bản là Attachment entityType = ProjectDocumentVersion. Không sửa byte phiên bản đã có.
-- Xóa dự án xóa thư mục (đã có từ M26-4) rồi tài liệu và phiên bản (CASCADE).

ALTER TABLE "ProjectFolder" ADD COLUMN "externalUpload" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ExternalAccessSetting" ADD COLUMN "externalFolders" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "DocumentDirection" AS ENUM ('DEN', 'DI', 'NOI_BO');

CREATE TYPE "ProjectDocumentStatus" AS ENUM ('HIEN_HANH', 'THAY_THE', 'HUY');

CREATE TABLE "ProjectDocument" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "folderId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "documentNumber" TEXT,
    "documentDate" DATE,
    "issuedBy" TEXT,
    "direction" "DocumentDirection",
    "labels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status" "ProjectDocumentStatus" NOT NULL DEFAULT 'HIEN_HANH',
    "cancelReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProjectDocumentVersion" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "changeNote" TEXT,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectDocumentVersion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProjectDocument_projectId_folderId_idx" ON "ProjectDocument"("projectId", "folderId");

CREATE INDEX "ProjectDocument_projectId_status_idx" ON "ProjectDocument"("projectId", "status");

CREATE UNIQUE INDEX "ProjectDocumentVersion_documentId_versionNumber_key" ON "ProjectDocumentVersion"("documentId", "versionNumber");

CREATE INDEX "ProjectDocumentVersion_projectId_idx" ON "ProjectDocumentVersion"("projectId");

ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "ProjectFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectDocumentVersion" ADD CONSTRAINT "ProjectDocumentVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectDocumentVersion" ADD CONSTRAINT "ProjectDocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
