// M17-3 (docs/51 mục M17.4 "Giá dự thầu"; BID-02): hàm thuần tính giá dự thầu. Cấu trúc nội bộ đơn giản do phần mềm chọn để so phương án,
// KHÔNG phải cấu trúc dự toán của nhà nước (PL-51 — đề xuất, CHUA-DOI-CHIEU); màn hình phải ghi rõ điều này.
// - Đơn giá một dòng = Σ (hao phí × đơn giá) các thành phần, làm tròn nửa lên đến đồng (theo dòng).
// - Thành tiền dòng = khối lượng × đơn giá dòng, làm tròn nửa lên đến đồng (theo dòng).
// - Chi phí chung, dự phòng, lợi nhuận = tỷ lệ (phần vạn) × tổng chi phí trực tiếp, mỗi khoản làm tròn MỘT lần.
// - Tổng giá = tổng trực tiếp + ba khoản trên (+ thuế GTGT khi người lập bật, thuế suất nhập tay, làm tròn một lần).
// - Theo loại chi phí: thành tiền mỗi dòng chia cho các loại theo tỷ trọng (hao phí × đơn giá) bằng `allocate` để cộng các loại đúng bằng
//   thành tiền dòng (phần lẻ dồn vào loại lớn nhất).
// Không dùng số thực: hao phí lưu 6 chữ số lẻ (× 1.000.000), khối lượng 4 chữ số lẻ (× 10.000).
import { allocate, applyRate, QUANTITY_SCALE, roundMoney, sumMoney, type Money } from '../money/money.js';

export const COST_KINDS = ['VAT_LIEU', 'NHAN_CONG', 'MAY', 'VAN_CHUYEN', 'THAU_PHU', 'KHAC'] as const;
export type CostKind = (typeof COST_KINDS)[number];
export const PRICE_SOURCES = ['NHAP_TAY', 'GIA_MUA_GAN_NHAT', 'THUC_TE_CONG_TRINH', 'BANG_GIA_PHUONG_AN'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export const COST_KIND_LABELS: Record<CostKind, string> = {
  VAT_LIEU: 'Vật liệu',
  NHAN_CONG: 'Nhân công',
  MAY: 'Máy',
  VAN_CHUYEN: 'Vận chuyển',
  THAU_PHU: 'Thầu phụ',
  KHAC: 'Khác',
};

export const ESTIMATE_NOTE = 'Cách cộng giá dự thầu là cấu trúc nội bộ đơn giản do phần mềm chọn để so phương án; không phải cấu trúc dự toán xây dựng của nhà nước (PL-51).';

export const NORM_DECIMALS = 6;
export const NORM_SCALE = 1_000_000n;

const DECIMAL = /^(\d+)(?:[.,](\d+))?$/;

/** Chuỗi thập phân không âm → số nguyên × 10^decimals. Quá số chữ số lẻ cho phép thì trả null (không tự làm tròn hao phí, khối lượng). */
export function parseScaled(text: string, decimals: number): bigint | null {
  const m = DECIMAL.exec(text.trim());
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > decimals) return null;
  return BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

export function formatScaled(value: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  return `${value / scale}.${(value % scale).toString().padStart(decimals, '0')}`;
}

export interface CostInput {
  kind: CostKind;
  objectKey: string;
  /** Hao phí × 1.000.000. */
  norm: bigint;
  unitPrice: Money | null;
  priceSource: PriceSource;
}

export interface LineInput {
  code: string;
  /** Khối lượng × 10.000. */
  quantity: bigint;
  costs: readonly CostInput[];
}

export interface Rates {
  overheadBp: number | null;
  contingencyBp: number | null;
  profitBp: number | null;
  vatEnabled: boolean;
  vatRateBp: number | null;
}

export type PriceSheet = ReadonlyMap<string, Money>;
export const priceKey = (kind: CostKind, objectKey: string) => `${kind}|${objectKey}`;

/** Đơn giá dùng cho một thành phần: nguồn bảng giá phương án thì tra bảng (không có → null, coi như chưa có giá). */
export function effectivePrice(cost: CostInput, sheet: PriceSheet): Money | null {
  if (cost.priceSource === 'BANG_GIA_PHUONG_AN') return sheet.get(priceKey(cost.kind, cost.objectKey)) ?? null;
  return cost.unitPrice;
}

export interface LineResult {
  code: string;
  donGia: Money;
  thanhTien: Money;
  theoLoai: Record<CostKind, Money>;
  /** Thành phần chưa có đơn giá (tính như 0). */
  thieuGia: number;
}

const zeroKinds = (): Record<CostKind, Money> => ({ VAT_LIEU: 0n, NHAN_CONG: 0n, MAY: 0n, VAN_CHUYEN: 0n, THAU_PHU: 0n, KHAC: 0n });

export function lineResult(line: LineInput, sheet: PriceSheet): LineResult {
  const raw = zeroKinds();
  let missing = 0;
  for (const c of line.costs) {
    const price = effectivePrice(c, sheet);
    if (price === null) {
      missing += 1;
      continue;
    }
    raw[c.kind] += c.norm * price;
  }
  const rawTotal = sumMoney(Object.values(raw));
  const donGia = roundMoney(rawTotal, NORM_SCALE);
  const thanhTien = roundMoney(line.quantity * donGia, QUANTITY_SCALE);
  const theoLoai = zeroKinds();
  if (rawTotal > 0n && thanhTien !== 0n) {
    const weights = COST_KINDS.map((k) => raw[k]);
    const largest = weights.reduce((best, w, i) => (w > weights[best]! ? i : best), 0);
    allocate(thanhTien, weights, largest).forEach((v, i) => (theoLoai[COST_KINDS[i]!] = v));
  }
  return { code: line.code, donGia, thanhTien, theoLoai, thieuGia: missing };
}

export interface EstimateTotals {
  dong: LineResult[];
  tongTrucTiep: Money;
  theoLoai: Record<CostKind, Money>;
  chiPhiChung: Money;
  duPhong: Money;
  loiNhuan: Money;
  tongTruocThue: Money;
  thueGtgt: Money;
  tongGia: Money;
  thieuGia: number;
}

export function estimateTotals(lines: readonly LineInput[], sheet: PriceSheet, rates: Rates): EstimateTotals {
  const dong = lines.map((l) => lineResult(l, sheet));
  const tongTrucTiep = sumMoney(dong.map((d) => d.thanhTien));
  const theoLoai = zeroKinds();
  for (const d of dong) for (const k of COST_KINDS) theoLoai[k] += d.theoLoai[k];
  const chiPhiChung = applyRate(tongTrucTiep, rates.overheadBp ?? 0);
  const duPhong = applyRate(tongTrucTiep, rates.contingencyBp ?? 0);
  const loiNhuan = applyRate(tongTrucTiep, rates.profitBp ?? 0);
  const tongTruocThue = tongTrucTiep + chiPhiChung + duPhong + loiNhuan;
  const thueGtgt = rates.vatEnabled ? applyRate(tongTruocThue, rates.vatRateBp ?? 0) : 0n;
  return { dong, tongTrucTiep, theoLoai, chiPhiChung, duPhong, loiNhuan, tongTruocThue, thueGtgt, tongGia: tongTruocThue + thueGtgt, thieuGia: dong.reduce((s, d) => s + d.thieuGia, 0) };
}

export interface LineDiff {
  ma: string;
  /** Có ở phương án nào. */
  co: 'CA_HAI' | 'CHI_A' | 'CHI_B';
  donGiaA: Money | null;
  donGiaB: Money | null;
  thanhTienA: Money | null;
  thanhTienB: Money | null;
  chenhLech: Money;
}

/**
 * So sánh hai phương án (B − A): theo tổng, theo loại chi phí, theo từng dòng (ghép theo mã dòng). `dongChenh` chỉ gồm dòng có chênh
 * (đơn giá hoặc thành tiền khác, hoặc chỉ có ở một bên) — phần xuất "chênh tới dòng".
 */
export function compareEstimates(a: EstimateTotals, b: EstimateTotals) {
  const codes = [...new Set([...a.dong.map((d) => d.code), ...b.dong.map((d) => d.code)])];
  const byA = new Map(a.dong.map((d) => [d.code, d]));
  const byB = new Map(b.dong.map((d) => [d.code, d]));
  const dong: LineDiff[] = codes.map((ma) => {
    const x = byA.get(ma);
    const y = byB.get(ma);
    return { ma, co: x && y ? 'CA_HAI' : x ? 'CHI_A' : 'CHI_B', donGiaA: x?.donGia ?? null, donGiaB: y?.donGia ?? null, thanhTienA: x?.thanhTien ?? null, thanhTienB: y?.thanhTien ?? null, chenhLech: (y?.thanhTien ?? 0n) - (x?.thanhTien ?? 0n) };
  });
  const theoLoai = Object.fromEntries(COST_KINDS.map((k) => [k, { a: a.theoLoai[k], b: b.theoLoai[k], chenhLech: b.theoLoai[k] - a.theoLoai[k] }])) as Record<CostKind, { a: Money; b: Money; chenhLech: Money }>;
  const pick = (k: 'tongTrucTiep' | 'chiPhiChung' | 'duPhong' | 'loiNhuan' | 'tongTruocThue' | 'thueGtgt' | 'tongGia') => ({ a: a[k], b: b[k], chenhLech: b[k] - a[k] });
  return {
    tong: { tongTrucTiep: pick('tongTrucTiep'), chiPhiChung: pick('chiPhiChung'), duPhong: pick('duPhong'), loiNhuan: pick('loiNhuan'), tongTruocThue: pick('tongTruocThue'), thueGtgt: pick('thueGtgt'), tongGia: pick('tongGia') },
    theoLoai,
    dong,
    dongChenh: dong.filter((d) => d.co !== 'CA_HAI' || d.donGiaA !== d.donGiaB || d.thanhTienA !== d.thanhTienB),
  };
}

/** Tên phương án kế tiếp: A, B, …, Z, AA, AB… */
export function nextOptionName(existing: readonly string[]): string {
  const toNum = (s: string) => [...s].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
  const toName = (n: number): string => (n <= 0 ? '' : toName(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)));
  const max = existing.filter((s) => /^[A-Z]+$/.test(s)).reduce((m, s) => Math.max(m, toNum(s)), 0);
  return toName(max + 1);
}
