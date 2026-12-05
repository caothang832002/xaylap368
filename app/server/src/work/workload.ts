// M30-5 (docs/63 mục 3.3, 4.4; PL-17, PL-63): khối lượng việc từng người — KHÔNG lưu bảng tải, tính khi xem.
// Giờ là số nguyên PHÚT, tải là PHẦN VẠN của sức chứa ngày (10.000 = đúng bằng giờ làm của ngày). Không dùng số thực.
// Làm tròn: giờ còn lại làm tròn LÊN đến phút (docs/63 mục 4.4); tải làm tròn nửa lên. Số liệu chỉ để điều phối việc, không
// dùng đánh giá nhân sự hay KPI (PL-63). Ngưỡng trống (mặc định) thì không bao giờ cảnh báo.
import { boardCardProgress, decimalToScaled, type ProgressCheck } from './work-progress.js';
import { addCalendarDays, isWorkingDay, vnDate, type WorkCalendar } from './work-calendar.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export const KHOI_LUONG_VIEC_SETTING_KEY = 'khoiLuongViec';
export const WORKLOAD_PURPOSE_NOTE = 'Chỉ để điều phối việc, không dùng đánh giá nhân sự.';
export const NO_THRESHOLD_NOTE = 'Chưa đặt ngưỡng quá tải — chỉ hiện số giờ.';
export const PRIVATE_TASK_TITLE = 'Việc riêng tư';

/** Cấu hình `khoiLuongViec` (docs/63 mục 3.3). Ngưỡng và giờ mặc định trống = tắt. */
export interface KhoiLuongViecConfig {
  /** Quá tải khi tải ngày VƯỢT số phần vạn này của giờ làm trong ngày (ví dụ 10.000 = 100%). null = không cảnh báo theo giờ. */
  nguongTaiPhanVan: number | null;
  /** Quá tải khi số việc mở VƯỢT số này. null = không cảnh báo theo số việc. */
  nguongSoViecMo: number | null;
  /** Số phút tính cho việc chưa có giờ ước tính. null = việc đó chỉ được đếm, không cộng giờ. */
  phutMacDinh: number | null;
  /** Số tuần xem mặc định. */
  soTuanXem: number;
  /** Nghỉ liên tiếp từ bấy nhiêu ngày làm việc thì nhắc chuyển giao (M30-6 dùng). */
  soNgayNghiNhacChuyenGiao: number;
  /** Giờ làm của một ngày làm việc, phút (mặc định 8 giờ). Sức chứa ngày nghỉ nửa ngày bằng một nửa. */
  phutLamMoiNgay: number;
}

export const DEFAULT_KHOI_LUONG_VIEC_CONFIG: KhoiLuongViecConfig = {
  nguongTaiPhanVan: null,
  nguongSoViecMo: null,
  phutMacDinh: null,
  soTuanXem: 2,
  soNgayNghiNhacChuyenGiao: 3,
  phutLamMoiNgay: 480,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function optionalInt(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return optionalInt(value, min, max) ?? fallback;
}

/** Đọc cấu hình đã lưu; trường sai kiểu thì về mặc định của trường đó (ngưỡng về trống — không cảnh báo). */
export function khoiLuongViecConfigFrom(value: unknown): KhoiLuongViecConfig {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_KHOI_LUONG_VIEC_CONFIG;
  return {
    nguongTaiPhanVan: optionalInt(stored.nguongTaiPhanVan, 1, 100_000),
    nguongSoViecMo: optionalInt(stored.nguongSoViecMo, 1, 10_000),
    phutMacDinh: optionalInt(stored.phutMacDinh, 1, 100_000),
    soTuanXem: intIn(stored.soTuanXem, 1, 12, base.soTuanXem),
    soNgayNghiNhacChuyenGiao: intIn(stored.soNgayNghiNhacChuyenGiao, 1, 60, base.soNgayNghiNhacChuyenGiao),
    phutLamMoiNgay: intIn(stored.phutLamMoiNgay, 60, 1440, base.phutLamMoiNgay),
  };
}

export async function khoiLuongViecConfig(db: Pick<PrismaService, 'appSetting'>): Promise<KhoiLuongViecConfig> {
  const row = await db.appSetting.findUnique({ where: { key: KHOI_LUONG_VIEC_SETTING_KEY } });
  return khoiLuongViecConfigFrom(row?.value);
}

// ---------------------------------------------------------------- Hàm thuần

/** Trạng thái góp giờ; CHO_DUYET_KET_QUA chỉ đếm; TAM_DUNG đếm riêng, không giờ (docs/63 mục 4.4). */
export const HOUR_STATUSES = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM'] as const;
export const OPEN_STATUSES = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA'] as const;
export const WORKLOAD_STATUSES = [...OPEN_STATUSES, 'TAM_DUNG'] as const;

/** Một đơn nghỉ ĐÃ DUYỆT: nghỉ nửa ngày đầu/cuối thì sức chứa ngày đó còn một nửa. */
export interface LeaveSpan {
  from: string;
  to: string;
  halfStart: boolean;
  halfEnd: boolean;
}

export interface WorkloadTask {
  id: string;
  status: string;
  estimatedMinutes: number | null;
  /** % hiệu lực, phần vạn. */
  effectiveBp: number;
  startDay: string | null;
  dueDay: string;
}

export type LoadLevel = 'BINH_THUONG' | 'GAN_NGUONG' | 'QUA_TAI';

export interface DayLoad {
  ngay: string;
  /** Giờ dồn vào ngày, phút. */
  phut: number;
  /** Sức chứa, phút (0 = ngày nghỉ). */
  sucChua: number;
  /** Tải phần vạn; null khi sức chứa 0. */
  taiPhanVan: number | null;
  /** Nghỉ (sức chứa 0) mà vẫn có giờ dồn vào — hiện riêng, không tính quá tải. */
  nghiCoViec: boolean;
  muc: LoadLevel;
}

export interface PersonLoad {
  ngay: DayLoad[];
  soViecMo: number;
  soViecTamDung: number;
  soViecChoDuyet: number;
  /** Việc góp giờ nhưng không có giờ ước tính và cấu hình giờ mặc định trống — chỉ được đếm. */
  soViecChuaCoGio: number;
  mucTai: LoadLevel;
}

/** Giờ còn lại = giờ ước tính × (10.000 − % hiệu lực) ÷ 10.000, làm tròn LÊN đến phút. */
export function remainingMinutes(estimatedMinutes: number, effectiveBp: number): number {
  const left = Math.max(0, 10_000 - Math.min(10_000, Math.max(0, effectiveBp)));
  return Math.ceil((estimatedMinutes * left) / 10_000);
}

/** Sức chứa (phút) của một ngày với lịch làm việc và các đơn nghỉ đã duyệt của người đó. */
export function capacityOf(day: string, calendar: WorkCalendar, leaves: readonly LeaveSpan[], minutesPerDay: number): number {
  if (!isWorkingDay(day, calendar)) return 0;
  let capacity = minutesPerDay;
  for (const leave of leaves) {
    if (day < leave.from || day > leave.to) continue;
    const half = (day === leave.from && leave.halfStart) || (day === leave.to && leave.halfEnd);
    capacity = Math.min(capacity, half ? Math.floor(minutesPerDay / 2) : 0);
  }
  return capacity;
}

/**
 * Rải giờ còn lại của một việc: chia đều cho các ngày làm việc (sức chứa > 0) từ max(ngày bắt đầu, hôm nay) đến hạn hiệu lực; phần dư
 * phút dồn vào ngày cuối. Việc đã quá hạn: toàn bộ vào hôm nay. Không có ngày làm việc nào trong khoảng: dồn vào ngày hạn.
 */
export function spreadMinutes(minutes: number, startDay: string | null, dueDay: string, today: string, capacity: (day: string) => number): Map<string, number> {
  const out = new Map<string, number>();
  if (minutes <= 0) return out;
  if (dueDay < today) {
    out.set(today, minutes);
    return out;
  }
  const first = startDay && startDay > today ? startDay : today;
  const days: string[] = [];
  for (let day = first; day <= dueDay && days.length < 3660; day = addCalendarDays(day, 1)) if (capacity(day) > 0) days.push(day);
  if (days.length === 0) {
    out.set(first > dueDay ? first : dueDay, minutes);
    return out;
  }
  const per = Math.floor(minutes / days.length);
  const rest = minutes - per * days.length;
  for (const [i, day] of days.entries()) {
    const value = per + (i === days.length - 1 ? rest : 0);
    if (value > 0) out.set(day, value);
  }
  return out;
}

/** Tải phần vạn, làm tròn nửa lên. */
export function loadBp(minutes: number, capacity: number): number | null {
  if (capacity <= 0) return null;
  return Math.floor((minutes * 10_000 * 2 + capacity) / (capacity * 2));
}

const LEVEL_RANK: Record<LoadLevel, number> = { BINH_THUONG: 0, GAN_NGUONG: 1, QUA_TAI: 2 };
const worse = (a: LoadLevel, b: LoadLevel): LoadLevel => (LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a);

/** Mức của một con số so với ngưỡng: vượt ngưỡng là quá tải, trên 80% ngưỡng là gần ngưỡng. Ngưỡng trống: luôn bình thường. */
export function levelOf(value: number | null, threshold: number | null): LoadLevel {
  if (threshold === null || value === null) return 'BINH_THUONG';
  if (value > threshold) return 'QUA_TAI';
  if (value * 10 > threshold * 8) return 'GAN_NGUONG';
  return 'BINH_THUONG';
}

export interface WorkloadInput {
  tasks: readonly WorkloadTask[];
  fromDay: string;
  toDay: string;
  today: string;
  calendar: WorkCalendar;
  leaves: readonly LeaveSpan[];
  config: KhoiLuongViecConfig;
}

/** Phút từng việc góp vào từng ngày (cả ngoài khoảng xem). Việc không giờ và cấu hình giờ mặc định trống thì không góp. */
export function taskContributions(input: Omit<WorkloadInput, 'fromDay' | 'toDay'>): Map<string, Map<string, number>> {
  const capacity = (day: string) => capacityOf(day, input.calendar, input.leaves, input.config.phutLamMoiNgay);
  const out = new Map<string, Map<string, number>>();
  for (const task of input.tasks) {
    if (!(HOUR_STATUSES as readonly string[]).includes(task.status)) continue;
    const estimate = task.estimatedMinutes ?? input.config.phutMacDinh;
    if (estimate === null) continue;
    out.set(task.id, spreadMinutes(remainingMinutes(estimate, task.effectiveBp), task.startDay, task.dueDay, input.today, capacity));
  }
  return out;
}

/** Tải từng ngày trong [fromDay, toDay] và mức tải của người (docs/63 mục 4.4). */
export function workloadOf(input: WorkloadInput): PersonLoad {
  const { config } = input;
  const contributions = taskContributions(input);
  const byDay = new Map<string, number>();
  for (const days of contributions.values()) for (const [day, minutes] of days) byDay.set(day, (byDay.get(day) ?? 0) + minutes);
  const ngay: DayLoad[] = [];
  let level: LoadLevel = 'BINH_THUONG';
  for (let day = input.fromDay; day <= input.toDay && ngay.length < 400; day = addCalendarDays(day, 1)) {
    const phut = byDay.get(day) ?? 0;
    const sucChua = capacityOf(day, input.calendar, input.leaves, config.phutLamMoiNgay);
    const taiPhanVan = loadBp(phut, sucChua);
    const muc = levelOf(taiPhanVan, config.nguongTaiPhanVan);
    level = worse(level, muc);
    ngay.push({ ngay: day, phut, sucChua, taiPhanVan, nghiCoViec: sucChua === 0 && phut > 0, muc });
  }
  const count = (statuses: readonly string[]) => input.tasks.filter((task) => statuses.includes(task.status)).length;
  const soViecMo = count(OPEN_STATUSES);
  level = worse(level, levelOf(soViecMo, config.nguongSoViecMo));
  const soViecChuaCoGio = config.phutMacDinh === null ? input.tasks.filter((task) => (HOUR_STATUSES as readonly string[]).includes(task.status) && task.estimatedMinutes === null).length : 0;
  return { ngay, soViecMo, soViecTamDung: count(['TAM_DUNG']), soViecChoDuyet: count(['CHO_DUYET_KET_QUA']), soViecChuaCoGio, mucTai: level };
}

/** Cảnh báo khi giao: chỉ mức tải, các ngày vượt ngưỡng và số việc mở — KHÔNG có danh sách việc của người nhận. */
export interface AssignWarning {
  mucTai: 'QUA_TAI';
  ngayQuaTai: { ngay: string; taiPhanVan: number }[];
  soViecMo: number;
  nguongTaiPhanVan: number | null;
  nguongSoViecMo: number | null;
}

/**
 * Tải của người nhận SAU KHI thêm việc mới, xét trong khoảng ngày của việc mới (từ max(bắt đầu, hôm nay) đến hạn; quá hạn thì hôm
 * nay). Hai ngưỡng trống thì không bao giờ cảnh báo.
 */
export function assignWarning(existing: readonly WorkloadTask[], added: WorkloadTask, rest: Omit<WorkloadInput, 'tasks' | 'fromDay' | 'toDay'>): AssignWarning | null {
  const { config } = rest;
  if (config.nguongTaiPhanVan === null && config.nguongSoViecMo === null) return null;
  const tasks = [...existing.filter((task) => task.id !== added.id), added];
  const fromDay = added.dueDay < rest.today ? rest.today : added.startDay && added.startDay > rest.today ? added.startDay : rest.today;
  const toDay = added.dueDay < fromDay ? fromDay : added.dueDay;
  const load = workloadOf({ ...rest, tasks, fromDay, toDay });
  const ngayQuaTai = load.ngay.filter((d) => d.muc === 'QUA_TAI' && d.taiPhanVan !== null).map((d) => ({ ngay: d.ngay, taiPhanVan: d.taiPhanVan! }));
  const countOver = levelOf(load.soViecMo, config.nguongSoViecMo) === 'QUA_TAI';
  if (ngayQuaTai.length === 0 && !countOver) return null;
  return { mucTai: 'QUA_TAI', ngayQuaTai, soViecMo: load.soViecMo, nguongTaiPhanVan: config.nguongTaiPhanVan, nguongSoViecMo: config.nguongSoViecMo };
}

// ---------------------------------------------------------------- Đọc dữ liệu

export const WORKLOAD_TASK_SELECT = {
  id: true, number: true, title: true, status: true, private: true, projectId: true, orgUnitId: true, assignerId: true, assigneeId: true, reviewerId: true,
  estimatedMinutes: true, startDate: true, effectiveDueAt: true, progressMode: true, progressPercent: true, plannedQty: true, reportedDoneQty: true, reportedDoneAt: true,
  reportedPercentBp: true, reportedAt: true, assessedPercentBp: true, assessedAt: true, reportedExpectedOn: true, assessedExpectedOn: true,
  checks: { select: { weight: true, done: true, skipped: true, skipReason: true } },
  members: { select: { userId: true } },
} satisfies Prisma.WorkTaskSelect;
export type WorkloadTaskRow = Prisma.WorkTaskGetPayload<{ select: typeof WORKLOAD_TASK_SELECT }>;

const isoDay = (value: Date | null): string | null => (value ? value.toISOString().slice(0, 10) : null);
const scaled = (value: { toString(): string } | null): bigint | null => (value == null ? null : decimalToScaled(value.toString()));

/** Đổi dòng việc sang đầu vào hàm thuần; % hiệu lực tính như thẻ Kanban (chấm sau báo, báo, số máy tính). */
export function toWorkloadTask(row: WorkloadTaskRow, calendar: WorkCalendar, today: string): WorkloadTask {
  const checks: ProgressCheck[] = row.checks.map((item) => ({ weight: item.weight, done: item.done, skipped: item.skipped, hasSkipReason: Boolean(item.skipReason) }));
  const progress = boardCardProgress({
    mode: row.progressMode, status: row.status, progressPercent: row.progressPercent, plannedQtyScaled: scaled(row.plannedQty), doneQtyScaled: scaled(row.reportedDoneQty),
    startDate: isoDay(row.startDate), dueAt: row.effectiveDueAt, reportedDoneAt: row.reportedDoneAt, reportedPercentBp: row.reportedPercentBp, reportedAt: row.reportedAt,
    assessedPercentBp: row.assessedPercentBp, assessedAt: row.assessedAt, reportedExpectedOn: isoDay(row.reportedExpectedOn), assessedExpectedOn: isoDay(row.assessedExpectedOn), checks,
  }, calendar, today);
  return { id: row.id, status: row.status, estimatedMinutes: row.estimatedMinutes, effectiveBp: progress.bp, startDay: isoDay(row.startDate), dueDay: vnDate(row.effectiveDueAt) };
}

type Db = Pick<PrismaService, 'appSetting' | 'holiday' | 'workTask' | 'employee' | 'leaveRequest'>;

/** Lịch làm việc của việc (cấu hình `giaoViec` + ngày lễ M19), như M20/M30-3. */
export async function workloadCalendar(db: Pick<PrismaService, 'appSetting' | 'holiday'>, base: WorkCalendar): Promise<WorkCalendar> {
  const holidays = await db.holiday.findMany({ select: { date: true } });
  return { ngayLamViec: [...base.ngayLamViec], ngayNghi: [...new Set([...base.ngayNghi, ...holidays.map((row) => row.date.toISOString().slice(0, 10))])] };
}

/** Đơn nghỉ ĐÃ DUYỆT của từng người (theo mã người dùng). Người không có hồ sơ nhân viên thì không có đơn nghỉ. */
export async function approvedLeaves(db: Db, userIds: readonly string[]): Promise<Map<string, LeaveSpan[]>> {
  const out = new Map<string, LeaveSpan[]>();
  if (userIds.length === 0) return out;
  const employees = await db.employee.findMany({ where: { userId: { in: [...userIds] } }, select: { id: true, userId: true } });
  const byEmployee = new Map(employees.map((e) => [e.id, e.userId!]));
  if (employees.length === 0) return out;
  const leaves = await db.leaveRequest.findMany({ where: { employeeId: { in: employees.map((e) => e.id) }, status: 'DA_DUYET' }, select: { employeeId: true, fromDate: true, toDate: true, halfStart: true, halfEnd: true } });
  for (const leave of leaves) {
    const userId = byEmployee.get(leave.employeeId);
    if (!userId) continue;
    const list = out.get(userId) ?? [];
    list.push({ from: isoDay(leave.fromDate)!, to: isoDay(leave.toDate)!, halfStart: leave.halfStart, halfEnd: leave.halfEnd });
    out.set(userId, list);
  }
  return out;
}

/** Việc đang tính tải của các người (người thực hiện chính, trạng thái mở hoặc tạm dừng). */
export async function workloadRows(db: Db, userIds: readonly string[]): Promise<WorkloadTaskRow[]> {
  if (userIds.length === 0) return [];
  return db.workTask.findMany({ where: { assigneeId: { in: [...userIds] }, status: { in: [...WORKLOAD_STATUSES] } }, select: WORKLOAD_TASK_SELECT, orderBy: { effectiveDueAt: 'asc' } });
}
