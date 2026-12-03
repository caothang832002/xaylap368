// M21-5 (docs/54 mục 3.4, 4.4; kiểm thử M21 số 8, 9, 10): hàm thuần của giá thành theo ngày.
// - Phạm vi: chi phí TRỰC TIẾP TỰ LÀM — nhân công (CHAM_CONG), máy của 368 (CA_MAY), vật tư xuất kho (KHO_XUAT) gắn dòng BOQ.
// - Khối lượng 4 chữ số lẻ (× 10.000), hao phí trên một đơn vị 6 chữ số lẻ (× 1.000.000, như định mức M9 `NORM_SCALE`), tiền số nguyên
//   đồng. Không qua số thực.
// - Hao phí trên đơn vị = lượng ÷ khối lượng ngày, làm tròn MỘT lần đến 6 chữ số lẻ, nửa lên; đơn giá trực tiếp thực tế = tiền ÷ khối
//   lượng ngày, làm tròn MỘT lần đến đồng, nửa lên (`roundMoney` của module tiền — một hàm làm tròn duy nhất).
// - Giờ công, giờ máy so với định mức hao phí nội bộ trên ĐƠN VỊ CHUẨN của loại công việc (khối lượng đã quy đổi theo hệ số M21-1);
//   vật tư so với định mức vật tư M9 và đơn giá so với dự toán nội bộ M12 trên ĐƠN VỊ DÒNG BOQ (hai định mức đó ghi theo dòng BOQ).
// - Mức lệch (phần vạn) = (thực tế − định mức) ÷ định mức, làm tròn một lần nửa lên; vàng/đỏ theo ngưỡng cấu hình `sanLuong`.
// - Ngày có cờ thiếu số liệu, ngày khối lượng dưới ngưỡng tối thiểu: KHÔNG đánh giá lệch (mức trống), vẫn hiện số thực tế.
// - Định mức hao phí máy ghi theo CA thì chưa so với giờ máy (không có số giờ một ca chung) — hiện định mức kèm ghi chú.
// - Hao hụt cho phép (M21-7): khi cờ "định mức M9 chưa gồm hao hụt", định mức vật tư truyền vào đây đã cộng tỷ lệ cho phép (normResolver).
import { QUANTITY_SCALE, RATE_SCALE, roundMoney, type Money } from '../money/money.js';
import { formatNormRate, NORM_SCALE } from '../stock/norm-calc.js';

export type DeviationLevel = 'XANH' | 'VANG' | 'DO';
export type DailyFlag = 'THIEU_KHOI_LUONG' | 'THIEU_GIO' | 'DUOI_KHOI_LUONG_TOI_THIEU';

export interface DeviationThresholds {
  nguongLechVangPhanVan: number;
  nguongLechDoPhanVan: number;
}

/** Giờ (từ phút) trên một đơn vị khối lượng, 6 chữ số lẻ. Khối lượng ≤ 0 thì null. */
export function hoursPerUnit(minutes: number, quantity: bigint): bigint | null {
  if (quantity <= 0n) return null;
  return roundMoney(BigInt(minutes) * NORM_SCALE * QUANTITY_SCALE, 60n * quantity);
}

/** Lượng vật tư (4 chữ số lẻ) trên một đơn vị khối lượng (4 chữ số lẻ), kết quả 6 chữ số lẻ. */
export function materialPerUnit(materialQuantity: bigint, quantity: bigint): bigint | null {
  if (quantity <= 0n) return null;
  return roundMoney(materialQuantity * NORM_SCALE, quantity);
}

/** Đơn giá trực tiếp thực tế (đồng trên một đơn vị dòng BOQ), làm tròn một lần nửa lên. */
export function unitCostOf(amount: Money, quantity: bigint): Money | null {
  if (quantity <= 0n) return null;
  return roundMoney(amount * QUANTITY_SCALE, quantity);
}

/** Số công (4 chữ số lẻ) = phút ÷ số phút một công. */
export function workdaysOf(minutes: number, minutesPerWorkday: number): bigint {
  if (minutesPerWorkday <= 0) return 0n;
  return roundMoney(BigInt(minutes) * QUANTITY_SCALE, BigInt(minutesPerWorkday));
}

/** Mức lệch phần vạn của thực tế so với định mức/dự toán; định mức ≤ 0 hoặc thiếu thì null. */
export function deviationBp(actual: bigint | null, norm: bigint | null): number | null {
  if (actual === null || norm === null || norm <= 0n) return null;
  return Number(roundMoney((actual - norm) * RATE_SCALE, norm));
}

export function levelOf(bp: number | null, t: DeviationThresholds): DeviationLevel | null {
  if (bp === null) return null;
  if (bp >= t.nguongLechDoPhanVan) return 'DO';
  if (bp >= t.nguongLechVangPhanVan) return 'VANG';
  return 'XANH';
}

const RANK: Record<DeviationLevel, number> = { XANH: 0, VANG: 1, DO: 2 };
export function worstLevel(levels: readonly (DeviationLevel | null)[]): DeviationLevel | null {
  let worst: DeviationLevel | null = null;
  for (const l of levels) if (l && (!worst || RANK[l] > RANK[worst])) worst = l;
  return worst;
}

/**
 * Cờ thiếu số liệu và ngưỡng khối lượng tối thiểu (docs/54 mục 3.8, 4.4):
 * - THIEU_KHOI_LUONG: có giờ công, giờ máy hoặc vật tư mà chưa có khối lượng nhật ký đã xác nhận;
 * - THIEU_GIO: có khối lượng mà không có giờ công trên thẻ đã duyệt;
 * - DUOI_KHOI_LUONG_TOI_THIEU: khối lượng ngày dưới `minimumBp` phần vạn của khối lượng bình quân ngày của dòng.
 */
export function dailyFlags(input: { quantity: bigint; laborMinutes: number; machineMinutes: number; materialQuantity: bigint; averageQuantity: bigint | null; minimumBp: number }): DailyFlag[] {
  const flags: DailyFlag[] = [];
  if (input.quantity <= 0n) {
    if (input.laborMinutes > 0 || input.machineMinutes > 0 || input.materialQuantity !== 0n) flags.push('THIEU_KHOI_LUONG');
    return flags;
  }
  if (input.laborMinutes <= 0) flags.push('THIEU_GIO');
  if (input.averageQuantity !== null && input.averageQuantity > 0n && input.quantity * RATE_SCALE < input.averageQuantity * BigInt(input.minimumBp)) flags.push('DUOI_KHOI_LUONG_TOI_THIEU');
  return flags;
}

/** Bình quân khối lượng một ngày có khối lượng (4 chữ số lẻ, làm tròn một lần). */
export function averageQuantity(quantities: readonly bigint[]): bigint | null {
  const days = quantities.filter((q) => q > 0n);
  if (!days.length) return null;
  return roundMoney(days.reduce((s, q) => s + q, 0n), BigInt(days.length));
}

// ---------------------------------------------------------------- Đánh giá một dòng (một ngày hoặc lũy kế)

export interface MachineNorm {
  unit: 'GIO_MAY' | 'CA';
  rate: bigint;
}

export interface DailyAmounts {
  /** Khối lượng theo đơn vị dòng BOQ và theo đơn vị chuẩn (× 10.000). */
  quantity: bigint;
  standardQuantity: bigint;
  laborMinutes: number;
  /** Phút chạy máy theo loại máy. */
  machineMinutes: ReadonlyMap<string, number>;
  /** Lượng vật tư xuất ròng theo vật tư (× 10.000). */
  materials: ReadonlyMap<string, bigint>;
  laborAmount: Money;
  machineAmount: Money;
  materialAmount: Money;
}

export interface DailyNorms {
  /** Nguồn định mức hao phí: riêng dòng BOQ ưu tiên hơn loại công việc. */
  source: 'DONG_BOQ' | 'LOAI_CONG_VIEC' | null;
  laborHoursPerUnit: bigint | null;
  machines: ReadonlyMap<string, MachineNorm>;
  /** Định mức vật tư M9 theo vật tư (trên một đơn vị dòng BOQ). */
  materials: ReadonlyMap<string, bigint>;
  /** Dự toán nội bộ trên một đơn vị dòng BOQ (M12) — trống khi dòng dự toán không có dòng BOQ và khối lượng. */
  budgetUnitCost: Money | null;
}

const rate = (v: bigint | null) => (v === null ? null : formatNormRate(v));

export interface Evaluation {
  nguonDinhMuc: 'DONG_BOQ' | 'LOAI_CONG_VIEC' | null;
  danhGia: boolean;
  nhanCong: { thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null; muc: DeviationLevel | null };
  may: { loaiMay: string; thucTe: string | null; dinhMuc: string | null; donViDinhMuc: 'GIO_MAY' | 'CA' | null; lechPhanVan: number | null; muc: DeviationLevel | null; ghiChu: string | null }[];
  vatTu: { vatTuId: string; soLuong: string; thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null; muc: DeviationLevel | null }[];
  donGia: { thucTe: string | null; duToan: string | null; lechPhanVan: number | null; lechTien: string | null; muc: DeviationLevel | null };
}

const qtyText = (v: bigint) => {
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / QUANTITY_SCALE}.${(a % QUANTITY_SCALE).toString().padStart(4, '0')}`;
};

/** So một dòng với định mức, dự toán; `evaluate` = false (có cờ) thì chỉ hiện số thực tế, không có mức lệch. */
export function evaluateDaily(a: DailyAmounts, n: DailyNorms, t: DeviationThresholds, evaluate: boolean): { evaluation: Evaluation; consumptionLevel: DeviationLevel | null; costLevel: DeviationLevel | null } {
  const lv = (bp: number | null) => (evaluate ? levelOf(bp, t) : null);
  const laborActual = hoursPerUnit(a.laborMinutes, a.standardQuantity);
  const laborBp = evaluate ? deviationBp(laborActual, n.laborHoursPerUnit) : null;
  const machineTypes = [...new Set([...a.machineMinutes.keys(), ...n.machines.keys()])].sort();
  const may = machineTypes
    .filter((type) => (a.machineMinutes.get(type) ?? 0) > 0 || a.standardQuantity > 0n)
    .filter((type) => (a.machineMinutes.get(type) ?? 0) > 0 || n.machines.has(type))
    .map((type) => {
      const actual = hoursPerUnit(a.machineMinutes.get(type) ?? 0, a.standardQuantity);
      const norm = n.machines.get(type) ?? null;
      const comparable = norm?.unit === 'GIO_MAY';
      const bp = evaluate && comparable ? deviationBp(actual, norm!.rate) : null;
      return {
        loaiMay: type, thucTe: rate(actual), dinhMuc: norm ? formatNormRate(norm.rate) : null, donViDinhMuc: norm?.unit ?? null, lechPhanVan: bp, muc: lv(bp),
        ghiChu: norm && !comparable ? 'Định mức máy ghi theo ca — chưa so với giờ máy.' : null,
      };
    });
  const materialIds = [...a.materials.keys()].sort();
  const vatTu = materialIds.map((id) => {
    const q = a.materials.get(id)!;
    const actual = materialPerUnit(q, a.quantity);
    const norm = n.materials.get(id) ?? null;
    const bp = evaluate ? deviationBp(actual, norm) : null;
    return { vatTuId: id, soLuong: qtyText(q), thucTe: rate(actual), dinhMuc: rate(norm), lechPhanVan: bp, muc: lv(bp) };
  });
  const total = a.laborAmount + a.machineAmount + a.materialAmount;
  const unitCost = unitCostOf(total, a.quantity);
  const costBp = evaluate ? deviationBp(unitCost, n.budgetUnitCost) : null;
  const costLevel = lv(costBp);
  const consumptionLevel = worstLevel([lv(laborBp), ...may.map((m) => m.muc), ...vatTu.map((m) => m.muc)]);
  return {
    evaluation: {
      nguonDinhMuc: n.source, danhGia: evaluate,
      nhanCong: { thucTe: rate(laborActual), dinhMuc: rate(n.laborHoursPerUnit), lechPhanVan: laborBp, muc: lv(laborBp) },
      may, vatTu,
      donGia: {
        thucTe: unitCost === null ? null : unitCost.toString(), duToan: n.budgetUnitCost === null ? null : n.budgetUnitCost.toString(), lechPhanVan: costBp,
        lechTien: unitCost !== null && n.budgetUnitCost !== null ? (unitCost - n.budgetUnitCost).toString() : null, muc: costLevel,
      },
    },
    consumptionLevel,
    costLevel,
  };
}

/** Che tiền trong kết quả đánh giá cho người không có CHI_PHI_XEM (đơn giá thực tế, dự toán, tiền lệch, mức lệch đơn giá). */
export function maskEvaluation(e: Evaluation, money: boolean): Evaluation {
  if (money) return e;
  return { ...e, donGia: { thucTe: null, duToan: null, lechPhanVan: null, lechTien: null, muc: null } };
}

// ---------------------------------------------------------------- Nhắc lệch (docs/54 mục 4.4)

const percent = (bp: number) => `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
const num = (text: string | null) => (text === null ? '' : Number(text).toLocaleString('vi-VN', { maximumFractionDigits: 3 }));
const vnd = (text: string | null) => (text === null ? '' : `${BigInt(text).toLocaleString('vi-VN')} đ`);

/**
 * Nội dung nhắc lệch của một dòng một ngày. Người không có CHI_PHI_XEM: CHỈ có hao phí (không một số tiền nào). Người có CHI_PHI_XEM
 * thấy thêm đơn giá trực tiếp, dự toán và tiền lệch trên một đơn vị.
 */
export function deviationMessage(input: { label: string; unit: string; standardUnit: string; evaluation: Evaluation; money: boolean; thresholds: DeviationThresholds }): string {
  const e = input.evaluation;
  const parts: string[] = [];
  const over = (bp: number | null) => bp !== null && bp >= input.thresholds.nguongLechVangPhanVan;
  if (over(e.nhanCong.lechPhanVan)) parts.push(`${num(e.nhanCong.thucTe)} giờ công/${input.standardUnit}, định mức ${num(e.nhanCong.dinhMuc)} — vượt ${percent(e.nhanCong.lechPhanVan!)}`);
  for (const m of e.may) if (over(m.lechPhanVan)) parts.push(`${m.loaiMay} ${num(m.thucTe)} giờ máy/${input.standardUnit}, định mức ${num(m.dinhMuc)} — vượt ${percent(m.lechPhanVan!)}`);
  const overMaterials = e.vatTu.filter((m) => over(m.lechPhanVan)).length;
  if (overMaterials) parts.push(`${overMaterials} vật tư vượt định mức M9`);
  if (input.money && over(e.donGia.lechPhanVan)) parts.push(`đơn giá trực tiếp ${vnd(e.donGia.thucTe)}/${input.unit}, dự toán ${vnd(e.donGia.duToan)} — lệch ${vnd(e.donGia.lechTien)} (${percent(e.donGia.lechPhanVan!)})`);
  return `${input.label}: ${parts.join('; ')}`;
}
