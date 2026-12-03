// M21-11b (docs/54 mục 3.6, 3.8, 6.5): kiểu dữ liệu và hàm thuần của thẻ "Sản lượng" trong Quản trị — cấu hình `sanLuong` (PUT
// /cau-hinh-san-luong) và hao hụt cho phép (/hao-hut-cho-phep). Giao diện chỉ kiểm nhanh; máy chủ là nơi quyết định hợp lệ.
// Tỷ lệ lưu bằng phần vạn (số nguyên); ô nhập hiện theo % (tối đa 2 chữ số lẻ), đổi qua lại bằng phép tính trên chuỗi, không qua số thực.

export const REVENUE_BASIS_LABELS = {
  NGHIEM_THU: 'Theo giá trị nghiệm thu đã ký',
  THANH_TOAN_CHOT: 'Theo kỳ thanh toán đã chốt',
  NHAT_KY_XAC_NHAN: 'Theo sản lượng nhật ký đã xác nhận',
} as const;
export type RevenueBasis = keyof typeof REVENUE_BASIS_LABELS;

export const OUTPUT_MEASURE_LABELS = {
  NHAT_KY: 'Theo nhật ký đã xác nhận',
  NGHIEM_THU: 'Theo nghiệm thu đã ký',
  THANH_TOAN_CHOT: 'Theo thanh toán đã chốt',
} as const;
export type OutputMeasure = keyof typeof OUTPUT_MEASURE_LABELS;

export interface OutputConfig {
  coSoDoanhThu: RevenueBasis;
  thuocDoHoanThanhKeHoach: OutputMeasure;
  gioTinhGiaThanhNgay: string;
  tinhLaiKhiCoSuKien: boolean;
  nguongLechVangPhanVan: number;
  nguongLechDoPhanVan: number;
  soNgayLechLienTiepBao: number;
  khoiLuongToiThieuPhanVan: number;
  ngayNhacSanLuongThang: number;
  nguongSanLuongThangPhanVan: number;
  tySuatLaiGopToiThieuPhanVan: number | null;
  tamNhinHuyDongThang: number;
  soTuanChiaTuanHuyDong: number;
  gioChayMayBinhQuanNgay: number;
}

/** Biểu mẫu: mọi ô số là chuỗi người gõ; tỷ lệ theo %. */
export interface OutputConfigForm {
  coSoDoanhThu: RevenueBasis;
  thuocDoHoanThanhKeHoach: OutputMeasure;
  gioTinhGiaThanhNgay: string;
  tinhLaiKhiCoSuKien: boolean;
  nguongLechVang: string;
  nguongLechDo: string;
  soNgayLechLienTiepBao: string;
  khoiLuongToiThieu: string;
  ngayNhacSanLuongThang: string;
  nguongSanLuongThang: string;
  tySuatLaiGopToiThieu: string;
  tamNhinHuyDongThang: string;
  soTuanChiaTuanHuyDong: string;
  gioChayMayBinhQuanNgay: string;
}

/** Phần vạn → chuỗi % kiểu Việt Nam (1250 → "12,5"; -300 → "-3"). */
export function bpToPercentText(bp: number | null): string {
  if (bp === null) return '';
  const sign = bp < 0 ? '-' : '';
  const abs = Math.abs(bp);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${whole}${frac ? `,${frac}` : ''}`;
}

/** Chuỗi % (dấu phẩy hoặc chấm, tối đa 2 chữ số lẻ, cho phép dấu trừ) → phần vạn; sai dạng thì null. */
export function percentTextToBp(text: string): number | null {
  const t = text.trim().replace(',', '.');
  const m = /^(-?)(\d{1,6})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const value = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -value : value;
}

export function toOutputConfigForm(c: OutputConfig): OutputConfigForm {
  return {
    coSoDoanhThu: c.coSoDoanhThu,
    thuocDoHoanThanhKeHoach: c.thuocDoHoanThanhKeHoach,
    gioTinhGiaThanhNgay: c.gioTinhGiaThanhNgay,
    tinhLaiKhiCoSuKien: c.tinhLaiKhiCoSuKien,
    nguongLechVang: bpToPercentText(c.nguongLechVangPhanVan),
    nguongLechDo: bpToPercentText(c.nguongLechDoPhanVan),
    soNgayLechLienTiepBao: String(c.soNgayLechLienTiepBao),
    khoiLuongToiThieu: bpToPercentText(c.khoiLuongToiThieuPhanVan),
    ngayNhacSanLuongThang: String(c.ngayNhacSanLuongThang),
    nguongSanLuongThang: bpToPercentText(c.nguongSanLuongThangPhanVan),
    tySuatLaiGopToiThieu: bpToPercentText(c.tySuatLaiGopToiThieuPhanVan),
    tamNhinHuyDongThang: String(c.tamNhinHuyDongThang),
    soTuanChiaTuanHuyDong: String(c.soTuanChiaTuanHuyDong),
    gioChayMayBinhQuanNgay: String(c.gioChayMayBinhQuanNgay),
  };
}

/** Kiểm nhanh và dựng dữ liệu gửi máy chủ. Có lỗi thì payload là null và trả danh sách lỗi tiếng Việt. */
export function toOutputConfigPayload(f: OutputConfigForm): { payload: OutputConfig | null; errors: string[] } {
  const errors: string[] = [];
  const pct = (text: string, label: string, min: number, max: number): number => {
    const bp = percentTextToBp(text);
    if (bp === null || bp < min || bp > max) {
      errors.push(`${label}: nhập số % từ ${bpToPercentText(min)} đến ${bpToPercentText(max)} (tối đa 2 chữ số lẻ).`);
      return 0;
    }
    return bp;
  };
  const int = (text: string, label: string, min: number, max: number): number => {
    const t = text.trim();
    const n = /^\d+$/.test(t) ? Number(t) : NaN;
    if (!Number.isInteger(n) || n < min || n > max) {
      errors.push(`${label}: nhập số nguyên từ ${min} đến ${max}.`);
      return 0;
    }
    return n;
  };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.gioTinhGiaThanhNgay.trim())) errors.push('Giờ tính giá thành ngày phải theo dạng HH:MM (00:00 đến 23:59).');
  const payload: OutputConfig = {
    coSoDoanhThu: f.coSoDoanhThu,
    thuocDoHoanThanhKeHoach: f.thuocDoHoanThanhKeHoach,
    gioTinhGiaThanhNgay: f.gioTinhGiaThanhNgay.trim(),
    tinhLaiKhiCoSuKien: f.tinhLaiKhiCoSuKien,
    nguongLechVangPhanVan: pct(f.nguongLechVang, 'Ngưỡng lệch vàng', 1, 100_000),
    nguongLechDoPhanVan: pct(f.nguongLechDo, 'Ngưỡng lệch đỏ', 1, 100_000),
    soNgayLechLienTiepBao: int(f.soNgayLechLienTiepBao, 'Số ngày lệch liên tiếp mới báo', 1, 30),
    khoiLuongToiThieuPhanVan: pct(f.khoiLuongToiThieu, 'Khối lượng tối thiểu để đánh giá', 0, 10_000),
    ngayNhacSanLuongThang: int(f.ngayNhacSanLuongThang, 'Ngày nhắc sản lượng tháng', 1, 28),
    nguongSanLuongThangPhanVan: pct(f.nguongSanLuongThang, 'Ngưỡng hoàn thành kế hoạch tháng', 1, 10_000),
    tySuatLaiGopToiThieuPhanVan: f.tySuatLaiGopToiThieu.trim() === '' ? null : pct(f.tySuatLaiGopToiThieu, 'Tỷ suất lãi gộp tối thiểu', -10_000, 10_000),
    tamNhinHuyDongThang: int(f.tamNhinHuyDongThang, 'Tầm nhìn kế hoạch huy động (tháng)', 1, 24),
    soTuanChiaTuanHuyDong: int(f.soTuanChiaTuanHuyDong, 'Số tuần đầu chia theo tuần', 1, 12),
    gioChayMayBinhQuanNgay: int(f.gioChayMayBinhQuanNgay, 'Giờ chạy máy bình quân một ngày', 1, 24),
  };
  if (!errors.length && payload.nguongLechDoPhanVan < payload.nguongLechVangPhanVan) errors.push('Ngưỡng lệch đỏ không được thấp hơn ngưỡng lệch vàng.');
  return errors.length ? { payload: null, errors } : { payload, errors };
}

export interface LossAllowanceRow {
  id: string;
  vatTuId: string | null;
  maVatTu: string | null;
  vatTu: string | null;
  nhomVatTu: string | null;
  tyLeChoPhepPhanVan: number;
  dinhMucDaGomHaoHut: boolean;
  hieuLucTu: string;
  ghiChu: string | null;
}

export interface LossAllowanceForm {
  theo: 'VAT_TU' | 'NHOM';
  vatTuId: string;
  nhomVatTu: string;
  tyLe: string;
  dinhMucDaGomHaoHut: boolean;
  hieuLucTu: string;
  ghiChu: string;
}

export const emptyAllowanceForm = (today: string): LossAllowanceForm => ({ theo: 'NHOM', vatTuId: '', nhomVatTu: '', tyLe: '', dinhMucDaGomHaoHut: true, hieuLucTu: today, ghiChu: '' });

export function toAllowancePayload(f: LossAllowanceForm): { payload: Record<string, unknown> | null; errors: string[] } {
  const errors: string[] = [];
  if (f.theo === 'VAT_TU' && !f.vatTuId) errors.push('Chọn vật tư.');
  if (f.theo === 'NHOM' && !f.nhomVatTu.trim()) errors.push('Nhập nhóm vật tư (đúng như ở danh mục vật tư).');
  const bp = percentTextToBp(f.tyLe);
  if (bp === null || bp < 0 || bp > 10_000) errors.push('Tỷ lệ hao hụt cho phép: nhập số % từ 0 đến 100 (tối đa 2 chữ số lẻ).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.hieuLucTu)) errors.push('Chọn ngày hiệu lực.');
  if (errors.length) return { payload: null, errors };
  return {
    payload: {
      ...(f.theo === 'VAT_TU' ? { vatTuId: f.vatTuId } : { nhomVatTu: f.nhomVatTu.trim() }),
      tyLeChoPhepPhanVan: bp,
      dinhMucDaGomHaoHut: f.dinhMucDaGomHaoHut,
      hieuLucTu: f.hieuLucTu,
      ghiChu: f.ghiChu.trim() || null,
    },
    errors,
  };
}
