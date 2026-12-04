// M22-5b (docs/55 mục 3.3, 3.4, 6.5): kiểu dữ liệu và hàm thuần cho phần còn lại của thẻ Quản trị → Trợ lý AI:
// cấu hình `docPhieu` (đọc phiếu), `anhHienTruong` (ảnh hiện trường có dấu) và bảng tỷ lệ đọc đúng theo nhà cung cấp.
// Máy chủ kiểm lại toàn bộ (zod); giao diện chỉ đổi cách nhập (phần trăm ↔ phần vạn, danh sách cách nhau bằng dấu phẩy).
// Ngưỡng là phần vạn số nguyên (10000 = 100%), không lưu số thực.

export type DocKeywordKey =
  | 'loaiPhieuGiao' | 'loaiPhieuCan' | 'loaiHoaDon' | 'soChungTu' | 'kyHieu' | 'ngay' | 'maSoThue' | 'nhaCungCap' | 'nguoiGiao' | 'bienSo'
  | 'tienHang' | 'thue' | 'tongTien' | 'canCaBi' | 'canHang' | 'canBi' | 'ketThucBang';
export type DocColumnKey = 'tenHang' | 'donVi' | 'soLuong' | 'donGia' | 'thanhTien';

export interface DocPhieuConfig {
  nguongVang: number;
  nguongDo: number;
  kichThuocToiDaMB: number;
  soTrangToiDa: number;
  dichVuOcr: string;
  dichVuOcrNgoai: boolean;
  doDaiMaSoThue: number[];
  mauBienSo: string;
  tieuDeCot: Record<DocColumnKey, string[]>;
  tuKhoa: Record<DocKeywordKey, string[]>;
  donViTuongDuong: string[][];
  dungSaiTienDong: number;
  dungSaiDonGiaDong: number;
  dungSaiCanKg: number;
  nguongGhepTen: number;
  chenhGhepTen: number;
}

export const DOC_COLUMN_LABELS: Record<DocColumnKey, string> = {
  tenHang: 'Cột tên hàng', donVi: 'Cột đơn vị', soLuong: 'Cột số lượng', donGia: 'Cột đơn giá', thanhTien: 'Cột thành tiền',
};

export const DOC_KEYWORD_LABELS: Record<DocKeywordKey, string> = {
  loaiPhieuGiao: 'Nhận loại phiếu giao hàng',
  loaiPhieuCan: 'Nhận loại phiếu cân',
  loaiHoaDon: 'Nhận loại hóa đơn',
  soChungTu: 'Số phiếu, số hóa đơn',
  kyHieu: 'Ký hiệu hóa đơn',
  ngay: 'Ngày',
  maSoThue: 'Mã số thuế',
  nhaCungCap: 'Tên nhà cung cấp',
  nguoiGiao: 'Người giao hàng',
  bienSo: 'Biển số xe',
  tienHang: 'Cộng tiền hàng',
  thue: 'Tiền thuế',
  tongTien: 'Tổng tiền thanh toán',
  canCaBi: 'Khối lượng cả bì',
  canHang: 'Khối lượng hàng',
  canBi: 'Khối lượng bì',
  ketThucBang: 'Dòng kết thúc bảng hàng',
};

export interface AnhHienTruongConfig {
  loaiCanChupTrongUngDung: string[];
  nguongLechGioGiay: number;
  guiMuonSauGio: number;
  mauDau: string[];
  inDauBanXem: boolean;
}

/** Loại chứng từ có ảnh hiện trường (entityType của máy chủ) và tên hiển thị. */
export const PHOTO_ENTITY_LABELS: Record<string, string> = {
  SiteDiary: 'Nhật ký thi công',
  AcceptanceRecord: 'Biên bản nghiệm thu',
  StockVoucher: 'Phiếu kho',
  SiteIssue: 'Tồn tại hiện trường',
  SiteIssueFix: 'Ảnh sau khi sửa tồn tại',
  WorkOrder: 'Báo hỏng máy, lệnh sửa',
};

export const STAMP_PART_LABELS: Record<string, string> = {
  TEN_DU_AN: 'Tên dự án',
  GIO_CHUP: 'Giờ chụp',
  TOA_DO: 'Tọa độ',
  NGUOI_CHUP: 'Người chụp',
  MA_BAM: 'Mã băm (rút gọn)',
};
export const STAMP_PARTS = Object.keys(STAMP_PART_LABELS);

/** Danh sách cách nhau bằng dấu phẩy, chấm phẩy hoặc xuống dòng; bỏ trống, bỏ trùng, giữ thứ tự. */
export function splitList(text: string): string[] {
  return [...new Set(text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];
}

export const joinList = (list: readonly string[]): string => list.join(', ');

/** Nhóm đơn vị tương đương: mỗi dòng một nhóm, các cách viết cách nhau bằng dấu phẩy. */
export function parseUnitGroups(text: string): string[][] {
  return text
    .split('\n')
    .map((line) => [...new Set(line.split(/[,;]/).map((s) => s.trim()).filter(Boolean))])
    .filter((g) => g.length > 0);
}
export const formatUnitGroups = (groups: readonly (readonly string[])[]): string => groups.map((g) => g.join(', ')).join('\n');

/** Phần vạn → chuỗi phần trăm để nhập ("80", "62,5"). */
export function basisToPercentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(Math.abs(bp % 100)).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

/** Chuỗi phần trăm (dấu phẩy hoặc chấm, tối đa 2 chữ số lẻ) → phần vạn số nguyên; sai dạng hoặc ngoài 0–100 thì null. Không dùng số thực. */
export function percentTextToBasis(text: string): number | null {
  const m = /^\s*(\d{1,3})(?:[.,](\d{1,2}))?\s*%?\s*$/.exec(text);
  if (!m) return null;
  const value = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return value > 10_000 ? null : value;
}

/** Số nguyên không âm từ ô nhập; sai dạng thì null. */
export function intOf(text: string): number | null {
  return /^\s*\d+\s*$/.test(text) ? Number(text.trim()) : null;
}

/** Kiểm cấu hình đọc phiếu trước khi gửi (máy chủ kiểm lại). */
export function docPhieuErrors(c: DocPhieuConfig): string[] {
  const errors: string[] = [];
  if (c.nguongDo > c.nguongVang) errors.push('Ngưỡng tô đỏ không được lớn hơn ngưỡng tô vàng.');
  if (c.kichThuocToiDaMB < 1 || c.kichThuocToiDaMB > 50) errors.push('Kích thước tệp tối đa phải từ 1 đến 50 MB.');
  if (c.soTrangToiDa < 1 || c.soTrangToiDa > 50) errors.push('Số trang tối đa phải từ 1 đến 50.');
  if (!c.doDaiMaSoThue.length || c.doDaiMaSoThue.some((n) => !Number.isInteger(n) || n < 8 || n > 15)) errors.push('Độ dài mã số thuế: một đến năm số, mỗi số từ 8 đến 15.');
  try {
    new RegExp(c.mauBienSo, 'u');
  } catch {
    errors.push('Mẫu biển số không phải biểu thức chính quy hợp lệ.');
  }
  for (const [k, list] of Object.entries(c.tieuDeCot)) if (!list.length) errors.push(`${DOC_COLUMN_LABELS[k as DocColumnKey]}: cần ít nhất một tiêu đề.`);
  for (const [k, list] of Object.entries(c.tuKhoa)) if (!list.length) errors.push(`Từ khóa "${DOC_KEYWORD_LABELS[k as DocKeywordKey]}": cần ít nhất một từ.`);
  if (c.donViTuongDuong.some((g) => g.length < 2)) errors.push('Mỗi nhóm đơn vị tương đương cần ít nhất hai cách viết.');
  if (c.nguongGhepTen < 5000) errors.push('Độ giống tên tối thiểu phải từ 50% trở lên.');
  if (c.chenhGhepTen > 5000) errors.push('Chênh so với ứng viên thứ hai không quá 50%.');
  return errors;
}

/** Kiểm cấu hình ảnh hiện trường trước khi gửi. */
export function anhHienTruongErrors(c: AnhHienTruongConfig): string[] {
  const errors: string[] = [];
  if (!c.mauDau.length) errors.push('Mẫu dấu cần ít nhất một phần.');
  if (!Number.isInteger(c.nguongLechGioGiay) || c.nguongLechGioGiay < 0 || c.nguongLechGioGiay > 86_400) errors.push('Ngưỡng lệch giờ phải từ 0 đến 86.400 giây.');
  if (!Number.isInteger(c.guiMuonSauGio) || c.guiMuonSauGio < 1 || c.guiMuonSauGio > 720) errors.push('Số giờ tính "gửi muộn" phải từ 1 đến 720.');
  return errors;
}

/** Bật/tắt một phần mẫu dấu, giữ thứ tự hiện có; phần mới thêm vào cuối. */
export function toggleStampPart(parts: readonly string[], part: string, on: boolean): string[] {
  if (on) return parts.includes(part) ? [...parts] : [...parts, part];
  return parts.filter((p) => p !== part);
}

// ---------------------------------------------------------------- Tỷ lệ đọc đúng

export interface AccuracyGroupView {
  ma: string | null;
  ten?: string | null;
  goiRaNgoai?: boolean;
  soLanDoc: number;
  daKiem: number;
  boQua: number;
  khongPhaiSua: number;
  soOKiem: number;
  soOSai: number;
  tyLeDung: number | null;
  truongHaySai: { truong: string; soLan: number }[];
}

export interface AccuracyReport {
  tuNgay: string | null;
  denNgay: string | null;
  theoNhaCungCapDoc: AccuracyGroupView[];
  theoNhaCungCapHang: AccuracyGroupView[];
  cachTinh: string;
}

const READER_LABELS: Record<string, string> = { 'gia-lap': 'Bộ đọc giả lập', 'ocr-tach-roi': 'Tiến trình OCR tách rời' };

export function readerLabel(g: Pick<AccuracyGroupView, 'ma' | 'goiRaNgoai'>): string {
  const name = g.ma ? READER_LABELS[g.ma] ?? g.ma : 'Không rõ';
  return g.goiRaNgoai ? `${name} (dịch vụ ngoài)` : `${name} (trong mạng 368)`;
}

const FIELD_LABELS: Record<string, string> = {
  nhaCungCap: 'Tên nhà cung cấp', maSoThue: 'Mã số thuế', soChungTu: 'Số phiếu', kyHieu: 'Ký hiệu', ngay: 'Ngày', bienSo: 'Biển số', nguoiGiao: 'Người giao',
  tienHang: 'Tiền hàng', thue: 'Thuế', tongTien: 'Tổng tiền', canCaBiKg: 'Cân cả bì', canBiKg: 'Cân bì', canHangKg: 'Cân hàng',
  nhaCungCapId: 'Ghép nhà cung cấp', donMuaId: 'Ghép đơn mua',
  'dong.tenHang': 'Dòng: tên hàng', 'dong.donVi': 'Dòng: đơn vị', 'dong.soLuong': 'Dòng: số lượng', 'dong.donGia': 'Dòng: đơn giá', 'dong.thanhTien': 'Dòng: thành tiền',
  'dong.vatTuId': 'Dòng: ghép vật tư', 'dong.dongDonMuaId': 'Dòng: ghép dòng đơn mua', 'dong.heSoQuyDoi': 'Dòng: hệ số quy đổi',
};
export const accuracyFieldLabel = (key: string): string => FIELD_LABELS[key] ?? key;

/** "Số lượng (3), Đơn giá (1)" — trống thì "—". */
export function topFieldsText(list: AccuracyGroupView['truongHaySai']): string {
  return list.length ? list.map((f) => `${accuracyFieldLabel(f.truong)} (${f.soLan})`).join(', ') : '—';
}
