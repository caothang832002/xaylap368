// Tính quyền MONG ĐỢI của một tài khoản từ bảng quyền máy chủ tự công bố (GET /api/toi trả `quyen` của từng vai trò,
// lấy từ ROLE_PERMISSIONS). Bộ kiểm thử dùng kết quả này để đối chiếu với điều máy chủ THỰC SỰ cho phép
// (mã 200/403 của từng đường gọi) và điều giao diện hiện ra. Cách tính theo đúng quy tắc trong
// app/server/src/access/user-context.ts: quyền không gắn dự án cần vai trò toàn công ty; quyền theo dự án
// có khi vai trò toàn công ty hoặc vai trò gán ở dự án đó có quyền, hoặc được cấp riêng.
import type { Toi } from './phien';

function grantsOf(toi: Toi): { quyen: string; duAnId: string | null }[] {
  return (toi.quyenCapRieng ?? []).map((g) => ({ quyen: (g.quyen ?? g.permission ?? '') as string, duAnId: (g.duAnId ?? g.projectId ?? null) as string | null }));
}

/** Quyền không gắn dự án (danh mục, cấu hình, người dùng): cần vai trò toàn công ty có quyền đó. */
export function coToanCongTy(toi: Toi, quyen: string): boolean {
  return toi.vaiTro.some((r) => r.duAnId === null && r.quyen.includes(quyen));
}

/** Có quyền ở ít nhất một dự án (hoặc toàn công ty). */
export function coBatKy(toi: Toi, ...quyen: string[]): boolean {
  return quyen.some((q) => toi.vaiTro.some((r) => r.quyen.includes(q)) || grantsOf(toi).some((g) => g.quyen === q));
}

/** Có quyền trên một dự án cụ thể. */
export function coTaiDuAn(toi: Toi, quyen: string, duAnId: string): boolean {
  return toi.vaiTro.some((r) => r.quyen.includes(quyen) && (r.duAnId === null || r.duAnId === duAnId)) || grantsOf(toi).some((g) => g.quyen === quyen && g.duAnId === duAnId);
}

export function laToanCongTy(toi: Toi): boolean {
  return toi.vaiTro.some((r) => r.duAnId === null);
}

export interface PhepThuApi {
  /** Tên dễ đọc trong báo cáo. */
  ten: string;
  path: string;
  /** Có được phép không, tính từ quyền đã công bố. */
  duocPhep: (toi: Toi) => boolean;
  /** Tài khoản ngoài luôn bị chặn ở đường gọi nội bộ này. */
  chanTaiKhoanNgoai?: boolean;
}

const MAY_XEM = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'];

/** Đường gọi không gắn dự án. Điều kiện chép từ điều kiện kiểm quyền trong mã máy chủ (ghi chỗ ở cột bên phải). */
export const PHEP_THU_CONG_TY: PhepThuApi[] = [
  { ten: 'Danh sách người dùng (quản trị)', path: '/nguoi-dung', duocPhep: (t) => coToanCongTy(t, 'NGUOI_DUNG_QUAN_LY'), chanTaiKhoanNgoai: true }, // users.controller.ts
  { ten: 'Hồ sơ năng lực: công trình đã làm', path: '/nang-luc/cong-trinh', duocPhep: (t) => coBatKy(t, 'NANG_LUC_XEM', 'NANG_LUC_SUA'), chanTaiKhoanNgoai: true }, // capability.controller.ts
  { ten: 'Cơ hội dự thầu', path: '/dau-thau/co-hoi', duocPhep: (t) => coBatKy(t, 'DAU_THAU_XEM', 'DAU_THAU_SUA'), chanTaiKhoanNgoai: true }, // bids.controller.ts
  { ten: 'Danh mục máy thi công', path: '/may', duocPhep: (t) => coBatKy(t, ...MAY_XEM), chanTaiKhoanNgoai: true }, // machines.controller.ts
];

export interface PhepThuDuAn {
  ten: string;
  /** `{id}` thay bằng mã dự án đang thử. */
  path: string;
  duocPhep: (toi: Toi, duAnId: string) => boolean;
}

/** Đường gọi theo dự án. Tài khoản ngoài bị chặn (đường gọi nội bộ). */
export const PHEP_THU_DU_AN: PhepThuDuAn[] = [
  // cashflow/accounting.controller.ts: can(me, 'DONG_TIEN_XEM', projectId)
  { ten: 'Dự báo dòng tiền của dự án (tiền)', path: '/du-an/{id}/dong-tien/du-bao', duocPhep: (t, id) => !t.taiKhoanNgoai && coTaiDuAn(t, 'DONG_TIEN_XEM', id) },
  // projects/opening-balances.controller.ts: SO_DAU_KY_NHAP | SO_DAU_KY_DUYET | DONG_TIEN_XEM ở dự án
  { ten: 'Số dư đầu kỳ của dự án (tiền)', path: '/du-an/{id}/so-dau-ky', duocPhep: (t, id) => !t.taiKhoanNgoai && ['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET', 'DONG_TIEN_XEM'].some((q) => coTaiDuAn(t, q, id)) },
];
