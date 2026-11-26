// M9-2 (docs/45 mục 2, 3): hàm thuần cho định mức vật tư — chọn định mức theo phiên bản hợp đồng, nhu cầu, được phép dùng,
// mức vượt định mức.
// - Định mức: hao phí trên một đơn vị khối lượng của dòng BOQ, 6 chữ số lẻ (số nguyên × 1.000.000). Khối lượng và số lượng
//   vật tư: 4 chữ số lẻ (số nguyên × 10.000). Không qua số thực.
// - Số lượng theo định mức = định mức × khối lượng, làm tròn MỘT lần đến 4 chữ số lẻ, nửa lên. Đây là số lượng vật tư, không
//   phải tiền; dùng chung hàm chia làm tròn số nguyên roundMoney() để không có hai cách làm tròn.
import { roundMoney } from '../money/money.js';

export const NORM_SCALE = 1_000_000n;
export const NORM_DECIMALS = 6;

const RATE_PATTERN = /^(\d+)(?:[.,](\d{1,6}))?$/;

/** Chuỗi thập phân không âm, tối đa 6 chữ số lẻ → định mức (× 1.000.000). Sai dạng thì null (không tự làm tròn). */
export function parseNormRate(text: string): bigint | null {
  const match = RATE_PATTERN.exec(text.trim());
  if (!match) return null;
  return BigInt(match[1]) * NORM_SCALE + BigInt((match[2] ?? '').padEnd(NORM_DECIMALS, '0'));
}

export function formatNormRate(rate: bigint): string {
  return `${rate / NORM_SCALE}.${(rate % NORM_SCALE).toString().padStart(NORM_DECIMALS, '0')}`;
}

/** Số lượng vật tư theo định mức cho `quantity` khối lượng công việc. */
export function normQuantity(rate: bigint, quantity: bigint): bigint {
  return roundMoney(rate * quantity, NORM_SCALE);
}

export interface NormRow {
  versionId: string;
  lineKey: string;
  materialId: string;
  rate: bigint;
}

export const normKey = (lineKey: string, materialId: string) => `${lineKey}:${materialId}`;

/**
 * Định mức áp dụng cho chuỗi phiên bản `versionIds` (xếp từ cũ đến mới, phiên bản cuối là phiên bản đang xét): với mỗi cặp
 * dòng BOQ – vật tư lấy định mức của phiên bản MỚI NHẤT trong chuỗi có ghi cặp đó. Định mức 0 = không dùng nữa (bỏ khỏi kết quả).
 * Bài kiểm thử 5: phụ lục ghi định mức mới thì từ ngày phụ lục có hiệu lực tính theo định mức mới.
 */
export function resolveNorms(versionIds: readonly string[], rows: readonly NormRow[]): Map<string, NormRow> {
  const order = new Map(versionIds.map((id, i) => [id, i]));
  const best = new Map<string, NormRow>();
  for (const row of rows) {
    const rank = order.get(row.versionId);
    if (rank === undefined) continue;
    const key = normKey(row.lineKey, row.materialId);
    const current = best.get(key);
    if (!current || order.get(current.versionId)! < rank) best.set(key, row);
  }
  for (const [key, row] of best) if (row.rate === 0n) best.delete(key);
  return best;
}

export interface NormThresholds {
  /** Phần vạn. Mặc định 10000 (trên 100% thì cảnh báo) và 10500 (trên 105% thì cần duyệt). */
  warnBp: number;
  approveBp: number;
}

export const DEFAULT_NORM_THRESHOLDS: NormThresholds = { warnBp: 10_000, approveBp: 10_500 };

/**
 * Mức vượt định mức của lũy kế xuất `issued` so với lượng được phép `allowed`:
 * 0 = trong định mức; 1 = vượt ngưỡng cảnh báo; 2 = vượt ngưỡng cần duyệt. So bằng phép nhân số nguyên, không chia.
 * Được phép = 0 mà đã xuất > 0 thì là mức 2.
 */
export function overNormLevel(issued: bigint, allowed: bigint, thresholds: NormThresholds = DEFAULT_NORM_THRESHOLDS): 0 | 1 | 2 {
  if (issued <= 0n) return 0;
  const scaledIssued = issued * 10_000n;
  if (scaledIssued > allowed * BigInt(thresholds.approveBp)) return 2;
  if (scaledIssued > allowed * BigInt(thresholds.warnBp)) return 1;
  return 0;
}

/** Tỷ lệ đã xuất so với được phép, phần vạn (làm tròn xuống); null khi chưa có lượng được phép. */
export function usageBp(issued: bigint, allowed: bigint): number | null {
  return allowed > 0n ? Number((issued * 10_000n) / allowed) : null;
}

export interface ComparisonInput {
  lineKey: string;
  materialId: string;
  rate: bigint;
  contractQuantity: bigint;
  doneQuantity: bigint;
  issued: bigint;
}

export interface ComparisonRow extends ComparisonInput {
  /** Nhu cầu cả hợp đồng = định mức × khối lượng hợp đồng. */
  demand: bigint;
  /** Được phép dùng đến nay = định mức × khối lượng nhật ký đã xác nhận. */
  allowedToDate: bigint;
  /** Lượng dùng làm mốc so sánh theo cấu hình dự án. */
  allowed: bigint;
  remaining: bigint;
  level: 0 | 1 | 2;
  usageBp: number | null;
}

export function compareRow(input: ComparisonInput, basis: 'NHAT_KY_XAC_NHAN' | 'KHOI_LUONG_HOP_DONG', thresholds: NormThresholds): ComparisonRow {
  const demand = normQuantity(input.rate, input.contractQuantity);
  const allowedToDate = normQuantity(input.rate, input.doneQuantity);
  const allowed = basis === 'KHOI_LUONG_HOP_DONG' ? demand : allowedToDate;
  return { ...input, demand, allowedToDate, allowed, remaining: allowed - input.issued, level: overNormLevel(input.issued, allowed, thresholds), usageBp: usageBp(input.issued, allowed) };
}
