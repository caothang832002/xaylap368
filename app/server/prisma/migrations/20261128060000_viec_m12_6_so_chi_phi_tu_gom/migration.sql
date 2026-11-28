-- Việc M12-6 (docs/48 mục 4.5, 10): cờ giao thẳng ở dòng đơn mua (mặc định nhập kho, không đổi hành vi của M9).

-- AlterTable
ALTER TABLE "PurchaseOrderLine" ADD COLUMN "directDelivery" BOOLEAN NOT NULL DEFAULT false;
