-- Bản nháp tóm tắt báo cáo tuần. Không tự gửi.
ALTER TABLE "PeriodicReport" ADD COLUMN "summaryDraft" TEXT;
ALTER TABLE "PeriodicReport" ADD COLUMN "summarySource" TEXT;
ALTER TABLE "PeriodicReport" ADD COLUMN "summaryEditedAt" TIMESTAMP(3);
