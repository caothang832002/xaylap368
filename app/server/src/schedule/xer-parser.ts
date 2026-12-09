// Đọc tệp .xer của Primavera P6: văn bản phân cách bằng tab (bảng %T / %F / %R / %E).
// Không đọc tệp .mpp (định dạng nhị phân đóng). Giả định giờ mỗi ngày làm việc = 8 nếu tệp không ghi CALENDAR.day_hr_cnt.
// Bố cục cột theo tên trường P6 đang dùng rộng rãi — CHUA-DOI-CHIEU với tệp xuất thật của 368.
import type { DependencyKind } from './schedule-calc.js';
import { ScheduleFileError, type ImportedLink, type ImportedSchedule, type ImportedTask } from './schedule-import-files.js';

const PRED: Record<string, DependencyKind> = {
  PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF', FS: 'FS', SS: 'SS', FF: 'FF', SF: 'SF',
};

interface Table {
  fields: string[];
  rows: string[][];
}

/** Tệp .mpp (OLE) — từ chối, không cố đọc. */
export function looksLikeMpp(buffer: Buffer): boolean {
  return buffer.length >= 8 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
}

export function looksLikeXer(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 200).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  return head.startsWith('ERMHDR') || head.startsWith('%T');
}

export const MPP_REFUSAL = 'Tệp .mpp là định dạng nhị phân đóng của Microsoft Project. Phần mềm chưa đọc được tệp này. Hãy mở tệp trong Microsoft Project rồi lưu thành XML (Save As → XML) và nhập tệp XML.';

function tablesOf(text: string): Map<string, Table> {
  const tables = new Map<string, Table>();
  let current: { name: string; table: Table } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) continue;
    const cells = line.split('\t');
    const tag = cells[0];
    if (tag === '%T') {
      const name = (cells[1] ?? '').trim().toUpperCase();
      const table: Table = { fields: [], rows: [] };
      tables.set(name, table);
      current = { name, table };
    } else if (tag === '%F' && current) {
      current.table.fields = cells.slice(1).map((f) => f.trim().toLowerCase());
    } else if (tag === '%R' && current) {
      current.table.rows.push(cells.slice(1));
    } else if (tag === '%E') {
      current = null;
    }
  }
  return tables;
}

function col(table: Table, name: string): number {
  return table.fields.indexOf(name.toLowerCase());
}

function cell(row: string[], index: number): string {
  if (index < 0) return '';
  return (row[index] ?? '').trim();
}

function day(text: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}` ? null : date;
}

function hoursPerDay(tables: Map<string, Table>): number {
  const cal = tables.get('CALENDAR');
  if (!cal) return 8;
  const i = col(cal, 'day_hr_cnt');
  for (const row of cal.rows) {
    const n = Number(cell(row, i));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 8;
}

function lagDays(hoursText: string, hoursPer: number): number {
  if (!hoursText) return 0;
  const hours = Number(hoursText);
  if (!Number.isFinite(hours) || hoursPer <= 0) return 0;
  return Math.round(hours / hoursPer);
}

interface WbsNode {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  level: number;
}

export function parseXer(buffer: Buffer): ImportedSchedule {
  if (looksLikeMpp(buffer)) throw new ScheduleFileError(MPP_REFUSAL);
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (!looksLikeXer(buffer) && !text.includes('%T')) throw new ScheduleFileError('Tệp không phải .xer của Primavera (thiếu dòng ERMHDR hoặc %T).');
  const tables = tablesOf(text);
  const taskTable = tables.get('TASK');
  const warnings: string[] = [];
  const ignored: string[] = ['Nguồn lực, chi phí và lịch chi tiết trong tệp .xer không được đưa vào tiến độ.'];
  if (!taskTable) {
    return { kind: 'XER', tasks: [], errors: ['Tệp .xer không có bảng TASK.'], warnings, ignored };
  }
  const dayHours = hoursPerDay(tables);
  if (!tables.get('CALENDAR')) warnings.push('Tệp không có bảng CALENDAR: độ trễ tính theo 8 giờ một ngày làm việc.');
  else warnings.push(`Độ trễ đổi từ giờ sang ngày làm việc theo ${dayHours} giờ/ngày (làm tròn đến ngày).`);

  const wbsTable = tables.get('PROJWBS');
  const wbsById = new Map<string, { parentId: string | null; code: string; name: string; project: boolean }>();
  if (wbsTable) {
    const idC = col(wbsTable, 'wbs_id');
    const parentC = col(wbsTable, 'parent_wbs_id');
    const codeC = col(wbsTable, 'wbs_short_name');
    const nameC = col(wbsTable, 'wbs_name');
    const projC = col(wbsTable, 'proj_node_flag');
    for (const row of wbsTable.rows) {
      const id = cell(row, idC);
      if (!id) continue;
      wbsById.set(id, {
        parentId: cell(row, parentC) || null,
        code: cell(row, codeC),
        name: cell(row, nameC) || cell(row, codeC) || id,
        project: cell(row, projC).toUpperCase() === 'Y',
      });
    }
  }

  const idC = col(taskTable, 'task_id');
  const codeC = col(taskTable, 'task_code');
  const nameC = col(taskTable, 'task_name');
  const wbsC = col(taskTable, 'wbs_id');
  const typeC = col(taskTable, 'task_type');
  const startC = firstCol(taskTable, ['target_start_date', 'early_start_date', 'act_start_date']);
  const endC = firstCol(taskTable, ['target_end_date', 'early_end_date', 'act_end_date']);
  const pctC = col(taskTable, 'phys_complete_pct');
  const floatC = col(taskTable, 'total_float_hr_cnt');
  const driveC = col(taskTable, 'driving_path_flag');

  const rawTasks: { wbsId: string; task: Omit<ImportedTask, 'row' | 'level'> }[] = [];
  const errors: string[] = [];
  taskTable.rows.forEach((row, index) => {
    const type = cell(row, typeC).toUpperCase();
    if (type === 'TT_WBS') return;
    const uid = cell(row, idC);
    const name = cell(row, nameC);
    if (!uid) {
      errors.push(`Dòng TASK ${index + 1}: thiếu task_id.`);
      return;
    }
    if (!name) {
      errors.push(`Công việc ${uid}: thiếu task_name.`);
      return;
    }
    const milestone = type.includes('MILE');
    const start = day(cell(row, startC));
    const end = milestone ? start : day(cell(row, endC));
    const pct = cell(row, pctC);
    const percent = pct === '' ? null : Number(pct);
    const floatHr = cell(row, floatC);
    const critical = cell(row, driveC).toUpperCase() === 'Y' || floatHr === '0';
    rawTasks.push({
      wbsId: cell(row, wbsC),
      task: {
        ref: uid,
        uid,
        taskKey: null,
        wbs: cell(row, codeC) || null,
        name,
        start,
        end,
        milestone,
        critical,
        percentComplete: percent !== null && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : null,
        links: [],
        baseline: null,
        boqCodes: [],
        wbsNodeCode: null,
      },
    });
  });

  const predTable = tables.get('TASKPRED');
  const linksOf = new Map<string, ImportedLink[]>();
  if (predTable) {
    const succC = col(predTable, 'task_id');
    const predC = col(predTable, 'pred_task_id');
    const typeCol = col(predTable, 'pred_type');
    const lagC = col(predTable, 'lag_hr_cnt');
    for (const row of predTable.rows) {
      const succ = cell(row, succC);
      const pred = cell(row, predC);
      const kind = PRED[cell(row, typeCol).toUpperCase()];
      if (!succ || !pred || !kind) {
        warnings.push(`Bỏ một liên kết không đọc được (việc ${succ || '?'}, kiểu "${cell(row, typeCol)}").`);
        continue;
      }
      linksOf.set(succ, [...(linksOf.get(succ) ?? []), { ref: pred, kind, lagDays: lagDays(cell(row, lagC), dayHours) }]);
    }
  }

  const usedWbs = new Set<string>();
  for (const t of rawTasks) {
    let id: string | null = t.wbsId || null;
    const guard = new Set<string>();
    while (id && wbsById.has(id) && !guard.has(id)) {
      guard.add(id);
      usedWbs.add(id);
      id = wbsById.get(id)!.parentId;
    }
  }
  const wbsNodes: WbsNode[] = [];
  const depthOf = new Map<string, number>();
  let wbsCycle = false;
  const depth = (id: string, stack: Set<string>): number => {
    if (depthOf.has(id)) return depthOf.get(id)!;
    if (stack.has(id)) {
      wbsCycle = true;
      return 1;
    }
    stack.add(id);
    const node = wbsById.get(id);
    const d = !node?.parentId || !usedWbs.has(node.parentId) ? 1 : depth(node.parentId, stack) + 1;
    stack.delete(id);
    depthOf.set(id, d);
    return d;
  };
  for (const id of usedWbs) {
    const node = wbsById.get(id)!;
    wbsNodes.push({ id, parentId: node.parentId && usedWbs.has(node.parentId) ? node.parentId : null, code: node.code, name: node.name, level: depth(id, new Set()) });
  }
  if (wbsCycle) warnings.push('Cây WBS trong tệp có vòng. Các việc vẫn được đọc; cấp của nhánh vòng để mức 1.');
  wbsNodes.sort((a, b) => a.level - b.level || a.code.localeCompare(b.code, 'vi'));

  const tasks: ImportedTask[] = [];
  let row = 1;
  const emitWbs = (parentId: string | null) => {
    for (const node of wbsNodes.filter((n) => n.parentId === parentId)) {
      const start = rawTasks.find((t) => t.wbsId === node.id)?.task.start ?? null;
      tasks.push({
        row, ref: `WBS:${node.id}`, uid: `WBS:${node.id}`, taskKey: null, wbs: node.code || null, name: node.name, level: node.level,
        start, end: start, milestone: false, critical: null, percentComplete: null, links: [], baseline: null, boqCodes: [], wbsNodeCode: null,
      });
      row += 1;
      for (const t of rawTasks.filter((x) => x.wbsId === node.id)) {
        tasks.push({ ...t.task, row, level: node.level + 1, links: linksOf.get(t.task.ref) ?? [] });
        row += 1;
      }
      emitWbs(node.id);
    }
  };
  if (wbsNodes.length) {
    emitWbs(null);
    const seen = new Set(tasks.map((t) => t.uid));
    const dropped = rawTasks.filter((t) => !seen.has(t.task.uid));
    const unmatched = dropped.filter((t) => !t.wbsId || !wbsNodes.some((n) => n.id === t.wbsId));
    if (unmatched.length) warnings.push(`${unmatched.length} việc không khớp mã WBS nên đặt ở gốc cây.`);
    for (const t of dropped) {
      tasks.push({ ...t.task, row, level: 1, links: linksOf.get(t.task.ref) ?? [] });
      row += 1;
    }
  } else {
    for (const t of rawTasks) {
      tasks.push({ ...t.task, row, level: 1, links: linksOf.get(t.task.ref) ?? [] });
      row += 1;
    }
  }
  // Liên kết trỏ tới WBS hoặc việc không có: để bước lập kế hoạch báo lỗi chặn.
  return { kind: 'XER', tasks, errors, warnings, ignored };
}

function firstCol(table: Table, names: readonly string[]): number {
  for (const name of names) {
    const i = col(table, name);
    if (i >= 0) return i;
  }
  return -1;
}
