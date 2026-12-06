// M32-4 (docs/67 mục 6.5, 6.6): kiểu dữ liệu và hàm thuần cho khu vực, đội thi công — cây tổ chức ở Quản trị → Tổ chức, ô Khu vực – Đội ở
// dự án, bộ lọc Khu vực, Đội ở Dự án, Tổng quan, Chờ tôi duyệt. Giao diện không tự quyết quyền và phạm vi: máy chủ kiểm ràng buộc cây (M32-3),
// lọc phạm vi dự án; ở đây chỉ dựng danh sách, tham số và câu chữ.

export type OrgUnitType = 'PHAP_NHAN' | 'CHI_NHANH' | 'PHONG' | 'BAN_CHI_HUY' | 'KHU_VUC' | 'DOI_THI_CONG';

/** Đơn vị như máy chủ trả ở GET /don-vi. */
export interface OrgUnit {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType;
  parentId: string | null;
  validFrom?: string;
  validTo?: string | null;
}

export const UNIT_TYPE_LABELS: Record<OrgUnitType, string> = {
  PHAP_NHAN: 'Pháp nhân',
  CHI_NHANH: 'Chi nhánh',
  PHONG: 'Phòng',
  BAN_CHI_HUY: 'Ban chỉ huy',
  KHU_VUC: 'Khu vực',
  DOI_THI_CONG: 'Đội thi công',
};

export const UNIT_TYPES = Object.keys(UNIT_TYPE_LABELS) as OrgUnitType[];

/** Vai trò thường gán theo khu vực, đội (docs/67 mục 3.2; mục 11 điểm 2, 7) — đứng đầu ô chọn; các vai trò nội bộ khác vẫn chọn được. */
export const REGION_ROLE_HINTS = ['PHO_GIAM_DOC_KHU_VUC', 'BAN_DIEU_HANH_KV', 'DOI_TRUONG'];

export interface TreeRow {
  unit: OrgUnit;
  depth: number;
}

/**
 * Cây đơn vị thành danh sách theo thứ tự duyệt sâu (cha trước con, anh em theo mã), kèm độ sâu để thụt lề. Đơn vị có cha không nằm trong danh
 * sách (cha hết hiệu lực, bị lọc) đứng ở gốc để không mất. Có vòng (dữ liệu hỏng) thì mỗi đơn vị chỉ hiện một lần.
 */
export function unitTreeRows(units: readonly OrgUnit[]): TreeRow[] {
  const ids = new Set(units.map((u) => u.id));
  const byCode = (a: OrgUnit, b: OrgUnit) => a.code.localeCompare(b.code, 'vi');
  const children = new Map<string | null, OrgUnit[]>();
  for (const u of units) {
    const key = u.parentId && ids.has(u.parentId) ? u.parentId : null;
    children.set(key, [...(children.get(key) ?? []), u]);
  }
  const rows: TreeRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const u of [...(children.get(parent) ?? [])].sort(byCode)) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      rows.push({ unit: u, depth });
      walk(u.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const u of [...units].sort(byCode)) if (!seen.has(u.id)) rows.push({ unit: u, depth: 0 });
  return rows;
}

export const regionsOf = (units: readonly OrgUnit[]): OrgUnit[] => units.filter((u) => u.type === 'KHU_VUC').sort((a, b) => a.code.localeCompare(b.code, 'vi'));

/** Đội thi công thuộc khu vực đã chọn; chưa chọn khu vực thì mọi đội (docs/67 mục 6.6: đội lọc theo khu vực). */
export function teamsOf(units: readonly OrgUnit[], regionId: string): OrgUnit[] {
  return units.filter((u) => u.type === 'DOI_THI_CONG' && (!regionId || u.parentId === regionId)).sort((a, b) => a.code.localeCompare(b.code, 'vi'));
}

/**
 * Đơn vị cha chọn được khi thêm đơn vị loại `type` — cùng ràng buộc với máy chủ (M32-3 `treeProblem`): đội thuộc một khu vực; khu vực thuộc
 * pháp nhân hoặc chi nhánh. Loại khác: mọi đơn vị (máy chủ vẫn kiểm lại).
 */
export function parentOptions(units: readonly OrgUnit[], type: OrgUnitType): OrgUnit[] {
  if (type === 'DOI_THI_CONG') return units.filter((u) => u.type === 'KHU_VUC');
  if (type === 'KHU_VUC') return units.filter((u) => u.type === 'PHAP_NHAN' || u.type === 'CHI_NHANH');
  return [...units];
}

/** Loại phải có đơn vị cha (không đặt ở gốc). */
export const needsParent = (type: OrgUnitType) => type === 'DOI_THI_CONG' || type === 'KHU_VUC';

export interface UnitFilter {
  khuVucId: string;
  doiId: string;
}

export const EMPTY_UNIT_FILTER: UnitFilter = { khuVucId: '', doiId: '' };

/** Tham số bộ lọc gửi máy chủ (M32-3: `khuVucId`, `doiId` — chỉ thu hẹp trong phạm vi người xem). Ô trống không gửi. */
export function unitFilterParams(f: UnitFilter): [string, string][] {
  return [
    ['khuVucId', f.khuVucId],
    ['doiId', f.doiId],
  ].filter(([, v]) => v) as [string, string][];
}

/** Đổi khu vực ở bộ lọc hoặc form: đội đang chọn không thuộc khu vực mới thì bỏ chọn đội. */
export function withRegion(f: UnitFilter, khuVucId: string, units: readonly OrgUnit[]): UnitFilter {
  const team = units.find((u) => u.id === f.doiId);
  return { khuVucId, doiId: team && khuVucId && team.parentId !== khuVucId ? '' : f.doiId };
}

/** Chọn đội mà chưa chọn khu vực: khu vực theo đội (máy chủ cũng lấy khu vực cha của đội). */
export function withTeam(f: UnitFilter, doiId: string, units: readonly OrgUnit[]): UnitFilter {
  const team = units.find((u) => u.id === doiId);
  return { khuVucId: team?.parentId && !f.khuVucId ? team.parentId : f.khuVucId, doiId };
}

/** Dự án đã có khu vực/đội và đổi sang giá trị khác thì máy chủ đòi lý do (M32-3, docs/67 mục 3.2: đổi ghi AuditLog kèm lý do). */
export function regionChangeNeedsReason(current: { khuVucId: string | null; doiId: string | null }, next: UnitFilter): boolean {
  const had = current.khuVucId !== null || current.doiId !== null;
  const changed = (current.khuVucId ?? '') !== next.khuVucId || (current.doiId ?? '') !== next.doiId;
  return had && changed;
}

/** "Khu vực Bắc · Đội 06" hoặc "Chưa gắn khu vực". */
export function regionText(units: readonly OrgUnit[], khuVucId: string | null | undefined, doiId: string | null | undefined): string {
  const name = (id: string | null | undefined) => (id ? units.find((u) => u.id === id)?.name ?? 'Đơn vị khác' : null);
  const parts = [name(khuVucId), name(doiId)].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Chưa gắn khu vực';
}

/** Câu xem trước khi gán vai trò theo khu vực, đội (docs/67 mục 6.5). */
export function previewText(projectCount: number, unitName: string): string {
  return projectCount === 0
    ? `Người này sẽ chưa thấy dự án nào: ${unitName} chưa có dự án gắn vào.`
    : `Người này sẽ thấy ${projectCount} dự án của ${unitName} (và các đội thuộc đơn vị này), kể cả dự án gắn thêm sau.`;
}

export interface RegionRoleRow {
  assignmentId: string;
  userId: string;
  username: string;
  fullName: string;
  role: string;
}

interface UserWithRoles {
  id: string;
  username: string;
  fullName: string;
  roles: { id: string; role: string; projectId: string | null; orgUnitId?: string | null }[];
}

/** Vai trò gán theo đúng đơn vị này (không tính đơn vị con), xếp theo tên đăng nhập. */
export function regionRolesOf(users: readonly UserWithRoles[], unitId: string): RegionRoleRow[] {
  return users
    .flatMap((u) => u.roles.filter((r) => r.orgUnitId === unitId).map((r) => ({ assignmentId: r.id, userId: u.id, username: u.username, fullName: u.fullName, role: r.role })))
    .sort((a, b) => a.username.localeCompare(b.username, 'vi') || a.role.localeCompare(b.role));
}

/** Ô chọn vai trò theo khu vực: vai trò gợi ý lên đầu, bỏ vai trò tài khoản ngoài (máy chủ không cho gán theo khu vực). */
export function regionRoleOptions(roleCodes: readonly string[], externalRoles: readonly string[]): string[] {
  const internal = roleCodes.filter((r) => !externalRoles.includes(r));
  return [...REGION_ROLE_HINTS.filter((r) => internal.includes(r)), ...internal.filter((r) => !REGION_ROLE_HINTS.includes(r))];
}
