-- M19-7c (docs/52 mục 3.7): tệp của buổi đào tạo (tài liệu, danh sách ký).

-- CreateTable
CREATE TABLE "TrainingSessionFile" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "fileGroup" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingSessionFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrainingSessionFile_sessionId_idx" ON "TrainingSessionFile"("sessionId");

-- AddForeignKey
ALTER TABLE "TrainingSessionFile" ADD CONSTRAINT "TrainingSessionFile_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
