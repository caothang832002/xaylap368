-- Việc M11-5b (docs/47 mục 6.5): khóa đồng bộ của thay đổi hợp đồng lập từ điện thoại lúc mất mạng.
-- Gửi lại cùng khóa thì máy chủ trả thay đổi đã lập, không lập bản thứ hai.
ALTER TABLE "ContractChange" ADD COLUMN "syncKey" TEXT;

CREATE UNIQUE INDEX "ContractChange_syncKey_key" ON "ContractChange"("syncKey");
