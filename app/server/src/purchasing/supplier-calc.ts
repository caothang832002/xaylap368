// M9-4 (docs/45 mục 2, 3; BUY-03): hàm thuần cho hóa đơn nhà cung cấp — đối chiếu ba chiều (hóa đơn – đơn mua – phiếu nhập),
// phân bổ tiền chi vào hóa đơn, công nợ và tuổi nợ nhà cung cấp.
// - Tiền là số nguyên đồng (bigint); số lượng là số nguyên × 10.000; tỷ lệ là phần vạn. Không qua số thực.
// - Thành tiền dòng hóa đơn = số lượng × đơn giá, làm tròn THEO DÒNG; thuế tính trên TỔNG trước thuế, làm tròn MỘT lần (đến đồng,
//   nửa lên — đơn mua không gắn hợp đồng nào trong hệ thống nên dùng cách làm tròn mặc định của module tiền, như M9-3).
// - Dung sai đối chiếu là CẤU HÌNH (`cau-hinh/mua-hang`), mặc định 0: hóa đơn phải không vượt hàng đã nhập và đúng giá đơn mua.
// - Đây là kiểm soát nội bộ chống thất thoát (đặc tả mục 3), KHÔNG phải quy tắc pháp lý.
import { formatQuantity, type Money } from '../money/money.js';
import { agingGroup, agingLabels } from '../cashflow/debt-calc.js';

export interface MatchTolerance {
  quantityBp: number;
  priceBp: number;
}

export interface MatchLineInput {
  lineId: string;
  orderLineId: string;
  materialName: string;
  /** Số lượng trên dòng hóa đơn này. */
  quantity: bigint;
  unitPrice: Money;
  /** Số đặt và đơn giá của dòng đơn mua. */
  ordered: bigint;
  orderUnitCost: Money;
  /** Số đã nhập kho (phiếu nhập đã ghi sổ) của dòng đơn mua. */
  received: bigint;
  /** Số đã lên các hóa đơn KHÁC còn hiệu lực và đã khớp (chờ duyệt, đã duyệt) của cùng dòng đơn mua. */
  invoicedOther: bigint;
  /** M12-6b: dòng hàng giao thẳng — `received` là số trên biên bản giao nhận đã xác nhận thay cho phiếu nhập kho. */
  direct?: boolean;
}

export type MatchIssueCode = 'VUOT_SO_LUONG_NHAP' | 'VUOT_SO_LUONG_DAT' | 'LECH_GIA';

export interface MatchLineResult {
  dongId: string;
  dongDonMuaId: string;
  soLuongHoaDon: string;
  luyKeHoaDon: string;
  soLuongDat: string;
  soLuongDaNhap: string;
  donGiaHoaDon: string;
  donGiaDonMua: string;
  khop: boolean;
  lech: { ma: MatchIssueCode; noiDung: string }[];
}

export interface MatchResult {
  khop: boolean;
  dungSai: { soLuongPhanVan: number; giaPhanVan: number };
  dong: MatchLineResult[];
}

/** Số lượng tối đa được lên hóa đơn so với một mốc (đã nhập, hoặc đã đặt) = mốc × (1 + dung sai), làm tròn xuống 4 chữ số lẻ. */
export function withTolerance(base: bigint, toleranceBp: number): bigint {
  return (base * BigInt(10_000 + toleranceBp)) / 10_000n;
}

const vnd = (value: Money) => `${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đồng`;

/**
 * Đối chiếu ba chiều. Với từng dòng hóa đơn:
 * - Lũy kế số lượng đã lên hóa đơn (các hóa đơn khác đã khớp + các dòng trước của hóa đơn này + dòng này) không vượt số ĐÃ NHẬP
 *   KHO, và không vượt số ĐẶT MUA, cộng dung sai số lượng.
 * - Đơn giá hóa đơn không lệch đơn giá đơn mua quá dung sai giá (cả cao hơn lẫn thấp hơn — thấp hơn cũng cần người xem lại vì
 *   có thể sai chủng loại hoặc sai dòng).
 * Hóa đơn ít hơn số đã nhập là bình thường (xuất hóa đơn từng phần), không coi là lệch.
 */
export function threeWayMatch(lines: readonly MatchLineInput[], tolerance: MatchTolerance): MatchResult {
  const own = new Map<string, bigint>();
  const results = lines.map((l): MatchLineResult => {
    const cumulative = l.invoicedOther + (own.get(l.orderLineId) ?? 0n) + l.quantity;
    own.set(l.orderLineId, (own.get(l.orderLineId) ?? 0n) + l.quantity);
    const issues: MatchLineResult['lech'] = [];
    const maxReceived = withTolerance(l.received, tolerance.quantityBp);
    if (cumulative > maxReceived) {
      issues.push({ ma: 'VUOT_SO_LUONG_NHAP', noiDung: `${l.materialName}: lũy kế hóa đơn ${formatQuantity(cumulative)} vượt ${l.direct ? 'số đã giao nhận tại công trình (biên bản giao nhận đã xác nhận)' : 'số đã nhập kho'} ${formatQuantity(l.received)}${tolerance.quantityBp ? ` (cho phép đến ${formatQuantity(maxReceived)})` : ''}.` });
    }
    const maxOrdered = withTolerance(l.ordered, tolerance.quantityBp);
    if (cumulative > maxOrdered) {
      issues.push({ ma: 'VUOT_SO_LUONG_DAT', noiDung: `${l.materialName}: lũy kế hóa đơn ${formatQuantity(cumulative)} vượt số đặt mua ${formatQuantity(l.ordered)}.` });
    }
    const diff = l.unitPrice > l.orderUnitCost ? l.unitPrice - l.orderUnitCost : l.orderUnitCost - l.unitPrice;
    if (diff * 10_000n > l.orderUnitCost * BigInt(tolerance.priceBp)) {
      issues.push({ ma: 'LECH_GIA', noiDung: `${l.materialName}: đơn giá hóa đơn ${vnd(l.unitPrice)} ${l.unitPrice > l.orderUnitCost ? 'cao' : 'thấp'} hơn đơn giá đơn mua ${vnd(l.orderUnitCost)}${tolerance.priceBp ? ' quá dung sai' : ''}.` });
    }
    return {
      dongId: l.lineId, dongDonMuaId: l.orderLineId, soLuongHoaDon: formatQuantity(l.quantity), luyKeHoaDon: formatQuantity(cumulative), soLuongDat: formatQuantity(l.ordered), soLuongDaNhap: formatQuantity(l.received),
      donGiaHoaDon: l.unitPrice.toString(), donGiaDonMua: l.orderUnitCost.toString(), khop: issues.length === 0, lech: issues,
    };
  });
  return { khop: results.every((r) => r.khop), dungSai: { soLuongPhanVan: tolerance.quantityBp, giaPhanVan: tolerance.priceBp }, dong: results };
}

export type SupplierInvoiceStatusValue = 'GIU_LAI' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';

export interface PayableInvoice {
  id: string;
  number: string;
  status: SupplierInvoiceStatusValue;
  supplierId: string;
  totalAmount: Money;
}

/**
 * Kiểm tra bộ phân bổ của một lần chi cho nhà cung cấp:
 * - chỉ phân bổ vào hóa đơn ĐÃ ĐƯỢC DUYỆT TRẢ của đúng nhà cung cấp (hóa đơn bị giữ, chờ duyệt, đã hủy thì chưa trả được);
 * - tổng phân bổ không vượt số tiền chi; tổng đã trả của một hóa đơn không vượt giá trị hóa đơn.
 * Phần chi chưa phân bổ là tiền trả trước cho nhà cung cấp.
 */
export function supplierAllocationProblems(args: {
  paymentAmount: Money;
  supplierId: string;
  proposed: readonly { invoiceId: string; amount: Money }[];
  invoices: ReadonlyMap<string, PayableInvoice>;
  /** Số các lần chi KHÁC (chưa hủy) đã phân bổ vào từng hóa đơn. */
  allocatedOther: ReadonlyMap<string, Money>;
}): string[] {
  const problems: string[] = [];
  const perInvoice = new Map<string, Money>();
  let total = 0n;
  args.proposed.forEach((p, i) => {
    const line = `Dòng phân bổ ${i + 1}`;
    if (p.amount <= 0n) problems.push(`${line}: số tiền phải lớn hơn 0.`);
    const invoice = args.invoices.get(p.invoiceId);
    if (!invoice || invoice.supplierId !== args.supplierId) {
      problems.push(`${line}: không tìm thấy hóa đơn của nhà cung cấp này trong dự án.`);
      return;
    }
    if (invoice.status !== 'DA_DUYET') {
      problems.push(`${line}: hóa đơn số ${invoice.number} ${invoice.status === 'GIU_LAI' ? 'đang bị giữ lại vì lệch đối chiếu ba chiều' : invoice.status === 'HUY' ? 'đã hủy' : 'chưa được duyệt trả'} nên chưa trả tiền được.`);
      return;
    }
    total += p.amount;
    perInvoice.set(invoice.id, (perInvoice.get(invoice.id) ?? 0n) + p.amount);
  });
  if (total > args.paymentAmount) problems.push(`Tổng phân bổ ${vnd(total)} vượt số tiền chi ${vnd(args.paymentAmount)}.`);
  for (const [invoiceId, amount] of perInvoice) {
    const invoice = args.invoices.get(invoiceId)!;
    const paid = (args.allocatedOther.get(invoiceId) ?? 0n) + amount;
    if (paid > invoice.totalAmount) problems.push(`Tổng đã trả cho hóa đơn số ${invoice.number} là ${vnd(paid)}, vượt giá trị hóa đơn ${vnd(invoice.totalAmount)}.`);
  }
  return problems;
}

export interface DebtInvoice {
  status: SupplierInvoiceStatusValue;
  amountBeforeTax: Money;
  totalAmount: Money;
  dueDate: Date | null;
  paid: Money;
}

export interface SupplierDebt {
  /** Giá trị hàng đã nhập kho theo giá đơn mua (chưa thuế). */
  hangDaNhap: Money;
  /** Hóa đơn còn hiệu lực (mọi trạng thái trừ hủy): trước thuế và sau thuế. */
  hoaDonTruocThue: Money;
  hoaDonTong: Money;
  hoaDonGiuLai: Money;
  hoaDonChoDuyet: Money;
  hoaDonDuocDuyetTra: Money;
  /** Hàng đã về kho nhưng chưa có hóa đơn (chưa thuế); không âm. */
  hangVeChuaHoaDon: Money;
  daChi: Money;
  daPhanBo: Money;
  /** Tiền đã chi chưa phân bổ vào hóa đơn nào: trả trước (tạm ứng) cho nhà cung cấp. */
  traTruoc: Money;
  /** Còn phải trả = hóa đơn được duyệt trả − đã phân bổ. Hóa đơn bị giữ, chờ duyệt chưa tính là nợ phải trả. */
  conPhaiTra: Money;
  /** Còn phải trả sau khi trừ tiền trả trước (âm là nhà cung cấp đang giữ tiền của 368). */
  conPhaiTraSauTraTruoc: Money;
  tuoiNo: Record<string, Money>;
}

/** Công nợ một nhà cung cấp (trong một dự án hoặc gộp nhiều dự án). Tuổi nợ theo HẠN THANH TOÁN của hóa đơn được duyệt trả. */
export function supplierDebt(args: { receivedValue: Money; invoices: readonly DebtInvoice[]; paid: Money; allocated: Money; today: Date; agingEdges: readonly number[] }): SupplierDebt {
  const live = args.invoices.filter((i) => i.status !== 'HUY');
  const sum = (rows: readonly DebtInvoice[], pick: (i: DebtInvoice) => Money) => rows.reduce((a, i) => a + pick(i), 0n);
  const approved = live.filter((i) => i.status === 'DA_DUYET');
  const beforeTax = sum(live, (i) => i.amountBeforeTax);
  const aging: Record<string, Money> = { CHUA_CO_HAN: 0n, CHUA_DEN_HAN: 0n };
  for (const label of agingLabels(args.agingEdges)) aging[label] = 0n;
  for (const invoice of approved) {
    const remaining = invoice.totalAmount - invoice.paid;
    if (remaining <= 0n) continue;
    aging[agingGroup(invoice.dueDate, args.today, args.agingEdges).nhom] += remaining;
  }
  const payable = sum(approved, (i) => i.totalAmount) - args.allocated;
  const prepaid = args.paid - args.allocated;
  return {
    hangDaNhap: args.receivedValue,
    hoaDonTruocThue: beforeTax,
    hoaDonTong: sum(live, (i) => i.totalAmount),
    hoaDonGiuLai: sum(live.filter((i) => i.status === 'GIU_LAI'), (i) => i.totalAmount),
    hoaDonChoDuyet: sum(live.filter((i) => i.status === 'CHO_DUYET'), (i) => i.totalAmount),
    hoaDonDuocDuyetTra: sum(approved, (i) => i.totalAmount),
    hangVeChuaHoaDon: args.receivedValue > beforeTax ? args.receivedValue - beforeTax : 0n,
    daChi: args.paid,
    daPhanBo: args.allocated,
    traTruoc: prepaid,
    conPhaiTra: payable,
    conPhaiTraSauTraTruoc: payable - prepaid,
    tuoiNo: aging,
  };
}

/**
 * Khoản khấu trừ vật tư cấp hộ của một phiếu xuất cho thầu phụ = giá trị xuất kho − giá trị đã hoàn lại kho; không âm.
 * (docs/45 mục 6 bài 6.)
 */
export function suppliedDeductionAmount(issuedValue: Money, returnedValue: Money): Money {
  return issuedValue > returnedValue ? issuedValue - returnedValue : 0n;
}
