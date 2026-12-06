-- M31-11b (docs/64 mục 4.7; kiểm thử M31 số 12): nhận công cụ dụng cụ từ kho M9.
-- Phiếu xuất kho đối tượng mới CONG_CU (vật tư có ToolType.materialId) — ghi sổ sinh biến động NHAP_TU_KHO;
-- phiếu hoàn của phiếu xuất đó đảo bằng biến động mới HOAN_KHO khi các cái chưa có biến động khác, ngược lại từ chối.
-- Không thêm bảng, cột.
ALTER TYPE "StockIssueTarget" ADD VALUE 'CONG_CU';
ALTER TYPE "ToolMovementKind" ADD VALUE 'HOAN_KHO';
