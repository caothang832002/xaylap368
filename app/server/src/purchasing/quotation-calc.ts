// M9-9 (docs/58 mục E.2, E.3): hàm thuần cho cấu hình mua sắm (`muaSam`), số báo giá tối thiểu,
// hạn nhận báo giá, bảng so sánh có điểm tổng hợp theo trọng số cấu hình và cảnh báo khi chọn.
// - Tiền là số nguyên đồng (bigint); số lượng là số nguyên × 10.000; tỷ lệ và điểm chuẩn hóa theo thang 10.000 phần vạn.
// - Điểm tổng hợp chỉ để tham khảo, quyết định là của người chọn (docs/58 mục E.3).
import { lineAmount, roundMoney, sumMoney } from '../money/money.js';

export const PROCUREMENT_SETTING_KEY = 'muaSam';
export const SCORE_SCALE = 10_000;
const SCORE_SCALE_BI = 10_000n;
/** Điểm đánh giá nhà cung cấp tạm dùng (2,5/5 = 5.000/10.000) khi chưa nhà cung cấp được mời nào có đánh giá. */
export const NEUTRAL_SUPPLIER_SCORE = 5_000;

export interface MinQuoteThreshold {
  /** Giá trị ước tính TỪ mức này trở lên (số nguyên đồng dạng chuỗi) áp dụng số báo giá tối thiểu bên dưới. */
  tuGiaTri: string;
  /** Số báo giá hợp lệ tối thiểu (0 = không bắt buộc). */
  soBaoGiaToiThieu: number;
}

export interface ComparisonWeights {
  /** Trọng số giá (phần vạn), mặc định 6000 (60%). */
  giaPhanVan: number;
  /** Trọng số thời gian giao (phần vạn), mặc định 1500 (15%). */
  thoiGianGiaoPhanVan: number;
  /** Trọng số điều khoản thanh toán (phần vạn), mặc định 1000 (10%). */
  thanhToanPhanVan: number;
  /** Trọng số điểm đánh giá nhà cung cấp (phần vạn), mặc định 1500 (15%). */
  danhGiaNccPhanVan: number;
}

export interface SupplierCriterion {
  ma: string;
  ten: string;
}

export interface MandatoryInspectionConfig {
  /** Cảnh báo khi ghi sổ phiếu nhập chưa có biên bản kiểm nhận với vật tư thuộc diện hợp quy (PL-06). */
  vatTuHopQuy: boolean;
  /** Các nhóm vật tư (Material.group) cũng cảnh báo khi thiếu biên bản kiểm nhận. */
  nhomVatTu: string[];
}

export interface ProcurementConfig {
  soBaoGiaToiThieu: MinQuoteThreshold[];
  trongSoSoSanh: ComparisonWeights;
  tieuChiDanhGiaNcc: SupplierCriterion[];
  kiemNhanBatBuoc: MandatoryInspectionConfig;
}

/** Mặc định theo docs/58 mục E.2 (quy chế nội bộ, quản trị 368 sửa qua cấu hình muaSam). */
export const DEFAULT_PROCUREMENT_CONFIG: ProcurementConfig = {
  soBaoGiaToiThieu: [
    { tuGiaTri: '0', soBaoGiaToiThieu: 0 },
    { tuGiaTri: '50000000', soBaoGiaToiThieu: 3 },
  ],
  trongSoSoSanh: {
    giaPhanVan: 6000,
    thoiGianGiaoPhanVan: 1500,
    thanhToanPhanVan: 1000,
    danhGiaNccPhanVan: 1500,
  },
  tieuChiDanhGiaNcc: [
    { ma: 'CHAT_LUONG', ten: 'Chất lượng hàng' },
    { ma: 'HO_SO_CHUNG_TU', ten: 'Hồ sơ chứng từ' },
    { ma: 'PHUC_VU', ten: 'Phục vụ' },
  ],
  kiemNhanBatBuoc: {
    vatTuHopQuy: true,
    nhomVatTu: [],
  },
};

export function weightsSum(w: ComparisonWeights): number {
  return w.giaPhanVan + w.thoiGianGiaoPhanVan + w.thanhToanPhanVan + w.danhGiaNccPhanVan;
}

/** Chuẩn hóa cấu hình `muaSam` đọc từ AppSetting; dữ liệu hỏng thì về mặc định. */
export function procurementConfigFrom(value: unknown): ProcurementConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<ProcurementConfig>;

  const rawThresholds = Array.isArray(v.soBaoGiaToiThieu)
    ? v.soBaoGiaToiThieu
        .filter(
          (t) =>
            t &&
            /^\d+$/.test(String(t.tuGiaTri)) &&
            typeof t.soBaoGiaToiThieu === 'number' &&
            Number.isInteger(t.soBaoGiaToiThieu) &&
            t.soBaoGiaToiThieu >= 0 &&
            t.soBaoGiaToiThieu <= 100,
        )
        .map((t) => ({ tuGiaTri: String(t.tuGiaTri), soBaoGiaToiThieu: t.soBaoGiaToiThieu }))
    : [];
  const uniqueThresholds = new Set(rawThresholds.map((t) => t.tuGiaTri)).size === rawThresholds.length;
  const thresholds =
    rawThresholds.length > 0 && uniqueThresholds
      ? [...rawThresholds].sort((a, b) => (BigInt(a.tuGiaTri) < BigInt(b.tuGiaTri) ? -1 : BigInt(a.tuGiaTri) > BigInt(b.tuGiaTri) ? 1 : 0))
      : DEFAULT_PROCUREMENT_CONFIG.soBaoGiaToiThieu;

  const rw = v.trongSoSoSanh;
  const isBp = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= SCORE_SCALE;
  const weightsValid =
    rw &&
    isBp(rw.giaPhanVan) &&
    isBp(rw.thoiGianGiaoPhanVan) &&
    isBp(rw.thanhToanPhanVan) &&
    isBp(rw.danhGiaNccPhanVan) &&
    weightsSum(rw) === SCORE_SCALE;
  const trongSoSoSanh: ComparisonWeights = weightsValid
    ? {
        giaPhanVan: rw.giaPhanVan,
        thoiGianGiaoPhanVan: rw.thoiGianGiaoPhanVan,
        thanhToanPhanVan: rw.thanhToanPhanVan,
        danhGiaNccPhanVan: rw.danhGiaNccPhanVan,
      }
    : DEFAULT_PROCUREMENT_CONFIG.trongSoSoSanh;

  const rawCriteria = Array.isArray(v.tieuChiDanhGiaNcc)
    ? v.tieuChiDanhGiaNcc
        .filter((c) => c && typeof c.ma === 'string' && c.ma.trim().length > 0 && typeof c.ten === 'string' && c.ten.trim().length > 0)
        .map((c) => ({ ma: c.ma.trim(), ten: c.ten.trim() }))
    : [];
  const tieuChiDanhGiaNcc = rawCriteria.length > 0 ? rawCriteria : DEFAULT_PROCUREMENT_CONFIG.tieuChiDanhGiaNcc;

  const ki = v.kiemNhanBatBuoc;
  const kiemNhanBatBuoc: MandatoryInspectionConfig = {
    vatTuHopQuy: typeof ki?.vatTuHopQuy === 'boolean' ? ki.vatTuHopQuy : DEFAULT_PROCUREMENT_CONFIG.kiemNhanBatBuoc.vatTuHopQuy,
    nhomVatTu: Array.isArray(ki?.nhomVatTu) ? [...new Set(ki.nhomVatTu.filter((g): g is string => typeof g === 'string' && g.trim().length > 0).map((g) => g.trim()))] : DEFAULT_PROCUREMENT_CONFIG.kiemNhanBatBuoc.nhomVatTu,
  };

  return { soBaoGiaToiThieu: thresholds, trongSoSoSanh, tieuChiDanhGiaNcc, kiemNhanBatBuoc };
}

/** Số báo giá hợp lệ tối thiểu theo ngưỡng giá trị ước tính (mốc lớn nhất có `tuGiaTri <= estimatedValue`). */
export function minQuotesRequired(estimatedValue: bigint, config: ProcurementConfig): number {
  const sortedDesc = [...config.soBaoGiaToiThieu].sort((a, b) => (BigInt(b.tuGiaTri) > BigInt(a.tuGiaTri) ? 1 : BigInt(b.tuGiaTri) < BigInt(a.tuGiaTri) ? -1 : 0));
  const match = sortedDesc.find((t) => estimatedValue >= BigInt(t.tuGiaTri));
  return match ? match.soBaoGiaToiThieu : 0;
}

/** Báo giá bị coi là sau hạn nếu thời điểm hiện tại hoặc thời điểm nhận ghi trên báo giá vượt hạn nhận. */
export function isQuotationLate(deadline: Date, receivedAt: Date, now: Date): boolean {
  return now.getTime() > deadline.getTime() || receivedAt.getTime() > deadline.getTime();
}

/** Trung vị của một danh sách số nguyên (làm tròn nửa lên khi số phần tử chẵn). */
export function medianInt(values: readonly number[]): number {
  if (values.length === 0) return NEUTRAL_SUPPLIER_SCORE;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Number(roundMoney(BigInt(sorted[mid - 1]! + sorted[mid]!), 2n));
}

/** Điểm chuẩn hóa "nhỏ hơn tốt hơn" (giá, thời gian giao): thấp nhất = 10.000; khác = thấp nhất ÷ giá trị × 10.000. */
export function lowerBetterScore(value: bigint, minValue: bigint): number {
  if (value < 0n || minValue < 0n) return 0;
  if (minValue === 0n) return value === 0n ? SCORE_SCALE : 0;
  if (value === 0n) return SCORE_SCALE;
  return Number(roundMoney(minValue * SCORE_SCALE_BI, value));
}

/** Điểm chuẩn hóa "nhiều hơn tốt hơn" (số ngày được nợ): cao nhất = 10.000; khác = giá trị ÷ cao nhất × 10.000. */
export function higherBetterScore(value: number, maxValue: number): number {
  if (maxValue <= 0 || value <= 0) return 0;
  return Number(roundMoney(BigInt(value) * SCORE_SCALE_BI, BigInt(maxValue)));
}

/** Chuyển điểm đánh giá nhà cung cấp (thang 1..5, có thể có phần lẻ) sang thang 10.000: điểm ÷ 5 × 10.000. */
export function ratingToScore(ratingOutOfFive: number): number {
  const clamped = Math.max(0, Math.min(5, ratingOutOfFive));
  // Nhân 1000 để tránh sai số số thực nhỏ rồi làm tròn một lần qua roundMoney.
  const scaled = BigInt(Math.round(clamped * 1000));
  return Number(roundMoney(scaled * SCORE_SCALE_BI, 5000n));
}

/** Điểm tổng hợp (thang 10.000) = Σ (trọng số × điểm chuẩn hóa) ÷ 10.000, làm tròn một lần. */
export function compositeScore(
  scores: { gia: number; thoiGianGiao: number; thanhToan: number; danhGiaNcc: number },
  weights: ComparisonWeights,
): number {
  const num =
    BigInt(weights.giaPhanVan) * BigInt(scores.gia) +
    BigInt(weights.thoiGianGiaoPhanVan) * BigInt(scores.thoiGianGiao) +
    BigInt(weights.thanhToanPhanVan) * BigInt(scores.thanhToan) +
    BigInt(weights.danhGiaNccPhanVan) * BigInt(scores.danhGiaNcc);
  return Number(roundMoney(num, SCORE_SCALE_BI));
}

export interface CompareRequestLineInput {
  id: string;
  materialId: string;
  quantity: bigint;
  estimatedUnitCost: bigint | null;
}

export interface CompareQuotationLineInput {
  id: string;
  requestLineId: string;
  unitCost: bigint;
  availableQuantity: bigint;
  lineTotal: bigint;
  substituteNote: string | null;
}

export interface CompareQuotationInput {
  id: string;
  supplierId: string;
  revision: number;
  status: 'HOP_LE' | 'BI_LOAI';
  disqualifyReason: string | null;
  deliveryDays: number;
  paymentDays: number;
  paymentTerms: string | null;
  vatRateBp: number | null;
  subtotal: bigint;
  vatAmount: bigint;
  total: bigint;
  lines: readonly CompareQuotationLineInput[];
}

export interface LineQuotationScore {
  baoGiaId: string;
  dongBaoGiaId: string;
  nhaCungCapId: string;
  donGia: bigint;
  soLuongCungCap: bigint;
  thanhTien: bigint;
  duSoLuongYeuCau: boolean;
  vatTuThayThe: string | null;
  laGiaThapNhat: boolean;
  diemGia: number;
  diemThoiGianGiao: number;
  diemThanhToan: number;
  diemDanhGiaNcc: number;
  diemTongHop: number;
}

export interface ComparedLine {
  dongYeuCauId: string;
  vatTuId: string;
  soLuongYeuCau: bigint;
  giaThapNhat: bigint | null;
  baoGia: LineQuotationScore[];
}

export interface ComparedQuotation {
  baoGiaId: string;
  nhaCungCapId: string;
  phienBan: number;
  trangThai: 'HOP_LE' | 'BI_LOAI';
  lyDoLoai: string | null;
  duTatCaDong: boolean;
  duSoLuongMoiDong: boolean;
  tongTruocThue: bigint;
  tienThue: bigint;
  tong: bigint;
  /** Tổng quy về đúng số lượng yêu cầu (dùng để so sánh giá giữa các báo giá phủ đủ mọi dòng). */
  tongSoSanh: bigint | null;
  thoiGianGiaoNgay: number;
  soNgayNo: number;
  dieuKhoanThanhToan: string | null;
  laGiaThapNhat: boolean;
  diemGia: number | null;
  diemThoiGianGiao: number | null;
  diemThanhToan: number | null;
  diemDanhGiaNcc: number | null;
  danhGiaNccTuTrungVi: boolean;
  ghiChuDanhGiaNcc: string | null;
  diemTongHop: number | null;
}

export interface ComparisonWarning {
  ma: 'THIEU_BAO_GIA_TOI_THIEU' | 'KHONG_CHON_GIA_THAP_NHAT';
  noiDung: string;
}

export interface ComparisonResult {
  giaTriUocTinh: bigint;
  soBaoGiaHopLe: number;
  soBaoGiaToiThieu: number;
  thieuBaoGiaToiThieu: boolean;
  canhBaoThieuBaoGia: string | null;
  giaTongThapNhat: bigint | null;
  trongSo: ComparisonWeights;
  congThuc: string;
  dong: ComparedLine[];
  baoGia: ComparedQuotation[];
}

/**
 * Bảng so sánh báo giá (docs/58 mục E.3):
 * - Chỉ các báo giá bản mới nhất và `HOP_LE` tham gia đánh dấu giá thấp nhất và tính điểm.
 * - `supplierRatings`: điểm đánh giá trung bình gần nhất (thang 1..5) theo nhà cung cấp (M9-10 sẽ truyền từ SupplierEvaluation).
 *   Nhà cung cấp chưa có đánh giá thì lấy trung vị của các nhà cung cấp ĐƯỢC MỜI đã có đánh giá (chưa ai có thì dùng điểm trung tính 5.000/10.000 và ghi rõ).
 */
export function compareQuotations(params: {
  requestLines: readonly CompareRequestLineInput[];
  invitedSupplierIds: readonly string[];
  latestQuotations: readonly CompareQuotationInput[];
  config: ProcurementConfig;
  supplierRatings?: ReadonlyMap<string, number>;
}): ComparisonResult {
  const { requestLines, invitedSupplierIds, latestQuotations, config, supplierRatings } = params;
  const valid = latestQuotations.filter((q) => q.status === 'HOP_LE');

  // Điểm đánh giá nhà cung cấp (thang 10.000): nhà cung cấp chưa có đánh giá lấy trung vị của nhóm được mời có đánh giá.
  const ratedInvitedScores: number[] = [];
  if (supplierRatings) {
    for (const sid of new Set(invitedSupplierIds)) {
      const r = supplierRatings.get(sid);
      if (r !== undefined && Number.isFinite(r)) ratedInvitedScores.push(ratingToScore(r));
    }
  }
  const hasAnyInvitedRating = ratedInvitedScores.length > 0;
  const fallbackRatingScore = hasAnyInvitedRating ? medianInt(ratedInvitedScores) : NEUTRAL_SUPPLIER_SCORE;

  const supplierRatingScoreOf = (supplierId: string) => {
    const r = supplierRatings?.get(supplierId);
    if (r !== undefined && Number.isFinite(r)) {
      return { score: ratingToScore(r), fromMedian: false, note: null as string | null };
    }
    return {
      score: fallbackRatingScore,
      fromMedian: true,
      note: hasAnyInvitedRating
        ? `Chưa có đánh giá nhà cung cấp — lấy trung vị của các nhà cung cấp được mời (${fallbackRatingScore}/10.000).`
        : `Chưa có đánh giá nhà cung cấp — tạm dùng điểm trung tính (${NEUTRAL_SUPPLIER_SCORE}/10.000).`,
    };
  };

  // Điểm thời gian giao và điều khoản thanh toán giữa các báo giá hợp lệ.
  const minDeliveryDays = valid.length ? Math.min(...valid.map((q) => q.deliveryDays)) : 0;
  const maxPaymentDays = valid.length ? Math.max(...valid.map((q) => q.paymentDays)) : 0;

  const deliveryScoreByQuotation = new Map<string, number>();
  const paymentScoreByQuotation = new Map<string, number>();
  const ratingInfoByQuotation = new Map<string, { score: number; fromMedian: boolean; note: string | null }>();
  for (const q of valid) {
    deliveryScoreByQuotation.set(q.id, lowerBetterScore(BigInt(q.deliveryDays), BigInt(minDeliveryDays)));
    paymentScoreByQuotation.set(q.id, higherBetterScore(q.paymentDays, maxPaymentDays));
    ratingInfoByQuotation.set(q.id, supplierRatingScoreOf(q.supplierId));
  }

  // So sánh theo từng dòng yêu cầu.
  const comparedLines: ComparedLine[] = requestLines.map((rl) => {
    const entries = valid
      .map((q) => {
        const ql = q.lines.find((l) => l.requestLineId === rl.id);
        return ql ? { q, ql } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const minUnitCost = entries.length ? entries.reduce((m, e) => (e.ql.unitCost < m ? e.ql.unitCost : m), entries[0]!.ql.unitCost) : null;
    const scored: LineQuotationScore[] = entries.map(({ q, ql }) => {
      const diemGia = minUnitCost === null ? 0 : lowerBetterScore(ql.unitCost, minUnitCost);
      const diemThoiGianGiao = deliveryScoreByQuotation.get(q.id) ?? 0;
      const diemThanhToan = paymentScoreByQuotation.get(q.id) ?? 0;
      const diemDanhGiaNcc = ratingInfoByQuotation.get(q.id)?.score ?? fallbackRatingScore;
      return {
        baoGiaId: q.id,
        dongBaoGiaId: ql.id,
        nhaCungCapId: q.supplierId,
        donGia: ql.unitCost,
        soLuongCungCap: ql.availableQuantity,
        thanhTien: ql.lineTotal,
        duSoLuongYeuCau: ql.availableQuantity >= rl.quantity,
        vatTuThayThe: ql.substituteNote,
        laGiaThapNhat: minUnitCost !== null && ql.unitCost === minUnitCost,
        diemGia,
        diemThoiGianGiao,
        diemThanhToan,
        diemDanhGiaNcc,
        diemTongHop: compositeScore({ gia: diemGia, thoiGianGiao: diemThoiGianGiao, thanhToan: diemThanhToan, danhGiaNcc: diemDanhGiaNcc }, config.trongSoSoSanh),
      };
    });
    return { dongYeuCauId: rl.id, vatTuId: rl.materialId, soLuongYeuCau: rl.quantity, giaThapNhat: minUnitCost, baoGia: scored };
  });

  // Giá trị ước tính của yêu cầu báo giá: ưu tiên đơn giá ước tính ghi trên dòng, trống thì dùng đơn giá thấp nhất hợp lệ của dòng.
  const lineMinMap = new Map(comparedLines.map((l) => [l.dongYeuCauId, l.giaThapNhat]));
  const giaTriUocTinh = sumMoney(
    requestLines.map((rl) => {
      const refPrice = rl.estimatedUnitCost ?? lineMinMap.get(rl.id) ?? 0n;
      return lineAmount(rl.quantity, refPrice);
    }),
  );

  // So sánh tổng thể theo báo giá (dùng tổng quy về số lượng yêu cầu cho các báo giá phủ đủ mọi dòng).
  const reqLineIds = new Set(requestLines.map((l) => l.id));
  const comparisonTotalByQuotation = new Map<string, bigint | null>();
  const completeByQuotation = new Map<string, { allLines: boolean; allQty: boolean }>();
  for (const q of latestQuotations) {
    const byReq = new Map(q.lines.map((l) => [l.requestLineId, l]));
    const allLines = requestLines.length > 0 && [...reqLineIds].every((id) => byReq.has(id));
    const allQty = allLines && requestLines.every((rl) => (byReq.get(rl.id)?.availableQuantity ?? 0n) >= rl.quantity);
    completeByQuotation.set(q.id, { allLines, allQty });
    comparisonTotalByQuotation.set(
      q.id,
      allLines ? sumMoney(requestLines.map((rl) => lineAmount(rl.quantity, byReq.get(rl.id)!.unitCost))) : null,
    );
  }

  const validCompleteTotals = valid
    .map((q) => comparisonTotalByQuotation.get(q.id))
    .filter((t): t is bigint => t !== null);
  const minWholeTotal = validCompleteTotals.length ? validCompleteTotals.reduce((m, t) => (t < m ? t : m), validCompleteTotals[0]!) : null;

  const comparedQuotations: ComparedQuotation[] = latestQuotations.map((q) => {
    const comp = completeByQuotation.get(q.id)!;
    const tongSoSanh = comparisonTotalByQuotation.get(q.id) ?? null;
    if (q.status !== 'HOP_LE') {
      return {
        baoGiaId: q.id,
        nhaCungCapId: q.supplierId,
        phienBan: q.revision,
        trangThai: q.status,
        lyDoLoai: q.disqualifyReason,
        duTatCaDong: comp.allLines,
        duSoLuongMoiDong: comp.allQty,
        tongTruocThue: q.subtotal,
        tienThue: q.vatAmount,
        tong: q.total,
        tongSoSanh,
        thoiGianGiaoNgay: q.deliveryDays,
        soNgayNo: q.paymentDays,
        dieuKhoanThanhToan: q.paymentTerms,
        laGiaThapNhat: false,
        diemGia: null,
        diemThoiGianGiao: null,
        diemThanhToan: null,
        diemDanhGiaNcc: null,
        danhGiaNccTuTrungVi: false,
        ghiChuDanhGiaNcc: null,
        diemTongHop: null,
      };
    }

    let diemGia: number | null = null;
    if (tongSoSanh !== null && minWholeTotal !== null) {
      diemGia = lowerBetterScore(tongSoSanh, minWholeTotal);
    } else {
      // Báo giá không phủ hết các dòng: lấy trung bình điểm giá của các dòng mà báo giá có dự.
      const lineScores = comparedLines
        .map((cl) => cl.baoGia.find((b) => b.baoGiaId === q.id)?.diemGia)
        .filter((s): s is number => s !== undefined);
      if (lineScores.length > 0) {
        diemGia = Number(roundMoney(BigInt(lineScores.reduce((a, b) => a + b, 0)), BigInt(lineScores.length)));
      }
    }
    const diemThoiGianGiao = deliveryScoreByQuotation.get(q.id) ?? 0;
    const diemThanhToan = paymentScoreByQuotation.get(q.id) ?? 0;
    const ratingInfo = ratingInfoByQuotation.get(q.id) ?? { score: fallbackRatingScore, fromMedian: true, note: null };
    const diemTongHop =
      diemGia === null
        ? null
        : compositeScore({ gia: diemGia, thoiGianGiao: diemThoiGianGiao, thanhToan: diemThanhToan, danhGiaNcc: ratingInfo.score }, config.trongSoSoSanh);

    return {
      baoGiaId: q.id,
      nhaCungCapId: q.supplierId,
      phienBan: q.revision,
      trangThai: q.status,
      lyDoLoai: q.disqualifyReason,
      duTatCaDong: comp.allLines,
      duSoLuongMoiDong: comp.allQty,
      tongTruocThue: q.subtotal,
      tienThue: q.vatAmount,
      tong: q.total,
      tongSoSanh,
      thoiGianGiaoNgay: q.deliveryDays,
      soNgayNo: q.paymentDays,
      dieuKhoanThanhToan: q.paymentTerms,
      laGiaThapNhat: tongSoSanh !== null && minWholeTotal !== null && tongSoSanh === minWholeTotal,
      diemGia,
      diemThoiGianGiao,
      diemThanhToan,
      diemDanhGiaNcc: ratingInfo.score,
      danhGiaNccTuTrungVi: ratingInfo.fromMedian,
      ghiChuDanhGiaNcc: ratingInfo.note,
      diemTongHop,
    };
  });

  const soBaoGiaHopLe = valid.length;
  const soBaoGiaToiThieu = minQuotesRequired(giaTriUocTinh, config);
  const thieuBaoGiaToiThieu = soBaoGiaToiThieu > 0 && soBaoGiaHopLe < soBaoGiaToiThieu;
  const canhBaoThieuBaoGia = thieuBaoGiaToiThieu
    ? `Giá trị ước tính ${giaTriUocTinh.toString()} đồng cần tối thiểu ${soBaoGiaToiThieu} báo giá hợp lệ, hiện mới có ${soBaoGiaHopLe}. Chỉ cảnh báo, khi chọn bắt buộc ghi lý do.`
    : null;

  const w = config.trongSoSoSanh;
  const pct = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',')}%`;
  const congThuc = `Điểm tổng hợp (thang 10.000) = Giá (${pct(w.giaPhanVan)}) + Thời gian giao (${pct(w.thoiGianGiaoPhanVan)}) + Điều khoản thanh toán (${pct(w.thanhToanPhanVan)}) + Đánh giá nhà cung cấp (${pct(w.danhGiaNccPhanVan)}). Giá và thời gian giao: thấp nhất = 10.000, khác = thấp nhất ÷ giá trị × 10.000; thanh toán: số ngày được nợ ÷ lớn nhất × 10.000; đánh giá NCC: điểm ÷ 5 × 10.000 (chưa có đánh giá lấy trung vị nhóm được mời). Chỉ để tham khảo, quyết định là của người chọn.`;

  return {
    giaTriUocTinh,
    soBaoGiaHopLe,
    soBaoGiaToiThieu,
    thieuBaoGiaToiThieu,
    canhBaoThieuBaoGia,
    giaTongThapNhat: minWholeTotal,
    trongSo: config.trongSoSoSanh,
    congThuc,
    dong: comparedLines,
    baoGia: comparedQuotations,
  };
}

/**
 * Kiểm tra các trường hợp bắt buộc ghi lý do khi chọn báo giá (docs/58 mục E.2, E.3):
 * 1. Số báo giá hợp lệ ít hơn yêu cầu tối thiểu theo cấu hình `muaSam`.
 * 2. Không chọn giá thấp nhất hợp lệ (theo cả yêu cầu hoặc theo từng dòng).
 */
export function evaluateAwardWarnings(
  comparison: ComparisonResult,
  selection:
    | { mode: 'CA_YEU_CAU'; quotationId: string }
    | { mode: 'THEO_DONG'; lines: readonly { requestLineId: string; quotationId: string }[] },
): { batBuocLyDo: boolean; canhBao: ComparisonWarning[] } {
  const canhBao: ComparisonWarning[] = [];
  if (comparison.thieuBaoGiaToiThieu && comparison.canhBaoThieuBaoGia) {
    canhBao.push({ ma: 'THIEU_BAO_GIA_TOI_THIEU', noiDung: comparison.canhBaoThieuBaoGia });
  }
  if (selection.mode === 'CA_YEU_CAU') {
    const chosen = comparison.baoGia.find((b) => b.baoGiaId === selection.quotationId);
    if (chosen && !chosen.laGiaThapNhat && comparison.giaTongThapNhat !== null) {
      canhBao.push({
        ma: 'KHONG_CHON_GIA_THAP_NHAT',
        noiDung: `Báo giá được chọn có tổng so sánh ${chosen.tongSoSanh?.toString() ?? chosen.tongTruocThue.toString()} đồng, cao hơn giá thấp nhất hợp lệ (${comparison.giaTongThapNhat.toString()} đồng). Bắt buộc ghi lý do.`,
      });
    }
  } else {
    let notLowestCount = 0;
    for (const item of selection.lines) {
      const lineComp = comparison.dong.find((d) => d.dongYeuCauId === item.requestLineId);
      const chosenLine = lineComp?.baoGia.find((b) => b.baoGiaId === item.quotationId);
      if (lineComp && chosenLine && !chosenLine.laGiaThapNhat && lineComp.giaThapNhat !== null) {
        notLowestCount += 1;
      }
    }
    if (notLowestCount > 0) {
      canhBao.push({
        ma: 'KHONG_CHON_GIA_THAP_NHAT',
        noiDung: `Có ${notLowestCount} dòng không chọn đơn giá thấp nhất hợp lệ. Bắt buộc ghi lý do.`,
      });
    }
  }
  return { batBuocLyDo: canhBao.length > 0, canhBao };
}
