// M30-1 (docs/63 mục 4.1): bước Kanban và thứ tự thẻ. Không đụng Prisma — bài kiểm thử gọi thẳng.
// Máy chủ quyết bước hợp lệ theo luồng M20. Giao diện (M30-2) chỉ tô cột có trong danh sách này.

export const BOARD_COLUMNS = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'HOAN_THANH', 'TAM_DUNG', 'TU_CHOI_NHAN', 'HUY'] as const;
export const BOARD_CARD_LIMIT = 300;
export const BOARD_TRUNCATED_MESSAGE = 'Thu hẹp bộ lọc.';
export const KANBAN_PREF_CODE = 'viec-kanban';
export const SAVED_FILTER_LIMIT = 10;
export const LABEL_COLORS = ['dp-mau-0', 'dp-mau-1', 'dp-mau-2', 'dp-mau-3', 'dp-mau-4', 'dp-mau-5', 'dp-mau-6', 'dp-mau-7'] as const;

const PAUSABLE = new Set(['CHO_NHAN', 'DA_NHAN', 'DANG_LAM']);
const PRIORITY_RANK: Record<string, number> = { KHAN: 0, CAO: 1, BINH_THUONG: 2, THAP: 3 };

export type StepNeed = 'lyDo' | 'ketQua' | 'chatLuong';

export interface BoardStep {
  den: string;
  ma: string;
  batBuoc: StepNeed[];
}

export interface BlockedStep {
  den: string;
  ma: string;
  lyDo: string;
}

export interface BoardSteps {
  buoc: BoardStep[];
  chan: BlockedStep[];
}

export interface StepTask {
  status: string;
  assignerId: string;
  assigneeId: string;
  reviewerId: string | null;
  needsResultApproval: boolean;
  statusBeforePause: string | null;
  openChildCount: number;
}

export interface BoardCardSort {
  effectiveDueAt: Date;
  priority: string;
  number: string;
  status: string;
  assigneeId: string;
  assigneeName: string;
}

/** Việc con còn mở: chưa hoàn thành và chưa hủy. */
export function openChildCount(children: readonly { status: string }[]): number {
  return children.filter((child) => child.status !== 'HOAN_THANH' && child.status !== 'HUY').length;
}

/** Đã xong / tổng trên thẻ. Việc hủy không tính vào tổng. */
export function childProgress(children: readonly { status: string }[]): { xong: number; tong: number } {
  const counted = children.filter((child) => child.status !== 'HUY');
  return { tong: counted.length, xong: counted.filter((child) => child.status === 'HOAN_THANH').length };
}

/** Mục kiểm đã đánh dấu xong / tổng mục. Mục bỏ qua không tính là xong. */
export function checklistCounts(items: readonly { done: boolean }[]): { xong: number; tong: number } {
  return { tong: items.length, xong: items.filter((item) => item.done).length };
}

/**
 * Bước người này được chuyển, và bước bị chặn kèm lý do.
 * Không có quyền làm thì không đưa vào `buoc` (người thực hiện không có duyệt kết quả).
 * Việc cha còn việc con mở: báo xong chỉ nằm ở `chan`.
 */
export function boardSteps(task: StepTask, userId: string): BoardSteps {
  const buoc: BoardStep[] = [];
  const chan: BlockedStep[] = [];
  const assignee = task.assigneeId === userId;
  const assigner = task.assignerId === userId;
  const approverId = task.reviewerId ?? task.assignerId;
  const approver = approverId === userId && task.assigneeId !== userId;

  if (assignee && task.status === 'CHO_NHAN') {
    buoc.push({ den: 'DA_NHAN', ma: 'NHAN', batBuoc: [] });
    buoc.push({ den: 'TU_CHOI_NHAN', ma: 'TU_CHOI', batBuoc: ['lyDo'] });
  }
  if (assignee && task.status === 'DA_NHAN') {
    buoc.push({ den: 'DANG_LAM', ma: 'BAT_DAU', batBuoc: [] });
  }
  if (assignee && (task.status === 'DA_NHAN' || task.status === 'DANG_LAM')) {
    const den = task.needsResultApproval ? 'CHO_DUYET_KET_QUA' : 'HOAN_THANH';
    if (task.openChildCount > 0) {
      chan.push({ den, ma: 'BAO_XONG', lyDo: `Việc còn ${task.openChildCount} việc con chưa xong` });
    } else {
      buoc.push({ den, ma: 'BAO_XONG', batBuoc: task.needsResultApproval ? ['ketQua'] : [] });
    }
  }
  if (approver && task.status === 'CHO_DUYET_KET_QUA') {
    buoc.push({ den: 'HOAN_THANH', ma: 'DUYET_KET_QUA', batBuoc: ['chatLuong'] });
    buoc.push({ den: 'DANG_LAM', ma: 'TRA_LAI', batBuoc: ['lyDo'] });
  }
  if (assigner && PAUSABLE.has(task.status)) {
    buoc.push({ den: 'TAM_DUNG', ma: 'TAM_DUNG', batBuoc: ['lyDo'] });
  }
  if (assigner && task.status === 'TAM_DUNG') {
    const back = task.statusBeforePause && PAUSABLE.has(task.statusBeforePause) ? task.statusBeforePause : 'DANG_LAM';
    buoc.push({ den: back, ma: 'TIEP_TUC', batBuoc: [] });
  }
  if (assigner && task.status !== 'HUY' && task.status !== 'HOAN_THANH') {
    buoc.push({ den: 'HUY', ma: 'HUY', batBuoc: ['lyDo'] });
  }
  return { buoc, chan };
}

/** Quá hạn trước, rồi hạn sớm, rồi KHAN → THAP, rồi số việc. */
export function compareBoardCards(a: BoardCardSort, b: BoardCardSort, now: Date): number {
  const lateA = a.effectiveDueAt.getTime() < now.getTime() ? 0 : 1;
  const lateB = b.effectiveDueAt.getTime() < now.getTime() ? 0 : 1;
  if (lateA !== lateB) return lateA - lateB;
  const due = a.effectiveDueAt.getTime() - b.effectiveDueAt.getTime();
  if (due !== 0) return due;
  const rank = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
  if (rank !== 0) return rank;
  return a.number.localeCompare(b.number, 'vi');
}

function byColumn<T extends BoardCardSort>(rows: readonly T[], now: Date): T[] {
  const known = new Set<string>(BOARD_COLUMNS);
  const out: T[] = [];
  for (const status of BOARD_COLUMNS) {
    out.push(...rows.filter((row) => row.status === status).sort((a, b) => compareBoardCards(a, b, now)));
  }
  out.push(...rows.filter((row) => !known.has(row.status)).sort((a, b) => compareBoardCards(a, b, now)));
  return out;
}

/** Không gom: đi hết cột. Có gom: người theo tên, rồi cột trong từng người. */
export function orderBoardTasks<T extends BoardCardSort>(rows: readonly T[], now: Date, grouped: boolean): T[] {
  if (!grouped) return byColumn(rows, now);
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(row.assigneeId) ?? [];
    list.push(row);
    groups.set(row.assigneeId, list);
  }
  const people = [...groups.entries()].sort((a, b) => {
    const name = a[1][0].assigneeName.localeCompare(b[1][0].assigneeName, 'vi');
    if (name !== 0) return name;
    return a[0].localeCompare(b[0]);
  });
  const out: T[] = [];
  for (const [, list] of people) out.push(...byColumn(list, now));
  return out;
}

/** Cắt 300 thẻ đầu (đã xếp). Phần còn lại đếm theo cột, không trả về. */
export function capCards<T extends { status: string }>(ordered: readonly T[], limit = BOARD_CARD_LIMIT): { shown: T[]; hiddenByStatus: Record<string, number>; cat: boolean } {
  const shown = ordered.slice(0, limit);
  const hiddenByStatus: Record<string, number> = {};
  for (const status of BOARD_COLUMNS) hiddenByStatus[status] = 0;
  for (const row of ordered.slice(limit)) hiddenByStatus[row.status] = (hiddenByStatus[row.status] ?? 0) + 1;
  return { shown, hiddenByStatus, cat: ordered.length > limit };
}

/** Đơn vị gốc và mọi đơn vị con. */
export function selfAndDescendants(units: readonly { id: string; parentId: string | null }[], roots: readonly string[]): string[] {
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (!unit.parentId) continue;
    const list = children.get(unit.parentId) ?? [];
    list.push(unit.id);
    children.set(unit.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return [...out];
}

/** Đơn vị của người dùng và các đơn vị cha (đi lên). */
export function unitAndAncestors(units: readonly { id: string; parentId: string | null }[], startId: string | null): string[] {
  if (!startId) return [];
  const parent = new Map(units.map((unit) => [unit.id, unit.parentId]));
  const out: string[] = [];
  const seen = new Set<string>();
  let current: string | null = startId;
  while (current && !seen.has(current)) {
    seen.add(current);
    out.push(current);
    current = parent.get(current) ?? null;
  }
  return out;
}
