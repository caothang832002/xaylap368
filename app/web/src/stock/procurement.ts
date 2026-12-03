// M9-11 (docs/58 mục E.2, E.3, E.4, E.5; PL-06): kiểu dữ liệu và hàm thuần cho màn hình mua sắm mở rộng —
// yêu cầu báo giá, báo giá, bảng so sánh và chọn → đơn mua nháp; biên bản kiểm nhận hàng về và phiếu trả nhà cung cấp;
// đánh giá nhà cung cấp và 5 chỉ số tự động.
// Giao diện KHÔNG tự tính tiền, tổng, điểm tổng hợp hay chỉ số tự động — chỉ kiểm dạng nhập và gửi máy chủ.
import type { Tone } from '../components/ui';
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { formatQuantity } from '../format';
import { optionalRateBp, requiredMoney, requiredQuantity, type OpenRequisitionLine, type Voucher } from './model';

// ---------------------------------------------------------------- Nhãn và màu trạng thái

export type QuotationRequestStatus = 'NHAP' | 'DA_GUI' | 'DONG_NHAN' | 'DA_CHON' | 'HUY';
export const RFQ_STATUS_LABELS: Record<QuotationRequestStatus, string> = {
  NHAP: 'Nháp',
  DA_GUI: 'Đã gửi',
  DONG_NHAN: 'Đã đóng nhận',
  DA_CHON: 'Đã chọn',
  HUY: 'Đã hủy',
};
export const RFQ_STATUS_TONE: Record<QuotationRequestStatus, Tone> = {
  NHAP: 'nhap',
  DA_GUI: 'cho',
  DONG_NHAN: 'tin',
  DA_CHON: 'dat',
  HUY: 'nhap',
};

export const QUOTATION_STATUS_LABELS: Record<'HOP_LE' | 'BI_LOAI', string> = {
  HOP_LE: 'Hợp lệ',
  BI_LOAI: 'Bị loại',
};
export const QUOTATION_STATUS_TONE: Record<'HOP_LE' | 'BI_LOAI', Tone> = {
  HOP_LE: 'dat',
  BI_LOAI: 'loi',
};

export const INVITE_CHANNEL_LABELS: Record<'CONG_NHA_CUNG_CAP' | 'NGOAI_PHAN_MEM', string> = {
  CONG_NHA_CUNG_CAP: 'Cổng nhà cung cấp',
  NGOAI_PHAN_MEM: 'Ngoài phần mềm',
};

export type InspectionOverallResult = 'DAT' | 'DAT_MOT_PHAN' | 'KHONG_DAT';
export const INSPECTION_RESULT_LABELS: Record<InspectionOverallResult, string> = {
  DAT: 'Đạt',
  DAT_MOT_PHAN: 'Đạt một phần',
  KHONG_DAT: 'Không đạt',
};
export const INSPECTION_RESULT_TONE: Record<InspectionOverallResult, Tone> = {
  DAT: 'dat',
  DAT_MOT_PHAN: 'cho',
  KHONG_DAT: 'loi',
};

export type InspectionRejectReason = 'SAI_QUY_CACH' | 'HU_HONG' | 'THIEU_CHUNG_TU' | 'KHAC';
export const INSPECTION_REJECT_REASON_LABELS: Record<InspectionRejectReason, string> = {
  SAI_QUY_CACH: 'Sai quy cách',
  HU_HONG: 'Hư hỏng',
  THIEU_CHUNG_TU: 'Thiếu chứng từ',
  KHAC: 'Lý do khác',
};

export type InspectionQualityStatus = 'DAT' | 'KHONG_DAT' | 'CHUA_KIEM';
export const INSPECTION_QUALITY_LABELS: Record<InspectionQualityStatus, string> = {
  DAT: 'Đạt',
  KHONG_DAT: 'Không đạt',
  CHUA_KIEM: 'Chờ thí nghiệm',
};
export const INSPECTION_QUALITY_TONE: Record<InspectionQualityStatus, Tone> = {
  DAT: 'dat',
  KHONG_DAT: 'loi',
  CHUA_KIEM: 'cho',
};

export const EVALUATION_SCOPE_LABELS: Record<'THEO_KY' | 'THEO_DON_MUA', string> = {
  THEO_KY: 'Theo kỳ',
  THEO_DON_MUA: 'Theo đơn mua đã đóng',
};

// ---------------------------------------------------------------- Kiểu dữ liệu Báo giá (M9-9)

export interface QuotationRequestHeader {
  id: string;
  projectId: string | null;
  muaChungCongTy: boolean;
  so: string;
  trangThai: QuotationRequestStatus;
  ngay: string;
  hanNhan: string;
  daQuaHan: boolean;
  noiGiao: string | null;
  nguoiLapId: string | null;
  lapLuc: string;
  soDong: number;
  soNccMoi: number;
  soBaoGia: number;
}

export interface QuotationRequestLine {
  id: string;
  projectId: string;
  dongDeXuatId: string;
  deXuatId: string | null;
  soDeXuat: string | null;
  vatTuId: string;
  maVatTu: string;
  tenVatTu: string;
  donVi: string;
  soLuong: string;
  ngayCan: string | null;
  donGiaUocTinh: string | null;
  thanhTienUocTinh: string | null;
  ghiChu: string | null;
}

export interface QuotationInvite {
  id: string;
  nhaCungCapId: string;
  maNhaCungCap: string;
  tenNhaCungCap: string;
  kenh: 'CONG_NHA_CUNG_CAP' | 'NGOAI_PHAN_MEM';
  guiLuc: string | null;
  ghiChu: string | null;
  soPhienBanBaoGia: number;
}

export interface QuotationLineView {
  id: string;
  dongYeuCauId: string;
  projectId: string;
  vatTuId: string | null;
  maVatTu: string;
  tenVatTu: string;
  donVi: string;
  soLuongCungCap: string;
  donGia: string | null;
  thanhTien: string | null;
  vatTuThayThe: string | null;
  ghiChu: string | null;
}

export interface QuotationView {
  id: string;
  yeuCauId: string;
  projectId: string | null;
  nhaCungCapId: string;
  maNhaCungCap: string;
  tenNhaCungCap: string;
  phienBan: number;
  laBanMoiNhat: boolean;
  ngayNhan: string;
  hieuLucDen: string | null;
  thueSuatPhanVan: number | null;
  dieuKhoanThanhToan: string | null;
  soNgayNo: number;
  thoiGianGiaoNgay: number;
  tongTruocThue: string | null;
  tienThue: string | null;
  tong: string | null;
  ghiChu: string | null;
  trangThai: 'HOP_LE' | 'BI_LOAI';
  lyDoLoai: string | null;
  nguoiNhapId: string | null;
  taoLuc: string;
  daCheGia: boolean;
  dong: QuotationLineView[];
}

export interface QuotationAwardView {
  id: string;
  cachChon: 'CA_YEU_CAU' | 'THEO_DONG';
  lyDo: string | null;
  canhBao: { ma: string; noiDung: string }[];
  nguoiChonId: string | null;
  chonLuc: string;
  dong: { dongYeuCauId: string; baoGiaId: string; dongBaoGiaId: string; soLuong: string; donMuaId: string }[];
  donMua: { id: string; projectId: string; so: string; trangThai: string; nhaCungCapId: string; nhaCungCap: string; baoGiaId: string | null; tong: string | null }[];
}

export interface QuotationRequestDetail {
  id: string;
  projectId: string | null;
  muaChungCongTy: boolean;
  so: string;
  trangThai: QuotationRequestStatus;
  ngay: string;
  hanNhan: string;
  daQuaHan: boolean;
  noiGiao: string | null;
  dieuKienGiao: string | null;
  ghiChu: string | null;
  daCheGia: boolean;
  nguoiLapId: string | null;
  lapLuc: string;
  guiLuc: string | null;
  dongNhanLuc: string | null;
  nguoiHuyId: string | null;
  huyLuc: string | null;
  lyDoHuy: string | null;
  dong: QuotationRequestLine[];
  nhaCungCapMoi: QuotationInvite[];
  baoGiaMoiNhat: QuotationView[];
  quyetDinhChon: QuotationAwardView | null;
}

export interface ComparedQuotationCol {
  baoGiaId: string;
  nhaCungCapId: string;
  maNhaCungCap: string;
  tenNhaCungCap: string;
  phienBan: number;
  trangThai: 'HOP_LE' | 'BI_LOAI';
  lyDoLoai: string | null;
  duTatCaDong: boolean;
  duSoLuongMoiDong: boolean;
  tongTruocThue: string | null;
  tienThue: string | null;
  tong: string | null;
  tongSoSanh: string | null;
  thoiGianGiaoNgay: number;
  soNgayNo: number;
  dieuKhoanThanhToan: string | null;
  laGiaThapNhat: boolean | null;
  diemGia: number | null;
  diemThoiGianGiao: number | null;
  diemThanhToan: number | null;
  diemDanhGiaNcc: number | null;
  danhGiaNccTuTrungVi: boolean;
  ghiChuDanhGiaNcc: string | null;
  diemTongHop: number | null;
}

export interface ComparedLineCell {
  baoGiaId: string;
  dongBaoGiaId: string;
  nhaCungCapId: string;
  tenNhaCungCap: string;
  soLuongCungCap: string;
  duSoLuongYeuCau: boolean;
  vatTuThayThe: string | null;
  donGia: string | null;
  thanhTien: string | null;
  laGiaThapNhat: boolean | null;
  diemGia: number | null;
  diemThoiGianGiao: number;
  diemThanhToan: number;
  diemDanhGiaNcc: number;
  diemTongHop: number | null;
}

export interface QuotationComparison {
  yeuCauId: string;
  soYeuCau: string;
  projectId: string | null;
  trangThai: QuotationRequestStatus;
  daCheGia: boolean;
  giaTriUocTinh: string | null;
  soBaoGiaHopLe: number;
  soBaoGiaToiThieu: number;
  thieuBaoGiaToiThieu: boolean;
  canhBaoThieuBaoGia: string | null;
  giaTongThapNhat: string | null;
  trongSo: {
    giaPhanVan: number;
    thoiGianGiaoPhanVan: number;
    thanhToanPhanVan: number;
    danhGiaNccPhanVan: number;
  };
  congThuc: string;
  baoGia: ComparedQuotationCol[];
  dong: {
    dongYeuCauId: string;
    vatTuId: string;
    maVatTu: string;
    tenVatTu: string;
    donVi: string;
    soLuongYeuCau: string;
    giaThapNhat: string | null;
    baoGia: ComparedLineCell[];
  }[];
}

// ---------------------------------------------------------------- Kiểu dữ liệu Kiểm nhận (M9-10)

export interface ReceiptInspectionLineView {
  id: string;
  dongPhieuNhapId: string;
  vatTuId: string;
  maVatTu: string;
  tenVatTu: string;
  donVi: string;
  soLuongGiao: string;
  soLuongDat: string;
  soLuongKhongDat: string;
  soLuongDaLapTra: string;
  soLuongConPhaiTra: string;
  lyDoKhongDat: InspectionRejectReason | null;
  ghiChuKhongDat: string | null;
  tinhTrangBaoBi: string | null;
  chatLuong: InspectionQualityStatus;
  hoSoVatLieuId: string | null;
  hoSoVatLieu: { id: string; so: string; soLo: string | null; ketQuaThiNghiem: string | null; daHuy: boolean } | null;
  ghiChu: string | null;
}

export interface ReceiptInspectionDetail {
  id: string;
  projectId: string | null;
  khoId: string;
  so: string;
  phieuNhapId: string;
  phieuNhap: { id: string; so: string; trangThai: string; ngay: string } | null;
  donMuaId: string | null;
  donMua: { id: string; so: string; trangThai: string } | null;
  nhaCungCapId: string | null;
  tenNhaCungCap: string | null;
  ngayGio: string;
  diaDiem: string | null;
  thanhPhanNoiBo: { id: string; hoTen: string | null }[];
  daiDienNhaCungCap: string | null;
  tuVanGiamSat: string | null;
  ketQuaChung: InspectionOverallResult;
  ghiChu: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  lapLuc: string;
  capNhatLuc: string;
  canhBao: string[];
  phieuTraNcc: { id: string; soPhieu: string; trangThai: string; ngay: string }[];
  dong: ReceiptInspectionLineView[];
}

export interface MaterialDossierOption {
  id: string;
  so: string;
  soLo: string | null;
  vatTuId: string;
  tenVatTu?: string;
  ketQuaThiNghiem?: string | null;
}

// ---------------------------------------------------------------- Kiểu dữ liệu Đánh giá nhà cung cấp (M9-10)

export interface SupplierCriterion {
  ma: string;
  ten: string;
}

export interface SupplierAutoMetrics {
  giaoDungHan: { soDungHan: number; tongSoLanGiao: number; tyLePhanVan: number | null };
  khongDatKiemNhan: { soLuongKhongDat: string; soLuongGiao: string; soBienBan: number; tyLePhanVan: number | null };
  hoaDonLechBaChieu: { soHoaDonLech: number; tongHoaDon: number; tyLePhanVan: number | null };
  baoGia: { soDaGui: number; soDaTrung: number; tyLeTrungPhanVan: number | null };
  doLechGiaThapNhat: { doLechPhanVan: number | null; soDongSoSanh: number } | null;
}

export interface SupplierSummaryRow {
  id: string;
  ma: string;
  ten: string;
  maSoThue: string | null;
  soLanDanhGia: number;
  diemGanNhat: number | null;
  diemGanNhatPhanNghin: number | null;
  danhGiaGanNhatLuc: string | null;
  chiSo: SupplierAutoMetrics;
}

export interface SupplierSummaryReport {
  tieuChiCauHinh: SupplierCriterion[];
  daCheGia: boolean;
  nhaCungCap: SupplierSummaryRow[];
}

export interface SupplierEvaluationRow {
  id: string;
  nhaCungCapId: string;
  projectId: string | null;
  phamVi: 'THEO_KY' | 'THEO_DON_MUA';
  ky: string | null;
  donMuaId: string | null;
  soDonMua: string | null;
  diem: { ma: string; ten: string; diem: number }[];
  diemTrungBinh: number;
  diemTrungBinhPhanNghin: number;
  nhanXet: string | null;
  nguoiDanhGiaId: string;
  nguoiDanhGia: string | null;
  danhGiaLuc: string;
}

export interface SupplierDetailReport {
  nhaCungCap: { id: string; ma: string; ten: string; maSoThue: string | null };
  tieuChiCauHinh: SupplierCriterion[];
  daCheGia: boolean;
  diemGanNhat: number | null;
  diemGanNhatPhanNghin: number | null;
  soLanDanhGia: number;
  chiSo: SupplierAutoMetrics;
  danhGia: SupplierEvaluationRow[];
  lichSuDonMua: {
    id: string;
    projectId: string;
    so: string;
    ngay: string;
    ngayGiaoDuKien: string | null;
    trangThai: string;
    tongTien: string | null;
  }[];
  lichSuBaoGia: {
    id: string;
    yeuCauId: string;
    soYeuCau: string;
    ngayYeuCau: string;
    trangThaiYeuCau: string;
    phienBan: number;
    trangThai: 'HOP_LE' | 'BI_LOAI';
    nhanLuc: string;
    thoiGianGiaoNgay: number;
    soNgayNo: number;
    tongTien: string | null;
  }[];
}

// ---------------------------------------------------------------- Định dạng hiển thị

/** Điểm trung bình phần nghìn (4333 → "4,33 / 5"). Chỉ thao tác số nguyên, không sai số thực. */
export function formatRatingThousandths(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'Chưa đánh giá';
  const roundedHundredths = Math.round(value / 10);
  const whole = Math.trunc(roundedHundredths / 100);
  const frac = String(Math.abs(roundedHundredths % 100)).padStart(2, '0').replace(/0+$/, '');
  return `${frac ? `${whole},${frac}` : String(whole)} / 5`;
}

/** Điểm thang 10.000 (8500 → "8.500"). */
export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Độ lệch giá phần vạn (0 → "0%", 550 → "+5,5%"). */
export function formatPriceDeviationBp(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${frac ? `${whole},${frac}` : whole}%`;
}

/** Quý hiện tại dạng YYYY-Q[1-4] để điền sẵn ô kỳ đánh giá. */
export function currentQuarterLabel(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
  return `${year}-Q${quarter}`;
}

// ---------------------------------------------------------------- Hàm tạo payload gửi máy chủ (Báo giá)

export interface QuotationRequestForm {
  ngay: string;
  hanNhan: string;
  noiGiao: string;
  dieuKienGiao: string;
  ghiChu: string;
  /** Theo mã dòng đề xuất đã duyệt; để trống số lượng là không đưa vào yêu cầu này. */
  dong: Record<string, { soLuong: string; ngayCan: string; donGiaUocTinh: string }>;
  /** Mã các nhà cung cấp được chọn mời. */
  nhaCungCapIds: string[];
}

export const EMPTY_RFQ_FORM: QuotationRequestForm = {
  ngay: '',
  hanNhan: '',
  noiGiao: '',
  dieuKienGiao: '',
  ghiChu: '',
  dong: {},
  nhaCungCapIds: [],
};

/** Lập yêu cầu báo giá từ các dòng đề xuất đã duyệt còn số lượng chưa đặt mua. */
export function toQuotationRequestPayload(open: readonly OpenRequisitionLine[], form: QuotationRequestForm, includeEstimate: boolean) {
  if (!form.ngay) throw new Error('Cần nhập ngày yêu cầu báo giá.');
  if (!form.hanNhan) throw new Error('Cần nhập hạn nhận báo giá.');
  if (form.hanNhan < form.ngay) throw new Error('Hạn nhận báo giá không được trước ngày lập yêu cầu.');
  const lines = open
    .filter((l) => (form.dong[l.dongDeXuatId]?.soLuong ?? '').trim() !== '')
    .map((l) => {
      const entry = form.dong[l.dongDeXuatId]!;
      const est = includeEstimate && entry.donGiaUocTinh.trim() !== '' ? requiredMoney(entry.donGiaUocTinh, `Đơn giá ước tính ${l.tenVatTu}`) : null;
      return {
        dongDeXuatId: l.dongDeXuatId,
        soLuong: requiredQuantity(entry.soLuong, `Số lượng hỏi giá ${l.tenVatTu}`),
        ngayCan: entry.ngayCan || l.ngayCan?.slice(0, 10) || null,
        ...(est !== null ? { donGiaUocTinh: est } : {}),
      };
    });
  if (lines.length === 0) throw new Error('Cần ghi số lượng cho ít nhất một dòng đề xuất đã duyệt.');
  return {
    ngay: form.ngay,
    hanNhan: form.hanNhan,
    noiGiao: form.noiGiao.trim() || null,
    dieuKienGiao: form.dieuKienGiao.trim() || null,
    ghiChu: form.ghiChu.trim() || null,
    dong: lines,
    ...(form.nhaCungCapIds.length
      ? { moiNhaCungCap: form.nhaCungCapIds.map((nhaCungCapId) => ({ nhaCungCapId, kenh: 'NGOAI_PHAN_MEM' as const })) }
      : {}),
  };
}

export interface QuotationEntryForm {
  nhaCungCapId: string;
  hieuLucDen: string;
  thueSuat: string;
  thoiGianGiaoNgay: string;
  soNgayNo: string;
  dieuKhoanThanhToan: string;
  ghiChu: string;
  /** Theo mã dòng yêu cầu báo giá; dòng để trống đơn giá là nhà cung cấp không báo giá dòng đó. */
  dong: Record<string, { donGia: string; soLuongCungCap: string; vatTuThayThe: string }>;
}

export function emptyQuotationEntryForm(requestLines: readonly QuotationRequestLine[]): QuotationEntryForm {
  return {
    nhaCungCapId: '',
    hieuLucDen: '',
    thueSuat: '',
    thoiGianGiaoNgay: '',
    soNgayNo: '0',
    dieuKhoanThanhToan: '',
    ghiChu: '',
    dong: Object.fromEntries(
      requestLines.map((l) => [l.id, { donGia: '', soLuongCungCap: quantityToInput(l.soLuong), vatTuThayThe: '' }]),
    ),
  };
}

function requiredNonNegativeInt(text: string, fieldName: string): number {
  const value = text.trim();
  if (value === '') throw new Error(`Cần nhập ${fieldName.toLowerCase()}.`);
  if (!/^\d+$/.test(value)) throw new Error(`${fieldName} phải là số nguyên không âm.`);
  return Number(value);
}

/** Nhập báo giá (hoặc bản gửi lại trước hạn) cho một nhà cung cấp được mời. */
export function toQuotationPayload(requestLines: readonly QuotationRequestLine[], form: QuotationEntryForm) {
  if (!form.nhaCungCapId) throw new Error('Cần chọn nhà cung cấp gửi báo giá.');
  const deliveryDays = requiredNonNegativeInt(form.thoiGianGiaoNgay, 'Thời gian giao (ngày)');
  const paymentDays = form.soNgayNo.trim() === '' ? 0 : requiredNonNegativeInt(form.soNgayNo, 'Số ngày được nợ');
  const lines = requestLines
    .filter((l) => (form.dong[l.id]?.donGia ?? '').trim() !== '')
    .map((l) => {
      const entry = form.dong[l.id]!;
      return {
        dongYeuCauId: l.id,
        donGia: requiredMoney(entry.donGia, `Đơn giá ${l.tenVatTu}`),
        soLuongCungCap: requiredQuantity(entry.soLuongCungCap || quantityToInput(l.soLuong), `Số lượng cung cấp ${l.tenVatTu}`),
        vatTuThayThe: entry.vatTuThayThe.trim() || null,
      };
    });
  if (lines.length === 0) throw new Error('Cần nhập đơn giá cho ít nhất một dòng vật tư.');
  return {
    nhaCungCapId: form.nhaCungCapId,
    hieuLucDen: form.hieuLucDen || null,
    thueSuatPhanVan: optionalRateBp(form.thueSuat, 'Thuế suất GTGT'),
    thoiGianGiaoNgay: deliveryDays,
    soNgayNo: paymentDays,
    dieuKhoanThanhToan: form.dieuKhoanThanhToan.trim() || null,
    ghiChu: form.ghiChu.trim() || null,
    dong: lines,
  };
}

/** Kiểm tra xem lựa chọn hiện tại có cần bắt buộc ghi lý do hay không (chỉ để nhắc người dùng; máy chủ vẫn kiểm chính thức). */
export function awardNeedsReason(
  comparison: QuotationComparison,
  mode: 'CA_YEU_CAU' | 'THEO_DONG',
  wholeQuotationId: string,
  byLine: Record<string, string>,
): { required: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (comparison.thieuBaoGiaToiThieu) {
    reasons.push(comparison.canhBaoThieuBaoGia ?? `Thiếu số báo giá tối thiểu (${comparison.soBaoGiaHopLe}/${comparison.soBaoGiaToiThieu}).`);
  }
  if (mode === 'CA_YEU_CAU') {
    const col = comparison.baoGia.find((b) => b.baoGiaId === wholeQuotationId);
    if (col && col.laGiaThapNhat === false) {
      reasons.push('Không chọn báo giá có tổng giá thấp nhất hợp lệ — bắt buộc ghi lý do.');
    }
  } else {
    let notLowest = 0;
    for (const line of comparison.dong) {
      const qId = byLine[line.dongYeuCauId];
      if (!qId) continue;
      const cell = line.baoGia.find((b) => b.baoGiaId === qId);
      if (cell && cell.laGiaThapNhat === false) notLowest += 1;
    }
    if (notLowest > 0) {
      reasons.push(`Có ${notLowest} dòng không chọn đơn giá thấp nhất hợp lệ — bắt buộc ghi lý do.`);
    }
  }
  return { required: reasons.length > 0, reasons };
}

/** Tạo payload gửi POST /yeu-cau-bao-gia/:id/chon để sinh đơn mua nháp. */
export function toAwardPayload(params: {
  comparison: QuotationComparison;
  mode: 'CA_YEU_CAU' | 'THEO_DONG';
  wholeQuotationId: string;
  byLine: Record<string, string>;
  ngayDonMua: string;
  lyDo: string;
}) {
  const { comparison, mode, wholeQuotationId, byLine, ngayDonMua, lyDo } = params;
  const check = awardNeedsReason(comparison, mode, wholeQuotationId, byLine);
  const reason = lyDo.trim() || null;
  if (mode === 'CA_YEU_CAU') {
    if (!wholeQuotationId) throw new Error('Cần chọn một báo giá hợp lệ cho cả yêu cầu.');
    if (check.required && !reason) throw new Error('Phải ghi lý do chọn báo giá (do thiếu báo giá tối thiểu hoặc không chọn giá thấp nhất).');
    return {
      cachChon: 'CA_YEU_CAU' as const,
      baoGiaId: wholeQuotationId,
      ...(ngayDonMua ? { ngayDonMua } : {}),
      lyDo: reason,
    };
  }
  const lines = comparison.dong
    .filter((d) => Boolean(byLine[d.dongYeuCauId]))
    .map((d) => ({ dongYeuCauId: d.dongYeuCauId, baoGiaId: byLine[d.dongYeuCauId]! }));
  if (lines.length === 0) throw new Error('Cần chọn báo giá cho ít nhất một dòng vật tư.');
  if (check.required && !reason) throw new Error('Phải ghi lý do chọn báo giá (do thiếu báo giá tối thiểu hoặc không chọn giá thấp nhất).');
  return {
    cachChon: 'THEO_DONG' as const,
    ...(ngayDonMua ? { ngayDonMua } : {}),
    lyDo: reason,
    dong: lines,
  };
}

// ---------------------------------------------------------------- Hàm tạo payload Kiểm nhận (M9-10)

export interface InspectionLineForm {
  dongPhieuNhapId: string;
  soLuongGiao: string;
  soLuongDat: string;
  soLuongKhongDat: string;
  lyDoKhongDat: '' | InspectionRejectReason;
  ghiChuKhongDat: string;
  tinhTrangBaoBi: string;
  chatLuong: InspectionQualityStatus;
  hoSoVatLieuId: string;
  ghiChu: string;
}

export interface InspectionFormState {
  ngayGio: string;
  diaDiem: string;
  daiDienNhaCungCap: string;
  tuVanGiamSat: string;
  ghiChu: string;
  dong: Record<string, InspectionLineForm>;
}

/** Khởi tạo form lập biên bản kiểm nhận từ phiếu nhập nháp (hoặc từ biên bản đang có để sửa). */
export function initInspectionForm(v: Pick<Voucher, 'ngay' | 'dong'>, existing?: ReceiptInspectionDetail | null): InspectionFormState {
  const byLine = new Map((existing?.dong ?? []).map((l) => [l.dongPhieuNhapId, l]));
  return {
    ngayGio: (existing?.ngayGio ?? v.ngay ?? '').slice(0, 10),
    diaDiem: existing?.diaDiem ?? '',
    daiDienNhaCungCap: existing?.daiDienNhaCungCap ?? '',
    tuVanGiamSat: existing?.tuVanGiamSat ?? '',
    ghiChu: existing?.ghiChu ?? '',
    dong: Object.fromEntries(
      v.dong.map((d) => {
        const ex = byLine.get(d.id);
        const delivered = ex ? quantityToInput(ex.soLuongGiao) : quantityToInput(d.soLuongChungTu ?? d.soLuong);
        const accepted = ex ? quantityToInput(ex.soLuongDat) : quantityToInput(d.soLuong);
        const rejected = ex ? quantityToInput(ex.soLuongKhongDat) : '0';
        return [
          d.id,
          {
            dongPhieuNhapId: d.id,
            soLuongGiao: delivered,
            soLuongDat: accepted,
            soLuongKhongDat: rejected,
            lyDoKhongDat: ex?.lyDoKhongDat ?? '',
            ghiChuKhongDat: ex?.ghiChuKhongDat ?? '',
            tinhTrangBaoBi: ex?.tinhTrangBaoBi ?? '',
            chatLuong: ex?.chatLuong ?? 'DAT',
            hoSoVatLieuId: ex?.hoSoVatLieuId ?? '',
            ghiChu: ex?.ghiChu ?? '',
          },
        ];
      }),
    ),
  };
}

function nonNegativeQuantity(text: string, fieldName: string): string {
  const value = parseQuantityInput(text, fieldName);
  if (value === null) return '0';
  return value;
}

function isPositiveQtyStr(value: string): boolean {
  return !/^0+(\.0+)?$/.test(value);
}

/** Tạo payload lập/sửa biên bản kiểm nhận (gửi đủ mọi dòng của phiếu nhập; phần không đạt bắt buộc chọn lý do). */
export function toInspectionPayload(v: Pick<Voucher, 'dong'>, form: InspectionFormState) {
  const lines = v.dong.map((d) => {
    const entry = form.dong[d.id];
    if (!entry) throw new Error(`Thiếu thông tin kiểm nhận cho ${d.tenVatTu}.`);
    const delivered = requiredQuantity(entry.soLuongGiao, `Số lượng giao ${d.tenVatTu}`);
    const accepted = nonNegativeQuantity(entry.soLuongDat, `Số lượng đạt ${d.tenVatTu}`);
    const rejected = nonNegativeQuantity(entry.soLuongKhongDat, `Số lượng không đạt ${d.tenVatTu}`);
    if (isPositiveQtyStr(rejected) && !entry.lyDoKhongDat) {
      throw new Error(`${d.tenVatTu}: có số lượng không đạt (${formatQuantity(rejected)}) nên bắt buộc chọn lý do không đạt.`);
    }
    if (entry.chatLuong === 'KHONG_DAT' && isPositiveQtyStr(accepted)) {
      throw new Error(`${d.tenVatTu}: chất lượng không đạt thì số lượng đạt phải bằng 0.`);
    }
    return {
      dongPhieuNhapId: d.id,
      soLuongGiao: delivered,
      soLuongDat: accepted,
      soLuongKhongDat: rejected,
      lyDoKhongDat: isPositiveQtyStr(rejected) ? (entry.lyDoKhongDat as InspectionRejectReason) : null,
      ghiChuKhongDat: isPositiveQtyStr(rejected) ? (entry.ghiChuKhongDat.trim() || null) : null,
      tinhTrangBaoBi: entry.tinhTrangBaoBi.trim() || null,
      chatLuong: entry.chatLuong,
      hoSoVatLieuId: entry.hoSoVatLieuId || null,
      ghiChu: entry.ghiChu.trim() || null,
    };
  });
  return {
    ...(form.ngayGio ? { ngayGio: form.ngayGio } : {}),
    diaDiem: form.diaDiem.trim() || null,
    daiDienNhaCungCap: form.daiDienNhaCungCap.trim() || null,
    tuVanGiamSat: form.tuVanGiamSat.trim() || null,
    ghiChu: form.ghiChu.trim() || null,
    dong: lines,
  };
}

// ---------------------------------------------------------------- Hàm tạo payload Đánh giá nhà cung cấp (M9-10)

export interface SupplierEvaluationForm {
  phamVi: 'THEO_KY' | 'THEO_DON_MUA';
  ky: string;
  donMuaId: string;
  ganDuAn: boolean;
  diem: Record<string, string>;
  nhanXet: string;
}

export function initSupplierEvaluationForm(criteria: readonly SupplierCriterion[], defaultAttachProject: boolean): SupplierEvaluationForm {
  return {
    phamVi: 'THEO_KY',
    ky: currentQuarterLabel(),
    donMuaId: '',
    ganDuAn: defaultAttachProject,
    diem: Object.fromEntries(criteria.map((c) => [c.ma, ''])),
    nhanXet: '',
  };
}

/** Kiểm tra và tạo payload đánh giá nhà cung cấp gửi POST /nha-cung-cap/:id/danh-gia. */
export function toSupplierEvaluationPayload(criteria: readonly SupplierCriterion[], projectId: string, form: SupplierEvaluationForm) {
  if (form.phamVi === 'THEO_DON_MUA' && !form.donMuaId) {
    throw new Error('Cần chọn đơn mua đã đóng để đánh giá.');
  }
  if (form.phamVi === 'THEO_KY' && !form.ky.trim()) {
    throw new Error('Cần ghi kỳ đánh giá (ví dụ 2026-Q4).');
  }
  const scores = criteria.map((c) => {
    const raw = (form.diem[c.ma] ?? '').trim();
    if (!/^[1-5]$/.test(raw)) throw new Error(`Cần chấm điểm (1–5) cho tiêu chí "${c.ten}".`);
    return { ma: c.ma, diem: Number(raw) };
  });
  return {
    phamVi: form.phamVi,
    ...(form.phamVi === 'THEO_KY'
      ? { ky: form.ky.trim(), projectId: form.ganDuAn ? projectId : null }
      : { donMuaId: form.donMuaId }),
    diem: scores,
    nhanXet: form.nhanXet.trim() || null,
  };
}
