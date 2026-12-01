-- M30-4 (docs/63 mục 3.1, 6.2): giờ ước tính trên khối Tiến độ.
-- Số phút nguyên, không phải tiền. M30-5 dùng cột này để tính tải, không thêm cột nữa.

ALTER TABLE "WorkTask" ADD COLUMN "estimatedMinutes" INTEGER;
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_estimated_minutes_check" CHECK ("estimatedMinutes" IS NULL OR "estimatedMinutes" BETWEEN 1 AND 1000000);
