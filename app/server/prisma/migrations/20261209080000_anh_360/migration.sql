-- docs/71: ảnh 360 đặt trên phiên bản bản vẽ, so cùng một điểm qua các ngày.

CREATE TABLE "SitePhoto360" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "drawingId" UUID NOT NULL,
  "revisionId" UUID NOT NULL,
  "xBp" INTEGER NOT NULL,
  "yBp" INTEGER NOT NULL,
  "spotKey" TEXT NOT NULL,
  "capturedOn" DATE NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "ratioNote" TEXT,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SitePhoto360_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SitePhoto360_projectId_revisionId_spotKey_capturedOn_idx" ON "SitePhoto360"("projectId", "revisionId", "spotKey", "capturedOn");
