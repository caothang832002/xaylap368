-- Việc M28-2c (docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU): mốc kết thúc dự án để tính lại thời hạn lưu hồ sơ nhóm KET_THUC_DU_AN
-- và bỏ loại trừ tài liệu đã ban hành của dự án đã kết thúc khỏi đề nghị hủy.

ALTER TABLE "Project" ADD COLUMN "endedAt" DATE;
