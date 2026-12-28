-- GY-0045 (anh Cao Thắng duyệt 28/12/2026): lý do phần đề nghị thanh toán không được bên giao thầu chấp nhận. Chỉ ghi chú, không dùng để tính tiền.
ALTER TABLE "PaymentPeriod" ADD COLUMN "shortfallReason" TEXT;
