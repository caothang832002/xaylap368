-- M33-2 (docs/68 mục 9): trợ lý AI trả lời phiếu góp ý qua tệp; mã tệp trả lời để nhập lại không bị trùng.
ALTER TABLE "FeedbackMessage" ADD COLUMN "externalRef" TEXT;
CREATE UNIQUE INDEX "FeedbackMessage_externalRef_key" ON "FeedbackMessage"("externalRef");
