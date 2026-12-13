// M26-1 (docs/58 mục C.1): nút làm nhanh theo vai trò. Hành động là hằng trong mã; quyền vẫn kiểm theo dự án đang chọn.
// Hành động của phân hệ chưa có thì bỏ qua dù cấu hình có ghi. Cấu hình hỏng thì về mặc định, không tự nới quyền.
import { ROLE_PERMISSIONS, type Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';

export const QUICK_ACTION_SETTING_KEY = 'trangHomNay.lamNhanh';

export interface QuickActionDef {
  code: string;
  label: string;
  /** null = chưa có quyền vì phân hệ chưa có. */
  permission: Permission | null;
  /** false = phân hệ chưa có, không hiện dù cấu hình ghi hành động này. */
  available: boolean;
  href: (projectId: string) => string;
}

const path = (suffix: string) => (projectId: string) => `du-an/${projectId}/${suffix}`;

export const QUICK_ACTIONS: readonly QuickActionDef[] = [
  { code: 'LAP_NHAT_KY', label: 'Lập nhật ký', permission: 'NHAT_KY_LAP', available: true, href: path('nhat-ky/lap') },
  { code: 'DE_XUAT_VAT_TU', label: 'Đề xuất vật tư', permission: 'VAT_TU_DE_XUAT', available: true, href: path('kho/de-xuat') },
  { code: 'MO_TON_TAI', label: 'Mở tồn tại', permission: 'TON_TAI_MO', available: true, href: path('hien-truong/ton-tai') },
  // Issue #53 (KT-VT-5): mỗi nút một đích riêng đúng tên nút. "Yêu cầu nghiệm thu" mở thẻ Yêu cầu (lập biên bản là việc sau);
  // "Phiếu nhập" / "Phiếu xuất" mở thẻ Nhập, xuất với biểu mẫu tương ứng mở sẵn; "Ghi thu" / "Ghi chi" mở sổ thu chi của hợp đồng
  // nhận thầu / giao thầu. Quyền giữ nguyên (KHO_NHAP_XUAT, DONG_TIEN_SUA).
  { code: 'YEU_CAU_NGHIEM_THU', label: 'Yêu cầu nghiệm thu', permission: 'NGHIEM_THU_LAP', available: true, href: path('nghiem-thu/yeu-cau') },
  { code: 'PHIEU_NHAP', label: 'Phiếu nhập', permission: 'KHO_NHAP_XUAT', available: true, href: path('kho/phieu/nhap') },
  { code: 'PHIEU_XUAT', label: 'Phiếu xuất', permission: 'KHO_NHAP_XUAT', available: true, href: path('kho/phieu/xuat') },
  { code: 'DON_MUA', label: 'Đơn mua', permission: 'DON_MUA_LAP', available: true, href: path('kho/don-mua') },
  // M9-9 chưa có: yêu cầu báo giá không hiện.
  { code: 'YEU_CAU_BAO_GIA', label: 'Yêu cầu báo giá', permission: null, available: false, href: path('kho/don-mua') },
  { code: 'LAP_KY_THANH_TOAN', label: 'Lập kỳ thanh toán', permission: 'THANH_TOAN_LAP', available: true, href: path('thanh-toan') },
  { code: 'GHI_THU', label: 'Ghi thu', permission: 'DONG_TIEN_SUA', available: true, href: path('dong-tien/thu-chi/thu') },
  { code: 'GHI_CHI', label: 'Ghi chi', permission: 'DONG_TIEN_SUA', available: true, href: path('dong-tien/thu-chi/chi') },
  // API giao việc đã có (M20-1). Nút làm nhanh vẫn ẩn đến khi có màn hình (M20-3).
  { code: 'GIAO_VIEC', label: 'Giao việc', permission: null, available: false, href: path('viec') },
  { code: 'THE_CHAM_CONG', label: 'Thẻ chấm công', permission: 'CHAM_CONG_LAP', available: true, href: path('cham-cong/lap') },
  // M23 chưa có: họp an toàn đầu ca không hiện.
  { code: 'HOP_AN_TOAN_DAU_CA', label: 'Họp an toàn đầu ca', permission: null, available: false, href: path('an-toan') },
];

const ACTION_BY_CODE = new Map(QUICK_ACTIONS.map((action) => [action.code, action]));
const KNOWN_ROLES = new Set(Object.keys(ROLE_PERMISSIONS));

export interface QuickConfig {
  theoVaiTro: { vaiTro: string; hanhDong: string[] }[];
}

/** Mặc định docs/58 mục C.1. Giám đốc dự án và ban giám đốc chỉ có giao việc — ẩn cho đến khi M20 có. */
export function defaultQuickConfig(): QuickConfig {
  return {
    theoVaiTro: [
      { vaiTro: 'CHI_HUY_TRUONG', hanhDong: ['LAP_NHAT_KY', 'DE_XUAT_VAT_TU', 'MO_TON_TAI', 'YEU_CAU_NGHIEM_THU'] },
      { vaiTro: 'KY_THUAT_HIEN_TRUONG', hanhDong: ['LAP_NHAT_KY', 'MO_TON_TAI'] },
      { vaiTro: 'THU_KHO', hanhDong: ['PHIEU_NHAP', 'PHIEU_XUAT'] },
      { vaiTro: 'PHONG_VAT_TU', hanhDong: ['DON_MUA', 'YEU_CAU_BAO_GIA'] },
      { vaiTro: 'KE_TOAN', hanhDong: ['GHI_THU', 'GHI_CHI'] },
      { vaiTro: 'PHONG_HOP_DONG', hanhDong: ['LAP_KY_THANH_TOAN'] },
      { vaiTro: 'GIAM_DOC_DU_AN', hanhDong: ['GIAO_VIEC'] },
      { vaiTro: 'BAN_GIAM_DOC', hanhDong: ['GIAO_VIEC'] },
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Đọc cấu hình đã lưu. Sai hình hoặc mọi dòng đều không dùng được thì về mặc định.
 * Vai trò, hành động lạ bị bỏ. Danh sách rỗng hợp lệ (quản trị cố ý tắt hết) thì không về mặc định.
 */
export function quickActionConfigFrom(value: unknown): { config: QuickConfig; macDinh: boolean } {
  if (!isRecord(value) || !Array.isArray(value.theoVaiTro)) return { config: defaultQuickConfig(), macDinh: true };
  const rows: QuickConfig['theoVaiTro'] = [];
  const seenRoles = new Set<string>();
  for (const row of value.theoVaiTro) {
    if (!isRecord(row) || typeof row.vaiTro !== 'string' || !KNOWN_ROLES.has(row.vaiTro) || seenRoles.has(row.vaiTro)) continue;
    if (!Array.isArray(row.hanhDong)) continue;
    const actions: string[] = [];
    for (const code of row.hanhDong) {
      if (typeof code === 'string' && ACTION_BY_CODE.has(code) && !actions.includes(code)) actions.push(code);
    }
    if (actions.length === 0) continue;
    seenRoles.add(row.vaiTro);
    rows.push({ vaiTro: row.vaiTro, hanhDong: actions });
  }
  if (rows.length === 0 && value.theoVaiTro.length > 0) return { config: defaultQuickConfig(), macDinh: true };
  return { config: { theoVaiTro: rows }, macDinh: false };
}

export interface QuickActionView {
  ma: string;
  ten: string;
  duongDan: string;
}

/**
 * Nút của các vai trò người dùng đang giữ trên đúng dự án đang chọn (vai trò toàn công ty tính cho mọi dự án).
 * Theo thứ tự cấu hình, bỏ trùng, bỏ hành động phân hệ chưa có, bỏ nút người đó không có quyền trên dự án này.
 */
export function quickActionsFor(config: QuickConfig, me: UserContext, projectId: string): QuickActionView[] {
  const held = new Set<string>(me.roles.filter((role) => role.projectId === null || role.projectId === projectId).map((role) => role.role));
  const seen = new Set<string>();
  const out: QuickActionView[] = [];
  for (const row of config.theoVaiTro) {
    if (!held.has(row.vaiTro)) continue;
    for (const code of row.hanhDong) {
      if (seen.has(code)) continue;
      const action = ACTION_BY_CODE.get(code);
      if (!action?.available || !action.permission || !can(me, action.permission, projectId)) continue;
      seen.add(code);
      out.push({ ma: action.code, ten: action.label, duongDan: action.href(projectId) });
    }
  }
  return out;
}
