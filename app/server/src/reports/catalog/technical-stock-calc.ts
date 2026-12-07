// M32-14 (docs/67 mục 4.5 điểm 4, mục 4.7 điểm 5; kiểm thử mục 7 số 13–15): phần tính thuần của báo cáo
// "Tồn kho vật tư kỹ thuật theo công trình" (`TON_KHO_VAT_TU_CONG_TRINH`). Không truy vấn CSDL.
// - Mỗi nhóm dòng một công trình (gộp các kho công trình của dự án), mỗi dòng một vật tư thuộc nhóm vật tư kỹ thuật (cấu hình
//   `nhomVatTuKyThuat`, trống = mọi vật tư): khối lượng tồn = Σ bút toán sổ kho M9 đến `denNgay`, thành tiền = Σ giá trị bút toán,
//   đơn giá bình quân = thành tiền ÷ khối lượng (hàm `averageCost` của M9, chỉ hiển thị).
// - Vật tư có đơn trọng (thép quy đổi M32-12): mét dài quy đổi = khối lượng ÷ đơn trọng (làm tròn hiển thị 2 chữ số, chỉ để xem),
//   đơn trọng, khối lượng tấn (đơn vị chính kg → ÷ 1.000 làm tròn một lần nửa lên 4 chữ số; đơn vị chính tấn → giữ nguyên).
// - Tổng mỗi công trình và tổng chung CHỈ cộng thành tiền; khối lượng không cộng chéo đơn vị — riêng cột "khối lượng tấn" (chỉ có ở
//   dòng thép, cùng đơn vị tấn) có dòng tổng, là dòng "thép (tấn)".
// Tiền là số nguyên đồng (bigint); khối lượng là số nguyên × 10.000.
import { formatQuantity, parseQuantity } from '../../money/money.js';
import { averageCost } from '../../stock/stock-calc.js';
import { kgPerUnit } from '../../stock/steel-calc.js';

export interface TsProject { id: string; code: string; name: string }
export interface TsMaterial { id: string; code: string; name: string; unit: string; group: string | null; /** ×10.000 kg/m; null = không phải thép quy đổi. */ unitWeight: bigint | null }
export interface TsBalance { warehouseId: string; materialId: string; quantity: bigint; value: bigint }

export interface TsRow {
  key: string;
  projectId: string;
  materialId: string;
  nhom: string;
  o: Record<string, string | bigint | null>;
}

/** Chia làm tròn nửa lên (xa số 0). */
function divHalfUp(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n && n !== 0n;
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const r = (a % b) * 2n >= b ? a / b + 1n : a / b;
  return neg ? -r : r;
}

/** Mét dài quy đổi, làm tròn 2 chữ số (chuỗi "1234.57"); null khi không quy đổi được. */
export function lengthForDisplay(quantity: bigint, unitWeight: bigint | null, unit: string): string | null {
  const perUnit = kgPerUnit(unit);
  if (unitWeight === null || unitWeight <= 0n || perUnit === null) return null;
  // khối lượng×10⁴ · kg/đơn vị · 100 ÷ (kg/m×10⁴) = mét × 100.
  const centi = divHalfUp(quantity * perUnit * 100n, unitWeight);
  const neg = centi < 0n;
  const abs = neg ? -centi : centi;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/** Khối lượng tấn (×10.000) của vật tư thép; null khi đơn vị chính không phải kg/tấn. */
export function tonsOf(quantity: bigint, unit: string): bigint | null {
  const perUnit = kgPerUnit(unit);
  if (perUnit === null) return null;
  return divHalfUp(quantity * perUnit, 1000n);
}

/** Vật tư thuộc nhóm kỹ thuật không (so tên nhóm không phân biệt hoa thường, bỏ khoảng trắng đầu cuối); danh sách trống = mọi vật tư. */
export function isTechnical(group: string | null, groups: readonly string[]): boolean {
  if (!groups.length) return true;
  const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('vi');
  const g = group ? norm(group) : '';
  return groups.some((item) => norm(item) === g);
}

export function buildTechnicalStockRows(input: {
  projects: readonly TsProject[];
  warehouses: readonly { id: string; projectId: string }[];
  balances: readonly TsBalance[];
  materials: ReadonlyMap<string, TsMaterial>;
  groups: readonly string[];
  showPrice: boolean;
}): TsRow[] {
  const projectOfWarehouse = new Map(input.warehouses.map((w) => [w.id, w.projectId]));
  const sums = new Map<string, { projectId: string; materialId: string; quantity: bigint; value: bigint }>();
  for (const b of input.balances) {
    const projectId = projectOfWarehouse.get(b.warehouseId);
    const material = input.materials.get(b.materialId);
    if (!projectId || !material || !isTechnical(material.group, input.groups)) continue;
    const key = `${projectId}:${b.materialId}`;
    const cur = sums.get(key) ?? { projectId, materialId: b.materialId, quantity: 0n, value: 0n };
    cur.quantity += b.quantity;
    cur.value += b.value;
    sums.set(key, cur);
  }
  const rows: TsRow[] = [];
  for (const p of input.projects) {
    const nhom = `${p.code} – ${p.name}`;
    const list = [...sums.values()].filter((s) => s.projectId === p.id && (s.quantity !== 0n || s.value !== 0n));
    list.sort((a, b) => input.materials.get(a.materialId)!.code.localeCompare(input.materials.get(b.materialId)!.code, 'vi'));
    for (const s of list) {
      const m = input.materials.get(s.materialId)!;
      const steel = m.unitWeight !== null && m.unitWeight > 0n;
      const tons = steel ? tonsOf(s.quantity, m.unit) : null;
      rows.push({
        key: `${p.id}:${m.id}`,
        projectId: p.id,
        materialId: m.id,
        nhom,
        o: {
          maVatTu: m.code,
          tenVatTu: m.name,
          nhomVatTu: m.group ?? '',
          donVi: m.unit,
          khoiLuongTon: formatQuantity(s.quantity),
          ...(input.showPrice ? { donGiaBinhQuan: averageCost({ quantity: s.quantity, value: s.value }), thanhTien: s.value } : {}),
          metDaiQuyDoi: steel ? lengthForDisplay(s.quantity, m.unitWeight, m.unit) : null,
          donTrong: steel ? formatQuantity(m.unitWeight!) : null,
          khoiLuongTan: tons === null ? null : formatQuantity(tons),
        },
      });
    }
  }
  return rows;
}

/** Tổng chung: chỉ thành tiền (khi được xem giá) và khối lượng tấn của các dòng thép. */
export function technicalStockTotals(rows: readonly TsRow[], showPrice: boolean): Record<string, string | bigint | null> {
  let value = 0n;
  let tons = 0n;
  let anyTons = false;
  for (const r of rows) {
    if (typeof r.o.thanhTien === 'bigint') value += r.o.thanhTien;
    if (typeof r.o.khoiLuongTan === 'string') {
      anyTons = true;
      tons += parseQuantity(r.o.khoiLuongTan) ?? 0n;
    }
  }
  return { ...(showPrice ? { thanhTien: value } : {}), khoiLuongTan: anyTons ? formatQuantity(tons) : null };
}
