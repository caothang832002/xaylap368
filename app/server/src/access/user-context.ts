// IAM-01: ngữ cảnh quyền của người dùng đang gọi, tính một lần cho mỗi yêu cầu.

import type { Role } from '../generated/prisma/enums.js';
import {
  COMPANY_WIDE_SHARED_DATA_ROLES,
  ROLE_PERMISSIONS,
  type Permission,
} from './permissions.js';

export interface RoleScope {
  role: Role;
  /** null = áp cho mọi dự án. */
  projectId: string | null;
}

export interface UserContext {
  userId: string;
  username: string;
  fullName: string;
  roles: RoleScope[];
  /** Quyền cấp riêng theo dự án. */
  grants: { projectId: string; permission: string }[];
  /** M8-2: tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ; M8-10: nhà cung cấp). Không khai báo = tài khoản trong công ty. */
  external?: boolean;
  /** M8-2: đối tác mà tài khoản ngoài đại diện (thầu phụ: chỉ thấy hợp đồng giao thầu của đối tác này). */
  partnerId?: string | null;
  /** M8-6: cờ mở thêm theo dự án và hợp đồng của chính thầu phụ, nạp một lần cho mỗi yêu cầu (auth.guard.ts). Không có = tắt hết. */
  externalScope?: ExternalScope;
  /** VC-4 (docs/74): đang dùng mã thông báo chỉ để cài xác thực hai lớp (auth.guard.ts). */
  twoFactorSetupOnly?: boolean;
}

/** M8-6 (docs/46 mục M8): các phần việc mở thêm cho tài khoản ngoài, bật theo từng dự án; mặc định tắt. */
export interface ExternalFeatureFlags {
  thauPhuXemKyThanhToan: boolean;
  thauPhuXemVatTuCapHo: boolean;
  thauPhuXemTonTai: boolean;
  thauPhuXemDonGia: boolean;
  tuVanGiamSatXemHopDong: boolean;
  /** M23-5b (docs/56 mục 4.8): tư vấn giám sát xem sự cố an toàn của dự án (không chi tiết nhạy cảm). */
  tuVanGiamSatXemAnToan: boolean;
  /** M31-3 (docs/64 mục 4.2, 5): tư vấn giám sát xem dữ liệu chất lượng (NCR, trạng thái bên mình trên NCR) của dự án. */
  tuVanGiamSatXemChatLuong: boolean;
  /** M12-12 (docs/58 mục A.4.4): chủ đầu tư, tư vấn giám sát xem tiến độ chỉ đọc của hợp đồng nhận thầu. */
  chuDauTuXemTienDo: boolean;
  tuVanGiamSatXemTienDo: boolean;
  /** M8-10 (docs/58 mục G.2): ba cờ còn lại của năm cờ mới — báo cáo tuần cho chủ đầu tư, hồ sơ dự án cho ngoài, công nợ cho nhà cung cấp. */
  chuDauTuXemBaoCaoTuan: boolean;
  moHoSoDuAnChoNgoai: boolean;
  nhaCungCapXemCongNo: boolean;
}

/** M29-9 (docs/62 mục 4.8): nhắn tin và gọi của tài khoản ngoài, bật theo từng dự án. Thiếu = tắt. */
export interface ExternalChatFlags {
  nhanTin: boolean;
  nhanTinRieng: boolean;
  goi: boolean;
}

export interface ExternalScope {
  /** Cờ theo mã dự án. Dự án không có ở đây = tắt hết. */
  features: Readonly<Record<string, ExternalFeatureFlags>>;
  /** Hợp đồng GIAO THẦU mà bên nhận là đối tác của tài khoản thầu phụ, ở các dự án tài khoản được mời làm thầu phụ. */
  ownContracts: readonly { id: string; projectId: string }[];
  /** M29-9. Không có = tắt hết. Tách khỏi năm cờ phần việc M8-6. */
  chat?: Readonly<Record<string, ExternalChatFlags>>;
}

/** Tập dự án: 'ALL' (mọi dự án) hoặc danh sách mã dự án. */
export type ProjectSet = 'ALL' | ReadonlySet<string>;

function roleHas(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Các dự án mà người dùng có quyền `permission`. */
export function projectsWith(ctx: UserContext, permission: Permission): ProjectSet {
  const ids = new Set<string>();
  for (const scope of ctx.roles) {
    if (!roleHas(scope.role, permission)) continue;
    if (scope.projectId === null) return 'ALL';
    ids.add(scope.projectId);
  }
  for (const grant of ctx.grants) {
    if (grant.permission === permission) ids.add(grant.projectId);
  }
  return ids;
}

export function inProjectSet(set: ProjectSet, projectId: string | null | undefined): boolean {
  if (set === 'ALL') return true;
  return projectId != null && set.has(projectId);
}

/** Người dùng có quyền `permission` trên dự án `projectId` không. */
export function can(ctx: UserContext, permission: Permission, projectId: string | null): boolean {
  if (projectId === null) {
    // Quyền không gắn dự án (danh mục, cấu hình): cần vai trò toàn công ty.
    return ctx.roles.some((s) => s.projectId === null && roleHas(s.role, permission));
  }
  return inProjectSet(projectsWith(ctx, permission), projectId);
}

/** Có quyền `permission` ở ít nhất một dự án (dùng cho danh mục dùng chung như đối tác, đơn vị). */
export function canAnywhere(ctx: UserContext, permission: Permission): boolean {
  const set = projectsWith(ctx, permission);
  return set === 'ALL' || set.size > 0;
}

/** Thấy toàn bộ dữ liệu dùng chung hay chỉ phần liên quan đến dự án được giao (mục 5). */
export function seesAllSharedData(ctx: UserContext): boolean {
  return ctx.roles.some(
    (s) => s.projectId === null && COMPANY_WIDE_SHARED_DATA_ROLES.includes(s.role),
  );
}

/** Dự án người dùng được xem: nền của lớp lọc phạm vi dùng chung. */
export function visibleProjects(ctx: UserContext): ProjectSet {
  return projectsWith(ctx, 'DU_AN_XEM');
}
