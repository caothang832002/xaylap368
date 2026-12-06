// M32-3 (docs/67 mục 3.2, 4.2): vai trò gán theo khu vực hoặc đội thi công.
//
// Một RoleAssignment có `orgUnitId` (khu vực KHU_VUC hoặc đội DOI_THI_CONG) được mở thành các phạm vi vai trò THEO DỰ ÁN cho mọi dự án có
// `regionUnitId` hoặc `teamUnitId` là đơn vị đó hoặc đơn vị con còn hiệu lực hôm nay. Không có dự án nào thì không sinh phạm vi nào —
// tuyệt đối không coi là vai trò toàn công ty (projectId null). Nhờ mở ở lớp nạp, các hàm `projectsWith`, `can`, lớp lọc phạm vi, `holdsLevel`
// không phải đổi. Đọc bằng client không lọc phạm vi (đơn vị, dự án là dữ liệu dùng chung để tính quyền).

import type { Role } from '../generated/prisma/enums.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

/** Loại đơn vị nhận gán vai trò theo đơn vị (mục 4.2 điểm 3). */
export const REGION_UNIT_TYPES = ['KHU_VUC', 'DOI_THI_CONG'] as const;

export interface RawAssignment {
  role: Role;
  projectId: string | null;
  orgUnitId?: string | null;
}

export interface RawUserAssignment extends RawAssignment {
  userId: string;
}

function startOfToday(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Đơn vị và mọi đơn vị con còn hiệu lực tại `now`, theo từng đơn vị gốc. Gốc hết hiệu lực thì không có gì. */
export async function unitSubtrees(db: Db, rootIds: readonly string[], now = new Date()): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  if (!rootIds.length) return result;
  const today = startOfToday(now);
  const units: { id: string; parentId: string | null; validFrom: Date; validTo: Date | null }[] = await db.orgUnit.findMany({
    select: { id: true, parentId: true, validFrom: true, validTo: true },
  });
  const alive = (u: { validFrom: Date; validTo: Date | null }) => u.validFrom.getTime() <= today.getTime() && (u.validTo === null || u.validTo.getTime() >= today.getTime());
  const byId = new Map(units.map((u) => [u.id, u]));
  const children = new Map<string, string[]>();
  for (const u of units) {
    if (!u.parentId || !alive(u)) continue;
    const list = children.get(u.parentId) ?? [];
    list.push(u.id);
    children.set(u.parentId, list);
  }
  for (const root of new Set(rootIds)) {
    const set = new Set<string>();
    const r = byId.get(root);
    if (r && alive(r)) {
      const stack = [root];
      while (stack.length) {
        const id = stack.pop()!;
        if (set.has(id)) continue;
        set.add(id);
        stack.push(...(children.get(id) ?? []));
      }
    }
    result.set(root, set);
  }
  return result;
}

/** Mã các dự án thuộc từng đơn vị gốc (dự án gắn khu vực hoặc đội là đơn vị đó hoặc đơn vị con). */
export async function projectsOfUnits(db: Db, rootIds: readonly string[], now = new Date()): Promise<Map<string, string[]>> {
  const subtrees = await unitSubtrees(db, rootIds, now);
  const all = [...new Set([...subtrees.values()].flatMap((s) => [...s]))];
  const result = new Map<string, string[]>();
  if (!all.length) {
    for (const root of subtrees.keys()) result.set(root, []);
    return result;
  }
  const projects: { id: string; regionUnitId: string | null; teamUnitId: string | null }[] = await db.project.findMany({
    where: { OR: [{ regionUnitId: { in: all } }, { teamUnitId: { in: all } }] },
    select: { id: true, regionUnitId: true, teamUnitId: true },
  });
  for (const [root, set] of subtrees) {
    result.set(root, projects.filter((p) => (p.regionUnitId !== null && set.has(p.regionUnitId)) || (p.teamUnitId !== null && set.has(p.teamUnitId))).map((p) => p.id));
  }
  return result;
}

/** Mở các gán theo đơn vị thành phạm vi theo dự án; gán theo dự án hoặc toàn công ty giữ nguyên. */
export async function expandRoleScopes(db: Db, rows: readonly RawAssignment[], now = new Date()): Promise<{ role: Role; projectId: string | null }[]> {
  const unitIds = rows.map((r) => r.orgUnitId).filter((id): id is string => !!id);
  const byUnit = unitIds.length ? await projectsOfUnits(db, unitIds, now) : new Map<string, string[]>();
  const out: { role: Role; projectId: string | null }[] = [];
  const seen = new Set<string>();
  const push = (role: Role, projectId: string | null) => {
    const key = `${role}|${projectId ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ role, projectId });
  };
  for (const r of rows) {
    if (r.orgUnitId) {
      for (const projectId of byUnit.get(r.orgUnitId) ?? []) push(r.role, projectId);
    } else push(r.role, r.projectId);
  }
  return out;
}

/** Như `expandRoleScopes` nhưng giữ người dùng — nguồn "ai duyệt được" của bộ luồng duyệt (mục 4.2 điểm 2). */
export async function expandUserAssignments(db: Db, rows: readonly RawUserAssignment[], now = new Date()): Promise<{ userId: string; role: Role; projectId: string | null }[]> {
  const unitIds = rows.map((r) => r.orgUnitId).filter((id): id is string => !!id);
  const byUnit = unitIds.length ? await projectsOfUnits(db, unitIds, now) : new Map<string, string[]>();
  const out: { userId: string; role: Role; projectId: string | null }[] = [];
  for (const r of rows) {
    if (r.orgUnitId) {
      for (const projectId of byUnit.get(r.orgUnitId) ?? []) out.push({ userId: r.userId, role: r.role, projectId });
    } else out.push({ userId: r.userId, role: r.role, projectId: r.projectId });
  }
  return out;
}

/** Đơn vị và mọi đơn vị cha (dùng cho điều kiện bậc DON_VI, KHU_VUC so cả đơn vị cha — mục 3.2). */
export async function unitWithAncestors(db: Db, unitId: string | null): Promise<string[]> {
  if (!unitId) return [];
  const out: string[] = [];
  let id: string | null = unitId;
  for (let guard = 0; id && guard < 30 && !out.includes(id); guard += 1) {
    out.push(id);
    const unit: { parentId: string | null } | null = await db.orgUnit.findUnique({ where: { id }, select: { parentId: true } });
    id = unit?.parentId ?? null;
  }
  return out;
}

/**
 * M32-3 (docs/67 mục 4.2 điểm 6): bộ lọc "Khu vực", "Đội" ở API — trả tập mã dự án thuộc CẢ các đơn vị đã chọn (null = không lọc). Chỉ dùng để
 * thu hẹp kết quả đã lọc phạm vi; không cấp thêm quyền. Mã không phải UUID → `invalid`.
 */
export async function unitFilterProjects(db: Db, khuVucId?: string, doiId?: string): Promise<{ ids: Set<string> | null; invalid: boolean }> {
  const units = [khuVucId, doiId].filter((v): v is string => !!v);
  if (!units.length) return { ids: null, invalid: false };
  if (units.some((v) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))) return { ids: null, invalid: true };
  const byUnit = await projectsOfUnits(db, units);
  const sets = units.map((u) => new Set(byUnit.get(u) ?? []));
  return { ids: new Set([...sets[0]].filter((pid) => sets.every((set) => set.has(pid)))), invalid: false };
}
