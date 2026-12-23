// Định dạng hiển thị tiếng Việt. Tiền nhận dạng chuỗi số nguyên đồng từ máy chủ và chỉ chèn dấu phân cách
// bằng thao tác chuỗi — không đổi sang số thực (docs/40 mục 4.2).

/** "1234567" → "1.234.567"; null → "—". */
export function formatMoney(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const text = String(value);
  if (!/^-?\d+$/.test(text)) return text;
  const negative = text.startsWith('-');
  const digits = negative ? text.slice(1) : text;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return negative ? `-${grouped}` : grouped;
}

/** Khối lượng "1250.5000" → "1.250,5" (bỏ số 0 thừa, dấu phẩy thập phân). */
export function formatQuantity(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const [intPart, frac = ''] = String(value).split('.');
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${formatMoney(intPart)},${trimmed}` : formatMoney(intPart);
}

/** Ngày ISO → "dd/mm/yyyy". */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [y, m, d] = value.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : value;
}

/** Tỷ lệ phần vạn → "10%" / "3,33%". */
export function formatRateBp(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  // Issue #52 mục 07: tách dấu một lần rồi định dạng trị tuyệt đối (trước đây -2149 thành "-21,-49%", -5 thành "0,-5%").
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${sign}${whole},${frac}%` : `${sign}${whole}%`;
}

/** Nhãn tiếng Việt cho các giá trị mã (enum) từ máy chủ. */
export const LABELS: Record<string, string> = {
  NHAN_THAU: 'Nhận thầu',
  GIAO_THAU: 'Giao thầu',
  TRON_GOI: 'Trọn gói',
  DON_GIA_CO_DINH: 'Đơn giá cố định',
  DON_GIA_DIEU_CHINH: 'Đơn giá điều chỉnh',
  THEO_THOI_GIAN: 'Theo thời gian',
  GOC: 'Bản gốc',
  PHU_LUC: 'Phụ lục',
  NHAP: 'Nháp',
  CHO_KY: 'Chờ ký',
  HIEU_LUC: 'Hiệu lực',
  HUY: 'Đã hủy',
  CHUA_XAC_DINH: 'Chưa xác định',
  // Trạng thái pháp lý của quy tắc, danh mục (khớp LEGAL_STATUS_TEXT của máy chủ).
  CHUA_DOI_CHIEU: 'Chưa đối chiếu văn bản gốc',
  'CHUA-DOI-CHIEU': 'Chưa đối chiếu văn bản gốc',
  GPT_DE_XUAT: 'Đề xuất, chưa đối chiếu văn bản gốc',
  DA_DOI_CHIEU: 'Đã đối chiếu văn bản gốc',
  PHAP_CHE_XAC_NHAN: 'Pháp chế đã xác nhận',
  DANG_XEM_XET: 'Đang xem xét',
  DA_XAC_NHAN: 'Đã xác nhận',
  DA_GHI: 'Đã ghi', // M23-2: buổi họp an toàn đầu ca
  DAU_TU_CONG: 'Đầu tư công',
  PPP: 'Đối tác công tư (PPP)',
  TU_NHAN: 'Tư nhân',
  HON_HOP: 'Hỗn hợp',
  DU_THAU: 'Dự thầu',
  THUC_HIEN_HD: 'Thực hiện hợp đồng',
  TAM_UNG: 'Tạm ứng',
  BAO_HANH: 'Bảo hành',
  DA_THU_HOI: 'Đã thu hồi',
  HET_HAN: 'Hết hạn',
  DUNG_DAU: 'Đứng đầu',
  THANH_VIEN: 'Thành viên',
  THEO_TY_LE: 'Theo tỷ lệ',
  THEO_MOC: 'Theo mốc',
  NHAP_TAY: 'Nhập tay',
  CHO_DUYET: 'Chờ duyệt',
  DA_DUYET: 'Đã duyệt',
  TU_CHOI: 'Từ chối',
  CHI_HUY_TRUONG: 'Chỉ huy trưởng',
  PHU_TRACH_AN_TOAN: 'Phụ trách an toàn',
  PHU_TRACH_KY_THUAT: 'Phụ trách kỹ thuật',
  PHU_TRACH_CHAT_LUONG: 'Phụ trách chất lượng',
  KHAC: 'Khác',
  CHO_DANH_GIA: 'Chờ đánh giá',
  DAT: 'Đạt',
  KHONG_DAT: 'Không đạt',
  CANH_BAO: 'Cảnh báo',
  CAN_DUYET: 'Cần duyệt',
  CHAN: 'Chặn',
  KHONG_AP_DUNG: 'Không áp dụng',
  KHI_BAN_GIAO: 'Khi bàn giao',
  KHI_HET_BAO_HANH: 'Khi hết bảo hành',
  KHI_NOP_BAO_LANH_BAO_HANH: 'Khi nộp bảo lãnh bảo hành thay thế',
  QUY_DINH_TRUOC_MOC_CHUYEN_TIEP: 'Quy định trước mốc chuyển tiếp',
  QUY_DINH_TU_MOC_CHUYEN_TIEP: 'Quy định từ mốc chuyển tiếp',
  THEO_THOA_THUAN_CAC_BEN: 'Theo thỏa thuận các bên',
  CAN_XEM_XET: 'Cần xem xét',
  DAC_BIET: 'Đặc biệt',
  // M19-1 (docs/52 mục 3.1): trình độ thêm cho hồ sơ nhân viên; nhóm chức danh; loại nhân viên.
  PHO_THONG: 'Phổ thông',
  QUAN_LY: 'Quản lý',
  KY_THUAT: 'Kỹ thuật',
  NGHIEP_VU: 'Nghiệp vụ',
  CONG_NHAN: 'Công nhân',
  VAN_PHONG: 'Văn phòng',
  GIAN_TIEP_CONG_TRUONG: 'Gián tiếp công trường',
  TRUC_TIEP: 'Trực tiếp',
  TRUNG_CAP: 'Trung cấp',
  CAO_DANG: 'Cao đẳng',
  DAI_HOC: 'Đại học',
  THAC_SI: 'Thạc sĩ',
  TIEN_SI: 'Tiến sĩ',
  HALF_UP: 'Nửa lên',
  DOWN: 'Làm tròn xuống',
  UP: 'Làm tròn lên',
  // M2: nhật ký thi công
  CHO_XAC_NHAN: 'Chờ xác nhận',
  // M22-7: lần đọc phiếu
  DANG_DOC: 'Đang đọc',
  CHO_KIEM: 'Chờ kiểm',
  DA_TAO_NHAP: 'Đã tạo nháp',
  CA_NGAY: 'Ca ngày',
  CA_DEM: 'Ca đêm',
  // GL-2b: mã ca của danh mục mặc định (tên thật lấy từ cấu hình khi có).
  CA_1: 'Ca 1',
  CA_2: 'Ca 2',
  CA_3: 'Ca 3',
  AN_TOAN: 'An toàn',
  CHAT_LUONG: 'Chất lượng',
  DUNG_THI_CONG: 'Dừng thi công',
  THAY_DOI_THIET_KE: 'Thay đổi thiết kế',
  KIEN_NGHI: 'Kiến nghị',
  Y_KIEN_GIAM_SAT: 'Ý kiến giám sát',
  NHE: 'Nhẹ',
  TRUNG_BINH: 'Trung bình',
  NANG: 'Nặng',
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  DANG_DUNG: 'Đang dừng',
  DA_CHO_THI_CONG_LAI: 'Đã cho thi công lại',
  DANG_THI_CONG: 'Đang thi công',
  CO_MANG: 'Có mạng',
  MAT_MANG: 'Mất mạng',
  // M3: nghiệm thu
  DA_KY: 'Đã ký',
  DAT_CO_DIEU_KIEN: 'Đạt có điều kiện',
  DUYET_NOI_BO: 'Duyệt nội bộ',
  KY_DIEN_TU: 'Ký điện tử',
  BAN_GIAY_QUET: 'Bản giấy quét',
  CHO_NGHIEM_THU: 'Chờ nghiệm thu',
  DA_LAP_BIEN_BAN: 'Đã lập biên bản',
  // M4: thanh toán
  DA_GUI: 'Đã gửi',
  DUOC_CHAP_NHAN: 'Được chấp nhận',
  DA_CHOT: 'Đã chốt',
  // Rà soát 23/12: trạng thái của phân hệ an toàn, chất lượng từng hiện thẳng mã (DA_CAP, HOAT_DONG).
  HOAT_DONG: 'Đang hoạt động',
  TAM_DUNG: 'Tạm dừng',
  KET_THUC: 'Đã kết thúc',
  CHO_CAP: 'Chờ cấp',
  DA_CAP: 'Đã cấp',
  DONG: 'Đã đóng',
  MO: 'Đang mở',
  DA_SUA: 'Đã sửa',
  HET_HIEU_LUC: 'Hết hiệu lực',
  NGUNG: 'Ngừng dùng',
  NGUNG_DUNG: 'Ngừng dùng',
  TRA_LAI: 'Trả lại',
  DA_TIEP_NHAN: 'Đã tiếp nhận',
  DANG_DIEU_TRA: 'Đang điều tra',
  CHO_DUYET_KET_LUAN: 'Chờ duyệt kết luận',
  DA_LAY_MAU: 'Đã lấy mẫu',
  CO_KET_QUA: 'Có kết quả',
  DAT_MOT_PHAN: 'Đạt một phần',
};

export function label(code: string | null | undefined): string {
  if (!code) return '—';
  return LABELS[code] ?? code;
}

/**
 * Tỷ lệ phần trăm người dùng gõ ("10", "3,33", "12.5") → phần vạn (1000, 333, 1250). Ô trống → null.
 * Chỉ thao tác chuỗi và số nguyên, không qua số thực; sai dạng thì ném lỗi tiếng Việt.
 */
export function parsePercentBp(text: string, fieldName = 'Tỷ lệ'): number | null {
  const value = text.trim();
  if (value === '') return null;
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  const bp = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : -1;
  if (bp < 0 || bp > 10_000) throw new Error(`${fieldName} phải là số phần trăm từ 0 đến 100, tối đa hai chữ số thập phân.`);
  return bp;
}
