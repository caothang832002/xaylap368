-- VC-1 (docs/74; PL-85 CHUA-DOI-CHIEU): trạng thái "Chia sẻ" của vòng đời thông tin bốn trạng thái cho phiên bản bản vẽ.
-- Đang soạn, Phát hành, Lưu trữ suy ra từ trạng thái duyệt M6-2 và trạng thái sử dụng M28-5, không lưu cột.
ALTER TABLE "DrawingRevision" ADD COLUMN "sharedAt" TIMESTAMP(3);
ALTER TABLE "DrawingRevision" ADD COLUMN "sharedById" UUID;
ALTER TABLE "DrawingRevision" ADD COLUMN "shareNote" TEXT;
