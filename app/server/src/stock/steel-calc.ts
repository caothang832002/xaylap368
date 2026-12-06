// M32-12 (docs/67 mục 3.6, 4.7): thép quy đổi — nhập theo mét dài, máy chủ ra khối lượng đơn vị chính (kg hoặc tấn) theo đơn trọng (kg/m).
// - Mét dài, đơn trọng, khối lượng đều là số nguyên × 10.000 (QUANTITY_SCALE, 4 chữ số lẻ) — không qua số thực.
// - kg = mét × đơn trọng; tấn = kg ÷ 1.000. LÀM TRÒN MỘT LẦN ở cuối, nửa lên (xa số 0), 4 chữ số lẻ.
// - Không có bảng đơn trọng mặc định trong mã: đơn trọng theo tiêu chuẩn kỹ thuật chưa có văn bản gốc (CHUA-DOI-CHIEU) — phòng vật tư nhập.
// - Danh sách hai đơn vị kg/tấn là hằng trong mã vì là đơn vị đo, không phải cấu hình riêng của 368.
import { QUANTITY_SCALE } from '../money/money.js';

/** Đơn vị chính được phép khi vật tư có đơn trọng, và số kg của một đơn vị. */
export const MASS_UNITS: Readonly<Record<string, bigint>> = { kg: 1n, 'tấn': 1000n };
export const MAX_UNIT_WEIGHT = 100n * QUANTITY_SCALE; // 100 kg/m
export const MIN_DIAMETER_MM = 1;
export const MAX_DIAMETER_MM = 100;
export const MASS_UNIT_ERROR = 'Vật tư có đơn trọng phải dùng đơn vị kg hoặc tấn.';

/** Số kg của một đơn vị chính; null nếu đơn vị không phải kg/tấn (không phân biệt hoa thường, dạng Unicode). */
export function kgPerUnit(unit: string): bigint | null {
  return MASS_UNITS[unit.normalize('NFC').trim().toLowerCase()] ?? null;
}

/** Chia làm tròn nửa lên (xa số 0) — dùng cho khối lượng có dấu (phiếu điều chỉnh âm). */
function divHalfUp(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n && n !== 0n;
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const rounded = (a % b) * 2n >= b ? a / b + 1n : a / b;
  return neg ? -rounded : rounded;
}

/** Khối lượng đơn vị chính (×10.000) từ số mét dài (×10.000) và đơn trọng kg/m (×10.000). Làm tròn một lần. */
export function lengthToQuantity(lengthScaled: bigint, unitWeightScaled: bigint, unit: string): bigint {
  const perUnit = kgPerUnit(unit);
  if (perUnit === null) throw new RangeError(MASS_UNIT_ERROR);
  if (unitWeightScaled <= 0n) throw new RangeError('Đơn trọng phải lớn hơn 0.');
  // mét×10⁴ · (kg/m)×10⁴ = kg×10⁸ → chia 10⁴ (về thang khối lượng) và chia số kg của một đơn vị.
  return divHalfUp(lengthScaled * unitWeightScaled, QUANTITY_SCALE * perUnit);
}

/** Mét dài quy đổi ngược (×10.000) từ khối lượng đơn vị chính — chỉ để xem (docs/67 mục 4.7 điểm 5). */
export function quantityToLength(quantityScaled: bigint, unitWeightScaled: bigint, unit: string): bigint | null {
  const perUnit = kgPerUnit(unit);
  if (perUnit === null || unitWeightScaled <= 0n) return null;
  return divHalfUp(quantityScaled * perUnit * QUANTITY_SCALE, unitWeightScaled);
}

/** Lỗi kiểm đơn trọng, đường kính, đơn vị (docs/67 mục 4.7 điểm 4); null = hợp lệ. */
export function steelProblem(unit: string, unitWeightScaled: bigint | null, diameterMm: number | null): string | null {
  if (unitWeightScaled !== null && (unitWeightScaled <= 0n || unitWeightScaled > MAX_UNIT_WEIGHT)) return 'Đơn trọng phải lớn hơn 0 và không quá 100 kg/m.';
  if (diameterMm !== null && (!Number.isInteger(diameterMm) || diameterMm < MIN_DIAMETER_MM || diameterMm > MAX_DIAMETER_MM)) return 'Đường kính phải là số nguyên từ 1 đến 100 mm.';
  if (unitWeightScaled !== null && kgPerUnit(unit) === null) return MASS_UNIT_ERROR;
  return null;
}
