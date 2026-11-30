// M13-8 (docs/49 mục 3.4, 4.2, 4.10): phần dùng chung của điều động — đọc điều động của đối tượng, nơi đang ở, cảnh báo "không được điều
// động" trên thẻ chấm công, thông báo cho chỉ huy trưởng khi máy hoặc tổ đổi dự án.
// Các hàm đọc ở đây dùng PrismaService KHÔNG lọc phạm vi (trùng lịch, nơi đang ở phải xét mọi dự án); nơi gọi chỉ đưa ra ngoài kết luận,
// không đưa tên dự án người xem không được thấy.
import type { PrismaService } from '../prisma/prisma.service.js';
import { dayNo, DAY_MS, locationAt, type AssignmentLike, type ResourceKind } from './dispatch-calc.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type AssignmentRow = Awaited<ReturnType<PrismaService['resourceAssignment']['findUniqueOrThrow']>>;
const vnDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

export function targetIdOf(a: { kind: ResourceKind; machineId: string | null; crewId: string | null; workerId: string | null; employeeId?: string | null }): string {
  return (a.kind === 'MAY' ? a.machineId : a.kind === 'TO_DOI' ? a.crewId : a.kind === 'NHAN_VIEN' ? a.employeeId : a.workerId) ?? '';
}

/**
 * M19-3c (docs/52 mục 3.3): khóa nơi đến của điều động — mã dự án, hoặc `DON_VI:<mã đơn vị>` khi điều động nhân viên về đơn vị (trụ sở,
 * phòng ban). Các hàm thuần (nơi đang ở, trùng lịch, sắp về – sắp đi) so khóa này như mã dự án: đơn vị không bao giờ trùng mã dự án.
 */
export const ORG_UNIT_KEY_PREFIX = 'DON_VI:';
export const destinationKey = (a: { projectId: string | null; orgUnitId: string | null }) => a.projectId ?? `${ORG_UNIT_KEY_PREFIX}${a.orgUnitId ?? ''}`;
/** Mã đơn vị nếu khóa nơi đến là đơn vị, không thì null. */
export const orgUnitOfKey = (key: string) => (key.startsWith(ORG_UNIT_KEY_PREFIX) ? key.slice(ORG_UNIT_KEY_PREFIX.length) : null);

export function toLike(a: AssignmentRow): AssignmentLike & { row: AssignmentRow } {
  return { id: a.id, projectId: destinationKey(a), kind: a.kind, targetId: targetIdOf(a), fromDate: a.fromDate, toDate: a.toDate, status: a.status, timeShareBp: a.timeShareBp, row: a };
}

const columnOf = (kind: ResourceKind) => (kind === 'MAY' ? 'machineId' : kind === 'TO_DOI' ? 'crewId' : kind === 'NHAN_VIEN' ? 'employeeId' : 'workerId');

/** Mọi điều động không HUY của các đối tượng cùng loại (mọi dự án). */
export async function assignmentsOf(db: Db, kind: ResourceKind, ids: readonly string[]): Promise<(AssignmentLike & { row: AssignmentRow })[]> {
  if (!ids.length) return [];
  const rows: AssignmentRow[] = await (db as PrismaService).resourceAssignment.findMany({ where: { kind, [columnOf(kind)]: { in: [...ids] }, status: { not: 'HUY' } }, orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }] });
  return rows.map(toLike);
}

/** Nơi đang ở tại ngày `at` của từng đối tượng (chỉ đối tượng có điều động phủ ngày đó). */
export async function locationsAt(db: Db, kind: ResourceKind, ids: readonly string[], at: Date): Promise<Map<string, string>> {
  const all = await assignmentsOf(db, kind, ids);
  const result = new Map<string, string>();
  for (const id of ids) {
    const where = locationAt(all.filter((a) => a.targetId === id), at);
    if (where) result.set(id, where);
  }
  return result;
}

/**
 * Cảnh báo (không chặn) trên thẻ chấm công — docs/49 mục 4.2, kiểm thử 6: công nhân, tổ, máy không được điều động ở dự án ngày đó.
 * Chỉ xét đối tượng ĐÃ dùng điều động (có ít nhất một điều động không hủy ở bất kỳ đâu): đối tượng chưa từng được điều động thì chưa
 * quản lý theo điều động, không cảnh báo (để dữ liệu cũ, dự án chưa dùng bảng điều phối không bị báo tràn lan).
 * Công nhân được coi là có điều động ở dự án nếu chính người đó hoặc tổ của thẻ có điều động XAC_NHAN/DANG_O phủ ngày thẻ ở dự án đó.
 */
export async function dispatchWarnings(
  db: Db,
  sheet: { projectId: string; date: Date; crewId: string | null; workerIds: readonly string[]; machineIds: readonly string[] },
  names: { crew?: string | null; workers: ReadonlyMap<string, string>; machines: ReadonlyMap<string, string> },
): Promise<string[]> {
  const [crewAs, workerAs, machineAs] = await Promise.all([
    sheet.crewId ? assignmentsOf(db, 'TO_DOI', [sheet.crewId]) : Promise.resolve([]),
    assignmentsOf(db, 'CONG_NHAN', sheet.workerIds),
    assignmentsOf(db, 'MAY', sheet.machineIds),
  ]);
  const day = vnDate(sheet.date);
  const here = (list: readonly AssignmentLike[]) => locationAt(list, sheet.date) === sheet.projectId;
  const out: string[] = [];
  const crewHere = crewAs.length > 0 && here(crewAs);
  if (crewAs.length && !crewHere) out.push(`Tổ ${names.crew ?? ''} không có điều động đã xác nhận về dự án này ngày ${day}.`.replace('Tổ  ', 'Tổ '));
  for (const id of sheet.workerIds) {
    const mine = workerAs.filter((a) => a.targetId === id);
    if (mine.length && !here(mine) && !crewHere) out.push(`${names.workers.get(id) ?? 'Công nhân'} không có điều động đã xác nhận về dự án này ngày ${day}.`);
  }
  for (const id of sheet.machineIds) {
    const mine = machineAs.filter((a) => a.targetId === id);
    if (mine.length && !here(mine)) out.push(`Máy ${names.machines.get(id) ?? ''} không có điều động đã xác nhận về dự án này ngày ${day}.`);
  }
  return out;
}

/**
 * Thông báo trong ứng dụng (lớp nhắc M7-2: bảng ReminderNotification, kênh UNG_DUNG) cho chỉ huy trưởng của các dự án liên quan khi máy
 * hoặc tổ đội được xác nhận điều động sang dự án khác. Mỗi lần xác nhận một khóa riêng nên không gửi trùng khi gọi lại.
 */
export async function notifyChiefs(db: Db, input: { projectIds: readonly string[]; assignmentId: string; message: string; dueDate: Date; eventKey: string }): Promise<number> {
  const p = db as PrismaService;
  const ids = [...new Set(input.projectIds)];
  if (!ids.length) return 0;
  const chiefs = await p.roleAssignment.findMany({ where: { role: 'CHI_HUY_TRUONG', projectId: { in: ids } }, select: { userId: true, projectId: true } });
  let count = 0;
  for (const c of chiefs) {
    const key = `DIEU_DONG:${input.assignmentId}:${input.eventKey}`;
    const exists = await p.reminderNotification.findUnique({ where: { userId_key: { userId: c.userId, key } }, select: { id: true } });
    if (exists) continue;
    await p.reminderNotification.create({
      data: { userId: c.userId, projectId: c.projectId!, key, kind: 'MAY_THI_CONG', entityId: input.assignmentId, message: input.message, dueDate: input.dueDate, level: 'MOC', milestone: null, channels: ['UNG_DUNG'] },
    });
    count += 1;
  }
  return count;
}

/** Ngày liền trước (để tìm nơi đối tượng ở ngay trước khi điều động mới bắt đầu). */
export const dayBefore = (d: Date) => new Date((dayNo(d) - 1) * DAY_MS);
