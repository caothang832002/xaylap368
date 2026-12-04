// M23-3b (docs/56 mục 3.3, 4.3): hàm thuần của giấy phép làm việc.
// - Thời hạn tối đa = thời hạn của loại việc nguy hiểm, trống thì theo cấu hình `anToan.thoiHanGiayPhepGio` (quy trình nội bộ, 368 sửa).
// - Giờ hết hiệu lực = giờ "đến" gốc, hoặc giờ mới của lần gia hạn sau cùng (gia hạn là bản ghi riêng, không sửa giờ gốc).
// - Lệnh dừng thi công "phủ" giấy phép khi: lệnh toàn dự án, hoặc lệnh ở chính hạng mục của giấy phép hay hạng mục cha của nó (PL-08).
// - Hai giấy phép "chồng giờ cùng vị trí": cùng loại việc, cùng vị trí (so chữ bỏ hoa thường, khoảng trắng thừa), khoảng giờ giao nhau.
// Các kiểm khi cấp chỉ là CẢNH BÁO (PL-67, PL-54, PL-11, PL-08, PL-68 chưa được pháp chế xác nhận) — không có hàm nào ở đây chặn cấp.
import type { SafetyConfig } from './safety-config.js';

export const PERMIT_CHECK_RESULTS = ['DAT', 'KHONG_DAT', 'KHONG_AP_DUNG'] as const;
export type PermitCheckResult = (typeof PERMIT_CHECK_RESULTS)[number];
export interface PreCheckItem {
  muc: string;
  ketQua: PermitCheckResult;
  ghiChu?: string | null;
  anhIds?: string[];
}

/** Trạng thái giấy phép còn "đang có hiệu lực hoặc chờ" — dùng để xét chồng giờ. */
export const PERMIT_LIVE_STATUSES = ['CHO_CAP', 'DA_CAP', 'TAM_DUNG'] as const;

export const numberOfPermit = (seq: number) => `GP-${String(seq).padStart(4, '0')}`;

const HOUR = 3_600_000;

/** Thời hạn tối đa (giờ) của một giấy phép theo loại việc; trống thì theo cấu hình. */
export function permitMaxHours(workType: { maxPermitHours: number | null }, config: Pick<SafetyConfig, 'thoiHanGiayPhepGio'>): number {
  return workType.maxPermitHours ?? config.thoiHanGiayPhepGio;
}

/** Lỗi khoảng hiệu lực: "từ" phải trước "đến" và không vượt thời hạn tối đa (kiểm thử M23 số 5). */
export function validityProblem(from: Date, to: Date, maxHours: number): string | null {
  if (!(from < to)) return 'Giờ bắt đầu hiệu lực phải trước giờ kết thúc.';
  if (to.getTime() - from.getTime() > maxHours * HOUR) return `Hiệu lực vượt thời hạn tối đa ${maxHours} giờ của loại việc này.`;
  return null;
}

/** Giờ hết hiệu lực hiện hành: giờ gốc hoặc giờ mới của lần gia hạn sau cùng. */
export function effectiveEnd(validTo: Date, extensions: readonly { newTo: Date }[]): Date {
  return extensions.reduce((max, e) => (e.newTo > max ? e.newTo : max), validTo);
}

/**
 * Gia hạn (docs/56 mục 3.3): giờ mới phải sau giờ hết hiệu lực hiện hành, và mỗi lần gia hạn không dài hơn thời hạn tối đa của loại việc
 * (quy trình nội bộ — 368 sửa thời hạn trong cấu hình).
 */
export function extensionProblem(currentEnd: Date, newTo: Date, maxHours: number): string | null {
  if (!(newTo > currentEnd)) return 'Giờ gia hạn phải sau giờ hết hiệu lực hiện tại.';
  if (newTo.getTime() - currentEnd.getTime() > maxHours * HOUR) return `Mỗi lần gia hạn không quá ${maxHours} giờ (thời hạn tối đa của loại việc).`;
  return null;
}

/** Lệnh dừng có phủ hạng mục của giấy phép không (lệnh toàn dự án phủ mọi giấy phép; giấy phép không ghi hạng mục chỉ bị lệnh toàn dự án phủ). */
export function stopOrderCovers(order: { wbsNodeId: string | null }, permitWbsId: string | null, parentOf: ReadonlyMap<string, string | null>): boolean {
  if (order.wbsNodeId === null) return true;
  if (!permitWbsId) return false;
  let current: string | null = permitWbsId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    if (current === order.wbsNodeId) return true;
    seen.add(current);
    current = parentOf.get(current) ?? null;
  }
  return false;
}

const normPlace = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

/** Hai giấy phép cùng loại, cùng vị trí, chồng giờ (khoảng [từ, đến) giao nhau). */
export function permitsOverlap(
  a: { workTypeId: string; location: string; from: Date; to: Date },
  b: { workTypeId: string; location: string; from: Date; to: Date },
): boolean {
  return a.workTypeId === b.workTypeId && normPlace(a.location) === normPlace(b.location) && a.from < b.to && b.from < a.to;
}

/** Mục "không đạt" của danh mục kiểm trước khi làm. */
export function failedPreChecks(items: readonly PreCheckItem[]): PreCheckItem[] {
  return items.filter((i) => i.ketQua === 'KHONG_DAT');
}

/**
 * Chứng chỉ, thẻ, huấn luyện loại việc yêu cầu (đề xuất PL-67): trả danh sách vấn đề — loại chưa có, hoặc mọi chứng chỉ loại đó đã hết
 * hạn tại ngày `at`. Chứng chỉ không ghi hạn coi là còn hạn. Loại việc không yêu cầu loại nào thì không có vấn đề.
 */
export function certificateProblems(required: readonly string[], certs: readonly { certType: string; expiryDate: Date | null }[], at: Date): string[] {
  const day = at.toISOString().slice(0, 10);
  const out: string[] = [];
  for (const type of required) {
    const same = certs.filter((c) => c.certType === type);
    if (!same.length) out.push(`chưa có chứng chỉ/thẻ "${type}"`);
    else if (!same.some((c) => !c.expiryDate || c.expiryDate.toISOString().slice(0, 10) >= day)) {
      const last = same.map((c) => c.expiryDate!.toISOString().slice(0, 10)).sort().at(-1)!;
      out.push(`chứng chỉ/thẻ "${type}" đã hết hạn từ ngày ${last.split('-').reverse().join('/')}`);
    }
  }
  return out;
}

/** Ngày (theo giờ Việt Nam, dạng 00:00 UTC) của một thời điểm — dùng so với cột DATE (hạn chứng chỉ, khoảng áp dụng phân tích). */
export function vietnamDay(at: Date): Date {
  return new Date(`${new Date(at.getTime() + 7 * HOUR).toISOString().slice(0, 10)}T00:00:00.000Z`);
}
