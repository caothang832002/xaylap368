// M18-1 (docs/51 mục M18.3, M18.4): hàm thuần của bộ chỉ tiêu KPI — bậc chấm điểm, tổng điểm, trọng số, kỳ.
// - Giá trị chỉ tiêu là số nguyên (phần vạn, đồng, số lượng, ngày) nên dùng bigint; điểm của bậc là số do người lập nhập (tối đa 4 chữ số lẻ).
// - Điểm dòng = điểm của bậc chứa giá trị, so theo chiều tốt. Tổng điểm = Σ điểm × trọng số ÷ 10.000 (lưu 4 chữ số lẻ, làm tròn nửa lên;
//   màn hình làm tròn hai chữ số lẻ). Đây là cách tổng hợp do phần mềm chọn, ghi rõ trên màn hình; 368 có quy chế riêng thì sửa bảng bậc.
// - Không có bảng bậc mặc định của phần mềm: người lập nhập.

export type KpiDirection = 'CAO_TOT' | 'THAP_TOT';
// M23-7: HE_SO — số hai chữ số lẻ lưu × 100 (tỷ lệ tần suất tai nạn nội bộ AT_TAN_SUAT).
export type KpiUnit = 'PHAN_VAN' | 'DONG' | 'SO_LUONG' | 'NGAY' | 'HE_SO';
export type KpiPeriodKind = 'THANG' | 'QUY' | 'NAM';

export const WEIGHT_TOTAL_BP = 10_000;
/** Điểm lưu theo phần vạn của một điểm (4 chữ số lẻ) để cộng, nhân bằng số nguyên. */
const POINT_SCALE = 10_000n;

/** Một bậc: giá trị đạt ngưỡng (theo chiều tốt) thì được `diem`. */
export interface KpiBand {
  nguong: bigint;
  diem: string;
}

/** Đọc điểm dạng chuỗi thập phân (tối đa 4 chữ số lẻ, không âm) thành phần vạn điểm; sai trả null. */
export function parsePoint(text: string): bigint | null {
  const m = /^(\d{1,6})(?:\.(\d{1,4}))?$/.exec(text.trim());
  if (!m) return null;
  return BigInt(m[1]) * POINT_SCALE + BigInt((m[2] ?? '').padEnd(4, '0'));
}

export function formatPoint(scaled: bigint): string {
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const whole = abs / POINT_SCALE;
  const frac = (abs % POINT_SCALE).toString().padStart(4, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/**
 * Điểm (phần vạn điểm) của giá trị theo bảng bậc. CAO_TOT: bậc có ngưỡng cao nhất mà giá trị ≥ ngưỡng. THAP_TOT: bậc có ngưỡng thấp
 * nhất mà giá trị ≤ ngưỡng. Không bậc nào chứa giá trị → 0. Không có giá trị (chưa nhập, bị che) → null.
 */
export function bandPoint(bands: readonly KpiBand[], direction: KpiDirection, value: bigint | null): bigint | null {
  if (value === null) return null;
  const sorted = [...bands].sort((a, b) => (a.nguong === b.nguong ? 0 : (a.nguong < b.nguong) === (direction === 'CAO_TOT') ? 1 : -1));
  for (const band of sorted) {
    const hit = direction === 'CAO_TOT' ? value >= band.nguong : value <= band.nguong;
    if (hit) return parsePoint(band.diem) ?? 0n;
  }
  return 0n;
}

/** Tổng điểm (phần vạn điểm) = Σ điểm × trọng số ÷ 10.000, làm tròn nửa lên. Dòng chưa có điểm tính 0. */
export function totalPoint(lines: readonly { point: bigint | null; weightBp: number }[]): bigint {
  const sum = lines.reduce((s, l) => s + (l.point ?? 0n) * BigInt(l.weightBp), 0n);
  const d = BigInt(WEIGHT_TOTAL_BP);
  return sum >= 0n ? (sum + d / 2n) / d : -((-sum + d / 2n) / d);
}

/** Lỗi trọng số: tổng phải đúng 10.000 phần vạn, mỗi dòng 1–10.000. */
export function weightProblems(lines: readonly { weightBp: number }[]): string[] {
  const problems: string[] = [];
  if (!lines.length) problems.push('Bộ chỉ tiêu chưa có dòng nào.');
  if (lines.some((l) => !Number.isInteger(l.weightBp) || l.weightBp <= 0 || l.weightBp > WEIGHT_TOTAL_BP)) problems.push('Trọng số mỗi dòng phải là số nguyên từ 1 đến 10.000 phần vạn.');
  const total = lines.reduce((s, l) => s + l.weightBp, 0);
  if (total !== WEIGHT_TOTAL_BP) problems.push(`Tổng trọng số phải bằng 10.000 phần vạn (100%); hiện là ${total}.`);
  return problems;
}

/** Bảng bậc hợp lệ: ít nhất một bậc, ngưỡng không trùng, điểm đúng dạng. */
export function bandProblems(bands: readonly { nguong: bigint; diem: string }[]): string[] {
  const problems: string[] = [];
  if (!bands.length) problems.push('phải có ít nhất một bậc chấm điểm (phần mềm không có bảng bậc mặc định)');
  if (new Set(bands.map((b) => b.nguong.toString())).size !== bands.length) problems.push('ngưỡng các bậc không được trùng nhau');
  if (bands.some((b) => parsePoint(b.diem) === null)) problems.push('điểm của bậc phải là số không âm, tối đa 4 chữ số lẻ');
  return problems;
}

/** Kỳ hợp lệ: tháng = trọn một tháng dương lịch, quý = trọn một quý, năm = trọn một năm. Ngày dạng YYYY-MM-DD. */
export function periodProblem(kind: KpiPeriodKind, from: string, to: string): string | null {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(from);
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(to);
  if (!f || !t) return 'Ngày kỳ không hợp lệ.';
  if (f[3] !== '01') return 'Kỳ phải bắt đầu từ ngày đầu tháng.';
  const year = Number(f[1]);
  const month = Number(f[2]);
  const span = kind === 'THANG' ? 1 : kind === 'QUY' ? 3 : 12;
  if (kind === 'QUY' && (month - 1) % 3 !== 0) return 'Kỳ quý phải bắt đầu từ tháng 1, 4, 7 hoặc 10.';
  if (kind === 'NAM' && month !== 1) return 'Kỳ năm phải bắt đầu từ ngày 01/01.';
  const end = new Date(Date.UTC(year, month - 1 + span, 0)).toISOString().slice(0, 10);
  if (to !== end) return `Kỳ ${kind === 'THANG' ? 'tháng' : kind === 'QUY' ? 'quý' : 'năm'} bắt đầu ${from} phải kết thúc ngày ${end}.`;
  return null;
}

/** Tỷ lệ phần vạn đạt / tổng, làm tròn nửa lên; tổng 0 → null (không có gì để tính). */
export function ratioBp(hit: number, total: number): bigint | null {
  if (total <= 0) return null;
  return BigInt(Math.floor((hit * 10_000 * 2 + total) / (2 * total)));
}

/** Giá trị dùng để chấm điểm: điều chỉnh (nếu có) > nhập tay > tính được. */
export function effectiveValue(line: { adjustedValue: bigint | null; manualValue: bigint | null; computedValue: bigint | null }, manual: boolean): bigint | null {
  if (line.adjustedValue !== null) return line.adjustedValue;
  return manual ? line.manualValue : line.computedValue;
}
