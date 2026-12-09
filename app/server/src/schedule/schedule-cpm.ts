// Đường găng (CPM) và đề xuất dời việc kế tiếp.
// - Không tự ghi ngày. Sửa một việc chỉ sinh ĐỀ XUẤT dời các việc sau khi phụ thuộc bị phá; người có TIEN_DO_DUYET (khác người đề xuất) mới duyệt.
//   Lý do: ngày kế hoạch có thể gắn mốc hợp đồng (PL-27, chưa đối chiếu văn bản gốc).
// - Đường găng tính trên việc không phải việc tóm tắt. Ngày sớm = muộn hơn giữa ngày kế hoạch và ràng buộc phụ thuộc (không kéo sớm hơn kế hoạch).
//   Ngày muộn lùi từ ngày kết thúc sớm nhất của cả mạng. Dự phòng = số ngày làm việc có thể trễ mà chưa đẩy ngày kết thúc dự án. Dự phòng ≤ 0 là đường găng.
// - Việc tóm tắt găng khi có việc con găng. Cờ `critical` nhập từ tệp không bị tính năng này ghi đè.
import type { DependencyKind, TaskKind, WorkCalendar } from './schedule-calc.js';
import { shiftWorkdays, taskDuration, workdaysBetween } from './schedule-calc.js';

export interface CpmTask {
  id: string;
  kind: TaskKind;
  plannedStart: Date;
  plannedEnd: Date;
  parentId?: string | null;
}

export interface CpmLink {
  predecessorId: string;
  successorId: string;
  kind: DependencyKind;
  lagDays: number;
}

export interface CpmNode {
  id: string;
  duration: number;
  earlyStart: Date;
  earlyFinish: Date;
  lateStart: Date;
  lateFinish: Date;
  /** Số ngày làm việc được trễ. Âm khi mạng không còn chỗ (kế hoạch đang vi phạm phụ thuộc). */
  totalFloatDays: number;
  critical: boolean;
}

export interface CpmResult {
  /** true khi phụ thuộc tạo vòng — không kết luận đường găng. */
  cycle: boolean;
  byId: Map<string, CpmNode>;
  criticalIds: string[];
}

export interface ShiftLine {
  taskId: string;
  startBefore: Date;
  endBefore: Date;
  startAfter: Date;
  endAfter: Date;
}

const later = (a: Date | null, b: Date) => (!a || b.getTime() > a.getTime() ? b : a);
const earlier = (a: Date | null, b: Date | null): Date | null => {
  if (!a) return b;
  if (!b) return a;
  return b.getTime() < a.getTime() ? b : a;
};

/** Ngày kết thúc khi bắt đầu `start` và làm đủ `duration` ngày làm việc (tính cả ngày bắt đầu). Mốc: trùng ngày bắt đầu. */
export function finishOn(calendar: WorkCalendar, start: Date, duration: number): Date {
  if (duration <= 0) return start;
  return shiftWorkdays(calendar, start, duration - 1);
}

/** Ngày bắt đầu khi kết thúc `finish` sau đúng `duration` ngày làm việc. */
export function startOn(calendar: WorkCalendar, finish: Date, duration: number): Date {
  if (duration <= 0) return finish;
  return shiftWorkdays(calendar, finish, -(duration - 1));
}

function floatDays(calendar: WorkCalendar, early: Date, late: Date): number {
  if (early.getTime() === late.getTime()) return 0;
  const backward = late.getTime() < early.getTime();
  const span = workdaysBetween(calendar, backward ? late : early, backward ? early : late);
  // Khoảng chỉ toàn ngày nghỉ: cùng ngày đã trả 0; ngày muộn đứng trước ngày sớm thì vẫn là trễ.
  if (span === 0) return backward ? -1 : 0;
  return (backward ? -1 : 1) * (span - 1);
}

/** FS: việc sau bắt đầu sau ngày kết thúc việc trước (mốc thì cùng ngày), cộng độ trễ. Khớp `checkDependency`. */
function fsOffset(kind: TaskKind, lagDays: number): number {
  return (kind === 'MOC' ? 0 : 1) + lagDays;
}

interface Leaf {
  id: string;
  kind: TaskKind;
  duration: number;
  plannedStart: Date;
  plannedEnd: Date;
}

function leavesOf(tasks: readonly CpmTask[], calendar: WorkCalendar): Leaf[] {
  return tasks
    .filter((t) => t.kind !== 'TOM_TAT')
    .map((t) => ({
      id: t.id,
      kind: t.kind,
      duration: taskDuration(calendar, t),
      plannedStart: t.plannedStart,
      plannedEnd: t.plannedEnd,
    }));
}

function topo(ids: readonly string[], links: readonly CpmLink[]): string[] | null {
  const set = new Set(ids);
  const indeg = new Map(ids.map((id) => [id, 0]));
  const next = new Map<string, string[]>();
  for (const l of links) {
    if (!set.has(l.predecessorId) || !set.has(l.successorId) || l.predecessorId === l.successorId) continue;
    indeg.set(l.successorId, (indeg.get(l.successorId) ?? 0) + 1);
    next.set(l.predecessorId, [...(next.get(l.predecessorId) ?? []), l.successorId]);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const s of next.get(id) ?? []) {
      const left = (indeg.get(s) ?? 1) - 1;
      indeg.set(s, left);
      if (left === 0) queue.push(s);
    }
  }
  return order.length === ids.length ? order : null;
}

/**
 * Tính đường găng. Việc tóm tắt không vào mạng; găng nếu có việc con (kể cả con của con) găng.
 * Liên kết chạm việc tóm tắt hoặc việc không có trong danh sách bị bỏ.
 */
export function computeCpm(calendar: WorkCalendar, tasks: readonly CpmTask[], links: readonly CpmLink[]): CpmResult {
  const leaves = leavesOf(tasks, calendar);
  const leafIds = leaves.map((t) => t.id);
  const leafSet = new Set(leafIds);
  const usable = links.filter((l) => leafSet.has(l.predecessorId) && leafSet.has(l.successorId));
  const order = topo(leafIds, usable);
  if (!order) return { cycle: true, byId: new Map(), criticalIds: [] };
  const byLeaf = new Map(leaves.map((t) => [t.id, t]));
  const incoming = new Map<string, CpmLink[]>();
  const outgoing = new Map<string, CpmLink[]>();
  for (const l of usable) {
    incoming.set(l.successorId, [...(incoming.get(l.successorId) ?? []), l]);
    outgoing.set(l.predecessorId, [...(outgoing.get(l.predecessorId) ?? []), l]);
  }

  const early = new Map<string, { start: Date; finish: Date }>();
  for (const id of order) {
    const task = byLeaf.get(id)!;
    let start = task.plannedStart;
    let finishBound: Date | null = null;
    for (const link of incoming.get(id) ?? []) {
      const pred = early.get(link.predecessorId);
      const predTask = byLeaf.get(link.predecessorId);
      if (!pred || !predTask) continue;
      if (link.kind === 'FS') start = later(start, shiftWorkdays(calendar, pred.finish, fsOffset(predTask.kind, link.lagDays)));
      else if (link.kind === 'SS') start = later(start, shiftWorkdays(calendar, pred.start, link.lagDays));
      else if (link.kind === 'FF') finishBound = later(finishBound, shiftWorkdays(calendar, pred.finish, link.lagDays));
      else finishBound = later(finishBound, shiftWorkdays(calendar, pred.start, link.lagDays));
    }
    let finish = finishOn(calendar, start, task.duration);
    if (finishBound && finish.getTime() < finishBound.getTime()) {
      finish = finishBound;
      start = startOn(calendar, finish, task.duration);
    }
    early.set(id, { start, finish });
  }

  const projectFinish = [...early.values()].reduce<Date | null>((max, e) => later(max, e.finish), null);
  const late = new Map<string, { start: Date; finish: Date }>();
  if (projectFinish) {
    for (const id of [...order].reverse()) {
      const task = byLeaf.get(id)!;
      let lf: Date | null = null;
      let ls: Date | null = null;
      for (const link of outgoing.get(id) ?? []) {
        const succ = late.get(link.successorId);
        if (!succ) continue;
        if (link.kind === 'FS') lf = earlier(lf, shiftWorkdays(calendar, succ.start, -fsOffset(task.kind, link.lagDays)));
        else if (link.kind === 'SS') ls = earlier(ls, shiftWorkdays(calendar, succ.start, -link.lagDays));
        else if (link.kind === 'FF') lf = earlier(lf, shiftWorkdays(calendar, succ.finish, -link.lagDays));
        else ls = earlier(ls, shiftWorkdays(calendar, succ.finish, -link.lagDays));
      }
      // Việc chỉ có liên kết SS/SF vẫn phải kết thúc không muộn hơn ngày kết thúc dự án.
      if (!lf) lf = projectFinish;
      let start: Date;
      let finish: Date;
      if (task.duration <= 0) {
        const bound = earlier(lf, ls) ?? projectFinish;
        start = bound;
        finish = bound;
      } else {
        if (lf) ls = earlier(ls, startOn(calendar, lf, task.duration));
        start = ls ?? startOn(calendar, projectFinish, task.duration);
        finish = finishOn(calendar, start, task.duration);
      }
      late.set(id, { start, finish });
    }
  }

  const byId = new Map<string, CpmNode>();
  for (const id of leafIds) {
    const task = byLeaf.get(id)!;
    const es = early.get(id)!;
    const ls = late.get(id) ?? es;
    const totalFloatDays = floatDays(calendar, es.start, ls.start);
    byId.set(id, {
      id, duration: task.duration, earlyStart: es.start, earlyFinish: es.finish, lateStart: ls.start, lateFinish: ls.finish, totalFloatDays, critical: totalFloatDays <= 0,
    });
  }
  markSummaries(tasks, byId);
  const criticalIds = [...byId.values()].filter((n) => n.critical).map((n) => n.id);
  return { cycle: false, byId, criticalIds };
}

function markSummaries(tasks: readonly CpmTask[], byId: Map<string, CpmNode>): void {
  const withParent = tasks;
  const kids = new Map<string, string[]>();
  for (const t of withParent) if (t.parentId) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t.id]);
  const summaries = withParent.filter((t) => t.kind === 'TOM_TAT');
  // Nhiều cấp: lặp đến khi không còn việc tóm tắt nào thiếu cờ.
  let pending = summaries.map((t) => t.id);
  let guard = summaries.length + 1;
  while (pending.length && guard > 0) {
    guard -= 1;
    const next: string[] = [];
    for (const id of pending) {
      const childIds = kids.get(id) ?? [];
      if (childIds.some((c) => !byId.has(c) && summaries.some((s) => s.id === c))) {
        next.push(id);
        continue;
      }
      const nodes = childIds.map((c) => byId.get(c)).filter((n): n is CpmNode => Boolean(n));
      if (!nodes.length) {
        const self = withParent.find((t) => t.id === id)!;
        byId.set(id, {
          id, duration: 0, earlyStart: self.plannedStart, earlyFinish: self.plannedEnd, lateStart: self.plannedStart, lateFinish: self.plannedEnd, totalFloatDays: 0, critical: false,
        });
        continue;
      }
      const critical = nodes.some((n) => n.critical);
      const earlyStart = nodes.reduce((m, n) => (n.earlyStart.getTime() < m.getTime() ? n.earlyStart : m), nodes[0].earlyStart);
      const earlyFinish = nodes.reduce((m, n) => (n.earlyFinish.getTime() > m.getTime() ? n.earlyFinish : m), nodes[0].earlyFinish);
      const lateStart = nodes.reduce((m, n) => (n.lateStart.getTime() < m.getTime() ? n.lateStart : m), nodes[0].lateStart);
      const lateFinish = nodes.reduce((m, n) => (n.lateFinish.getTime() > m.getTime() ? n.lateFinish : m), nodes[0].lateFinish);
      const totalFloatDays = Math.min(...nodes.map((n) => n.totalFloatDays));
      byId.set(id, { id, duration: 0, earlyStart, earlyFinish, lateStart, lateFinish, totalFloatDays, critical });
    }
    if (next.length === pending.length) break;
    pending = next;
  }
}

/**
 * Việc sau phải dời muộn hơn để giữ phụ thuộc sau khi một việc đã có ngày mới.
 * Chỉ đề xuất dời muộn (không kéo sớm). Không gồm chính việc vừa sửa. Việc tóm tắt không dời (ngày lấy theo việc con).
 */
export function proposeSuccessorShifts(calendar: WorkCalendar, tasks: readonly CpmTask[], links: readonly CpmLink[], editedId: string): { lines: ShiftLine[]; cycle: boolean } {
  const leaves = leavesOf(tasks, calendar);
  const leafSet = new Set(leaves.map((t) => t.id));
  if (!leafSet.has(editedId)) return { lines: [], cycle: false };
  const usable = links.filter((l) => leafSet.has(l.predecessorId) && leafSet.has(l.successorId));
  const order = topo(leaves.map((t) => t.id), usable);
  if (!order) return { lines: [], cycle: true };
  const byLeaf = new Map(leaves.map((t) => [t.id, t]));
  const incoming = new Map<string, CpmLink[]>();
  for (const l of usable) incoming.set(l.successorId, [...(incoming.get(l.successorId) ?? []), l]);
  const outgoingIds = new Map<string, string[]>();
  for (const l of usable) outgoingIds.set(l.predecessorId, [...(outgoingIds.get(l.predecessorId) ?? []), l.successorId]);
  const reachable = new Set<string>();
  const stack = [editedId];
  while (stack.length) {
    const current = stack.pop()!;
    for (const succ of outgoingIds.get(current) ?? []) {
      if (reachable.has(succ)) continue;
      reachable.add(succ);
      stack.push(succ);
    }
  }
  const effective = new Map<string, { start: Date; end: Date; kind: TaskKind }>();
  for (const t of leaves) effective.set(t.id, { start: t.plannedStart, end: t.plannedEnd, kind: t.kind });
  const lines: ShiftLine[] = [];
  for (const id of order) {
    if (!reachable.has(id)) continue;
    const task = byLeaf.get(id)!;
    let start: Date | null = null;
    let finishBound: Date | null = null;
    for (const link of incoming.get(id) ?? []) {
      const pred = effective.get(link.predecessorId);
      if (!pred) continue;
      if (link.kind === 'FS') start = later(start, shiftWorkdays(calendar, pred.end, fsOffset(pred.kind, link.lagDays)));
      else if (link.kind === 'SS') start = later(start, shiftWorkdays(calendar, pred.start, link.lagDays));
      else if (link.kind === 'FF') finishBound = later(finishBound, shiftWorkdays(calendar, pred.end, link.lagDays));
      else finishBound = later(finishBound, shiftWorkdays(calendar, pred.start, link.lagDays));
    }
    if (!start && !finishBound) continue;
    let nextStart = start ?? task.plannedStart;
    let nextEnd = finishOn(calendar, nextStart, task.duration);
    if (finishBound && nextEnd.getTime() < finishBound.getTime()) {
      nextEnd = finishBound;
      nextStart = startOn(calendar, nextEnd, task.duration);
    }
    const laterThanPlan = nextStart.getTime() > task.plannedStart.getTime() || nextEnd.getTime() > task.plannedEnd.getTime();
    if (!laterThanPlan) continue;
    lines.push({ taskId: id, startBefore: task.plannedStart, endBefore: task.plannedEnd, startAfter: nextStart, endAfter: nextEnd });
    effective.set(id, { start: nextStart, end: nextEnd, kind: task.kind });
  }
  return { lines, cycle: false };
}

const DAY_MS = 86_400_000;

/** Các việc có ngày kế hoạch giao với khoảng [from, to] (tính cả hai đầu, theo ngày lịch). */
export function tasksInWindow<T extends { plannedStart: Date; plannedEnd: Date }>(tasks: readonly T[], from: Date, to: Date): T[] {
  return tasks.filter((t) => t.plannedEnd.getTime() >= from.getTime() && t.plannedStart.getTime() <= to.getTime());
}

export function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
