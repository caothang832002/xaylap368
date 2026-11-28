-- Việc M13-9 (docs/49 mục 4.9): sổ chi phí tự gom từ thẻ chấm công đã duyệt — nguồn CHAM_CONG (nhân công) và CA_MAY (giờ máy của máy 368);
-- thẻ chấm công chụp hệ số làm thêm và tỷ lệ tính giờ máy chờ lúc duyệt.

-- AlterEnum
ALTER TYPE "CostEntrySource" ADD VALUE 'CHAM_CONG';
ALTER TYPE "CostEntrySource" ADD VALUE 'CA_MAY';

-- AlterTable
ALTER TABLE "Timesheet" ADD COLUMN     "overtimeFactorBp" INTEGER,
ADD COLUMN     "idleCostRatioBp" INTEGER;
