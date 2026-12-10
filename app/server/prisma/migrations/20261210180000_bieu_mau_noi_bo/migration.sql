-- docs/73 SX-7: trình tạo biểu mẫu và sổ theo dõi nội bộ (định nghĩa có phiên bản, bản ghi theo dự án).

CREATE TABLE "InternalForm" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "currentVersion" INTEGER NOT NULL DEFAULT 1,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InternalForm_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternalForm_kind_check" CHECK ("kind" IN ('BIEU_MAU', 'SO_THEO_DOI'))
);

CREATE UNIQUE INDEX "InternalForm_code_key" ON "InternalForm"("code");

CREATE TABLE "InternalFormVersion" (
  "id" UUID NOT NULL,
  "formId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "fields" JSONB NOT NULL,
  "entryRoles" JSONB NOT NULL,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalFormVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InternalFormVersion_formId_version_key" ON "InternalFormVersion"("formId", "version");

ALTER TABLE "InternalFormVersion" ADD CONSTRAINT "InternalFormVersion_formId_fkey" FOREIGN KEY ("formId") REFERENCES "InternalForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InternalFormEntry" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "formId" UUID NOT NULL,
  "versionId" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "values" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NHAP',
  "cancelReason" TEXT,
  "createdById" UUID,
  "updatedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InternalFormEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InternalFormEntry_formId_projectId_seq_key" ON "InternalFormEntry"("formId", "projectId", "seq");
CREATE INDEX "InternalFormEntry_projectId_formId_idx" ON "InternalFormEntry"("projectId", "formId");

ALTER TABLE "InternalFormEntry" ADD CONSTRAINT "InternalFormEntry_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "InternalFormVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
