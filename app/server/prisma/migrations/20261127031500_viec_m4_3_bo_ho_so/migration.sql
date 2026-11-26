-- Việc M4-3 (docs/43): trạng thái bộ hồ sơ của kỳ thanh toán theo mã tài liệu của danh mục cấu hình.

-- AlterTable
ALTER TABLE "PaymentPeriod" ADD COLUMN     "dossier" JSONB;
