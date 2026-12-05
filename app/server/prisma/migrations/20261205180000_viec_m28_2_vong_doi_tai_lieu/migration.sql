-- Việc M28-2 (docs/61 mục 3.3, 4.2–4.4): kho hồ sơ — vòng đời tài liệu (phần lõi).
-- Tài liệu thay thế; mục lục tệp nén (chỉ đọc mục lục ZIP, không giải nén). Lưu tệp một lần dùng lại cột sha256, storageKey của Attachment.

ALTER TABLE "ProjectDocument" ADD COLUMN "replacedById" UUID;
ALTER TABLE "ProjectDocumentVersion" ADD COLUMN "archiveIndex" TEXT;

CREATE TABLE "ArchiveEntry" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArchiveEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ArchiveEntry_versionId_idx" ON "ArchiveEntry"("versionId");
ALTER TABLE "ArchiveEntry" ADD CONSTRAINT "ArchiveEntry_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ProjectDocumentVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tìm trùng theo mã băm (docs/61 mục 4.2).
CREATE INDEX "Attachment_sha256_idx" ON "Attachment"("sha256");
