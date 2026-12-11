-- AI-3 (docs/75): vết gợi ý loại lỗi từ ảnh (không lưu ảnh).
CREATE TABLE "PhotoLabelSuggestion" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "photoId" UUID,
    "providerCode" TEXT NOT NULL,
    "labels" JSONB NOT NULL,
    "chosenCode" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoLabelSuggestion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PhotoLabelSuggestion_projectId_createdAt_idx" ON "PhotoLabelSuggestion"("projectId", "createdAt");
CREATE INDEX "PhotoLabelSuggestion_createdAt_idx" ON "PhotoLabelSuggestion"("createdAt");
