-- docs/73 SX-2: điểm chụp 360 cố định trên mặt bằng. Ảnh từng ngày vẫn ở SitePhoto360.

CREATE TABLE "CapturePoint360" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "drawingId" UUID NOT NULL,
  "revisionId" UUID NOT NULL,
  "nameKey" TEXT NOT NULL,
  "xBp" INTEGER NOT NULL,
  "yBp" INTEGER NOT NULL,
  "note" TEXT,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CapturePoint360_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CapturePoint360_projectId_nameKey_key" ON "CapturePoint360"("projectId", "nameKey");
CREATE INDEX "CapturePoint360_projectId_revisionId_idx" ON "CapturePoint360"("projectId", "revisionId");

ALTER TABLE "SitePhoto360" ADD COLUMN "capturePointId" UUID;

CREATE UNIQUE INDEX "SitePhoto360_capturePointId_capturedOn_key" ON "SitePhoto360"("capturePointId", "capturedOn");

ALTER TABLE "SitePhoto360" ADD CONSTRAINT "SitePhoto360_capturePointId_fkey" FOREIGN KEY ("capturePointId") REFERENCES "CapturePoint360"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
