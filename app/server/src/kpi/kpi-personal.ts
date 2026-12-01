// M20-6 (docs/53 mục 3.3, 4.6, 4.8, 4.9; kiểm thử M20 số 10, 13): KPI cá nhân trên khung M18.
// - Chỉ tiêu tự động của cá nhân: mỗi chỉ tiêu một hàm, chỉ đếm, cộng, chia trên số của phân hệ gốc (việc M20, báo cáo định kỳ M20).
//   Không có công thức người dùng tự viết. Mọi giá trị là số nguyên: tỷ lệ phần vạn, số lượng, điểm × 100 (đơn vị DIEM).
// - Làm tròn: tỷ lệ và điểm trung bình làm tròn nửa lên ở bước cuối (chia nguyên), giống ratioBp của M18.
// - Ngày tính theo lịch Việt Nam (UTC+7): việc "hoàn thành trong kỳ" khi ngày hoàn thành (giờ Việt Nam) nằm trong [từ ngày, đến ngày].
// - Việc riêng tư vẫn được đếm nhưng bản ghi chỉ hiện "Việc riêng tư" (docs/53 mục 4.8).
// - Cấu hình AppSetting `kpiCaNhan` (mục 3.3): không có bảng xếp loại, tỷ lệ phân bổ, bảng thưởng mặc định — trống là không dùng.
//   Quy chế đánh giá (PL-63, CHUA-DOI-CHIEU) trống thì kết quả "chỉ để tham khảo". Không quy tắc nào chặn.
import type { PrismaService } from '../prisma/prisma.service.js';
import { endOfVnDay, lateWorkingDays, startOfVnDay, vnDate } from '../work/work-calendar.js';
import { giaoViecConfig } from '../work/work-config.js';
import { ratioBp, type KpiDirection } from './kpi-calc.js';
import type { KpiRecord, KpiResult } from './kpi-library.js';

export const KPI_CA_NHAN_SETTING_KEY = 'kpiCaNhan';

export type PersonalKpiUnit = 'PHAN_VAN' | 'SO_LUONG' | 'DIEM';

export interface PersonalKpiContext {
  prisma: PrismaService;
  /** Nhân viên được đánh giá; userId trống thì nhân viên chưa có tài khoản — không có việc, báo cáo nào. */
  employee: { id: string; userId: string | null };
  from: Date;
  to: Date;
  config: KpiCaNhanConfig;
  /** Thời điểm tính (báo cáo chưa đến hạn tại thời điểm này thì chưa tính). */
  now: Date;
}

export interface PersonalKpi {
  code: string;
  name: string;
  unit: PersonalKpiUnit;
  direction: KpiDirection;
  description: string;
  compute: (ctx: PersonalKpiContext) => Promise<KpiResult>;
}

// ---------------------------------------------------------------------------- Cấu hình kpiCaNhan

export interface GradeLevel {
  ten: string;
  /** Điểm từ – đến (chuỗi thập phân tối đa 4 chữ số lẻ, gồm cả hai đầu). */
  tu: string;
  den: string;
}

export interface GradeTable {
  /** Ngày bắt đầu hiệu lực YYYY-MM-DD. Bảng hiệu lực tại ngày cuối kỳ là bảng có ngày lớn nhất không sau ngày đó. */
  hieuLucTu: string;
  muc: GradeLevel[];
}

export interface RegulationRef {
  so: string;
  ngayBanHanh: string;
  tepId: string | null;
}

export interface KpiCaNhanConfig {
  ky: 'THANG' | 'QUY' | 'NAM';
  coTuDanhGia: boolean;
  /** Hạn từng bước, số ngày sau ngày cuối kỳ. */
  hanBuoc: { tuDanhGia: number; quanLy: number; duyet: number };
  /** Tính việc tự giao cho mình vào chỉ tiêu việc. Mặc định không. */
  tinhViecTuGiao: boolean;
  xepLoai: GradeTable[];
  /** Tỷ lệ phân bổ khuyến nghị theo đơn vị: tối đa bao nhiêu phần vạn số người ở một mức. Trống = không kiểm. */
  phanBo: { xepLoai: string; toiDaPhanVan: number }[];
  /** Bảng gợi ý thưởng — quy chế của 368, không phải quy định pháp luật. Trống = không có gợi ý (nối lương ở việc sau). */
  thuong: { xepLoai: string; heSoPhanVan: number | null; soTien: string | null }[];
  thuongDaDuyet: boolean;
  /** PL-63: quy chế đánh giá và quy chế thưởng 368 đang áp dụng. */
  quyChe: { danhGia: RegulationRef | null; thuong: RegulationRef | null };
}

export const DEFAULT_KPI_CA_NHAN_CONFIG: KpiCaNhanConfig = {
  ky: 'QUY',
  coTuDanhGia: true,
  hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 },
  tinhViecTuGiao: false,
  xepLoai: [],
  phanBo: [],
  thuong: [],
  thuongDaDuyet: false,
  quyChe: { danhGia: null, thuong: null },
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const POINT_TEXT = /^\d{1,6}(?:\.\d{1,4})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const intIn = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback);
const text = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null);

function regulation(v: unknown): RegulationRef | null {
  const o = rec(v);
  const so = text(o.so);
  const ngay = typeof o.ngayBanHanh === 'string' && ISO_DAY.test(o.ngayBanHanh) ? o.ngayBanHanh : null;
  if (!so || !ngay) return null;
  return { so, ngayBanHanh: ngay, tepId: typeof o.tepId === 'string' && UUID.test(o.tepId) ? o.tepId : null };
}

/** Đọc cấu hình đã lưu. Từng phần sai kiểu thì lấy mặc định của phần đó (mặc định không nới quy tắc nào). */
export function kpiCaNhanConfigFrom(value: unknown): KpiCaNhanConfig {
  const s = rec(value);
  const base = DEFAULT_KPI_CA_NHAN_CONFIG;
  const han = rec(s.hanBuoc);
  const tables: GradeTable[] = [];
  for (const raw of Array.isArray(s.xepLoai) ? s.xepLoai : []) {
    const t = rec(raw);
    if (typeof t.hieuLucTu !== 'string' || !ISO_DAY.test(t.hieuLucTu) || !Array.isArray(t.muc)) continue;
    const muc = t.muc.map(rec).filter((m) => text(m.ten, 60) && typeof m.tu === 'string' && POINT_TEXT.test(m.tu) && typeof m.den === 'string' && POINT_TEXT.test(m.den))
      .map((m) => ({ ten: text(m.ten, 60)!, tu: m.tu as string, den: m.den as string }));
    if (muc.length) tables.push({ hieuLucTu: t.hieuLucTu, muc });
  }
  const phanBo = (Array.isArray(s.phanBo) ? s.phanBo : []).map(rec)
    .filter((p) => text(p.xepLoai, 60) && typeof p.toiDaPhanVan === 'number' && Number.isInteger(p.toiDaPhanVan) && p.toiDaPhanVan >= 0 && p.toiDaPhanVan <= 10_000)
    .map((p) => ({ xepLoai: text(p.xepLoai, 60)!, toiDaPhanVan: p.toiDaPhanVan as number }));
  const thuong = (Array.isArray(s.thuong) ? s.thuong : []).map(rec)
    .filter((p) => text(p.xepLoai, 60) && ((typeof p.heSoPhanVan === 'number' && Number.isInteger(p.heSoPhanVan) && p.heSoPhanVan >= 0) || (typeof p.soTien === 'string' && /^\d{1,15}$/.test(p.soTien))))
    .map((p) => ({ xepLoai: text(p.xepLoai, 60)!, heSoPhanVan: typeof p.heSoPhanVan === 'number' ? p.heSoPhanVan : null, soTien: typeof p.soTien === 'string' && /^\d{1,15}$/.test(p.soTien) ? p.soTien : null }));
  const quyChe = rec(s.quyChe);
  return {
    ky: s.ky === 'THANG' || s.ky === 'QUY' || s.ky === 'NAM' ? s.ky : base.ky,
    coTuDanhGia: typeof s.coTuDanhGia === 'boolean' ? s.coTuDanhGia : base.coTuDanhGia,
    hanBuoc: { tuDanhGia: intIn(han.tuDanhGia, 0, 90, base.hanBuoc.tuDanhGia), quanLy: intIn(han.quanLy, 0, 90, base.hanBuoc.quanLy), duyet: intIn(han.duyet, 0, 120, base.hanBuoc.duyet) },
    tinhViecTuGiao: typeof s.tinhViecTuGiao === 'boolean' ? s.tinhViecTuGiao : base.tinhViecTuGiao,
    xepLoai: tables.sort((a, b) => a.hieuLucTu.localeCompare(b.hieuLucTu)),
    phanBo,
    thuong,
    thuongDaDuyet: s.thuongDaDuyet === true,
    quyChe: { danhGia: regulation(quyChe.danhGia), thuong: regulation(quyChe.thuong) },
  };
}

export async function kpiCaNhanConfig(db: Pick<PrismaService, 'appSetting'>): Promise<KpiCaNhanConfig> {
  const row = await db.appSetting.findUnique({ where: { key: KPI_CA_NHAN_SETTING_KEY } });
  return kpiCaNhanConfigFrom(row?.value);
}

const POINT_SCALE = 10_000n;
function pointScaled(textValue: string): bigint {
  const [whole, frac = ''] = textValue.split('.');
  return BigInt(whole!) * POINT_SCALE + BigInt(frac.padEnd(4, '0'));
}

/** Lỗi của bảng xếp loại: khoảng từ ≤ đến, các mức không chồng nhau, tên không trùng. */
export function gradeTableProblems(table: GradeTable): string[] {
  const problems: string[] = [];
  const names = new Set<string>();
  const ranges = table.muc.map((m) => ({ ten: m.ten, tu: pointScaled(m.tu), den: pointScaled(m.den) })).sort((a, b) => (a.tu < b.tu ? -1 : a.tu > b.tu ? 1 : 0));
  for (const [i, m] of ranges.entries()) {
    if (names.has(m.ten)) problems.push(`Mức ${m.ten} bị lặp.`);
    names.add(m.ten);
    if (m.tu > m.den) problems.push(`Mức ${m.ten}: điểm từ lớn hơn điểm đến.`);
    const next = ranges[i + 1];
    if (next && next.tu <= m.den) problems.push(`Mức ${m.ten} và ${next.ten} chồng nhau.`);
  }
  return problems;
}

/** Bảng xếp loại hiệu lực tại một ngày (YYYY-MM-DD); không có thì null (chỉ hiện điểm). */
export function gradeTableAt(config: KpiCaNhanConfig, day: string): GradeTable | null {
  let found: GradeTable | null = null;
  for (const t of config.xepLoai) if (t.hieuLucTu <= day) found = t;
  return found;
}

/** Xếp loại của điểm tổng (phần vạn điểm) theo bảng; không mức nào chứa điểm thì null. */
export function gradeOf(table: GradeTable | null, totalScaled: bigint | null): string | null {
  if (!table || totalScaled === null) return null;
  for (const m of table.muc) if (totalScaled >= pointScaled(m.tu) && totalScaled <= pointScaled(m.den)) return m.ten;
  return null;
}

/** PL-63: quy chế đánh giá trống thì kết quả chỉ để tham khảo. Câu chữ dùng chung cho màn hình và API. */
export function regulationNotice(config: KpiCaNhanConfig): { chiDeThamKhao: boolean; ghiChu: string } {
  const khongTuDong = 'Kết quả KPI không tự động dẫn tới quyết định nhân sự nào (kỷ luật, điều chuyển, chấm dứt hợp đồng).';
  if (!config.quyChe.danhGia) return { chiDeThamKhao: true, ghiChu: `Chưa gắn quy chế đánh giá — kết quả chỉ để tham khảo. ${khongTuDong}` };
  return { chiDeThamKhao: false, ghiChu: `Theo quy chế đánh giá số ${config.quyChe.danhGia.so} ban hành ngày ${config.quyChe.danhGia.ngayBanHanh}. ${khongTuDong}` };
}

// ---------------------------------------------------------------------------- Chỉ tiêu tự động của cá nhân

const OPEN_STATUSES = new Set(['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TAM_DUNG']);

/** Điểm trung bình × 100, làm tròn nửa lên. Rỗng → null. */
export function averagePointX100(points: readonly number[]): bigint | null {
  if (!points.length) return null;
  const sum = BigInt(points.reduce((s, p) => s + p, 0)) * 100n;
  const n = BigInt(points.length);
  return (sum * 2n + n) / (2n * n);
}

function taskRecord(t: { id: string; number: string; title: string; private: boolean }, day: string | null, dat?: boolean): KpiRecord {
  return { loai: 'CONG_VIEC', id: t.id, nhan: t.private ? `${t.number} — Việc riêng tư` : `${t.number} — ${t.title}`, ngay: day, giaTri: null, ...(dat === undefined ? {} : { dat }), duongDan: `cong-viec/${t.id}` };
}

const noUser = (): KpiResult => ({ value: null, records: [], masked: false, note: 'Nhân viên chưa có tài khoản phần mềm nên chưa có việc, báo cáo nào.' });

async function completedTasks(ctx: PersonalKpiContext) {
  const fromIso = ctx.from.toISOString().slice(0, 10);
  const toIso = ctx.to.toISOString().slice(0, 10);
  const rows = await ctx.prisma.workTask.findMany({
    where: {
      assigneeId: ctx.employee.userId!,
      status: 'HOAN_THANH',
      completedAt: { gte: startOfVnDay(fromIso), lte: endOfVnDay(toIso) },
      ...(ctx.config.tinhViecTuGiao ? {} : { NOT: { assignerId: ctx.employee.userId! } }),
    },
    include: { review: { select: { quality: true, lateDays: true } } },
    orderBy: { completedAt: 'asc' },
  });
  return rows;
}

const selfNote = (config: KpiCaNhanConfig) => (config.tinhViecTuGiao ? 'Có tính việc tự giao cho mình.' : 'Không tính việc tự giao cho mình (cấu hình kpiCaNhan.tinhViecTuGiao).');

/** VIEC_HOAN_THANH_KY: số việc người đó là người thực hiện chính, hoàn thành trong kỳ. */
async function viecHoanThanhKy(ctx: PersonalKpiContext): Promise<KpiResult> {
  if (!ctx.employee.userId) return noUser();
  const tasks = await completedTasks(ctx);
  return { value: BigInt(tasks.length), records: tasks.map((t) => taskRecord(t, vnDate(t.completedAt!))), masked: false, note: selfNote(ctx.config) };
}

/**
 * VIEC_DUNG_HAN: trong các việc hoàn thành trong kỳ, tỷ lệ phần vạn việc có số ngày trễ ≤ 0 theo hạn hiệu lực. Số ngày trễ lấy từ đánh giá
 * việc (M20-1, tính khi duyệt); việc tự hoàn thành không có đánh giá thì tính bằng cùng hàm lịch làm việc từ lần báo xong. Số phụ theo hạn gốc.
 */
async function viecDungHan(ctx: PersonalKpiContext): Promise<KpiResult> {
  if (!ctx.employee.userId) return noUser();
  const tasks = await completedTasks(ctx);
  const calendar = await giaoViecConfig(ctx.prisma);
  let hit = 0;
  let hitOriginal = 0;
  const records = tasks.map((t) => {
    const doneAt = t.approvedReportAt ?? t.reportedDoneAt ?? t.completedAt!;
    const late = t.review ? t.review.lateDays : lateWorkingDays(doneAt, t.effectiveDueAt, calendar);
    const ok = late <= 0;
    if (ok) hit += 1;
    if (lateWorkingDays(doneAt, t.originalDueAt, calendar) <= 0) hitOriginal += 1;
    return taskRecord(t, vnDate(t.completedAt!), ok);
  });
  const note = tasks.length
    ? `${hit}/${tasks.length} việc đúng hạn hiệu lực; theo hạn gốc ${hitOriginal}/${tasks.length}. ${selfNote(ctx.config)}`
    : `Không có việc hoàn thành trong kỳ. ${selfNote(ctx.config)}`;
  return { value: ratioBp(hit, tasks.length), records, masked: false, note };
}

/**
 * VIEC_QUA_HAN_TON: số việc của người đó đang mở tại hết ngày cuối kỳ mà đã quá hạn hiệu lực. "Đang mở tại cuối kỳ": tạo trước hết ngày
 * cuối kỳ, chưa hủy, chưa từ chối nhận, chưa báo xong đến hết ngày cuối kỳ (việc chờ người giao duyệt không tính là tồn của người làm).
 */
async function viecQuaHanTon(ctx: PersonalKpiContext): Promise<KpiResult> {
  if (!ctx.employee.userId) return noUser();
  const end = endOfVnDay(ctx.to.toISOString().slice(0, 10));
  const rows = await ctx.prisma.workTask.findMany({
    where: {
      assigneeId: ctx.employee.userId,
      createdAt: { lte: end },
      effectiveDueAt: { lt: end },
      status: { notIn: ['HUY', 'TU_CHOI_NHAN'] },
      ...(ctx.config.tinhViecTuGiao ? {} : { NOT: { assignerId: ctx.employee.userId } }),
    },
    orderBy: { effectiveDueAt: 'asc' },
  });
  const open = rows.filter((t) => {
    if (t.reportedDoneAt && t.reportedDoneAt.getTime() <= end.getTime()) return false;
    if (t.completedAt && t.completedAt.getTime() <= end.getTime()) return false;
    return OPEN_STATUSES.has(t.status) || t.status === 'CHO_DUYET_KET_QUA' || t.status === 'HOAN_THANH';
  });
  return { value: BigInt(open.length), records: open.map((t) => taskRecord(t, vnDate(t.effectiveDueAt))), masked: false, note: `Tại hết ngày ${ctx.to.toISOString().slice(0, 10)}. ${selfNote(ctx.config)}` };
}

/** DIEM_CHAT_LUONG_VIEC: trung bình điểm chất lượng 1–5 của việc hoàn thành trong kỳ có đánh giá (bỏ việc tự hoàn thành). Đơn vị điểm × 100. */
async function diemChatLuongViec(ctx: PersonalKpiContext): Promise<KpiResult> {
  if (!ctx.employee.userId) return noUser();
  const tasks = await completedTasks(ctx);
  const rated = tasks.filter((t) => !t.autoCompleted && t.review && Number.isInteger(t.review.quality) && t.review.quality >= 1 && t.review.quality <= 5);
  const records = rated.map((t) => ({ ...taskRecord(t, vnDate(t.completedAt!)), giaTri: String(t.review!.quality) }));
  const value = averagePointX100(rated.map((t) => t.review!.quality));
  return { value, records, masked: false, note: rated.length ? `Trung bình trên ${rated.length} việc có đánh giá (bỏ qua việc tự hoàn thành, việc chưa đánh giá). Giá trị là điểm × 100.` : 'Chưa có việc được đánh giá trong kỳ.' };
}

/**
 * BAO_CAO_DUNG_HAN: các kỳ báo cáo định kỳ người đó là người lập, có hạn nộp trong kỳ và đã đến hạn tại lúc tính; tỷ lệ phần vạn kỳ nộp
 * đúng hạn (lần nộp đầu không trễ — trả lại rồi nộp lại vẫn tính theo lần nộp đầu, M20-4).
 */
async function baoCaoDungHan(ctx: PersonalKpiContext): Promise<KpiResult> {
  if (!ctx.employee.userId) return noUser();
  const start = startOfVnDay(ctx.from.toISOString().slice(0, 10));
  const end = endOfVnDay(ctx.to.toISOString().slice(0, 10));
  const until = end.getTime() < ctx.now.getTime() ? end : ctx.now;
  const reports = await ctx.prisma.periodicReport.findMany({
    where: { authorId: ctx.employee.userId, dueAt: { gte: start, lte: until } },
    include: { template: { select: { name: true } } },
    orderBy: { dueAt: 'asc' },
  });
  let hit = 0;
  const records: KpiRecord[] = reports.map((r) => {
    const ok = r.firstSubmittedAt !== null && !r.late;
    if (ok) hit += 1;
    return { loai: 'BAO_CAO_DINH_KY', id: r.id, nhan: `${r.template.name} — kỳ ${r.periodKey}`, ngay: vnDate(r.dueAt), giaTri: null, dat: ok, duongDan: `bao-cao-dinh-ky/${r.id}` };
  });
  return { value: ratioBp(hit, reports.length), records, masked: false, note: reports.length ? `${hit}/${reports.length} kỳ nộp đúng hạn.` : 'Chưa có kỳ báo cáo đến hạn trong kỳ.' };
}

export const PERSONAL_KPIS: readonly PersonalKpi[] = [
  { code: 'VIEC_HOAN_THANH_KY', name: 'Việc hoàn thành trong kỳ', unit: 'SO_LUONG', direction: 'CAO_TOT', compute: viecHoanThanhKy, description: 'Đếm việc người này là người thực hiện chính, hoàn thành trong kỳ (theo ngày Việt Nam). Mặc định không tính việc tự giao cho mình.' },
  { code: 'VIEC_DUNG_HAN', name: 'Việc hoàn thành đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', compute: viecDungHan, description: 'Số việc hoàn thành trong kỳ có số ngày trễ ≤ 0 theo hạn hiệu lực, chia số việc hoàn thành trong kỳ. Kèm số theo hạn gốc để xem.' },
  { code: 'VIEC_QUA_HAN_TON', name: 'Việc quá hạn còn tồn cuối kỳ', unit: 'SO_LUONG', direction: 'THAP_TOT', compute: viecQuaHanTon, description: 'Đếm việc đang mở tại hết ngày cuối kỳ (chưa báo xong) mà đã quá hạn hiệu lực.' },
  { code: 'DIEM_CHAT_LUONG_VIEC', name: 'Điểm chất lượng việc', unit: 'DIEM', direction: 'CAO_TOT', compute: diemChatLuongViec, description: 'Trung bình điểm chất lượng 1–5 người giao chấm cho việc hoàn thành trong kỳ; bỏ việc tự hoàn thành. Giá trị là điểm × 100, làm tròn nửa lên.' },
  { code: 'BAO_CAO_DUNG_HAN', name: 'Báo cáo định kỳ nộp đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', compute: baoCaoDungHan, description: 'Số kỳ báo cáo định kỳ (người này lập) có hạn trong kỳ được nộp lần đầu đúng hạn, chia tổng số kỳ đã đến hạn.' },
];

export const PERSONAL_KPI_BY_CODE = new Map(PERSONAL_KPIS.map((k) => [k.code, k]));
