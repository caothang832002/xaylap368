-- Việc M11-2 (docs/47 mục 4.4): giữ kết quả quyết định của thay đổi, để phụ lục bị hủy thì thay đổi quay về đúng trạng thái đã chấp thuận.

-- AlterTable
ALTER TABLE "ContractChange" ADD COLUMN "decisionResult" "ContractChangeStatus";

-- Thay đổi đã có quyết định trước khi có cột này: lấy theo trạng thái hiện tại.
UPDATE "ContractChange" SET "decisionResult" = "status" WHERE "status" IN ('CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN');
