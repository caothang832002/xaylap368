// GY-0004 (phiếu góp ý 18/12/2026): thẻ "Khởi tạo dự án" — ai làm được bước nào. Người thiếu quyền không thấy nút "Làm bước này" (trước đây
// bấm vào thì ra trang báo không có quyền, hoặc rơi sang thẻ không liên quan) mà thấy chữ ghi vai trò phụ trách.
// Chỉ là lớp hiển thị: quyền lấy đúng quyền máy chủ đòi khi lưu, máy chủ vẫn quyết. Bài kiểm thử đối chiếu bảng này với ROLE_PERMISSIONS.
import { canDo, type Me } from '../components/common';
import { ROLE_LABELS } from '../layout/menu';

export interface StepAccess {
  /** Có một trong các quyền này là làm được (lập hoặc duyệt) phần việc của bước. */
  anyPermission: readonly string[];
  /** Quyền toàn công ty (không theo dự án). */
  companyWide?: boolean;
  /** Vai trò phụ trách, ghi ra cho người không làm được. */
  roles: readonly string[];
}

export const SETUP_STEP_ACCESS: Readonly<Record<string, StepAccess>> = {
  THONG_TIN_DU_AN: { anyPermission: ['DU_AN_SUA'], roles: ['PHONG_HOP_DONG', 'PHONG_TONG_HOP'] },
  HOP_DONG_NHAN_THAU: { anyPermission: ['HOP_DONG_SUA'], roles: ['PHONG_HOP_DONG', 'PHONG_TONG_HOP'] },
  TIEN_DO_DANG_DUNG: { anyPermission: ['TIEN_DO_SUA', 'TIEN_DO_DUYET'], roles: ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] },
  DINH_MUC_VAT_TU: { anyPermission: ['KHO_DINH_MUC_SUA'], roles: ['PHONG_HOP_DONG', 'PHONG_VAT_TU'] },
  HOP_DONG_GIAO_THAU: { anyPermission: ['HOP_DONG_SUA'], roles: ['PHONG_HOP_DONG', 'PHONG_TONG_HOP'] },
  DU_TOAN_NOI_BO: { anyPermission: ['CHI_PHI_DU_TOAN_SUA', 'CHI_PHI_DU_TOAN_DUYET'], roles: ['PHONG_HOP_DONG', 'GIAM_DOC_DU_AN'] },
  GAN_NGUOI: { anyPermission: ['NGUOI_DUNG_QUAN_LY'], companyWide: true, roles: ['QUAN_TRI'] },
  MAU_NHAT_KY_VA_KY: { anyPermission: ['NHAT_KY_MAU_SUA', 'NGHIEM_THU_CAU_HINH_SUA'], roles: ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] },
};

/** Chưa tải được thông tin người dùng, hoặc bước lạ (cấu hình thêm) thì coi như làm được — máy chủ sẽ từ chối nếu thiếu quyền. */
export function canDoSetupStep(me: Me | null | undefined, code: string, projectId: string): boolean {
  const access = SETUP_STEP_ACCESS[code];
  if (!access || !me) return true;
  return access.anyPermission.some((p) => canDo(me, p, access.companyWide ? null : projectId));
}

/** "Giám đốc dự án hoặc Chỉ huy trưởng". */
export function setupStepOwner(code: string): string {
  return (SETUP_STEP_ACCESS[code]?.roles ?? []).map((role) => ROLE_LABELS[role] ?? role).join(' hoặc ');
}
