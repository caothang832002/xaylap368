// M9-3 (docs/45 mục 2, 3): hàm thuần cho đề xuất vật tư và đơn mua — tiền đơn mua, bậc duyệt theo hạn mức, số còn được mua,
// số còn được nhận, gợi ý gộp đề xuất, cảnh báo giá mua lệch so với lần mua trước.
// - Tiền là số nguyên đồng; số lượng là số nguyên × 10.000. Không qua số thực.
// - Thành tiền dòng = số lượng × đơn giá, làm tròn THEO DÒNG; thuế GTGT tính trên TỔNG trước thuế, làm tròn MỘT lần. Đơn mua
//   không gắn hợp đồng nào trong hệ thống nên dùng cách làm tròn mặc định của module tiền (đến đồng, nửa lên).
// - Hạn mức duyệt, dung sai nhận hàng, ngưỡng lệch giá là CẤU HÌNH (docs/45 mục 3); số mặc định dưới đây do phiên tự động tạm
//   đặt, chờ quy chế của 368.
import { applyRate, lineAmount, sumMoney } from '../money/money.js';

export const PURCHASING_SETTING_KEY = 'MUA_HANG_CAU_HINH';

export interface ApprovalTier {
  /** Đơn có tổng sau thuế ĐẾN mức này (đồng) do các vai trò bên dưới duyệt; null = không giới hạn (bậc cuối). */
  denGiaTri: string | null;
  vaiTro: string[];
}

export interface PurchasingConfig {
  bacDuyet: ApprovalTier[];
  /** Cho nhận vượt số lượng đặt bao nhiêu phần vạn (0 = không cho vượt). */
  dungSaiNhanVuotPhanVan: number;
  /** Đơn giá lệch quá ngưỡng này (phần vạn) so với lần mua gần nhất thì gợi ý xem lại. */
  nguongLechGiaPhanVan: number;
  /** M9-4, đối chiếu ba chiều: lũy kế số lượng trên hóa đơn được vượt số đã nhập kho bao nhiêu phần vạn (0 = phải không vượt). */
  dungSaiHoaDonSoLuongPhanVan: number;
  /** M9-4, đối chiếu ba chiều: đơn giá trên hóa đơn được lệch đơn giá đơn mua bao nhiêu phần vạn (0 = phải đúng bằng). */
  dungSaiHoaDonGiaPhanVan: number;
  /** GY-0041b: bật cờ đỏ khi đơn mua có dấu hiệu bị chia nhỏ để né hạn mức (chỉ cảnh báo). */
  canhBaoChiaNho: boolean;
  /** GY-0041b: cộng các đơn cùng nhà cung cấp có ngày cách nhau không quá số ngày này. */
  chiaNhoSoNgay: number;
  /** GY-0041b: mức tiền so sánh (đồng, sau thuế); null = theo các mức của bảng hạn mức duyệt đơn mua đang hiệu lực. */
  chiaNhoMucTien: string | null;
}

export const DEFAULT_PURCHASING_CONFIG: PurchasingConfig = {
  bacDuyet: [
    { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] },
    { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] },
  ],
  dungSaiNhanVuotPhanVan: 0,
  nguongLechGiaPhanVan: 1000,
  dungSaiHoaDonSoLuongPhanVan: 0,
  dungSaiHoaDonGiaPhanVan: 0,
  canhBaoChiaNho: true,
  chiaNhoSoNgay: 30,
  chiaNhoMucTien: null,
};

/** Chuẩn hóa cấu hình đọc từ CSDL; dữ liệu hỏng thì về mặc định (đóng khi không chắc: không tự nới hạn mức). */
export function purchasingConfigFrom(value: unknown): PurchasingConfig {
  const v = (value ?? {}) as Partial<PurchasingConfig>;
  const tiers = Array.isArray(v.bacDuyet)
    ? v.bacDuyet.filter((t) => t && (t.denGiaTri === null || /^\d+$/.test(String(t.denGiaTri))) && Array.isArray(t.vaiTro) && t.vaiTro.length > 0).map((t) => ({ denGiaTri: t.denGiaTri === null ? null : String(t.denGiaTri), vaiTro: t.vaiTro.map(String) }))
    : [];
  const sorted = [...tiers].sort((a, b) => (a.denGiaTri === null ? 1 : b.denGiaTri === null ? -1 : BigInt(a.denGiaTri) < BigInt(b.denGiaTri) ? -1 : 1));
  const valid = sorted.length > 0 && sorted.at(-1)!.denGiaTri === null && sorted.filter((t) => t.denGiaTri === null).length === 1;
  const bp = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : fallback);
  return {
    bacDuyet: valid ? sorted : DEFAULT_PURCHASING_CONFIG.bacDuyet,
    dungSaiNhanVuotPhanVan: bp(v.dungSaiNhanVuotPhanVan, DEFAULT_PURCHASING_CONFIG.dungSaiNhanVuotPhanVan),
    nguongLechGiaPhanVan: bp(v.nguongLechGiaPhanVan, DEFAULT_PURCHASING_CONFIG.nguongLechGiaPhanVan),
    dungSaiHoaDonSoLuongPhanVan: bp(v.dungSaiHoaDonSoLuongPhanVan, DEFAULT_PURCHASING_CONFIG.dungSaiHoaDonSoLuongPhanVan),
    dungSaiHoaDonGiaPhanVan: bp(v.dungSaiHoaDonGiaPhanVan, DEFAULT_PURCHASING_CONFIG.dungSaiHoaDonGiaPhanVan),
    canhBaoChiaNho: typeof v.canhBaoChiaNho === 'boolean' ? v.canhBaoChiaNho : DEFAULT_PURCHASING_CONFIG.canhBaoChiaNho,
    chiaNhoSoNgay: typeof v.chiaNhoSoNgay === 'number' && Number.isInteger(v.chiaNhoSoNgay) && v.chiaNhoSoNgay >= 1 && v.chiaNhoSoNgay <= 366 ? v.chiaNhoSoNgay : DEFAULT_PURCHASING_CONFIG.chiaNhoSoNgay,
    chiaNhoMucTien: typeof v.chiaNhoMucTien === 'string' && /^[1-9]\d*$/.test(v.chiaNhoMucTien) ? v.chiaNhoMucTien : DEFAULT_PURCHASING_CONFIG.chiaNhoMucTien,
  };
}

/** Bậc duyệt của một đơn theo tổng sau thuế: bậc đầu tiên có mức ≥ tổng. */
export function approvalTier(total: bigint, config: PurchasingConfig): ApprovalTier {
  return config.bacDuyet.find((t) => t.denGiaTri === null || total <= BigInt(t.denGiaTri)) ?? config.bacDuyet.at(-1)!;
}

export interface OrderTotals {
  lineTotals: bigint[];
  subtotal: bigint;
  vatAmount: bigint;
  total: bigint;
}

export function orderTotals(lines: readonly { quantity: bigint; unitCost: bigint }[], vatRateBp: number | null): OrderTotals {
  const lineTotals = lines.map((l) => lineAmount(l.quantity, l.unitCost));
  const subtotal = sumMoney(lineTotals);
  const vatAmount = vatRateBp === null ? 0n : applyRate(subtotal, vatRateBp);
  return { lineTotals, subtotal, vatAmount, total: subtotal + vatAmount };
}

export type OrderStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_DONG' | 'HUY';

/**
 * Số lượng một dòng đơn mua "chiếm" của dòng đề xuất: đơn đã hủy không chiếm; đơn đã đóng (giao thiếu, không giao nữa) chỉ
 * chiếm phần đã nhận, phần còn lại trả về đề xuất để mua ở đơn khác; đơn còn lại chiếm đủ số đặt.
 */
export function committedQuantity(order: { status: OrderStatus }, ordered: bigint, received: bigint): bigint {
  if (order.status === 'HUY') return 0n;
  if (order.status === 'DA_DONG') return received < ordered ? received : ordered;
  return ordered;
}

/** Nhận tối đa cho một dòng đơn mua = số đặt × (1 + dung sai), làm tròn xuống đến 4 chữ số lẻ. */
export function maxReceivable(ordered: bigint, toleranceBp: number): bigint {
  return (ordered * BigInt(10_000 + toleranceBp)) / 10_000n;
}

export interface PriceHistory {
  unitCost: bigint;
  orderNumber: string;
  date: Date;
}

/** Gợi ý (không chặn): đơn giá lệch quá ngưỡng so với lần mua gần nhất của cùng vật tư. Trả phần vạn có dấu, hoặc null. */
export function priceDeviationBp(unitCost: bigint, previous: bigint, thresholdBp: number): number | null {
  if (previous <= 0n) return null;
  const deviation = Number(((unitCost - previous) * 10_000n) / previous);
  return Math.abs(deviation) > thresholdBp ? deviation : null;
}

export interface OpenRequisitionLine {
  lineId: string;
  materialId: string;
  remaining: bigint;
  neededDate: Date | null;
}

/** Gợi ý gộp đề xuất: các dòng đề xuất đã duyệt còn chưa mua, gộp theo vật tư; ngày cần là ngày sớm nhất. Chỉ là gợi ý. */
export function groupOpenLines(lines: readonly OpenRequisitionLine[]): { materialId: string; total: bigint; earliestNeeded: Date | null; lineIds: string[] }[] {
  const groups = new Map<string, { materialId: string; total: bigint; earliestNeeded: Date | null; lineIds: string[] }>();
  for (const l of lines) {
    if (l.remaining <= 0n) continue;
    const g = groups.get(l.materialId) ?? { materialId: l.materialId, total: 0n, earliestNeeded: null, lineIds: [] };
    g.total += l.remaining;
    if (l.neededDate && (!g.earliestNeeded || l.neededDate < g.earliestNeeded)) g.earliestNeeded = l.neededDate;
    g.lineIds.push(l.lineId);
    groups.set(l.materialId, g);
  }
  return [...groups.values()];
}
