// M12-1 (docs/48 mục 3.1, 4.4): phần tính của tiến độ thi công (hàm thuần, không đụng cơ sở dữ liệu).
// - Lịch làm việc là CẤU HÌNH (bảng AppSetting, khóa `tienDo`): ngày làm việc trong tuần (mặc định thứ Hai đến thứ Bảy),
//   danh sách ngày nghỉ, ngưỡng cảnh báo chậm. Dự án ghi đè được danh sách ngày nghỉ. Mặc định chờ 368 xác nhận (docs/48 mục 9).
// - Thời lượng = số ngày làm việc từ ngày bắt đầu đến ngày kết thúc (tính cả hai đầu); mốc có thời lượng 0.
// - KHÔNG tự tính lại lịch theo đường găng (docs/48 mục 2): sửa một việc không dời việc sau, chỉ báo phụ thuộc bị vi phạm.
// - Việc tóm tắt: ngày bắt đầu, kết thúc lấy theo các việc con (sớm nhất, muộn nhất).
import { z } from 'zod';

export const SCHEDULE_SETTING_KEY = 'tienDo';

export const PERIOD_PLAN_ACTUAL_SOURCES = ['NHAT_KY', 'KY_THAU_PHU_DA_DUYET'] as const;
export type PeriodPlanActualSource = (typeof PERIOD_PLAN_ACTUAL_SOURCES)[number];

export type PeriodPlanConfig = {
  /** Thước đo thực hiện của kế hoạch hợp đồng nhận thầu (mặc định: nhật ký đã xác nhận). */
  thuocDoNhanThau: 'NHAT_KY';
  /** Thước đo thực hiện của kế hoạch hợp đồng giao thầu (mặc định: kỳ thầu phụ đã duyệt nội bộ; đổi được sang nhật ký). */
  thuocDoGiaoThau: PeriodPlanActualSource;
  /** Số ngày sau khi hết kỳ mà kế hoạch đã giao chưa đóng sẽ tự đóng và chụp số liệu so sánh (mặc định 7 ngày). */
  tuDongSauNgay: number;
};

export const DEFAULT_PERIOD_PLAN_CONFIG: PeriodPlanConfig = {
  thuocDoNhanThau: 'NHAT_KY',
  thuocDoGiaoThau: 'KY_THAU_PHU_DA_DUYET',
  tuDongSauNgay: 7,
};

export const TASK_KINDS = ['TOM_TAT', 'CONG_VIEC', 'MOC'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const PROGRESS_MODES = ['THEO_KHOI_LUONG', 'NHAP_TAY', 'THEO_VIEC_CON'] as const;
export type ProgressMode = (typeof PROGRESS_MODES)[number];
export const DEPENDENCY_KINDS = ['FS', 'SS', 'FF', 'SF'] as const;
export type DependencyKind = (typeof DEPENDENCY_KINDS)[number];

const DAY_MS = 86_400_000;
const zDayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày nghỉ phải có dạng YYYY-MM-DD.').refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Ngày nghỉ không tồn tại.');

/** Danh sách ngày nghỉ: không trùng, xếp tăng dần. */
export const HolidayList = z
  .array(zDayText)
  .max(2000)
  .transform((days) => [...new Set(days)].sort());

/** M12-13 (docs/58 mục A.3): cấu hình kế hoạch kỳ nằm trong khóa `tienDo`. */
export const PeriodPlanConfigInput = z.object({
  thuocDoNhanThau: z.enum(['NHAT_KY']).default('NHAT_KY'),
  thuocDoGiaoThau: z.enum(PERIOD_PLAN_ACTUAL_SOURCES).default('KY_THAU_PHU_DA_DUYET'),
  tuDongSauNgay: z.number().int().min(1).max(90).default(7),
});

/**
 * M12-10 (docs/58 mục A.4.2, A.6 số 1): mã cột của bảng tiến độ (mã bảng `tien-do`). Màn hình hiện theo thứ tự người dùng chọn;
 * cột tiền chỉ có số khi người xem được đơn giá (máy chủ trả `null`).
 */
export const SCHEDULE_TABLE_CODE = 'tien-do';
export const SCHEDULE_COLUMNS = [
  'ma', 'ten', 'batDau', 'ketThuc', 'thoiLuong', 'baselineBatDau', 'baselineKetThuc', 'lechBatDau', 'lechKetThuc',
  'tyLeKeHoach', 'tyLeThucTe', 'chenhLech', 'soNgayDaQua', 'khoiLuongKeHoach', 'khoiLuongCanDat', 'khoiLuongThucTe', 'chenhLechKhoiLuong',
  'soNgayDat', 'chenhLechNgay', 'thanhTienKeHoach', 'thanhTienThucTe', 'thanhTienConLai', 'duKienKetThuc', 'mocHopDong',
] as const;
export type ScheduleColumn = (typeof SCHEDULE_COLUMNS)[number];
/** Cột mặc định khi người dùng chưa chọn (cấu hình `tienDo.cotMacDinh` ghi đè được). */
export const DEFAULT_SCHEDULE_COLUMNS: readonly ScheduleColumn[] = ['ma', 'ten', 'batDau', 'ketThuc', 'thoiLuong', 'tyLeKeHoach', 'tyLeThucTe', 'chenhLech', 'khoiLuongCanDat', 'chenhLechKhoiLuong', 'chenhLechNgay'];

/** M12-10 (docs/58 mục A.3): kéo thả thanh Gantt — bật/tắt (mặc định bật), buộc lý do khi bản tiến độ đang dùng (mặc định có). */
export const DragConfigInput = z.object({
  bat: z.boolean().default(true),
  buocLyDoKhiDangDung: z.boolean().default(true),
});
export type DragConfig = z.infer<typeof DragConfigInput>;
export const DEFAULT_DRAG_CONFIG: DragConfig = { bat: true, buocLyDoKhiDangDung: true };

export const ScheduleConfigInput = z
  .object({
    /** Ngày làm việc trong tuần: 0 = Chủ nhật, 1 = thứ Hai … 6 = thứ Bảy. */
    ngayLamViec: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Phải có ít nhất một ngày làm việc trong tuần.')
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    ngayNghi: HolidayList,
    /** Chênh lệch tiến độ (điểm %) từ mức này trở xuống thì cảnh báo vàng, đỏ (docs/48 mục 4.3) — dùng ở việc M12-3. */
    nguongChamVangDiem: z.number().int().min(1).max(100),
    nguongChamDoDiem: z.number().int().min(1).max(100),
    /** Cấu hình kế hoạch kỳ (M12-13, tùy chọn khi gửi cấu hình cũ). */
    keHoachKy: PeriodPlanConfigInput.optional(),
    /** M12-10: cột mặc định của bảng tiến độ và cấu hình kéo thả (tùy chọn khi gửi cấu hình cũ). */
    cotMacDinh: z.array(z.enum(SCHEDULE_COLUMNS)).min(1).max(SCHEDULE_COLUMNS.length).transform((cols) => [...new Set(cols)]).optional(),
    keoTha: DragConfigInput.optional(),
  })
  .refine((c) => c.nguongChamDoDiem >= c.nguongChamVangDiem, { message: 'Ngưỡng đỏ không được nhỏ hơn ngưỡng vàng.', path: ['nguongChamDoDiem'] });
export type ScheduleConfig = Omit<z.infer<typeof ScheduleConfigInput>, 'keHoachKy' | 'cotMacDinh' | 'keoTha'> & { keHoachKy: PeriodPlanConfig; cotMacDinh: ScheduleColumn[]; keoTha: DragConfig };

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  ngayLamViec: [1, 2, 3, 4, 5, 6],
  ngayNghi: [],
  nguongChamVangDiem: 10,
  nguongChamDoDiem: 20,
  keHoachKy: DEFAULT_PERIOD_PLAN_CONFIG,
  cotMacDinh: [...DEFAULT_SCHEDULE_COLUMNS],
  keoTha: DEFAULT_DRAG_CONFIG,
};

/** Đọc cấu hình đã lưu; thiếu hoặc hỏng thì dùng mặc định. */
export function scheduleConfigOf(stored: unknown): ScheduleConfig {
  const obj = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const rawPeriod = 'keHoachKy' in obj ? obj.keHoachKy : undefined;
  const mergedPeriod = rawPeriod === undefined
    ? DEFAULT_PERIOD_PLAN_CONFIG
    : rawPeriod && typeof rawPeriod === 'object'
      ? { ...DEFAULT_PERIOD_PLAN_CONFIG, ...(rawPeriod as Record<string, unknown>) }
      : rawPeriod;
  const rawDrag = 'keoTha' in obj ? obj.keoTha : undefined;
  const mergedDrag = rawDrag && typeof rawDrag === 'object' ? { ...DEFAULT_DRAG_CONFIG, ...(rawDrag as Record<string, unknown>) } : rawDrag === undefined ? DEFAULT_DRAG_CONFIG : rawDrag;
  const parsed = ScheduleConfigInput.safeParse({ ...DEFAULT_SCHEDULE_CONFIG, ...obj, keHoachKy: mergedPeriod, keoTha: mergedDrag });
  if (!parsed.success) return DEFAULT_SCHEDULE_CONFIG;
  return {
    ...parsed.data, keHoachKy: parsed.data.keHoachKy ?? DEFAULT_PERIOD_PLAN_CONFIG, cotMacDinh: parsed.data.cotMacDinh ?? [...DEFAULT_SCHEDULE_COLUMNS], keoTha: parsed.data.keoTha ?? DEFAULT_DRAG_CONFIG,
  };
}

export interface WorkCalendar {
  workdays: ReadonlySet<number>;
  holidays: ReadonlySet<string>;
}

/** Lịch của một dự án: ngày làm việc theo cấu hình chung; ngày nghỉ của dự án (nếu có ghi đè) thay cho danh sách chung. */
export function calendarOf(config: ScheduleConfig, projectHolidays?: readonly string[] | null): WorkCalendar {
  return { workdays: new Set(config.ngayLamViec), holidays: new Set(projectHolidays ?? config.ngayNghi) };
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

export function isWorkday(calendar: WorkCalendar, date: Date): boolean {
  return calendar.workdays.has(date.getUTCDay()) && !calendar.holidays.has(iso(date));
}

/** Số ngày làm việc từ `start` đến `end`, tính cả hai đầu; `end` trước `start` thì bằng 0. */
export function workdaysBetween(calendar: WorkCalendar, start: Date, end: Date): number {
  let count = 0;
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) if (isWorkday(calendar, new Date(t))) count += 1;
  return count;
}

/** Thời lượng kế hoạch của một việc (ngày làm việc); mốc = 0. */
export function taskDuration(calendar: WorkCalendar, task: { kind: TaskKind; plannedStart: Date; plannedEnd: Date }): number {
  return task.kind === 'MOC' ? 0 : workdaysBetween(calendar, task.plannedStart, task.plannedEnd);
}

/** Giới hạn bước lùi, tiến để lịch cấu hình sai (toàn ngày nghỉ) không làm treo máy. */
const MAX_SHIFT_SCAN_DAYS = 20_000;

/**
 * Dời `date` đi `n` ngày LÀM VIỆC (âm = lùi). n = 0 trả đúng `date`. Ngày trả về luôn là ngày làm việc khi n ≠ 0.
 * Quét quá giới hạn mà chưa đủ thì trả ngày đang quét (lịch cấu hình bất thường).
 */
export function shiftWorkdays(calendar: WorkCalendar, date: Date, n: number): Date {
  if (n === 0) return date;
  const step = n > 0 ? DAY_MS : -DAY_MS;
  let remaining = Math.abs(n);
  let t = date.getTime();
  for (let scanned = 0; remaining > 0 && scanned < MAX_SHIFT_SCAN_DAYS; scanned += 1) {
    t += step;
    if (isWorkday(calendar, new Date(t))) remaining -= 1;
  }
  return new Date(t);
}

export interface TreeTask {
  id: string;
  parentId: string | null;
  sortOrder: number;
  createdAt?: Date;
}

/** Xếp phẳng theo cây (cha trước con, anh em theo thứ tự rồi theo lúc lập), kèm cấp (1 = gốc) và số thứ tự dạng 1.2.3. */
export function outline<T extends TreeTask>(tasks: readonly T[]): { task: T; level: number; number: string }[] {
  const ids = new Set(tasks.map((t) => t.id));
  const byParent = new Map<string | null, T[]>();
  for (const t of tasks) {
    const parent = t.parentId && ids.has(t.parentId) ? t.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), t]);
  }
  const order = (a: T, b: T) => a.sortOrder - b.sortOrder || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id);
  const rows: { task: T; level: number; number: string }[] = [];
  const walk = (parent: string | null, level: number, prefix: string) => {
    (byParent.get(parent) ?? []).sort(order).forEach((task, index) => {
      const number = `${prefix}${index + 1}`;
      rows.push({ task, level, number });
      walk(task.id, level + 1, `${number}.`);
    });
  };
  walk(null, 1, '');
  return rows;
}

/** Mã các việc là hậu duệ của `id` (không gồm chính nó). */
export function descendantIds(tasks: readonly TreeTask[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const t of tasks) if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  const found = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (found.has(next)) continue;
    found.add(next);
    stack.push(...(children.get(next) ?? []));
  }
  return found;
}

export interface RollupTask extends TreeTask {
  plannedStart: Date;
  plannedEnd: Date;
}

/**
 * Ngày của việc tóm tắt = sớm nhất, muộn nhất của các việc con (đệ quy). Trả về các việc CÓ con kèm ngày tính ra;
 * việc không có con không nằm trong kết quả (giữ ngày của chính nó).
 */
export function rollupDates(tasks: readonly RollupTask[]): Map<string, { start: Date; end: Date }> {
  const children = new Map<string, RollupTask[]>();
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) if (t.parentId && ids.has(t.parentId)) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
  const result = new Map<string, { start: Date; end: Date }>();
  const visiting = new Set<string>();
  const span = (task: RollupTask): { start: Date; end: Date } => {
    const kids = children.get(task.id);
    if (!kids?.length || visiting.has(task.id)) return { start: task.plannedStart, end: task.plannedEnd };
    const cached = result.get(task.id);
    if (cached) return cached;
    visiting.add(task.id);
    let start: Date | null = null;
    let end: Date | null = null;
    for (const kid of kids) {
      const s = span(kid);
      if (!start || s.start < start) start = s.start;
      if (!end || s.end > end) end = s.end;
    }
    visiting.delete(task.id);
    const value = { start: start!, end: end! };
    result.set(task.id, value);
    return value;
  };
  for (const t of tasks) span(t);
  return result;
}

export interface DependencyLike {
  predecessorId: string;
  successorId: string;
}

/** Thêm phụ thuộc `predecessorId → successorId` có tạo vòng lặp không (đã có đường đi từ việc sau về việc trước). */
export function createsCycle(existing: readonly DependencyLike[], predecessorId: string, successorId: string): boolean {
  if (predecessorId === successorId) return true;
  const next = new Map<string, string[]>();
  for (const d of existing) next.set(d.predecessorId, [...(next.get(d.predecessorId) ?? []), d.successorId]);
  const seen = new Set<string>();
  const stack = [successorId];
  while (stack.length) {
    const at = stack.pop()!;
    if (at === predecessorId) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    stack.push(...(next.get(at) ?? []));
  }
  return false;
}

export interface DependencyCheck {
  /** Ngày sớm nhất việc sau được bắt đầu (FS, SS) hoặc kết thúc (FF, SF) theo phụ thuộc. */
  earliest: Date;
  /** Ngày kế hoạch của việc sau đang sớm hơn ngày đó. */
  violated: boolean;
}

/**
 * Kiểm một phụ thuộc theo NGÀY KẾ HOẠCH (docs/48 mục 2: chỉ cảnh báo, không dời lịch). Độ trễ tính bằng ngày làm việc.
 * - FS: việc sau bắt đầu sớm nhất vào ngày làm việc kế tiếp sau khi việc trước kết thúc, cộng độ trễ. Việc trước là mốc
 *   (thời lượng 0) thì việc sau được bắt đầu ngay ngày của mốc.
 * - SS: việc sau bắt đầu không trước (ngày bắt đầu việc trước + độ trễ). FF: việc sau kết thúc không trước (ngày kết thúc
 *   việc trước + độ trễ). SF: việc sau kết thúc không trước (ngày bắt đầu việc trước + độ trễ).
 */
export function checkDependency(
  calendar: WorkCalendar,
  predecessor: { kind: TaskKind; plannedStart: Date; plannedEnd: Date },
  successor: { plannedStart: Date; plannedEnd: Date },
  kind: DependencyKind,
  lagDays: number,
): DependencyCheck {
  if (kind === 'FS') {
    const earliest = shiftWorkdays(calendar, predecessor.plannedEnd, (predecessor.kind === 'MOC' ? 0 : 1) + lagDays);
    return { earliest, violated: successor.plannedStart < earliest };
  }
  if (kind === 'SS') {
    const earliest = shiftWorkdays(calendar, predecessor.plannedStart, lagDays);
    return { earliest, violated: successor.plannedStart < earliest };
  }
  const earliest = shiftWorkdays(calendar, kind === 'FF' ? predecessor.plannedEnd : predecessor.plannedStart, lagDays);
  return { earliest, violated: successor.plannedEnd < earliest };
}

/** Cách lấy % thực tế mặc định theo loại việc (docs/48 mục 4.2): tóm tắt theo việc con, công việc theo khối lượng nhật ký, mốc ghi tay. */
export function defaultProgressMode(kind: TaskKind): ProgressMode {
  return kind === 'TOM_TAT' ? 'THEO_VIEC_CON' : kind === 'MOC' ? 'NHAP_TAY' : 'THEO_KHOI_LUONG';
}

/** Cách lấy % thực tế có hợp với loại việc không: theo việc con chỉ cho việc tóm tắt; theo khối lượng chỉ cho công việc. */
export function progressModeAllowed(kind: TaskKind, mode: ProgressMode): boolean {
  if (mode === 'NHAP_TAY') return true;
  return mode === 'THEO_VIEC_CON' ? kind === 'TOM_TAT' : kind === 'CONG_VIEC';
}

/** Tên mặc định của baseline theo số thứ tự (Baseline 0 là kế hoạch gốc). */
export function baselineName(seq: number): string {
  return `Baseline ${seq}`;
}

/**
 * M12-10 (docs/58 mục A.4.3): ngày thả làm tròn về ngày làm việc GẦN NHẤT theo lịch; cách đều hai phía thì lấy ngày sau.
 * Ngày đã là ngày làm việc thì giữ nguyên.
 */
export function nearestWorkday(calendar: WorkCalendar, date: Date): Date {
  if (isWorkday(calendar, date)) return date;
  for (let d = 1; d <= MAX_SHIFT_SCAN_DAYS; d += 1) {
    const after = new Date(date.getTime() + d * DAY_MS);
    if (isWorkday(calendar, after)) return after;
    const before = new Date(date.getTime() - d * DAY_MS);
    if (isWorkday(calendar, before)) return before;
  }
  return date;
}
