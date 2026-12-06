-- M32-1 (docs/67 mục 3.1, 4.1): duyệt song song — cấp có nhiều nhánh, bước ghi nhánh và kết quả việc kiểm.
-- Không thêm bảng. Bảng hạn mức, phiên duyệt cũ (không có branches / branchCode) chạy như trước.
ALTER TABLE "ApprovalPolicyLevel" ADD COLUMN "branches" JSONB;
-- Cấp song song thì vai trò đặt ở từng nhánh: roles của cấp phải rỗng.
ALTER TABLE "ApprovalPolicyLevel" ADD CONSTRAINT "ApprovalPolicyLevel_branches_roles_rong" CHECK ("branches" IS NULL OR cardinality("roles") = 0);

-- Bảng bước duyệt vẫn chỉ thêm, không sửa, không xóa (trigger "ApprovalStep_chi_them" của M14-2c giữ nguyên).
ALTER TABLE "ApprovalStep" ADD COLUMN "branchCode" TEXT;
ALTER TABLE "ApprovalStep" ADD COLUMN "checklistResult" JSONB;
