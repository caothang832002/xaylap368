-- GL-2 (docs/59 mục 2–3): mã ca theo danh mục cấu hình cho nhật ký và chấm công; nguồn vốn chi tiết của dự án.

-- AlterTable
ALTER TABLE "SiteDiary" ADD COLUMN     "shiftCode" TEXT;

-- AlterTable
ALTER TABLE "Timesheet" ADD COLUMN     "shiftCode" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "fundingDetailCode" TEXT;

-- Dữ liệu cũ: ca ngày ứng với ca 1, ca đêm ứng với ca 3 (cấu hình mặc định `caLamViec`).
UPDATE "SiteDiary" SET "shiftCode" = CASE WHEN "shift" = 'CA_DEM' THEN 'CA_3' ELSE 'CA_1' END WHERE "shiftCode" IS NULL;
UPDATE "Timesheet" SET "shiftCode" = CASE WHEN "shift" = 'CA_DEM' THEN 'CA_3' ELSE 'CA_1' END WHERE "shiftCode" IS NULL;
