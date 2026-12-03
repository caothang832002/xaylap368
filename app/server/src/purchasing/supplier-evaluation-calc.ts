// M9-10 (docs/58 mục E.2, E.3, E.6 số 6): hàm thuần cho đánh giá nhà cung cấp và 5 chỉ số tự động (không lưu, tính khi xem).
// - Điểm tiêu chí nhập tay: số nguyên 1..5 theo danh sách tiêu chí cấu hình `muaSam.tieuChiDanhGiaNcc`.
// - Điểm trung bình lưu dạng số nguyên × 1.000 (1.000..5.000) để tránh sai số số thực; quy về thang 10.000 qua ratingToScore.
// - Tỷ lệ chỉ số tự động tính bằng số nguyên phần vạn (10.000 = 100%), làm tròn một lần bằng roundMoney; mẫu số = 0 thì trả null.
import { formatQuantity, lineAmount, roundMoney } from '../money/money.js';
import type { SupplierCriterion } from './quotation-calc.js';

const BP_SCALE = 10_000n;

/** Nhãn quý mặc định (ví dụ "2026-Q4"). */
export function defaultQuarterLabel(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
  return `${year}-Q${quarter}`;
}

export interface CriterionScoreEntry {
  ma: string;
  ten: string;
  diem: number;
}

/**
 * Kiểm tra điểm từng tiêu chí nhập tay (1–5) khớp với cấu hình `muaSam.tieuChiDanhGiaNcc`.
 * Trả danh sách điểm đã chuẩn hóa và điểm trung bình × 1.000 (số nguyên 1.000..5.000).
 */
export function validateEvaluationScores(
  criteria: readonly SupplierCriterion[],
  inputScores: readonly { ma: string; diem: number }[],
): { scores: CriterionScoreEntry[]; averageScoreThousandths: number; problems: string[] } {
  const problems: string[] = [];
  if (!criteria.length) {
    return { scores: [], averageScoreThousandths: 0, problems: ['Cấu hình mua sắm chưa có tiêu chí đánh giá nhà cung cấp.'] };
  }
  const allowed = new Map(criteria.map((c) => [c.ma, c]));
  const provided = new Map<string, number>();

  for (const s of inputScores) {
    if (!allowed.has(s.ma)) {
      problems.push(`Tiêu chí "${s.ma}" không có trong cấu hình đánh giá nhà cung cấp.`);
      continue;
    }
    if (provided.has(s.ma)) {
      problems.push(`Trùng điểm cho tiêu chí "${s.ma}".`);
      continue;
    }
    if (!Number.isInteger(s.diem) || s.diem < 1 || s.diem > 5) {
      problems.push(`Điểm của tiêu chí "${allowed.get(s.ma)!.ten}" phải là số nguyên từ 1 đến 5.`);
      continue;
    }
    provided.set(s.ma, s.diem);
  }

  for (const c of criteria) {
    if (!provided.has(c.ma)) {
      problems.push(`Thiếu điểm cho tiêu chí "${c.ten}" (${c.ma}).`);
    }
  }

  if (problems.length) return { scores: [], averageScoreThousandths: 0, problems };

  const scores: CriterionScoreEntry[] = criteria.map((c) => ({
    ma: c.ma,
    ten: c.ten,
    diem: provided.get(c.ma)!,
  }));
  const sum = scores.reduce((acc, s) => acc + BigInt(s.diem), 0n);
  const averageScoreThousandths = Number(roundMoney(sum * 1000n, BigInt(scores.length)));
  return { scores, averageScoreThousandths, problems: [] };
}

export interface DeliveryLineMetricInput {
  /** Ngày phiếu nhập đã ghi sổ (YYYY-MM-DD hoặc Date). */
  receiptDate: Date;
  /** Ngày giao dự kiến trên đơn mua; null = đơn mua không ghi hạn giao (không tính vào tỷ lệ đúng hạn). */
  orderExpectedDate: Date | null;
}

export interface InspectionLineMetricInput {
  inspectionId: string;
  deliveredQuantity: bigint;
  rejectedQuantity: bigint;
}

export interface InvoiceMetricInput {
  status: 'GIU_LAI' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
  /** Kết quả đối chiếu ba chiều gần nhất (`matchResult.khop`), nếu có. */
  matched: boolean | null;
}

export interface QuotationMetricInput {
  requestId: string;
  status: 'HOP_LE' | 'BI_LOAI';
  won: boolean;
}

export interface PriceComparisonLineMetricInput {
  requestQuantity: bigint;
  supplierUnitCost: bigint;
  lowestValidUnitCost: bigint;
}

export interface SupplierAutoMetrics {
  giaoDungHan: {
    soDungHan: number;
    tongSoLanGiao: number;
    /** Phần vạn (10.000 = 100%); null nếu chưa có dòng nhập nào gắn đơn mua có hạn giao dự kiến. */
    tyLePhanVan: number | null;
  };
  khongDatKiemNhan: {
    soLuongKhongDat: string;
    soLuongGiao: string;
    soBienBan: number;
    /** Phần vạn (10.000 = 100%); null nếu chưa có biên bản kiểm nhận nào. */
    tyLePhanVan: number | null;
  };
  hoaDonLechBaChieu: {
    soHoaDonLech: number;
    tongHoaDon: number;
    /** Phần vạn (10.000 = 100%); null nếu chưa có hóa đơn nhà cung cấp nào (không tính hóa đơn hủy). */
    tyLePhanVan: number | null;
  };
  baoGia: {
    soDaGui: number;
    soDaTrung: number;
    /** Phần vạn (10.000 = 100%); null nếu chưa gửi báo giá nào. */
    tyLeTrungPhanVan: number | null;
  };
  doLechGiaThapNhat: {
    /** Phần vạn so với tổng giá thấp nhất hợp lệ cùng yêu cầu (0 = đúng bằng giá thấp nhất, 1.000 = cao hơn 10%); null nếu chưa có dòng so sánh. */
    doLechPhanVan: number | null;
    soDongSoSanh: number;
  };
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Tính 5 chỉ số tự động của một nhà cung cấp từ dữ liệu gốc (không lưu, tính khi xem — docs/58 mục E.2):
 * 1. Tỷ lệ giao đúng hạn (dòng nhập có ngày phiếu nhập ≤ ngày giao dự kiến của đơn mua, theo số lần giao).
 * 2. Tỷ lệ không đạt khi kiểm nhận (số lượng không đạt ÷ số lượng giao).
 * 3. Tỷ lệ hóa đơn lệch đối chiếu ba chiều (M9-4).
 * 4. Số báo giá đã gửi – đã trúng.
 * 5. Độ lệch giá so với giá thấp nhất cùng yêu cầu.
 */
export function computeSupplierMetrics(input: {
  deliveryLines: readonly DeliveryLineMetricInput[];
  inspectionLines: readonly InspectionLineMetricInput[];
  invoices: readonly InvoiceMetricInput[];
  quotations: readonly QuotationMetricInput[];
  priceLines: readonly PriceComparisonLineMetricInput[];
}): SupplierAutoMetrics {
  // 1. Giao đúng hạn (theo số lần giao = số dòng nhập gắn đơn mua có ngày giao dự kiến).
  let tongSoLanGiao = 0;
  let soDungHan = 0;
  for (const d of input.deliveryLines) {
    if (!d.orderExpectedDate) continue;
    tongSoLanGiao += 1;
    if (isoDay(d.receiptDate) <= isoDay(d.orderExpectedDate)) soDungHan += 1;
  }
  const tyLeGiaoDungHan = tongSoLanGiao > 0 ? Number(roundMoney(BigInt(soDungHan) * BP_SCALE, BigInt(tongSoLanGiao))) : null;

  // 2. Không đạt khi kiểm nhận (tổng số lượng không đạt ÷ tổng số lượng giao).
  let tongGiao = 0n;
  let tongKhongDat = 0n;
  const inspectionIds = new Set<string>();
  for (const l of input.inspectionLines) {
    inspectionIds.add(l.inspectionId);
    tongGiao += l.deliveredQuantity;
    tongKhongDat += l.rejectedQuantity;
  }
  const tyLeKhongDat = tongGiao > 0n ? Number(roundMoney(tongKhongDat * BP_SCALE, tongGiao)) : null;

  // 3. Hóa đơn lệch đối chiếu ba chiều (bỏ qua hóa đơn đã hủy).
  const activeInvoices = input.invoices.filter((i) => i.status !== 'HUY');
  const tongHoaDon = activeInvoices.length;
  const soHoaDonLech = activeInvoices.filter((i) => i.status === 'GIU_LAI' || i.matched === false).length;
  const tyLeHoaDonLech = tongHoaDon > 0 ? Number(roundMoney(BigInt(soHoaDonLech) * BP_SCALE, BigInt(tongHoaDon))) : null;

  // 4. Báo giá đã gửi – đã trúng (mỗi yêu cầu báo giá tính 1 báo giá bản mới nhất).
  const soDaGui = input.quotations.length;
  const soDaTrung = input.quotations.filter((q) => q.won).length;
  const tyLeTrung = soDaGui > 0 ? Number(roundMoney(BigInt(soDaTrung) * BP_SCALE, BigInt(soDaGui))) : null;

  // 5. Độ lệch giá so với giá thấp nhất hợp lệ cùng yêu cầu (tính bằng tổng thành tiền quy về số lượng yêu cầu).
  let totalQuoted = 0n;
  let totalMin = 0n;
  let soDongSoSanh = 0;
  for (const p of input.priceLines) {
    if (p.lowestValidUnitCost <= 0n || p.requestQuantity <= 0n) continue;
    soDongSoSanh += 1;
    totalQuoted += lineAmount(p.requestQuantity, p.supplierUnitCost);
    totalMin += lineAmount(p.requestQuantity, p.lowestValidUnitCost);
  }
  const doLechPhanVan = totalMin > 0n ? Number(roundMoney((totalQuoted - totalMin) * BP_SCALE, totalMin)) : null;

  return {
    giaoDungHan: { soDungHan, tongSoLanGiao, tyLePhanVan: tyLeGiaoDungHan },
    khongDatKiemNhan: {
      soLuongKhongDat: formatQuantity(tongKhongDat),
      soLuongGiao: formatQuantity(tongGiao),
      soBienBan: inspectionIds.size,
      tyLePhanVan: tyLeKhongDat,
    },
    hoaDonLechBaChieu: { soHoaDonLech, tongHoaDon, tyLePhanVan: tyLeHoaDonLech },
    baoGia: { soDaGui, soDaTrung, tyLeTrungPhanVan: tyLeTrung },
    doLechGiaThapNhat: { doLechPhanVan, soDongSoSanh },
  };
}
