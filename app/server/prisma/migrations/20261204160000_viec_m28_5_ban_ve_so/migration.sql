-- M28-5 (docs/61 mục 3.6, 4.6): bản vẽ số — người theo dõi và xác nhận đã xem phiên bản mới.
-- Trạng thái sử dụng của bản vẽ được SUY RA từ phiên bản, không có cột lưu riêng.

CREATE TYPE "DrawingWatcherSource" AS ENUM ('TU_THEO_DOI', 'MAC_DINH_VAI_TRO', 'DA_TAI_BAN_CU');

CREATE TABLE "DrawingWatcher" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "drawingId" UUID,
  "wbsNodeId" UUID,
  "source" "DrawingWatcherSource" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DrawingWatcher_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DrawingRevisionAck" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "drawingId" UUID NOT NULL,
  "revisionId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "notifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ackedAt" TIMESTAMP(3),
  CONSTRAINT "DrawingRevisionAck_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DrawingWatcher_userId_scopeKey_key" ON "DrawingWatcher"("userId", "scopeKey");
CREATE INDEX "DrawingWatcher_projectId_scopeKey_idx" ON "DrawingWatcher"("projectId", "scopeKey");
CREATE UNIQUE INDEX "DrawingRevisionAck_revisionId_userId_key" ON "DrawingRevisionAck"("revisionId", "userId");
CREATE INDEX "DrawingRevisionAck_projectId_ackedAt_idx" ON "DrawingRevisionAck"("projectId", "ackedAt");

ALTER TABLE "DrawingWatcher" ADD CONSTRAINT "DrawingWatcher_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DrawingRevisionAck" ADD CONSTRAINT "DrawingRevisionAck_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DrawingRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
