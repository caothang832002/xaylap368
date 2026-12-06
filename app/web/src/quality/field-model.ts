// M31-6 (docs/64 mục 3.2, 3.3, 4.2, 4.3, 6.1; kiểm thử M31 số 15; PL-55, PL-77, PL-78 — CANH_BAO, CHUA-DOI-CHIEU): hàm thuần và nhãn của
// thẻ Phiếu kiểm tra và Thí nghiệm trong trang Chất lượng.
// Giao diện không tự quyết: kết quả chung gợi ý, gợi ý của máy khi so kết quả thí nghiệm, cảnh báo của phiếu, quyền kết luận đều do máy chủ
// trả (M31-2). Ở đây chỉ kiểm sớm cho người nhập (máy chủ kiểm lại), đổi chữ nhập thành dữ liệu gửi đi, tô màu theo ngày dự kiến.
// Số đo giữ dạng chuỗi thập phân (không qua số thực).

export const RESULT_CHOICES = [['DAT', 'Đạt'], ['KHONG_DAT', 'Không đạt'], ['KHONG_AP_DUNG', 'Không áp dụng']] as const;
export type ItemResult = (typeof RESULT_CHOICES)[number][0];

/** Kết quả chung của phiếu (người kiểm tra chọn; máy chỉ gợi ý). */
export const OUTCOME_CHOICES = [['DAT', 'Đạt'], ['DAT_CO_DIEU_KIEN', 'Đạt có điều kiện'], ['KHONG_DAT', 'Không đạt']] as const;
export type Outcome = (typeof OUTCOME_CHOICES)[number][0];
export const OUTCOME_LABELS: Record<string, string> = Object.fromEntries(OUTCOME_CHOICES);

export const INSPECTION_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp trên máy chủ', DA_GUI: 'Đã gửi' };
export const TEST_STATUS_LABELS: Record<string, string> = { DA_LAY_MAU: 'Đã lấy mẫu', DA_GUI: 'Đã gửi phòng thí nghiệm', CO_KET_QUA: 'Có kết quả', HUY: 'Đã hủy' };
export const CONCLUSION_CHOICES = [['DAT', 'Đạt'], ['KHONG_DAT', 'Không đạt'], ['CHO_DANH_GIA_THEM', 'Chờ đánh giá thêm']] as const;
export const CONCLUSION_LABELS: Record<string, string> = Object.fromEntries(CONCLUSION_CHOICES);
export const SUGGESTION_LABELS: Record<string, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt', KHONG_SO: 'Không so' };
export const REQUIREMENT_CHOICES = [['>=', 'Lớn hơn hoặc bằng (≥)'], ['<=', 'Nhỏ hơn hoặc bằng (≤)'], ['TRONG_KHOANG', 'Trong khoảng']] as const;
export const SEVERITY_CHOICES = [['NHE', 'Nhẹ'], ['TRUNG_BINH', 'Trung bình'], ['NGHIEM_TRONG', 'Nghiêm trọng']] as const;

/** Câu PL-78 dự phòng khi máy chủ chưa trả ghi chú công thức. */
export const FORMULA_NOTE_FALLBACK = 'Công thức đánh giá theo tiêu chuẩn: chưa đối chiếu (PL-78).';
/** Số ngày hạn sửa mặc định của NCR mở tay (cùng mặc định chatLuong.hanSuaNgayMacDinh của máy chủ); người mở sửa được. */
export const DEFAULT_FIX_DAYS = 7;

// ------------------------------------------------------------ Kiểu dữ liệu máy chủ trả

export interface ChecklistTemplateItem {
  id: string;
  thuTu: number;
  nhomCon: string | null;
  noiDung: string;
  mucDo: string | null;
  batBuocAnh: boolean;
}
export interface ChecklistTemplate {
  id: string;
  ma: string;
  ten: string;
  nhom: string;
  trangThai: string;
  phienBan?: number;
  cacMuc: ChecklistTemplateItem[];
}
export interface InspectionHeader {
  id: string;
  duAnId: string;
  so: string;
  mauId: string;
  mucKeHoachId: string | null;
  ngayGio: string;
  viTri: string | null;
  hangMucId: string | null;
  dongBoqKey: string | null;
  khoiLuongKiemTra: string | null;
  donViKhoiLuong: string | null;
  lyTrinh: string | null;
  thietBiDoIds: string[];
  moiTvgs: boolean | null;
  ghiChu: string | null;
  trangThai: string;
  ketQuaChung: string | null;
  ketQuaChungGoiY: string;
  soMuc: { DAT: number; KHONG_DAT: number; KHONG_AP_DUNG: number; CHUA_CHAM: number };
  canhBao: string[];
  tonTaiTuMoId: string | null;
}
export interface NcrPrefill {
  nguon: 'KIEM_TRA_CHAT_LUONG' | 'THI_NGHIEM';
  nguonId: string;
  nguonSo: string;
  hangMucId: string | null;
  dongBoqKey?: string | null;
  viTri: string | null;
  moTa?: string;
}
export interface InspectionDetail extends InspectionHeader {
  tenMau: string;
  maMau: string;
  suaDuoc: boolean;
  tonTaiTuMo: { id: string; so: string; trangThai: string; hanSua: string | null } | null;
  goiYMoNcr: boolean;
  ncrDienSan: (NcrPrefill & { anhIds: string[] }) | null;
  ketQua: { id: string; mucId: string; thuTu: number; nhomCon: string | null; noiDung: string; batBuocAnh: boolean; ketQua: string | null; ghiChu: string | null; anhIds: string[] }[];
}
export interface TestResultRow {
  id: string;
  tuoiNgay: number | null;
  motLan: boolean;
  ngayDuKien: string | null;
  ngayCoKetQua: string | null;
  giaTri: string | null;
  kieuSoSanh: string | null;
  yeuCauToiThieu: string | null;
  yeuCauToiDa: string | null;
  goiYCuaMay: string;
  ketLuan: string | null;
  soPhieuKetQua: string | null;
  tepId: string | null;
  daBiDinhChinh: boolean;
  lyDoDinhChinh: string | null;
  thayChoId: string | null;
  suaDuoc: boolean;
}
export interface QualityTestView {
  id: string;
  duAnId: string;
  so: string;
  hangMucId: string | null;
  mucKeHoachId: string | null;
  loaiThiNghiemId: string;
  soHieuMau: string;
  ngayLayMau: string;
  viTriLayMau: string;
  lyTrinh: string | null;
  khoiLuongDaiDien: string | null;
  donViKhoiLuong: string | null;
  hoSoVatLieuId: string | null;
  phongThiNghiemId: string | null;
  phongThiNghiemHienTruong: boolean;
  nguoiLayMau: string | null;
  tvgsChungKien: boolean;
  tenTvgs: string | null;
  trangThai: string;
  ghiChu: string | null;
  lyDoHuy: string | null;
  ghiChuCongThuc: string;
  duocKetLuan: boolean;
  goiYMoNcr: boolean;
  ncrDienSan: NcrPrefill | null;
  goiYTraHang: boolean;
  ketQua: TestResultRow[];
}
/** Thiết bị đo chọn trên phiếu (tra theo tem ở danh mục công cụ dụng cụ M31-10). */
export interface MeasuringTool {
  id: string;
  ma: string;
  ten: string;
  chuaDuDieuKienDo: boolean;
  nhanHieuChuan: string | null;
}

// ------------------------------------------------------------ Phiếu kiểm tra

/** Gợi ý kết quả chung như máy chủ: có mục không đạt → Không đạt. Chỉ để hiện; người kiểm tra vẫn tự chọn. */
export function suggestedOutcome(results: Record<string, ItemResult | undefined>): Outcome {
  return Object.values(results).some((r) => r === 'KHONG_DAT') ? 'KHONG_DAT' : 'DAT';
}

/** Kiểm trước khi lưu vào máy (máy chủ kiểm lại khi gửi): mục chưa chọn, mục không đạt bắt buộc ảnh chưa có ảnh, chưa chọn kết quả chung. */
export function inspectionProblems(
  items: readonly Pick<ChecklistTemplateItem, 'id' | 'batBuocAnh'>[],
  results: Record<string, ItemResult | undefined>,
  photoCount: Record<string, number>,
  outcome: Outcome | null,
): string[] {
  const out: string[] = [];
  items.forEach((item, i) => {
    const r = results[item.id];
    if (!r) out.push(`Mục ${i + 1}: chưa chọn kết quả.`);
    else if (r === 'KHONG_DAT' && item.batBuocAnh && !(photoCount[item.id] ?? 0)) out.push(`Mục ${i + 1}: không đạt phải có ảnh.`);
  });
  if (!outcome) out.push('Chưa chọn kết quả chung của phiếu.');
  return out;
}

/** Ô số người gõ ("1.234,5" hoặc "1234.5") → chuỗi thập phân dấu chấm "1234.5"; trống → null. Không đổi qua số thực. */
export function decimalInput(text: string): string | null {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return null;
  // Có cả dấu chấm và dấu phẩy: dấu chấm là phân nhóm nghìn kiểu Việt Nam.
  if (t.includes(',') && t.includes('.')) return t.replace(/\./g, '').replace(',', '.');
  return t.replace(',', '.');
}

/** Mã đọc từ tem QR thiết bị đo: tem in mã cái công cụ, có thể nằm cuối một đường dẫn. Trả mã viết hoa hoặc null. */
export function toolCodeFromScan(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  const last = raw.split(/[/?#=]/).filter(Boolean).pop() ?? '';
  const code = decodeURIComponent(last).trim();
  return /^[\p{L}\p{N}._-]{2,60}$/u.test(code) ? code.toUpperCase() : null;
}

/** Mã đồng bộ do máy sinh (≥ 8 ký tự theo máy chủ). */
export function newQualitySyncKey(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `ktcl-${random}`;
}

// ------------------------------------------------------------ Thí nghiệm

export type AgeState = 'co-ket-qua' | 'qua-han' | 'sap-den' | 'cho' | 'da-dinh-chinh';
export const AGE_STATE_LABELS: Record<AgeState, string> = { 'co-ket-qua': 'Có kết quả', 'qua-han': 'Quá hạn', 'sap-den': 'Sắp đến', cho: 'Chờ', 'da-dinh-chinh': 'Đã đính chính' };
export const AGE_STATE_TONES: Record<AgeState, 'dat' | 'loi' | 'cho' | 'tin' | 'nhap'> = { 'co-ket-qua': 'dat', 'qua-han': 'loi', 'sap-den': 'cho', cho: 'tin', 'da-dinh-chinh': 'nhap' };

const DAY = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`) / DAY;

/** Màu một tuổi theo ngày dự kiến (ngày lịch, giống nhắc THI_NGHIEM của máy chủ): đã kết luận → có kết quả; quá ngày → quá hạn; còn ≤ 1 ngày → sắp đến. */
export function ageState(row: Pick<TestResultRow, 'ketLuan' | 'ngayDuKien' | 'daBiDinhChinh'>, today: string): AgeState {
  if (row.daBiDinhChinh) return 'da-dinh-chinh';
  if (row.ketLuan) return 'co-ket-qua';
  if (!row.ngayDuKien) return 'cho';
  const left = dayNumber(row.ngayDuKien) - dayNumber(today);
  if (left < 0) return 'qua-han';
  if (left <= 1) return 'sap-den';
  return 'cho';
}

/** Xem trước các dòng kết quả sẽ sinh (máy chủ sinh thật): tuổi trùng một dòng, tăng dần; không có tuổi → một lần ngay ngày lấy mẫu. */
export function previewAges(sampledOn: string, ages: readonly number[]): { tuoiNgay: number | null; ngayDuKien: string }[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sampledOn)) return [];
  const list = [...new Set(ages.filter((a) => Number.isInteger(a) && a >= 0))].sort((a, b) => a - b);
  const base = dayNumber(sampledOn);
  if (!list.length) return [{ tuoiNgay: null, ngayDuKien: sampledOn }];
  return list.map((a) => ({ tuoiNgay: a, ngayDuKien: new Date((base + a) * DAY).toISOString().slice(0, 10) }));
}

/** Chữ tuổi: "7 ngày" hoặc "Một lần". */
export function ageText(row: Pick<TestResultRow, 'tuoiNgay'>): string {
  return row.tuoiNgay === null ? 'Một lần' : `${row.tuoiNgay} ngày`;
}

/** Chữ yêu cầu thiết kế người nhập. */
export function requirementText(row: Pick<TestResultRow, 'kieuSoSanh' | 'yeuCauToiThieu' | 'yeuCauToiDa'>, show: (v: string | null) => string): string {
  if (row.kieuSoSanh === '>=') return `≥ ${show(row.yeuCauToiThieu)}`;
  if (row.kieuSoSanh === '<=') return `≤ ${show(row.yeuCauToiDa)}`;
  if (row.kieuSoSanh === 'TRONG_KHOANG') return `${show(row.yeuCauToiThieu)} – ${show(row.yeuCauToiDa)}`;
  return 'Chưa nhập';
}

/** Thân gửi khi nhập kết quả: chỉ số theo kiểu so sánh (≥ chỉ cận dưới, ≤ chỉ cận trên); trống → null. */
export function resultEntryBody(f: { giaTri: string; ngayCoKetQua: string; kieuSoSanh: string; yeuCauToiThieu: string; yeuCauToiDa: string; soPhieuKetQua: string }) {
  const op = f.kieuSoSanh || null;
  return {
    giaTri: decimalInput(f.giaTri),
    ngayCoKetQua: f.ngayCoKetQua || null,
    kieuSoSanh: op,
    yeuCauToiThieu: op === '<=' || !op ? null : decimalInput(f.yeuCauToiThieu),
    yeuCauToiDa: op === '>=' || !op ? null : decimalInput(f.yeuCauToiDa),
    soPhieuKetQua: f.soPhieuKetQua.trim() || null,
  };
}

/** Hạn sửa mặc định của NCR mở từ phiếu/thí nghiệm: hôm nay (giờ Việt Nam) + số ngày (ngày lịch). */
export function defaultFixDate(today: string, days = DEFAULT_FIX_DAYS): string {
  return new Date((dayNumber(today) + days) * DAY).toISOString().slice(0, 10);
}

/** Thân gửi mở NCR từ phần điền sẵn của máy chủ (nguồn hệ thống: mỗi phiếu / mẫu chỉ mở một NCR — máy chủ chặn trùng). */
export function ncrOpenBody(prefill: NcrPrefill, f: { tieuDe: string; moTa: string; viTri: string; mucDo: string; hanSua: string }, handlerId: string) {
  return {
    tieuDe: f.tieuDe.trim(),
    moTa: f.moTa.trim() || null,
    viTri: f.viTri.trim(),
    hangMucId: prefill.hangMucId ?? null,
    mucDo: f.mucDo,
    hanSua: f.hanSua,
    nguon: { loai: prefill.nguon, id: prefill.nguonId },
    nguonPhatHien: prefill.nguon === 'THI_NGHIEM' ? 'THI_NGHIEM' : 'KIEM_TRA_NOI_BO',
    nguoiXuLyId: handlerId,
    ...(prefill.dongBoqKey ? { dongBoqKey: prefill.dongBoqKey } : {}),
  };
}
