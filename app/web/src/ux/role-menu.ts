// UX mục A.1 và A.6: menu ngắn theo vai trò. GY-0025b (góp ý 22/12): mọi vai trò trong công ty đều có menu ngắn. Mục còn lại nằm ở "Tất cả chức năng".
// visibleMenu vẫn lọc theo quyền như cũ; máy chủ vẫn là nơi quyết định.
import type { Me } from '../components/common';
import { FolderOpen } from 'lucide-react';
import type { MenuItem } from '../layout/menu';

export type RoleFamily = 'giam-doc' | 'chi-huy' | 'ke-toan' | 'doi-truong';

const FAMILY_OF: Record<string, RoleFamily> = {
  BAN_GIAM_DOC: 'giam-doc',
  GIAM_DOC_DU_AN: 'giam-doc',
  PHO_GIAM_DOC_KHU_VUC: 'giam-doc',
  PHO_GIAM_DOC_THUONG_TRUC: 'giam-doc',
  BAN_DIEU_HANH_KV: 'giam-doc',
  CHI_HUY_TRUONG: 'chi-huy',
  KE_TOAN: 'ke-toan',
  KE_TOAN_TRUONG: 'ke-toan',
  DOI_TRUONG: 'doi-truong',
};

const FAMILY_ORDER: RoleFamily[] = ['giam-doc', 'chi-huy', 'ke-toan', 'doi-truong'];

/** Ưu tiên vai trò rộng hơn khi một người có nhiều vai trò. Tài khoản ngoài và vai trò khác giữ menu đầy đủ. */
export function roleFamily(me: Me | null): RoleFamily | null {
  if (!me || me.taiKhoanNgoai) return null;
  const found = new Set((me.vaiTro ?? []).map((role) => FAMILY_OF[role.vaiTro]).filter((family): family is RoleFamily => Boolean(family)));
  return FAMILY_ORDER.find((family) => found.has(family)) ?? null;
}

/**
 * KT-VT-3 (issue #53): nhóm vai trò tại một dự án. Chỉ xét vai trò toàn công ty (duAnId null) và vai trò ở đúng dự án đó,
 * để người kiêm nhiệm (kế toán ở A, đội trưởng ở B) đứng ở B thì nhận việc của đội trưởng, không nhận lối tắt tài chính của A.
 * projectId null: chưa chọn dự án, dùng roleFamily như cũ.
 */
export function roleFamilyAt(me: Me | null, projectId: string | null): RoleFamily | null {
  if (!projectId || !me) return roleFamily(me);
  const roles = (me.vaiTro ?? []).filter((role) => role.duAnId === null || role.duAnId === projectId);
  return roleFamily({ ...me, vaiTro: roles });
}

export const FAMILY_LABEL: Record<RoleFamily, string> = {
  'giam-doc': 'Giám đốc',
  'chi-huy': 'Chỉ huy trưởng',
  'ke-toan': 'Kế toán',
  'doi-truong': 'Đội trưởng',
};

/** Việc hay làm, tối đa 8 mục. Hồ sơ gom năm cửa cũ (dự án, kho, tìm, hoàn thành, văn thư). */
const PRIMARY_IDS: Record<RoleFamily, readonly string[]> = {
  'giam-doc': ['hom-nay', 'du-an', 'dong-tien', 'hieu-qua', 'bao-cao', 'hop-dong', 'nhac-han'],
  'chi-huy': ['hom-nay', 'nhat-ky', 'nghiem-thu', 'cham-cong', 'tien-do', 'an-toan', 'vat-tu-kho'],
  'ke-toan': ['hom-nay', 'thanh-toan', 'dong-tien', 'hop-dong', 'ke-toan', 'vat-tu-kho', 'bao-cao'],
  'doi-truong': ['hom-nay', 'cham-cong', 'nhat-ky', 'san-luong', 'vat-tu-kho', 'an-toan-hien-truong', 'tin-nhan'],
};

const PAD_IDS = ['du-an', 'nhat-ky', 'hop-dong', 'nhac-han', 'bao-cao', 'tin-nhan', 'san-luong', 'tien-do'] as const;

/** Thanh dưới điện thoại: chọn theo vai trò, không bỏ Nghiệm thu của chỉ huy trưởng. */
export const ROLE_MOBILE_IDS: Record<RoleFamily, readonly string[]> = {
  'giam-doc': ['hom-nay', 'dong-tien', 'bao-cao', 'nhac-han', 'tin-nhan'],
  'chi-huy': ['hom-nay', 'nhat-ky', 'nghiem-thu', 'cham-cong', 'tin-nhan'],
  'ke-toan': ['hom-nay', 'thanh-toan', 'dong-tien', 'hop-dong', 'nhac-han'],
  'doi-truong': ['hom-nay', 'cham-cong', 'nhat-ky', 'san-luong', 'vat-tu-kho'],
};

/** Một cửa Hồ sơ. Các đường dẫn cũ vẫn mở được và làm mục này sáng. */
export function hoSoMenuItem(): MenuItem {
  return {
    id: 'ho-so-chung',
    label: 'Hồ sơ',
    icon: FolderOpen,
    path: () => 'ho-so-tap-trung',
    pages: ['ho-so-chung', 'kho-ho-so-du-an', 'kho-ho-so', 'tim-ho-so', 'mo-ho-so', 'ho-so-du-an', 'van-thu', 'vao-so-van-thu', 'soan-van-thu', 'muc-van-thu'],
  };
}

/**
 * GY-0025b: menu ngắn của các vai trò không thuộc bốn nhóm trên. Bộ mục là đề xuất theo quyền của từng vai trò, 368 góp ý thì sửa ở đây.
 * Các vai trò này không có thẻ riêng ở trang Hôm nay nên không thêm vào RoleFamily.
 */
export const PRIMARY_OF_ROLE: Record<string, readonly string[]> = {
  QUAN_TRI: ['hom-nay', 'du-an', 'quan-tri', 'nhan-su', 'bao-cao', 'nhac-han', 'tin-nhan'],
  KY_THUAT_HIEN_TRUONG: ['hom-nay', 'nhat-ky', 'nghiem-thu', 'tien-do', 'hien-truong', 'an-toan-hien-truong', 'tem-vi-tri'],
  THU_KHO: ['hom-nay', 'vat-tu-kho', 'cong-cu', 'nhan-ve', 'chuyen-xe', 'viec-cua-toi', 'tin-nhan'],
  PHONG_VAT_TU: ['hom-nay', 'vat-tu-kho', 'hoa-don-dien-tu', 'cong-cu', 'hop-dong', 'bao-cao', 'nhac-han'],
  PHONG_THIET_BI: ['hom-nay', 'may-thi-cong', 'dieu-phoi', 'chuyen-xe', 'cong-cu', 'bao-cao', 'nhac-han'],
  TRAM_TRUONG: ['hom-nay', 'tram-tron', 'chuyen-xe', 'vat-tu-kho', 'may-thi-cong', 'viec-cua-toi', 'tin-nhan'],
  PHONG_HOP_DONG: ['hom-nay', 'hop-dong', 'thay-doi', 'thanh-toan', 'bao-lanh', 'bao-cao', 'nhac-han'],
  PHONG_KE_HOACH: ['hom-nay', 'dau-thau', 'ho-so-nang-luc', 'tien-do', 'san-luong', 'hop-dong', 'bao-cao'],
  PHAP_CHE: ['hom-nay', 'hop-dong', 'thay-doi', 'bao-lanh', 'bao-hiem-bao-hanh', 'nhac-han', 'bao-cao'],
  PHONG_NHAN_SU: ['hom-nay', 'nhan-su', 'hop-dong-lao-dong', 'cham-cong-vp', 'don-nghi', 'bang-luong', 'nang-luc-dao-tao'],
  PHONG_TONG_HOP: ['hom-nay', 'van-thu', 'nhan-su', 'don-nghi', 'cuoc-hop', 'lich', 'tin-nhan'],
  VAN_THU: ['hom-nay', 'van-thu', 'tim-ho-so', 'viec-cua-toi', 'cuoc-hop', 'lich', 'tin-nhan'],
  CAN_BO_AN_TOAN: ['hom-nay', 'an-toan', 'an-toan-hien-truong', 'hien-truong', 'camera', 'nhat-ky', 'nhac-han'],
  CAN_BO_CHAT_LUONG: ['hom-nay', 'chat-luong', 'nghiem-thu', 'hien-truong', 'nhat-ky', 'tem-vi-tri', 'nhac-han'],
};

/** Vai trò chưa có bộ riêng (vai trò thêm sau này): vẫn có menu ngắn chung. */
const PRIMARY_COMMON: readonly string[] = ['hom-nay', 'viec-cua-toi', 'du-an', 'lich', 'tin-nhan', 'bao-cao', 'nhac-han'];

/**
 * Menu ngắn của người đang đăng nhập ở dự án đang chọn. Bốn nhóm vai trò rộng đi trước (như trang Hôm nay); còn lại theo vai trò đầu tiên
 * có trong bảng. Tài khoản ngoài chỉ có vài mục nên giữ nguyên (null).
 */
export function shortMenuAt(me: Me | null, projectId: string | null, visible: readonly MenuItem[]): MenuItem[] | null {
  if (!me || me.taiKhoanNgoai) return null;
  const family = roleFamilyAt(me, projectId);
  if (family) return primaryMenu(family, visible);
  const here = (me.vaiTro ?? []).filter((role) => !projectId || role.duAnId === null || role.duAnId === projectId).map((role) => role.vaiTro);
  const all = (me.vaiTro ?? []).map((role) => role.vaiTro);
  if (all.length === 0) return null;
  const role = Object.keys(PRIMARY_OF_ROLE).find((code) => here.includes(code)) ?? Object.keys(PRIMARY_OF_ROLE).find((code) => all.includes(code));
  return pickMenu(role ? PRIMARY_OF_ROLE[role]! : PRIMARY_COMMON, visible);
}

/** 6–8 mục người đó thấy ngay. Mục không có quyền thì bỏ. */
export function primaryMenu(family: RoleFamily, visible: readonly MenuItem[]): MenuItem[] {
  return pickMenu(PRIMARY_IDS[family], visible);
}

function pickMenu(ids: readonly string[], visible: readonly MenuItem[]): MenuItem[] {
  const byId = new Map(visible.map((item) => [item.id, item]));
  const out: MenuItem[] = [];
  const push = (item: MenuItem | undefined) => {
    if (!item || out.some((row) => row.id === item.id) || out.length >= 8) return;
    out.push(item);
  };
  for (const id of ids) push(byId.get(id));
  push(hoSoMenuItem());
  for (const id of PAD_IDS) push(byId.get(id));
  return out;
}

/** GY-0039: đưa các mục đã ghim lên đầu menu ngắn. Mục ghim mà người dùng không còn thấy (đổi vai trò, đổi dự án) thì bỏ qua. */
export function withPins(primary: readonly MenuItem[], visible: readonly MenuItem[], pins: readonly string[]): MenuItem[] {
  const pinned = pins.flatMap((id) => visible.find((item) => item.id === id && !item.soon) ?? primary.find((item) => item.id === id) ?? []);
  return [...pinned, ...primary.filter((item) => !pinned.some((row) => row.id === item.id))];
}
