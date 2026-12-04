// M23-7 (docs/56 mục 4.7): hàm thuần của chỉ số an toàn — chỉ số NỘI BỘ để so sánh, không phải báo cáo theo quy định.
// - Tổng giờ công = phút giờ thường + làm thêm của thẻ chấm công đã duyệt còn hiệu lực trong kỳ; tháng chưa có thẻ đã duyệt nào thì lấy
//   giờ nhập tay của tháng đó (khi ngày đầu tháng nằm trong kỳ). Tháng đã có thẻ thì bỏ qua số nhập tay (màn hình ghi rõ).
// - Số ngày không có tai nạn mất ngày công = số ngày lịch từ ngày xảy ra (giờ Việt Nam) của tai nạn lao động gần nhất có số ngày nghỉ > 0;
//   chưa có thì từ ngày bắt đầu dự án. Tai nạn không có ngày nghỉ không đặt lại.
// - Tỷ lệ tần suất nội bộ = số tai nạn có ngày nghỉ > 0 × hệ số `anToan.heSoTanSuatGio` ÷ tổng giờ công, hai chữ số lẻ, làm tròn nửa lên
//   MỘT lần (tính bằng số nguyên trên phút, không dùng số thực).
// - Tỷ lệ họp, kiểm tra đúng hạn: phần vạn, làm tròn nửa lên (cùng hàm ratioBp của M18).

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

export const METRIC_FORMULAS = {
  gioCong: 'Tổng giờ công = giờ thường + giờ làm thêm của thẻ chấm công đã duyệt (còn hiệu lực) trong kỳ; tháng chưa có thẻ đã duyệt thì lấy giờ nhập tay của tháng (ngày đầu tháng nằm trong kỳ).',
  ngayKhongTaiNan: 'Số ngày lịch từ ngày xảy ra của tai nạn lao động gần nhất có số ngày nghỉ > 0 (chưa có thì từ ngày bắt đầu dự án — mốc khởi công, không có thì ngày hiệu lực hoặc ngày ký hợp đồng nhận thầu sớm nhất). Tai nạn không có ngày nghỉ không đặt lại.',
  tanSuat: 'Tỷ lệ tần suất nội bộ = số tai nạn lao động có ngày nghỉ > 0 trong kỳ × hệ số cấu hình ÷ tổng giờ công; hai chữ số lẻ, chỉ để so sánh nội bộ.',
  tyLeHop: 'Tỷ lệ họp = số ngày – tổ có buổi họp đầu ca đã ghi ÷ số ngày – tổ có thẻ chấm công đã duyệt.',
  kiemTraDungHan: 'Kiểm tra đúng hạn = số lượt kiểm tra (theo kế hoạch) có hạn trong kỳ và đã qua hạn, được gửi phiếu đến hết ngày hạn ÷ số lượt đó.',
  tonTaiQuaHan: 'Tồn tại an toàn, môi trường quá hạn = tồn tại loại an toàn hoặc môi trường (không hủy) có hạn sửa trước ngày tính mà đến hết ngày tính chưa ghi đã sửa hoặc đóng.',
  suytXayRa: 'Số suýt xảy ra được báo trong kỳ (không tính đã hủy) — khuyến khích báo, càng nhiều càng tốt. Quan sát camera chưa xác nhận không tính.',
} as const;

export const NOT_REGULATORY_NOTE =
  'Chỉ số nội bộ của phần mềm để so sánh, không phải báo cáo định kỳ theo mẫu nhà nước. Bản in theo mẫu nhà nước là chỗ cắm (đề xuất PL-69, CHUA-DOI-CHIEU).';

export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Ngày lịch Việt Nam (UTC+7) của một thời điểm, dạng YYYY-MM-DD. */
export const vnIsoDay = (instant: Date): string => new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** Ngày (UTC 00:00) của một chuỗi YYYY-MM-DD. */
export const dayOf = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

/** Cuối ngày `day` (kiểu @db.Date) theo giờ Việt Nam, dạng thời điểm — để lọc cột thời điểm "đến hết ngày". */
export const vnEndOfDay = (day: Date): Date => new Date(dayOf(isoDay(day)).getTime() + DAY_MS - VN_OFFSET_MS);
/** Đầu ngày `day` theo giờ Việt Nam. */
export const vnStartOfDay = (day: Date): Date => new Date(dayOf(isoDay(day)).getTime() - VN_OFFSET_MS);

/** Số ngày lịch từ `from` đến `to` (cùng dạng YYYY-MM-DD). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((dayOf(toIso).getTime() - dayOf(fromIso).getTime()) / DAY_MS);
}

/** Tháng YYYY-MM của một ngày. */
export const monthOf = (day: Date | string): string => (typeof day === 'string' ? day : isoDay(day)).slice(0, 7);

/** Ngày đầu tháng (UTC 00:00) của chuỗi YYYY-MM. */
export const firstDayOfMonth = (month: string): Date => dayOf(`${month}-01`);

/** Các tháng có ngày đầu tháng nằm trong [from, to]. */
export function monthStartsIn(from: Date, to: Date): string[] {
  const out: string[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  if (from.getUTCDate() !== 1) m += 1;
  for (;;) {
    const first = new Date(Date.UTC(y, m, 1));
    if (first > to) break;
    out.push(isoDay(first).slice(0, 7));
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

/** Phút → giờ, làm tròn nửa lên đến giờ (giá trị chỉ tiêu AT_GIO_CONG). */
export function minutesToHours(minutes: number): number {
  return Math.floor((minutes + 30) / 60);
}

/** Phút → chuỗi giờ hai chữ số lẻ ("1234.50"), làm tròn nửa lên. */
export function hoursText(minutes: number): string {
  const hundredths = Math.floor((minutes * 100 + 30) / 60);
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}`;
}

export interface ManhourParts {
  /** Phút từ thẻ chấm công đã duyệt, theo tháng. */
  timesheetMinutesByMonth: ReadonlyMap<string, number>;
  /** Giờ nhập tay theo tháng (đã lọc: ngày đầu tháng nằm trong kỳ). */
  manualHoursByMonth: ReadonlyMap<string, number>;
}

export interface ManhourResult {
  phut: number;
  phutTuThe: number;
  phutNhapTay: number;
  /** Tháng đã dùng giờ nhập tay. */
  thangNhapTay: string[];
  /** Tháng có số nhập tay nhưng bỏ qua vì đã có thẻ chấm công đã duyệt. */
  thangBoQuaNhapTay: string[];
}

/** Ghép giờ công: thẻ đã duyệt thắng; tháng không có thẻ nào mới lấy số nhập tay. */
export function combineManhours(parts: ManhourParts): ManhourResult {
  let fromTimesheets = 0;
  for (const v of parts.timesheetMinutesByMonth.values()) fromTimesheets += v;
  let manual = 0;
  const used: string[] = [];
  const skipped: string[] = [];
  for (const [month, hours] of [...parts.manualHoursByMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (parts.timesheetMinutesByMonth.has(month)) {
      skipped.push(month);
      continue;
    }
    manual += hours * 60;
    used.push(month);
  }
  return { phut: fromTimesheets + manual, phutTuThe: fromTimesheets, phutNhapTay: manual, thangNhapTay: used, thangBoQuaNhapTay: skipped };
}

/**
 * Tỷ lệ tần suất nội bộ, đơn vị phần trăm của một (hai chữ số lẻ): round(số tai nạn × hệ số × 100 × 60 ÷ phút), làm tròn nửa lên.
 * Không có giờ công thì null (không chia cho 0).
 */
export function frequencyRateHundredths(accidents: number, factorPerHours: number, minutes: number): bigint | null {
  if (minutes <= 0) return null;
  const num = BigInt(accidents) * BigInt(factorPerHours) * 6_000n;
  const den = BigInt(minutes);
  return (num * 2n + den) / (2n * den);
}

/** Phần trăm của một (bigint) → "1.23". */
export function hundredthsText(value: bigint | null): string | null {
  if (value === null) return null;
  const neg = value < 0n;
  const abs = neg ? -value : value;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/**
 * Số ngày không có tai nạn mất ngày công tại ngày `asOf`: từ ngày (giờ Việt Nam) của tai nạn có ngày nghỉ > 0 gần nhất, xảy ra đến hết
 * ngày `asOf`; không có thì từ ngày bắt đầu dự án; không biết ngày bắt đầu thì null. Không âm.
 */
export function daysWithoutLostTime(lostTimeDays: readonly string[], projectStart: string | null, asOf: string): { soNgay: number | null; tinhTu: string | null; coTaiNan: boolean } {
  const past = lostTimeDays.filter((d) => d <= asOf).sort();
  const last = past.length ? past[past.length - 1]! : null;
  const from = last ?? projectStart;
  if (!from) return { soNgay: null, tinhTu: null, coTaiNan: false };
  return { soNgay: Math.max(0, daysBetween(from, asOf)), tinhTu: from, coTaiNan: last !== null };
}

export interface IssueLike {
  status: 'MO' | 'DA_SUA' | 'DONG' | 'HUY';
  dueDate: Date;
  createdAt: Date;
  fixedAt: Date | null;
  closedAt: Date | null;
}

/**
 * Tồn tại còn quá hạn tại hết ngày `asOf`: không hủy, đã lập đến hết ngày đó, hạn sửa trước ngày đó, chưa ghi đã sửa (hoặc đóng) đến hết
 * ngày đó. Đang MO thì coi là chưa sửa (tồn tại bị trả lại sau khi sửa).
 */
export function overdueAt(i: IssueLike, asOf: string): boolean {
  if (i.status === 'HUY') return false;
  if (vnIsoDay(i.createdAt) > asOf) return false;
  if (isoDay(i.dueDate) >= asOf) return false;
  if (i.status === 'MO') return true;
  const resolved = i.fixedAt ?? i.closedAt;
  return resolved === null || vnIsoDay(resolved) > asOf;
}

export type ExportPeriodKind = 'THANG' | 'SAU_THANG' | 'NAM';

/** Kỳ xuất Excel: tháng (`thang` YYYY-MM), 6 tháng (`nam`, `nua` 1 hoặc 2), năm (`nam`). Sai trả null. */
export function exportPeriod(kind: string | undefined, params: { thang?: string; nam?: string; nua?: string }): { kieu: ExportPeriodKind; nhan: string; from: Date; to: Date } | null {
  const year = Number(params.nam);
  const validYear = /^\d{4}$/.test(params.nam ?? '') && year >= 2000 && year <= 2100;
  if (kind === 'THANG' || kind === undefined) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(params.thang ?? '');
    if (!m) return null;
    const y = Number(m[1]);
    const mi = Number(m[2]) - 1;
    return { kieu: 'THANG', nhan: `tháng ${m[2]}/${m[1]}`, from: new Date(Date.UTC(y, mi, 1)), to: new Date(Date.UTC(y, mi + 1, 0)) };
  }
  if (kind === 'SAU_THANG') {
    if (!validYear || (params.nua !== '1' && params.nua !== '2')) return null;
    const first = params.nua === '1' ? 0 : 6;
    return { kieu: 'SAU_THANG', nhan: `6 tháng ${params.nua === '1' ? 'đầu' : 'cuối'} năm ${year}`, from: new Date(Date.UTC(year, first, 1)), to: new Date(Date.UTC(year, first + 6, 0)) };
  }
  if (kind === 'NAM') {
    if (!validYear) return null;
    return { kieu: 'NAM', nhan: `năm ${year}`, from: new Date(Date.UTC(year, 0, 1)), to: new Date(Date.UTC(year, 11, 31)) };
  }
  return null;
}

/** Các tháng (YYYY-MM) của kỳ [from, to], kèm ngày đầu, ngày cuối trong kỳ. */
export function monthsOfPeriod(from: Date, to: Date): { thang: string; from: Date; to: Date }[] {
  const out: { thang: string; from: Date; to: Date }[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor <= to) {
    const end = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
    out.push({ thang: isoDay(cursor).slice(0, 7), from: cursor < from ? from : cursor, to: end > to ? to : end });
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return out;
}
