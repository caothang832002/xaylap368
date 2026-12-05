-- Việc M30-11 (docs/63 mục 3.5, 4.8; PL-17, PL-45 — CHUA-DOI-CHIEU): đường dẫn lịch riêng iCalendar.
-- Chỉ lưu mã băm SHA-256 của mã bí mật. Mỗi người tối đa một đường dẫn còn hiệu lực.

-- CreateEnum
CREATE TYPE "CalendarFeedDetail" AS ENUM ('DAY_DU', 'CHI_BAN');

-- CreateTable
CREATE TABLE "CalendarFeedToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "includeMeetings" BOOLEAN NOT NULL DEFAULT true,
    "includeTasks" BOOLEAN NOT NULL DEFAULT true,
    "includeLeave" BOOLEAN NOT NULL DEFAULT true,
    "detail" "CalendarFeedDetail" NOT NULL DEFAULT 'DAY_DU',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    "lastReadAt" TIMESTAMP(3),
    "readCount" INTEGER NOT NULL DEFAULT 0,
    "rateWindowStart" TIMESTAMP(3),
    "rateWindowCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CalendarFeedToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CalendarFeedToken_tokenHash_key" ON "CalendarFeedToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CalendarFeedToken_userId_idx" ON "CalendarFeedToken"("userId");

-- Mã băm SHA-256 dạng hex 64 ký tự (không bao giờ lưu mã gốc).
ALTER TABLE "CalendarFeedToken" ADD CONSTRAINT "CalendarFeedToken_hash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');

-- Mỗi người tối đa một đường dẫn còn hiệu lực.
CREATE UNIQUE INDEX "CalendarFeedToken_mot_hieu_luc" ON "CalendarFeedToken"("userId") WHERE "revokedAt" IS NULL;
