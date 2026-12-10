-- VC-1d (docs/74; PL-85 CHUA-DOI-CHIEU): trạng thái "Chia sẻ" của vòng đời thông tin cho tài liệu hồ sơ thiết kế trong kho hồ sơ M28.
-- Đang soạn, Phát hành, Lưu trữ suy ra từ issuedAt và trạng thái sẵn có (HIEN_HANH, THAY_THE, HUY), không lưu cột.
ALTER TABLE "ProjectDocument" ADD COLUMN "sharedAt" TIMESTAMP(3);
ALTER TABLE "ProjectDocument" ADD COLUMN "sharedById" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "shareNote" TEXT;
