// M31-2 (docs/64 mục 3.2, 3.3, 4.2, 4.3; PL-77, PL-78 — CANH_BAO, CHUA-DOI-CHIEU): phép tính thuần của phiếu kiểm tra chất lượng và thí nghiệm.
// - Số phiếu KTCL-0001 (dãy riêng của miền CHAT_LUONG trên bảng phiếu dùng chung), số mẫu thí nghiệm TN-0001.
// - Gợi ý kết quả chung: có mục không đạt → KHONG_DAT, không thì DAT. Người kiểm tra chọn kết quả chung (máy chỉ gợi ý).
// - Dòng kết quả thí nghiệm theo tuổi: ngày dự kiến = ngày lấy mẫu + tuổi (NGÀY LỊCH, không trừ ngày nghỉ); không có tuổi = một lần, ngay ngày lấy mẫu.
// - Gợi ý của máy chỉ so giá trị với yêu cầu thiết kế DO NGƯỜI NHẬP (>=, <=, TRONG_KHOANG); trống → KHONG_SO. Phần mềm KHÔNG áp công thức
//   đánh giá theo tiêu chuẩn (trung bình tổ mẫu, hệ số…) — PL-78 chưa đối chiếu.
// - Nhắc THI_NGHIEM: trước ngày dự kiến 1 ngày (mốc 1) và quá ngày dự kiến chưa có kết quả (QUA_HAN); khóa chống trùng theo mẫu + tuổi + mốc.
// Giá trị số là chuỗi thập phân (không dùng số thực).
import { compareDecimal } from '../safety/safety-inspection-calc.js';

export const QUALITY_INSPECTION_PREFIX = 'KTCL';
export const QUALITY_TEST_PREFIX = 'TN';
export const numberOfQualityInspection = (seq: number) => `${QUALITY_INSPECTION_PREFIX}-${String(seq).padStart(4, '0')}`;
export const numberOfQualityTest = (seq: number) => `${QUALITY_TEST_PREFIX}-${String(seq).padStart(4, '0')}`;

export const QUALITY_OUTCOMES = ['DAT', 'DAT_CO_DIEU_KIEN', 'KHONG_DAT'] as const;
export type QualityOutcome = (typeof QUALITY_OUTCOMES)[number];
export const REQUIREMENT_OPS = ['>=', '<=', 'TRONG_KHOANG'] as const;
export type RequirementOp = (typeof REQUIREMENT_OPS)[number];
export const TEST_CONCLUSIONS = ['DAT', 'KHONG_DAT', 'CHO_DANH_GIA_THEM'] as const;
export type MachineSuggestion = 'DAT' | 'KHONG_DAT' | 'KHONG_SO';

/** PL-78: ghi trên màn hình kết quả thí nghiệm. */
export const STANDARD_FORMULA_NOTE = 'Công thức đánh giá theo tiêu chuẩn: chưa đối chiếu (PL-78). Máy chỉ so giá trị với yêu cầu thiết kế do người nhập; kết luận do người có thẩm quyền chọn.';
export const HOLD_POINT_WARNING_CODE = 'PL-77';

/** Gợi ý kết quả chung của phiếu (docs/64 mục 4.2): có mục không đạt → KHONG_DAT; chưa chấm hết vẫn gợi ý theo mục đã chấm. */
export function suggestOutcome(results: readonly (string | null | undefined)[]): 'DAT' | 'KHONG_DAT' {
  return results.some((r) => r === 'KHONG_DAT') ? 'KHONG_DAT' : 'DAT';
}

export interface QualityResultLike {
  sortOrder: number;
  content: string;
  photoRequired: boolean;
  result: string | null;
  photoCount: number;
}

/**
 * Lý do không gửi được phiếu chất lượng: mục chưa chọn kết quả; mục không đạt mà mục yêu cầu ảnh chưa có ảnh (như M23); chưa chọn kết quả
 * chung. Khác phiếu an toàn: không bắt ghi người chịu trách nhiệm (không tự mở tồn tại cho từng mục).
 */
export function qualitySubmitProblems(rows: readonly QualityResultLike[], outcome: string | null | undefined): string[] {
  const out: string[] = [];
  for (const r of [...rows].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const label = `Mục ${r.sortOrder + 1} "${r.content.length > 60 ? `${r.content.slice(0, 57)}...` : r.content}"`;
    if (!r.result) {
      out.push(`${label}: chưa chọn kết quả.`);
      continue;
    }
    if (r.result === 'KHONG_DAT' && r.photoRequired && r.photoCount === 0) out.push(`${label}: không đạt phải có ảnh.`);
  }
  if (!outcome) out.push('Chưa chọn kết quả chung của phiếu (đạt, đạt có điều kiện, không đạt).');
  return out;
}

const DAY = 86_400_000;
const utcDay = (d: Date) => new Date(`${d.toISOString().slice(0, 10)}T00:00:00.000Z`);

/** Dòng kết quả theo tuổi (docs/64 mục 4.3): tuổi trùng chỉ một dòng, sắp tăng dần; không có tuổi → một dòng "một lần" (ageDays null). */
export function resultSlots(sampledOn: Date, agesDays: readonly number[]): { ageDays: number | null; expectedDate: Date }[] {
  const ages = [...new Set(agesDays.filter((a) => Number.isInteger(a) && a >= 0))].sort((a, b) => a - b);
  const base = utcDay(sampledOn);
  if (!ages.length) return [{ ageDays: null, expectedDate: base }];
  return ages.map((a) => ({ ageDays: a, expectedDate: new Date(base.getTime() + a * DAY) }));
}

/** Gợi ý của máy: chỉ so với yêu cầu người nhập. Không có giá trị hoặc không có yêu cầu → KHONG_SO. */
export function machineSuggestion(value: string | null | undefined, op: string | null | undefined, min: string | null | undefined, max: string | null | undefined): MachineSuggestion {
  if (value === null || value === undefined || value === '' || !op) return 'KHONG_SO';
  if (op === '>=') return min ? (compareDecimal(value, min) >= 0 ? 'DAT' : 'KHONG_DAT') : 'KHONG_SO';
  if (op === '<=') return max ? (compareDecimal(value, max) <= 0 ? 'DAT' : 'KHONG_DAT') : 'KHONG_SO';
  if (op === 'TRONG_KHOANG') return min && max ? (compareDecimal(value, min) >= 0 && compareDecimal(value, max) <= 0 ? 'DAT' : 'KHONG_DAT') : 'KHONG_SO';
  return 'KHONG_SO';
}

/** Kiểm yêu cầu thiết kế nhập vào: kiểu so sánh nào cần số nào; khoảng phải có cận dưới ≤ cận trên. Trả lỗi hoặc null. */
export function requirementProblem(op: string | null | undefined, min: string | null | undefined, max: string | null | undefined): string | null {
  if (!op) return min || max ? 'Có số yêu cầu thì phải chọn kiểu so sánh (>=, <=, trong khoảng).' : null;
  if (op === '>=' && !min) return 'Kiểu ">=" cần giá trị yêu cầu tối thiểu.';
  if (op === '<=' && !max) return 'Kiểu "<=" cần giá trị yêu cầu tối đa.';
  if (op === 'TRONG_KHOANG') {
    if (!min || !max) return 'Kiểu "trong khoảng" cần cả cận dưới và cận trên.';
    if (compareDecimal(min, max) > 0) return 'Cận dưới phải nhỏ hơn hoặc bằng cận trên.';
  }
  return null;
}

/** Số ngày từ hôm nay đến ngày dự kiến (ngày lịch, cả hai là ngày 00:00 UTC). */
export function daysUntil(today: Date, expected: Date): number {
  return Math.round((utcDay(expected).getTime() - utcDay(today).getTime()) / DAY);
}

/**
 * Mốc nhắc THI_NGHIEM của một dòng kết quả chưa có kết quả: còn 1 ngày (hoặc đúng ngày) → mốc 1 ("trước 1 ngày"), quá ngày → QUA_HAN;
 * còn hơn 1 ngày → chưa nhắc. Khóa nhắc = mẫu + tuổi + mốc nên mỗi mốc chỉ một dòng.
 */
export function testReminderLevel(today: Date, expected: Date): { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: 1; daysLeft: number } | null {
  const left = daysUntil(today, expected);
  if (left < 0) return { kind: 'QUA_HAN', daysLeft: left };
  if (left <= 1) return { kind: 'MOC', moc: 1, daysLeft: left };
  return null;
}

/** Trạng thái mẫu sau khi có kết luận: mọi dòng hiện hành (chưa bị thay) đã kết luận → CO_KET_QUA. */
export function testStatusAfter(current: string, rows: readonly { conclusion: string | null; supersededAt: Date | null }[]): string {
  if (current === 'HUY') return current;
  const live = rows.filter((r) => !r.supersededAt);
  return live.length > 0 && live.every((r) => r.conclusion) ? 'CO_KET_QUA' : current === 'CO_KET_QUA' ? 'DA_GUI' : current;
}
