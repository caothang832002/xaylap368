// AI-4 (docs/75 mục AI-4): cảnh báo đơn giá bất thường — hàm thuần, không gọi dịch vụ AI ngoài.
// - So đơn giá một dòng với (a) trung vị đơn giá các lần mua cùng vật tư, cùng đơn vị tính trong N tháng (cần ít nhất M lần mua),
//   (b) đơn giá dự toán của dòng BOQ đã gắn, nếu có. Lệch quá ngưỡng vàng → cờ VANG; quá ngưỡng đỏ → cờ DO.
// - Chỉ là cảnh báo: không chặn lưu, không chặn duyệt.
// - Tiền là số nguyên đồng (bigint); tỷ lệ lệch lưu PHẦN VẠN (10% = 1000), không qua số thực.
// - Làm tròn: trung vị của số lần mua chẵn = trung bình hai số giữa, làm tròn nửa lên đến đồng; phần vạn lệch cắt phần lẻ về 0
//   (chia nguyên bigint). "Lệch quá ngưỡng" là lớn hơn hẳn ngưỡng (đúng bằng ngưỡng chưa gắn cờ).
// - Ngưỡng, số lần mua tối thiểu, số tháng so sánh là CẤU HÌNH (CLAUDE.md); số mặc định lấy đúng docs/75.

export const PRICE_ANOMALY_SETTING_KEY = 'CANH_BAO_DON_GIA';

export interface PriceAnomalyConfig {
  /** Lệch quá ngưỡng này (phần vạn) thì gắn cờ vàng. Mặc định ±20%. */
  nguongVangPhanVan: number;
  /** Lệch quá ngưỡng này (phần vạn) thì gắn cờ đỏ. Mặc định ±50%. */
  nguongDoPhanVan: number;
  /** Cần ít nhất bấy nhiêu lần mua mới so với trung vị. Mặc định 3. */
  soLanMuaToiThieu: number;
  /** Lấy các lần mua trong bấy nhiêu tháng trước ngày chứng từ. Mặc định 12. */
  soThangSoSanh: number;
}

export const DEFAULT_PRICE_ANOMALY_CONFIG: PriceAnomalyConfig = { nguongVangPhanVan: 2000, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 12 };

/** Chuẩn hóa cấu hình đọc từ CSDL; trường hỏng về mặc định. Ngưỡng đỏ nhỏ hơn ngưỡng vàng thì cả hai về mặc định. */
export function priceAnomalyConfigFrom(value: unknown): PriceAnomalyConfig {
  const v = (value ?? {}) as Partial<Record<keyof PriceAnomalyConfig, unknown>>;
  const int = (n: unknown, min: number, max: number, fallback: number) => (typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : fallback);
  const d = DEFAULT_PRICE_ANOMALY_CONFIG;
  let vang = int(v.nguongVangPhanVan, 0, 100_000, d.nguongVangPhanVan);
  let doBp = int(v.nguongDoPhanVan, 0, 100_000, d.nguongDoPhanVan);
  if (doBp < vang) [vang, doBp] = [d.nguongVangPhanVan, d.nguongDoPhanVan];
  return { nguongVangPhanVan: vang, nguongDoPhanVan: doBp, soLanMuaToiThieu: int(v.soLanMuaToiThieu, 1, 1000, d.soLanMuaToiThieu), soThangSoSanh: int(v.soThangSoSanh, 1, 120, d.soThangSoSanh) };
}

/** Trung vị đơn giá (đồng). Số lần chẵn: trung bình hai số giữa, làm tròn nửa lên. Rỗng → null. */
export function medianPrice(prices: readonly bigint[]): bigint | null {
  if (prices.length === 0) return null;
  const s = [...prices].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid];
  const sum = s[mid - 1] + s[mid];
  return sum >= 0n ? (sum + 1n) / 2n : sum / 2n;
}

/** Phần vạn lệch có dấu của `price` so với `base` (cắt phần lẻ về 0). `base` ≤ 0 → null (không so được). */
export function deviationBp(price: bigint, base: bigint): number | null {
  if (base <= 0n) return null;
  return Number(((price - base) * 10_000n) / base);
}

export type FlagLevel = 'VANG' | 'DO';

/** Mức cờ theo phần vạn lệch: quá ngưỡng đỏ → DO, quá ngưỡng vàng → VANG, còn lại null. */
export function flagLevel(bp: number | null, config: PriceAnomalyConfig): FlagLevel | null {
  if (bp === null) return null;
  const a = Math.abs(bp);
  if (a > config.nguongDoPhanVan) return 'DO';
  if (a > config.nguongVangPhanVan) return 'VANG';
  return null;
}

const RANK: Record<FlagLevel, number> = { VANG: 1, DO: 2 };
/** Cờ nặng hơn trong hai cờ. */
export function worseFlag(a: FlagLevel | null, b: FlagLevel | null): FlagLevel | null {
  if (!a) return b;
  if (!b) return a;
  return RANK[a] >= RANK[b] ? a : b;
}

/** Ngày bắt đầu cửa sổ so sánh: lùi `months` tháng theo lịch (UTC); ngày 31 lùi vào tháng ngắn thì về ngày cuối tháng. */
export function windowStart(at: Date, months: number): Date {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth() - months;
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(at.getUTCDate(), lastDay)));
}

export interface PurchaseSample<T = unknown> {
  unitCost: bigint;
  /** Chứng từ gốc (đơn mua) để hiện cho người lập, người duyệt. */
  source: T;
}

export interface PriceCheck<T = unknown> {
  muc: FlagLevel | null;
  /** (a) So với trung vị các lần mua. `trungVi` null khi chưa đủ số lần mua tối thiểu. */
  soVoiTrungVi: { soLanMua: number; trungVi: bigint | null; lechPhanVan: number | null; muc: FlagLevel | null; chungTu: T[] };
  /** (b) So với đơn giá dự toán của dòng BOQ đã gắn; null khi không có. */
  soVoiDuToan: { donGiaDuToan: bigint; lechPhanVan: number | null; muc: FlagLevel | null } | null;
}

/** Kiểm một dòng. Trả null khi không có gì để so (không có lần mua nào và không có đơn giá dự toán). */
export function checkPrice<T>(price: bigint, samples: readonly PurchaseSample<T>[], estimatePrice: bigint | null, config: PriceAnomalyConfig): PriceCheck<T> | null {
  if (samples.length === 0 && estimatePrice === null) return null;
  const enough = samples.length >= config.soLanMuaToiThieu;
  const median = enough ? medianPrice(samples.map((s) => s.unitCost)) : null;
  const bpMedian = median === null ? null : deviationBp(price, median);
  const levelMedian = flagLevel(bpMedian, config);
  const bpEstimate = estimatePrice === null ? null : deviationBp(price, estimatePrice);
  const levelEstimate = flagLevel(bpEstimate, config);
  return {
    muc: worseFlag(levelMedian, levelEstimate),
    soVoiTrungVi: { soLanMua: samples.length, trungVi: median, lechPhanVan: bpMedian, muc: levelMedian, chungTu: samples.map((s) => s.source) },
    soVoiDuToan: estimatePrice === null ? null : { donGiaDuToan: estimatePrice, lechPhanVan: bpEstimate, muc: levelEstimate },
  };
}

/** Câu giải thích ngắn cho người lập, người duyệt (tiếng Việt, phần trăm hai chữ số lẻ dấu phẩy). */
export function describeCheck(c: PriceCheck, minSamples: number, months: number): string {
  const pct = (bp: number) => (bp === 0 ? 'bằng' : `${bp > 0 ? 'cao' : 'thấp'} hơn ${(Math.abs(bp) / 100).toFixed(2).replace('.', ',')}%`);
  const parts: string[] = [];
  const a = c.soVoiTrungVi;
  if (a.trungVi !== null && a.lechPhanVan !== null) parts.push(`${pct(a.lechPhanVan)} so với trung vị ${a.soLanMua} lần mua trong ${months} tháng`);
  else if (a.soLanMua > 0) parts.push(`mới có ${a.soLanMua} lần mua trong ${months} tháng, cần ít nhất ${minSamples} lần để so trung vị`);
  if (c.soVoiDuToan && c.soVoiDuToan.lechPhanVan !== null) parts.push(`${pct(c.soVoiDuToan.lechPhanVan)} so với đơn giá dự toán`);
  const head = c.muc === 'DO' ? 'Cờ đỏ: đơn giá ' : c.muc === 'VANG' ? 'Cờ vàng: đơn giá ' : 'Đơn giá ';
  return `${head}${parts.join('; ') || 'chưa có số liệu so sánh'}. Chỉ là cảnh báo, không chặn.`;
}
