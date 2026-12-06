// M23-4 (docs/56 mục 3.4, 4.4; kiểm thử M23 số 8): hàm thuần của kiểm tra an toàn và vệ sinh môi trường.
// - Tỷ lệ đạt là CHỈ SỐ NỘI BỘ, không phải quy định: DAT ÷ (tổng mục − KHONG_AP_DUNG), lưu phần vạn, làm tròn nửa lên (số nguyên, không số thực).
// - Loại tồn tại sinh từ mục không đạt: nhóm VE_SINH_MOI_TRUONG → MOI_TRUONG, còn lại → AN_TOAN; hạn sửa theo cấu hình `anToan.hanSuaTonTaiNgay`.
// - Lượt kiểm tra đến hạn tính từ ngày bắt đầu kế hoạch theo tần suất; một lượt "xong" khi có phiếu đã gửi cho lượt đó.
//   Hạn của một lượt là ngày trước lượt kế tiếp (hằng ngày: chính ngày đó); qua hạn mà chưa có phiếu → quá hạn, nhắc AN_TOAN.
import type { SafetyConfig } from './safety-config.js';

export type ChecklistGroupCode = 'AN_TOAN' | 'VE_SINH_MOI_TRUONG' | 'PCCC' | 'THIET_BI' | 'DIEN' | 'GIAN_GIAO' | 'TRUOC_KHI_LAM' | 'CHAT_LUONG';
export type FrequencyCode = 'HANG_NGAY' | 'HANG_TUAN' | 'HANG_THANG' | 'DOT_XUAT';
export type ResultCode = 'DAT' | 'KHONG_DAT' | 'KHONG_AP_DUNG';
export type SeverityCode = 'NHE' | 'TRUNG_BINH' | 'NGHIEM_TRONG';

export const CHECKLIST_GROUPS = ['AN_TOAN', 'VE_SINH_MOI_TRUONG', 'PCCC', 'THIET_BI', 'DIEN', 'GIAN_GIAO', 'TRUOC_KHI_LAM'] as const;
export const INSPECTION_FREQUENCIES = ['HANG_NGAY', 'HANG_TUAN', 'HANG_THANG', 'DOT_XUAT'] as const;
export const RESULT_VALUES = ['DAT', 'KHONG_DAT', 'KHONG_AP_DUNG'] as const;

export const PASS_RATE_FORMULA = 'Tỷ lệ đạt (chỉ số nội bộ) = số mục Đạt ÷ (tổng số mục − số mục Không áp dụng), làm tròn nửa lên đến 0,01%.';

export const numberOfInspection = (seq: number) => `KT-${String(seq).padStart(4, '0')}`;

/** Tỷ lệ đạt theo phần vạn (0…10000), làm tròn nửa lên; mọi mục đều không áp dụng (mẫu số 0) → null. */
export function passRateBasisPoints(results: readonly (ResultCode | null | undefined)[]): number | null {
  const counted = results.filter((r) => r !== 'KHONG_AP_DUNG');
  const denom = counted.length;
  if (denom === 0) return null;
  const pass = counted.filter((r) => r === 'DAT').length;
  // Làm tròn nửa lên bằng số nguyên: floor((2·đạt·10000 + mẫu) ÷ (2·mẫu)).
  return Math.floor((2 * pass * 10000 + denom) / (2 * denom));
}

/** Loại tồn tại sinh từ mục không đạt theo nhóm mẫu (docs/56 mục 4.4). */
export function issueKindOfGroup(group: ChecklistGroupCode): 'MOI_TRUONG' | 'AN_TOAN' {
  return group === 'VE_SINH_MOI_TRUONG' ? 'MOI_TRUONG' : 'AN_TOAN';
}

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const utcDay = (d: Date) => new Date(`${isoDay(d)}T00:00:00.000Z`);
const addDays = (d: Date, n: number) => new Date(utcDay(d).getTime() + n * DAY);

/** Hạn sửa tồn tại = ngày kiểm tra (theo giờ Việt Nam) + số ngày theo mức độ trong cấu hình. */
export function issueDueDate(config: SafetyConfig, severity: SeverityCode, inspectedAt: Date): Date {
  const vnDay = new Date(inspectedAt.getTime() + 7 * 3600 * 1000);
  return addDays(vnDay, config.hanSuaTonTaiNgay[severity]);
}

/** Cộng `n` tháng, giữ ngày trong tháng của ngày bắt đầu; tháng ngắn hơn thì lấy ngày cuối tháng. */
function addMonthsClamped(start: Date, n: number): Date {
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(start.getUTCDate(), last)));
}

/** Ngày của lượt thứ `k` (k từ 0). Đột xuất không có lượt. */
export function roundDate(frequency: FrequencyCode, start: Date, k: number): Date | null {
  if (frequency === 'HANG_NGAY') return addDays(start, k);
  if (frequency === 'HANG_TUAN') return addDays(start, 7 * k);
  if (frequency === 'HANG_THANG') return addMonthsClamped(utcDay(start), k);
  return null;
}

export interface ScheduleLike {
  frequency: FrequencyCode;
  startDate: Date;
  endDate: Date | null;
}

export interface Round {
  /** Ngày của lượt. */
  ngay: Date;
  /** Hạn cuối của lượt (ngày trước lượt kế tiếp). */
  han: Date;
}

/**
 * Các lượt có ngày trong [from, to] (gồm hai đầu), không vượt ngày kết thúc kế hoạch. Giới hạn `max` lượt để không chạy vô hạn.
 */
export function roundsBetween(s: ScheduleLike, from: Date, to: Date, max = 400): Round[] {
  if (s.frequency === 'DOT_XUAT') return [];
  const out: Round[] = [];
  const lo = isoDay(from);
  const hi = isoDay(s.endDate && isoDay(s.endDate) < isoDay(to) ? s.endDate : to);
  // Nhảy gần đến `from` để không duyệt từ đầu với kế hoạch dài.
  let k = 0;
  const startMs = utcDay(s.startDate).getTime();
  const fromMs = utcDay(from).getTime();
  if (fromMs > startMs) {
    if (s.frequency === 'HANG_NGAY') k = Math.floor((fromMs - startMs) / DAY);
    else if (s.frequency === 'HANG_TUAN') k = Math.floor((fromMs - startMs) / (7 * DAY));
    else k = Math.max(0, (from.getUTCFullYear() - s.startDate.getUTCFullYear()) * 12 + from.getUTCMonth() - s.startDate.getUTCMonth() - 1);
  }
  for (; out.length < max; k++) {
    const day = roundDate(s.frequency, s.startDate, k);
    const next = roundDate(s.frequency, s.startDate, k + 1);
    if (!day || !next) break;
    const d = isoDay(day);
    if (d > hi) break;
    if (d < lo) continue;
    out.push({ ngay: day, han: addDays(next, -1) });
  }
  return out;
}

/** Lượt quá hạn tại ngày `today`: hạn cuối đã qua và chưa có phiếu đã gửi cho ngày lượt đó. Chỉ xét `lookbackDays` ngày gần nhất. */
export function overdueRounds(s: ScheduleLike, doneDays: ReadonlySet<string>, today: Date, lookbackDays = 31): Round[] {
  const from = new Date(Math.max(utcDay(s.startDate).getTime(), utcDay(today).getTime() - lookbackDays * DAY));
  return roundsBetween(s, from, today).filter((r) => isoDay(r.han) < isoDay(today) && !doneDays.has(isoDay(r.ngay)));
}

/** Lượt mà ngày `at` thuộc về (ngày lượt ≤ at ≤ hạn). Không có thì null. */
export function roundContaining(s: ScheduleLike, at: Date): Round | null {
  const from = new Date(utcDay(at).getTime() - 31 * DAY);
  const day = isoDay(at);
  return roundsBetween(s, from, at).find((r) => isoDay(r.ngay) <= day && isoDay(r.han) >= day) ?? null;
}

export interface ResultLike {
  sortOrder: number;
  content: string;
  photoRequired: boolean;
  result: ResultCode | null;
  photoCount: number;
  responsibleName: string | null;
}

/**
 * Lỗi khi gửi phiếu, theo dòng, tiếng Việt (docs/56 mục 4.4; kiểm thử số 8):
 * mục chưa chấm; mục không đạt thiếu ảnh khi mục yêu cầu; mục không đạt chưa ghi người chịu trách nhiệm sửa (để sinh tồn tại).
 */
export function submitProblems(rows: readonly ResultLike[]): string[] {
  const out: string[] = [];
  for (const r of [...rows].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const label = `Mục ${r.sortOrder + 1} "${r.content.length > 60 ? `${r.content.slice(0, 57)}...` : r.content}"`;
    if (!r.result) {
      out.push(`${label}: chưa chọn kết quả.`);
      continue;
    }
    if (r.result !== 'KHONG_DAT') continue;
    if (r.photoRequired && r.photoCount === 0) out.push(`${label}: không đạt phải có ảnh.`);
    if (!r.responsibleName || !r.responsibleName.trim()) out.push(`${label}: không đạt phải ghi người hoặc đơn vị chịu trách nhiệm sửa.`);
  }
  return out;
}

/** Mẫu áp cho dự án không (mọi dự án / danh sách dự án). Mẫu theo loại máy áp ở mọi dự án, chọn máy khi lập phiếu. */
export function templateAppliesTo(t: { appliesTo: 'MOI_DU_AN' | 'DANH_SACH_DU_AN' | 'LOAI_MAY'; projectIds: readonly string[] }, projectId: string): boolean {
  return t.appliesTo !== 'DANH_SACH_DU_AN' || t.projectIds.includes(projectId);
}

/** So quan trắc với ngưỡng nhập tay (trống = không so). Giá trị dạng chuỗi số thập phân để không dùng số thực. */
export function exceedsThreshold(value: string, threshold: string | null | undefined): boolean {
  if (threshold === null || threshold === undefined || threshold === '') return false;
  return compareDecimal(value, threshold) > 0;
}

/** So hai số thập phân dạng chuỗi (có thể âm), không qua số thực. */
export function compareDecimal(a: string, b: string): number {
  const norm = (s: string) => {
    const t = s.trim();
    const neg = t.startsWith('-');
    const [i, f = ''] = (neg ? t.slice(1) : t).split('.');
    return { neg, i: (i ?? '0').replace(/^0+(?=\d)/, ''), f: f.replace(/0+$/, '') };
  };
  const x = norm(a);
  const y = norm(b);
  const isZero = (n: { i: string; f: string }) => /^0*$/.test(n.i) && n.f === '';
  const xs = isZero(x) ? 0 : x.neg ? -1 : 1;
  const ys = isZero(y) ? 0 : y.neg ? -1 : 1;
  if (xs !== ys) return xs < ys ? -1 : 1;
  if (xs === 0) return 0;
  const sign = xs;
  if (x.i.length !== y.i.length) return sign * (x.i.length > y.i.length ? 1 : -1);
  if (x.i !== y.i) return sign * (x.i > y.i ? 1 : -1);
  const len = Math.max(x.f.length, y.f.length);
  const fx = x.f.padEnd(len, '0');
  const fy = y.f.padEnd(len, '0');
  if (fx === fy) return 0;
  return sign * (fx > fy ? 1 : -1);
}
