// M31-1 (docs/64 mục 4.1; kiểm thử M31 số 1): hàm thuần của kế hoạch kiểm tra – thử nghiệm. PL-77 (CHUA-DOI-CHIEU): chỉ là phép đếm,
// không kết luận hồ sơ đủ hay không, không chặn việc gì.
// Khối lượng là số thập phân cố định (bigint × 10.000, module tiền), không qua số thực.
import { formatQuantity, parseQuantity } from '../money/money.js';

export const QUALITY_CHECK_KINDS = ['KIEM_TRA_HIEN_TRUONG', 'THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG', 'NGHIEM_THU_CONG_VIEC', 'XEM_HO_SO'] as const;
export const QUALITY_FREQUENCIES = ['MOI_LAN', 'THEO_KHOI_LUONG', 'THEO_SO_LAN', 'KHI_CAN'] as const;
export const QUALITY_POINT_TYPES = ['DIEM_DUNG', 'CHUNG_KIEN', 'XEM_HO_SO', 'NOI_BO'] as const;
export const QUALITY_PERFORMERS = ['NHA_THAU', 'THAU_PHU', 'PHONG_THI_NGHIEM', 'TU_VAN_GIAM_SAT'] as const;
export type QualityFrequencyCode = (typeof QUALITY_FREQUENCIES)[number];
export type QualityCheckKindCode = (typeof QUALITY_CHECK_KINDS)[number];

/** Trạng thái đối chiếu của tham chiếu tiêu chuẩn: phần mềm không nạp số hiệu tiêu chuẩn (docs/64 mục 3.1). */
export const STANDARD_NOT_VERIFIED = 'CHUA-DOI-CHIEU';

/** Chuỗi Decimal (Prisma) hoặc null → bigint × 10.000. */
export function qty(value: { toString(): string } | string | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  return parseQuantity(value.toString());
}

export function qtyText(scaled: bigint | null): string | null {
  return scaled === null ? null : formatQuantity(scaled);
}

/** Chia làm tròn LÊN hai khối lượng dương (cùng thang × 10.000). Khối lượng mỗi lần ≤ 0 → null (cấu hình sai, không tính). */
export function ceilDiv(done: bigint, perCheck: bigint): number | null {
  if (perCheck <= 0n) return null;
  if (done <= 0n) return 0;
  return Number((done + perCheck - 1n) / perCheck);
}

export interface RequiredInput {
  frequency: QualityFrequencyCode;
  /** Khối lượng mỗi lần (× 10.000), với THEO_KHOI_LUONG. */
  qtyPerCheck: bigint | null;
  fixedCount: number | null;
  /** Khối lượng đã thi công (× 10.000): nhật ký đã xác nhận, trống thì theo nghiệm thu. */
  builtQty: bigint | null;
  /** Số đợt thi công đã có (MOI_LAN — chỉ tham khảo). */
  batches: number;
}

/**
 * Số lần yêu cầu (docs/64 mục 4.1). MOI_LAN = số đợt đã có (tham khảo, không báo thiếu); THEO_KHOI_LUONG = làm tròn lên
 * (đã thi công ÷ mỗi lần); THEO_SO_LAN = số cố định; KHI_CAN = không tính (null).
 */
export function requiredCount(input: RequiredInput): number | null {
  switch (input.frequency) {
    case 'MOI_LAN':
      return input.batches;
    case 'THEO_KHOI_LUONG':
      return input.qtyPerCheck === null ? null : ceilDiv(input.builtQty ?? 0n, input.qtyPerCheck);
    case 'THEO_SO_LAN':
      return input.fixedCount ?? null;
    case 'KHI_CAN':
      return null;
  }
}

/** Số lần theo khối lượng thiết kế (xem trước, hiện riêng) — chỉ với THEO_KHOI_LUONG. */
export function designCount(frequency: QualityFrequencyCode, qtyPerCheck: bigint | null, designQty: bigint | null): number | null {
  if (frequency !== 'THEO_KHOI_LUONG' || qtyPerCheck === null || designQty === null) return null;
  return ceilDiv(designQty, qtyPerCheck);
}

/** Còn thiếu = max(0, yêu cầu − đã làm). MOI_LAN (chỉ tham khảo) và KHI_CAN không báo thiếu → null. */
export function missingCount(frequency: QualityFrequencyCode, required: number | null, done: number): number | null {
  if (required === null || frequency === 'MOI_LAN' || frequency === 'KHI_CAN') return null;
  return Math.max(0, required - done);
}

/** Phần khối lượng đã thi công lấy từ đâu: nhật ký đã xác nhận; không có thì nghiệm thu đã ký; không có cả hai thì 0. */
export function builtQuantity(diaryQty: bigint | null, acceptedQty: bigint | null): { qty: bigint; nguon: 'NHAT_KY' | 'NGHIEM_THU' | 'CHUA_CO' } {
  if (diaryQty !== null && diaryQty > 0n) return { qty: diaryQty, nguon: 'NHAT_KY' };
  if (acceptedQty !== null && acceptedQty > 0n) return { qty: acceptedQty, nguon: 'NGHIEM_THU' };
  return { qty: 0n, nguon: 'CHUA_CO' };
}

/** So đơn vị không phân biệt hoa thường, khoảng trắng; đơn vị trống của mục kế hoạch thì nhận mọi dòng. */
export function sameUnit(itemUnit: string | null | undefined, lineUnit: string | null | undefined): boolean {
  const norm = (u: string | null | undefined) => (u ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase();
  if (!norm(itemUnit)) return true;
  return norm(itemUnit) === norm(lineUnit);
}

/** Lỗi cấu hình của một dòng tần suất (báo theo dòng khi lưu mẫu hoặc mục). */
export function frequencyProblem(v: { frequency: QualityFrequencyCode; qtyPerCheck: bigint | null; fixedCount: number | null }): string | null {
  if (v.frequency === 'THEO_KHOI_LUONG' && (v.qtyPerCheck === null || v.qtyPerCheck <= 0n)) return 'Tần suất theo khối lượng phải ghi khối lượng mỗi lần lớn hơn 0.';
  if (v.frequency === 'THEO_SO_LAN' && (v.fixedCount === null || v.fixedCount <= 0)) return 'Tần suất theo số lần phải ghi số lần lớn hơn 0.';
  return null;
}
