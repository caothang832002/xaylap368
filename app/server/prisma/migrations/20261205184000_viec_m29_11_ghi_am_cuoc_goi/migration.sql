-- M29-11 (docs/62 mục 3.4, 4.9; PL-75, PL-76 — CHUA-DOI-CHIEU): ghi âm, ghi hình cuộc gọi.
-- Không có projectId: đọc theo thành viên cuộc trò chuyện như cuộc gọi. Tài liệu kho là mã, không khóa ngoại.

CREATE TYPE "CallRecordingKind" AS ENUM ('AM_THANH', 'HINH_VA_TIENG');
CREATE TYPE "CallRecordingStatus" AS ENUM ('DANG_GHI', 'DANG_XU_LY', 'DA_LUU', 'LOI');

CREATE TABLE "CallRecording" (
  "id" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "kind" "CallRecordingKind" NOT NULL,
  "status" "CallRecordingStatus" NOT NULL,
  "startedById" UUID NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "stoppedById" UUID,
  "stoppedAt" TIMESTAMP(3),
  "providerRecordingId" TEXT,
  "documentId" UUID,
  "durationSeconds" INTEGER,
  "sha256" TEXT,
  "presentUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "errorNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallRecording_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CallRecording_sessionId_status_idx" ON "CallRecording"("sessionId", "status");
CREATE INDEX "CallRecording_startedById_idx" ON "CallRecording"("startedById");

ALTER TABLE "CallRecording"
  ADD CONSTRAINT "CallRecording_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "CallSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Một cuộc gọi chỉ có một lần ghi đang chạy.
CREATE UNIQUE INDEX "CallRecording_one_active" ON "CallRecording"("sessionId") WHERE "status" = 'DANG_GHI';
