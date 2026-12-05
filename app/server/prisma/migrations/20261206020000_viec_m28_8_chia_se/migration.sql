-- Việc M28-8 (docs/61 mục 3.9, 4.9, 4.10): chia sẻ tài liệu kho hồ sơ cho tài khoản ngoài — có hạn, không có liên kết công khai.

-- CreateTable
CREATE TABLE "DocumentShare" (
    "id" UUID NOT NULL,
    "documentId" UUID,
    "folderId" UUID,
    "userId" UUID NOT NULL,
    "canDownload" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sharedById" UUID NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentShare_userId_idx" ON "DocumentShare"("userId");

-- CreateIndex
CREATE INDEX "DocumentShare_documentId_idx" ON "DocumentShare"("documentId");

-- CreateIndex
CREATE INDEX "DocumentShare_folderId_idx" ON "DocumentShare"("folderId");

-- AddForeignKey
ALTER TABLE "DocumentShare" ADD CONSTRAINT "DocumentShare_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ProjectDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentShare" ADD CONSTRAINT "DocumentShare_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "ProjectFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Đúng một trong tài liệu, thư mục.
ALTER TABLE "DocumentShare" ADD CONSTRAINT "DocumentShare_mot_doi_tuong" CHECK (("documentId" IS NULL) <> ("folderId" IS NULL));
