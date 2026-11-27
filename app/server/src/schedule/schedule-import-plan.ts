// M12-2 (docs/48 mục 4.1): lập KẾ HOẠCH NHẬP từ tệp đã đọc — dựng cây theo cấp, kiểm lỗi chặn, khớp với công việc đang có.
// Hàm thuần: bước xem trước và bước ghi dùng chung một kế hoạch, nên những gì xem trước thấy là đúng những gì sẽ ghi.
// - Lỗi CHẶN (không ghi gì): thiếu tên, thiếu ngày, kết thúc trước bắt đầu, cấp nhảy cóc, UID hoặc số thứ tự trùng,
//   việc trước không tồn tại, vòng lặp phụ thuộc.
// - Nhập lại vào bản đã có: khớp theo mã ngoài (UID của Microsoft Project) trước, rồi theo mã WBS. Việc khớp giữ nguyên
//   `taskKey` (nên % thực tế, dòng khối lượng, baseline cũ vẫn nối đúng). Việc không còn trong tệp: mặc định GIỮ và đánh dấu.
import { type DependencyKind } from './schedule-calc.js';
import type { ImportedSchedule, ImportedTask } from './schedule-import-files.js';

export interface ExistingTask {
  id: string;
  taskKey: string;
  externalUid: string | null;
  wbsCode: string | null;
  name: string;
  parentId: string | null;
  sortOrder: number;
  kind: 'TOM_TAT' | 'CONG_VIEC' | 'MOC';
  plannedStart: Date;
  plannedEnd: Date;
  critical: boolean;
  progressMode: 'THEO_KHOI_LUONG' | 'NHAP_TAY' | 'THEO_VIEC_CON';
  hasQuantities: boolean;
  /** Đã bị đánh dấu "không còn trong tệp" ở lần nhập trước. */
  missingFromFile: boolean;
}

export interface PlannedTask {
  /** Chỉ số trong danh sách kế hoạch (cha luôn đứng trước con). */
  index: number;
  source: ImportedTask;
  parentIndex: number | null;
  sortOrder: number;
  kind: 'TOM_TAT' | 'CONG_VIEC' | 'MOC';
  start: Date;
  end: Date;
  action: 'THEM' | 'SUA' | 'GIU_NGUYEN';
  existing: ExistingTask | null;
  /** Việc đang gắn dòng khối lượng mà trong tệp thành việc tóm tắt hoặc mốc: dòng khối lượng sẽ bị gỡ. */
  dropQuantities: boolean;
}

export interface PlannedLink {
  predecessorIndex: number;
  successorIndex: number;
  kind: DependencyKind;
  lagDays: number;
}

export interface ImportPlan {
  tasks: PlannedTask[];
  links: PlannedLink[];
  /** Công việc đang có mà không còn trong tệp. */
  missing: ExistingTask[];
  errors: string[];
  warnings: string[];
  counts: { them: number; sua: number; giuNguyen: number; vang: number };
  hasBaseline0: boolean;
}

const sameDay = (a: Date, b: Date) => a.getTime() === b.getTime();
const label = (kind: ImportedSchedule['kind'], t: ImportedTask) => (kind === 'EXCEL' ? `Dòng ${t.row}` : `Công việc thứ ${t.row}${t.name ? ` ("${t.name}")` : ''}`);

/**
 * Tìm các việc nằm trên vòng lặp phụ thuộc: gỡ dần việc không còn việc trước (thuật toán Kahn), rồi gỡ dần việc không còn
 * việc sau — phần còn lại là các việc nằm trên vòng lặp (hoặc nằm giữa hai vòng lặp). Rỗng = không có vòng lặp.
 */
export function cyclicNodes(count: number, edges: readonly { from: number; to: number }[]): number[] {
  const alive = new Array<boolean>(count).fill(true);
  const strip = (inbound: boolean) => {
    const degree = new Array<number>(count).fill(0);
    const next = new Map<number, number[]>();
    for (const e of edges) {
      if (!alive[e.from] || !alive[e.to]) continue;
      const [a, b] = inbound ? [e.from, e.to] : [e.to, e.from];
      degree[b] += 1;
      next.set(a, [...(next.get(a) ?? []), b]);
    }
    const queue = degree.map((d, i) => (alive[i] && d === 0 ? i : -1)).filter((i) => i >= 0);
    while (queue.length) {
      const at = queue.pop()!;
      alive[at] = false;
      for (const to of next.get(at) ?? []) {
        degree[to] -= 1;
        if (degree[to] === 0) queue.push(to);
      }
    }
  };
  strip(true);
  strip(false);
  return alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
}

/**
 * `keepMissing` (mặc định): việc không còn trong tệp được GIỮ, nên việc trong tệp đang là cha của một việc như vậy vẫn là việc
 * tóm tắt và ngày của nó vẫn tính cả việc con được giữ — để xem trước, ghi và lần nhập lại sau cho cùng một kết quả.
 */
export function planImport(file: ImportedSchedule, existing: readonly ExistingTask[], keepMissing = true): ImportPlan {
  const errors = [...file.errors];
  const warnings = [...file.warnings];
  const where = (t: ImportedTask) => label(file.kind, t);

  // 1. Cây theo cấp: cha của một việc là việc gần nhất phía trên có cấp nhỏ hơn đúng một bậc.
  const parentOf: (number | null)[] = [];
  const stack: number[] = []; // stack[c - 1] = chỉ số việc gần nhất ở cấp c
  file.tasks.forEach((t, i) => {
    if (t.level > stack.length + 1) {
      errors.push(`${where(t)}: cấp ${t.level} nhảy cóc (việc ngay trên ở cấp ${stack.length || 0}).`);
      parentOf.push(stack.length ? stack[stack.length - 1] : null);
      stack.push(i);
      return;
    }
    stack.length = t.level - 1;
    parentOf.push(t.level > 1 ? stack[t.level - 2] : null);
    stack.push(i);
  });
  const hasChildren = new Set(parentOf.filter((p): p is number => p !== null));
  const siblingCount = new Map<number | null, number>();

  // 2. Khóa trỏ (UID / số thứ tự) phải duy nhất; Excel còn cho trỏ theo mã WBS.
  const byRef = new Map<string, number>();
  const byWbs = new Map<string, number>();
  file.tasks.forEach((t, i) => {
    if (byRef.has(t.ref)) errors.push(`${where(t)}: ${file.kind === 'EXCEL' ? 'số thứ tự' : 'UID'} "${t.ref}" bị trùng.`);
    else byRef.set(t.ref, i);
    if (t.wbs && !byWbs.has(t.wbs)) byWbs.set(t.wbs, i);
  });

  // 3. Khớp với công việc đang có: theo khóa của phần mềm (tệp Excel do phần mềm xuất), theo UID, rồi theo mã WBS (mỗi việc đang có chỉ khớp một lần).
  const taken = new Set<string>();
  const byUid = new Map<string, ExistingTask>();
  const byCode = new Map<string, ExistingTask[]>();
  for (const e of existing) {
    if (e.externalUid && !byUid.has(e.externalUid)) byUid.set(e.externalUid, e);
    if (e.wbsCode) byCode.set(e.wbsCode, [...(byCode.get(e.wbsCode) ?? []), e]);
  }
  const byKey = new Map(existing.map((e) => [e.taskKey, e]));
  const matched: (ExistingTask | null)[] = file.tasks.map((t) => {
    const hit = (t.taskKey ? byKey.get(t.taskKey) : undefined) ?? (t.uid ? byUid.get(t.uid) : undefined);
    if (hit && !taken.has(hit.id)) {
      taken.add(hit.id);
      return hit;
    }
    return null;
  });
  file.tasks.forEach((t, i) => {
    if (matched[i] || !t.wbs) return;
    // Việc đang có đã mang UID khác thì không khớp theo mã WBS với việc có UID của tệp (tránh ghép nhầm hai việc khác nhau).
    const hit = (byCode.get(t.wbs) ?? []).find((e) => !taken.has(e.id) && !(t.uid && e.externalUid));
    if (hit) {
      taken.add(hit.id);
      matched[i] = hit;
    }
  });

  // Việc đang có không còn trong tệp; nếu được giữ thì cha của chúng (việc trong tệp) vẫn là việc tóm tắt.
  const missing = existing.filter((e) => !taken.has(e.id));
  const keptChildren = new Map<string, ExistingTask[]>();
  if (keepMissing) for (const m of missing) if (m.parentId) keptChildren.set(m.parentId, [...(keptChildren.get(m.parentId) ?? []), m]);

  // 4. Từng việc: loại, ngày, hành động.
  const tasks: PlannedTask[] = file.tasks.map((t, i) => {
    const summary = hasChildren.has(i) || Boolean(matched[i] && keptChildren.has(matched[i]!.id));
    const kind = summary ? 'TOM_TAT' : t.milestone ? 'MOC' : 'CONG_VIEC';
    if (!summary) {
      if (!t.start) errors.push(`${where(t)}: thiếu ngày bắt đầu.`);
      else if (kind !== 'MOC' && !t.end) errors.push(`${where(t)}: thiếu ngày kết thúc.`);
      else if (kind !== 'MOC' && t.end! < t.start) errors.push(`${where(t)}: ngày kết thúc trước ngày bắt đầu.`);
    } else if (t.start && t.end && t.end < t.start) errors.push(`${where(t)}: ngày kết thúc trước ngày bắt đầu.`);
    const start = t.start ?? t.end ?? new Date(0);
    const end = kind === 'MOC' ? start : (t.end ?? start);
    const parentIndex = parentOf[i];
    const sortOrder = siblingCount.get(parentIndex) ?? 0;
    siblingCount.set(parentIndex, sortOrder + 1);
    const e = matched[i];
    const dropQuantities = Boolean(e?.hasQuantities) && kind !== 'CONG_VIEC';
    if (dropQuantities) warnings.push(`${where(t)}: trong tệp là ${kind === 'MOC' ? 'mốc' : 'việc tóm tắt'} nên dòng khối lượng đang gắn với công việc này sẽ bị gỡ.`);
    return { index: i, source: t, parentIndex, sortOrder, kind, start, end, action: e ? 'SUA' : 'THEM', existing: e, dropQuantities };
  });
  // Ngày việc tóm tắt lấy theo việc con (duyệt ngược: con luôn đứng sau cha).
  const rolled = new Set<number>();
  for (let i = tasks.length - 1; i >= 0; i--) {
    for (const kept of tasks[i].existing ? (keptChildren.get(tasks[i].existing!.id) ?? []) : []) {
      if (!rolled.has(i) || kept.plannedStart < tasks[i].start) tasks[i].start = kept.plannedStart;
      if (!rolled.has(i) || kept.plannedEnd > tasks[i].end) tasks[i].end = kept.plannedEnd;
      rolled.add(i);
    }
    const p = tasks[i].parentIndex;
    if (p === null) continue;
    const parent = tasks[p];
    if (!rolled.has(p) || tasks[i].start < parent.start) parent.start = tasks[i].start;
    if (!rolled.has(p) || tasks[i].end > parent.end) parent.end = tasks[i].end;
    rolled.add(p);
  }
  for (const p of tasks) {
    const e = p.existing;
    if (!e) continue;
    const parentExistingId = p.parentIndex === null ? null : (tasks[p.parentIndex].existing?.id ?? '(mới)');
    const unchanged =
      e.name === p.source.name && (e.wbsCode ?? null) === (p.source.wbs ?? null) && e.kind === p.kind && sameDay(e.plannedStart, p.start) && sameDay(e.plannedEnd, p.end) && e.parentId === parentExistingId && e.sortOrder === p.sortOrder &&
      (p.source.critical === null || e.critical === p.source.critical) && (p.source.uid === null || e.externalUid === p.source.uid) && !p.dropQuantities && !e.missingFromFile;
    p.action = unchanged ? 'GIU_NGUYEN' : 'SUA';
  }

  // 5. Phụ thuộc: việc trước phải có trong tệp; bỏ liên kết giữa việc tóm tắt và việc con của nó; chặn vòng lặp.
  const ancestors = (i: number): Set<number> => {
    const set = new Set<number>();
    for (let p = tasks[i]?.parentIndex ?? null; p !== null; p = tasks[p].parentIndex) set.add(p);
    return set;
  };
  const links: PlannedLink[] = [];
  const seen = new Set<string>();
  file.tasks.forEach((t, i) => {
    for (const link of t.links) {
      const from = byRef.get(link.ref) ?? (file.kind === 'EXCEL' ? byWbs.get(link.ref) : undefined);
      if (from === undefined) {
        errors.push(`${where(t)}: việc trước "${link.ref}" không có trong tệp.`);
        continue;
      }
      if (from === i) {
        errors.push(`${where(t)}: công việc phụ thuộc vào chính nó.`);
        continue;
      }
      if (ancestors(i).has(from) || ancestors(from).has(i)) {
        warnings.push(`${where(t)}: bỏ qua phụ thuộc giữa việc tóm tắt và việc con của nó.`);
        continue;
      }
      if (seen.has(`${from}>${i}`)) {
        warnings.push(`${where(t)}: việc trước "${link.ref}" ghi hai lần, chỉ lấy lần đầu.`);
        continue;
      }
      seen.add(`${from}>${i}`);
      links.push({ predecessorIndex: from, successorIndex: i, kind: link.kind, lagDays: link.lagDays });
    }
  });
  const cyclic = cyclicNodes(tasks.length, links.map((l) => ({ from: l.predecessorIndex, to: l.successorIndex })));
  if (cyclic.length) errors.push(`Phụ thuộc tạo thành vòng lặp giữa các công việc: ${cyclic.slice(0, 8).map((i) => `"${tasks[i].source.name}"`).join(', ')}${cyclic.length > 8 ? '…' : ''}.`);

  return {
    tasks, links, missing, errors: [...new Set(errors)], warnings: [...new Set(warnings)],
    counts: { them: tasks.filter((t) => t.action === 'THEM').length, sua: tasks.filter((t) => t.action === 'SUA').length, giuNguyen: tasks.filter((t) => t.action === 'GIU_NGUYEN').length, vang: missing.length },
    hasBaseline0: file.tasks.some((t) => t.baseline !== null),
  };
}
