// UX mục A.1 và A.6: bốn bộ menu ngắn theo vai trò. Mục còn lại nằm ở "Tất cả chức năng".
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

/** 6–8 mục người đó thấy ngay. Mục không có quyền thì bỏ. */
export function primaryMenu(family: RoleFamily, visible: readonly MenuItem[]): MenuItem[] {
  const byId = new Map(visible.map((item) => [item.id, item]));
  const out: MenuItem[] = [];
  const push = (item: MenuItem | undefined) => {
    if (!item || out.some((row) => row.id === item.id) || out.length >= 8) return;
    out.push(item);
  };
  for (const id of PRIMARY_IDS[family]) push(byId.get(id));
  push(hoSoMenuItem());
  for (const id of PAD_IDS) push(byId.get(id));
  return out;
}
