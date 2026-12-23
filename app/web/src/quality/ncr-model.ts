// M31-7 (docs/64 mục 6.1–6.3, kiểm thử M31 số 2 và 15): hàm thuần của màn hình NCR.
// NCR không phải luồng thứ hai: là tồn tại chất lượng (số TT-) cộng bản ghi mở rộng (số NCR-). Trạng thái vẫn là của tồn tại.
// Quyền, quá hạn, "báo đã sửa được", "người xem không tự đóng" do máy chủ quyết. Ở đây chỉ lọc, ghép đường dẫn và dựng thân gửi.
// PL-77 chỉ CANH_BAO, chưa đối chiếu. Không có mức nào ngăn lưu biên bản nghiệm thu.
import { decimalInput } from './field-model';

export const DEFAULT_CAUSE_GROUPS = ['Vật liệu', 'Tay nghề', 'Biện pháp thi công', 'Thiết bị', 'Hồ sơ thiết kế', 'Khác'] as const;

export const DETECTION_LABELS: Record<string, string> = {
  KIEM_TRA_NOI_BO: 'Kiểm tra nội bộ',
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  THI_NGHIEM: 'Thí nghiệm',
  NGHIEM_THU: 'Nghiệm thu',
  KHAC: 'Khác',
};

export const DISPOSITION_LABELS: Record<string, string> = {
  SUA_CHUA: 'Sửa chữa',
  LAM_LAI: 'Làm lại',
  CHAP_NHAN_NHUONG_BO: 'Chấp nhận nhượng bộ',
  LOAI_BO: 'Loại bỏ',
};

/** Thầu phụ chỉ được hai hướng này; hướng kia do người trong công ty chọn. */
export const SUBCONTRACTOR_DISPOSITIONS = ['SUA_CHUA', 'LAM_LAI'] as const;

export const NCR_STATUS_ORDER = ['MO', 'DA_SUA', 'DONG', 'HUY'] as const;

export const LEGAL_NOTE = 'PL-77 chỉ cảnh báo, chưa đối chiếu với văn bản gốc. Không có quy tắc nào ở mức ngăn.';
export const ACCEPTANCE_WARNING_NOTE = 'Đây là cảnh báo PL-77 khi lập biên bản. Lưu nháp vẫn làm được.';

export interface NcrRef {
  id: string;
  so: string;
}

export interface UpgradeIssue {
  loai: string;
  trangThai: string;
  ncr?: NcrRef | null;
}

/** Nút "Nâng thành NCR": đã biết người dùng, có quyền lập, tồn tại chất lượng còn sống, chưa là NCR. */
export function canUpgrade(issue: UpgradeIssue, loaded: boolean, canLap: boolean): boolean {
  if (!loaded || !canLap || issue.ncr) return false;
  return issue.loai === 'CHAT_LUONG' && (issue.trangThai === 'MO' || issue.trangThai === 'DA_SUA');
}

/** Nút "Báo đã sửa" chỉ khi máy chủ báo đủ phân tích và tồn tại còn mở. */
export function showReportFixed(row: { trangThai: string; baoDaSuaDuoc: boolean }): boolean {
  return row.trangThai === 'MO' && row.baoDaSuaDuoc;
}

export interface NcrListFilter {
  mucDo: string;
  donVi: string;
  quaHan: boolean;
}

export function filterNcrs<T extends { mucDo: string; donViChiuTrachNhiem: string; quaHan: boolean }>(rows: readonly T[], filter: NcrListFilter): T[] {
  const unit = filter.donVi.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter.mucDo && row.mucDo !== filter.mucDo) return false;
    if (unit && !row.donViChiuTrachNhiem.toLowerCase().includes(unit)) return false;
    if (filter.quaHan && !row.quaHan) return false;
    return true;
  });
}

export interface AnalysisForm {
  nhomNguyenNhan: string[];
  moTaNguyenNhan: string;
  huongXuLy: string;
  bienPhapKhacPhuc: string;
  bienPhapPhongNgua: string;
  ghiChuLoaiBo: string;
}

/** Thân PUT phân tích. Thầu phụ không gửi hướng nhượng bộ hay loại bỏ. */
export function analysisBody(form: AnalysisForm, subcontractor = false) {
  const allowed: readonly string[] = SUBCONTRACTOR_DISPOSITIONS;
  if (subcontractor && form.huongXuLy && !allowed.includes(form.huongXuLy)) throw new Error('Thầu phụ chỉ chọn hướng sửa chữa hoặc làm lại.');
  return {
    nhomNguyenNhan: [...new Set(form.nhomNguyenNhan.map((item) => item.trim()).filter(Boolean))],
    moTaNguyenNhan: form.moTaNguyenNhan.trim() || null,
    huongXuLy: form.huongXuLy || null,
    bienPhapKhacPhuc: form.bienPhapKhacPhuc.trim() || null,
    bienPhapPhongNgua: form.bienPhapPhongNgua.trim() || null,
    ghiChuLoaiBo: form.ghiChuLoaiBo.trim() || null,
  };
}

export interface UpgradeForm {
  nguonPhatHien: string;
  nguoiXuLyId: string;
  khoiLuongAnhHuong: string;
  donViKhoiLuong: string;
  lyTrinh: string;
  hopDongId: string;
}

/** Thân POST nâng tồn tại thành NCR. Khối lượng giữ chuỗi, dấu phẩy đổi thành dấu chấm, không qua số thực. */
export function upgradeBody(form: UpgradeForm) {
  if (!form.nguonPhatHien) throw new Error('Cần chọn nguồn phát hiện.');
  if (!form.nguoiXuLyId) throw new Error('Cần chọn người chịu trách nhiệm xử lý.');
  const qty = decimalInput(form.khoiLuongAnhHuong);
  if (qty && !form.donViKhoiLuong.trim()) throw new Error('Có khối lượng bị ảnh hưởng thì phải ghi đơn vị.');
  return {
    nguonPhatHien: form.nguonPhatHien,
    nguoiXuLyId: form.nguoiXuLyId,
    ...(qty ? { khoiLuongAnhHuong: qty, donViKhoiLuong: form.donViKhoiLuong.trim() } : {}),
    ...(form.lyTrinh.trim() ? { lyTrinh: form.lyTrinh.trim() } : {}),
    ...(form.hopDongId ? { hopDongId: form.hopDongId } : {}),
  };
}

/** Thân POST ghi kiểm tra lại. Không đạt thì bắt buộc lý do. */
export function verifyBody(form: { ketQua: string; ghiChu: string }) {
  if (form.ketQua !== 'DAT' && form.ketQua !== 'KHONG_DAT') throw new Error('Cần chọn kết quả kiểm tra lại.');
  if (form.ketQua === 'KHONG_DAT' && !form.ghiChu.trim()) throw new Error('Kiểm tra lại không đạt thì phải ghi lý do.');
  return { ketQua: form.ketQua, ghiChu: form.ghiChu.trim() || null };
}

/** Đường dẫn xem trước cảnh báo nghiệm thu. Không có hạng mục và không có dòng BOQ thì không gọi. */
export function warningQuery(projectId: string, hangMucId: string, boqKeys: readonly string[], viTri: string): string | null {
  const keys = [...new Set(boqKeys.map((key) => key.trim()).filter(Boolean))];
  const node = hangMucId.trim();
  if (!node && keys.length === 0) return null;
  const query = new URLSearchParams();
  if (node) query.set('hangMucId', node);
  if (keys.length) query.set('dongBoqKeys', keys.join(','));
  const place = viTri.trim();
  if (place) query.set('viTri', place);
  return `/du-an/${projectId}/chat-luong/canh-bao-nghiem-thu?${query.toString()}`;
}

export interface NcrLinks {
  phieuKiemTraId: string | null;
  thiNghiemId: string | null;
  bienBanNghiemThuId: string | null;
  nhatKyId: string | null;
  hopDongId: string | null;
}

/** Liên kết từ chi tiết NCR. Đường dẫn không có dấu thăng; màn hình bọc bằng href(). */
export function linkItems(projectId: string, tonTaiId: string, soTonTai: string, lienKet: NcrLinks): { nhan: string; duongDan: string }[] {
  const out: { nhan: string; duongDan: string }[] = [];
  if (lienKet.phieuKiemTraId) out.push({ nhan: 'Phiếu kiểm tra nguồn', duongDan: `du-an/${projectId}/chat-luong/kiem-tra/${lienKet.phieuKiemTraId}` });
  if (lienKet.thiNghiemId) out.push({ nhan: 'Thí nghiệm nguồn', duongDan: `du-an/${projectId}/chat-luong/thi-nghiem/${lienKet.thiNghiemId}` });
  if (lienKet.bienBanNghiemThuId) out.push({ nhan: 'Biên bản nghiệm thu', duongDan: `nghiem-thu/${lienKet.bienBanNghiemThuId}` });
  if (lienKet.nhatKyId) out.push({ nhan: 'Nhật ký', duongDan: `nhat-ky/${lienKet.nhatKyId}` });
  if (lienKet.hopDongId) out.push({ nhan: 'Hợp đồng giao thầu', duongDan: `hop-dong/${lienKet.hopDongId}` });
  out.push({ nhan: `Tồn tại ${soTonTai}`, duongDan: `du-an/${projectId}/hien-truong/ton-tai/${tonTaiId}` });
  return out;
}
