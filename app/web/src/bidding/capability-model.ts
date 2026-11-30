// M17-4c (docs/51 mục M17.6, M17.4; ghi chú 9.14–9.15, 9.20): hàm thuần cho màn hình "Hồ sơ năng lực" — thẻ, tô màu hạn chứng chỉ, biểu mẫu
// → nội dung gửi, tham số lọc, đường dẫn dòng nhắc chứng chỉ doanh nghiệp. Giao diện không tự lọc kho, không tự tính hạn còn/hết tại ngày
// đóng thầu: máy chủ (capability-calc.ts, kiểm thử M17 số 1) quyết định; ở đây chỉ tô màu để dễ nhìn. PL-42 (đề xuất, CHUA-DOI-CHIEU).
import { daysBetween } from './model';

export const CAPABILITY_MENU_PERMISSIONS = ['NANG_LUC_XEM', 'NANG_LUC_SUA'];

export const CAPABILITY_TABS = ['cong-trinh', 'chung-chi', 'nhan-su', 'thiet-bi', 'tai-chinh', 'loc'] as const;
export type CapabilityTab = (typeof CAPABILITY_TABS)[number];
export const isCapabilityTab = (s: string | undefined): s is CapabilityTab => (CAPABILITY_TABS as readonly string[]).includes(s ?? '');

export const CAPABILITY_TAB_LABELS: Record<CapabilityTab, string> = {
  'cong-trinh': 'Công trình đã làm',
  'chung-chi': 'Chứng chỉ doanh nghiệp',
  'nhan-su': 'Nhân sự',
  'thiet-bi': 'Thiết bị',
  'tai-chinh': 'Tài chính năm',
  loc: 'Lọc theo tiêu chí',
};

export const ROLE_TEXT: Record<string, string> = { THAU_CHINH: 'Thầu chính', THANH_VIEN_LIEN_DANH: 'Thành viên liên danh', THAU_PHU: 'Thầu phụ' };
export const STATUS_TEXT: Record<string, string> = { DANG_THI_CONG: 'Đang thi công', HOAN_THANH: 'Hoàn thành' };
export const GRADES = ['DAC_BIET', 'I', 'II', 'III', 'IV'] as const;
export const GRADE_TEXT: Record<string, string> = { DAC_BIET: 'Đặc biệt', I: 'Cấp I', II: 'Cấp II', III: 'Cấp III', IV: 'Cấp IV' };

export interface CatalogItem {
  ma: string;
  ten: string;
}

export interface CapabilityConfig {
  loaiCongTrinh: CatalogItem[];
  loaiChungChi: CatalogItem[];
  nhomTepBatBuoc: string[];
  nhomTep?: CatalogItem[];
}

export interface CapabilityFile {
  id: string;
  nhom: string;
  tenTep: string;
  kichThuoc: number;
  taiLenLuc?: string;
}

export interface ReferenceProject {
  id: string;
  ma: string;
  ten: string;
  chuDauTu: string | null;
  loaiCongTrinh: string;
  capCongTrinh: string | null;
  diaDiem: string | null;
  vaiTro: string;
  giaTriHopDong: string;
  giaTriPhan368: string;
  namKhoiCong: number | null;
  namHoanThanh: number | null;
  tinhTrang: string;
  duAnId: string | null;
  hopDongId: string | null;
  nguonSoLieu: 'HOP_DONG' | 'NHAP_TAY';
  duocDung: boolean;
  choPhepLuc: string | null;
  ghiChuHanChe: string | null;
  ghiChu: string | null;
  tep: CapabilityFile[];
}

export interface CompanyCertificate {
  id: string;
  loai: string;
  linhVuc: string | null;
  hang: string | null;
  so: string;
  coQuanCap: string | null;
  ngayCap: string | null;
  ngayHetHan: string | null;
  ghiChu: string | null;
  dangDung: boolean;
  conHan?: boolean;
  tep: CapabilityFile[];
}

export interface PersonRow {
  ten: string;
  vaiTro: string[];
  soDuAn: number;
  linhVuc: string | null;
  hang: string | null;
  hetHan: string | null;
  coChungChi: boolean;
  conHan: boolean;
}

export interface MachineRow {
  id: string;
  ma: string;
  ten: string;
  loaiMay: string;
  hangSanXuat: string | null;
  namSanXuat: number | null;
  canKiemDinh: boolean;
  chuaKiemDinh: boolean;
  hetHanKiemDinh: string | null;
  conHan?: boolean;
}

export interface FinancialYear {
  id: string;
  nam: number;
  daKiemToan: boolean;
  doanhThu: string | null;
  loiNhuanSauThue: string | null;
  tongTaiSan: string | null;
  noPhaiTra: string | null;
  vonChuSoHuu: string | null;
  taiSanNganHan: string | null;
  noNganHan: string | null;
  ghiChu: string | null;
  tep: CapabilityFile[];
}

export interface Suggestion {
  hopDongId: string;
  soHopDong: string;
  tenHopDong: string | null;
  maDuAn: string;
  ngayNghiemThuHoanThanh: string | null;
  dienSan: { ten: string; loaiCongTrinh: string | null; loaiCongTrinhDuAn: string | null; vaiTro: string; giaTriHopDong: string; giaTriPhan368: string; namKhoiCong: number | null; namHoanThanh: number | null };
}

export interface FilterResult {
  moTaTieuChi: string;
  tieuChi: { ngayDongThau: string; namHoanThanhTu: number | null };
  congTrinh: ReferenceProject[];
  congTrinhKhongDat: { id: string; ma: string; ten: string; lyDo: string[] }[];
  chungChi: { conHan: CompanyCertificate[]; canThay: CompanyCertificate[] };
  nhanSu: { conHan: PersonRow[]; canThay: PersonRow[] };
  thietBi: { conHan: MachineRow[]; canThay: MachineRow[] };
  taiChinh: FinancialYear[] | null;
}

/** Mốc tô vàng hạn chứng chỉ: mốc nhắc lớn nhất mặc định của trung tâm nhắc hạn (30 ngày, như M7). */
export const EXPIRY_WARN_DAYS = 30;

/**
 * Tô màu hạn (docs/51 mục M17.6 "chứng chỉ doanh nghiệp (hạn tô màu)"): đã hết hạn → đỏ; còn ≤ 30 ngày → vàng; không thời hạn hoặc còn xa
 * → không tô. Hết hạn đúng hôm nay vẫn tính còn hạn (ghi chú 9.14 số 3).
 */
export function expiryInfo(ngayHetHan: string | null, today: string): { tone: 'loi' | 'cho' | undefined; text: string } {
  if (!ngayHetHan) return { tone: undefined, text: 'Không thời hạn' };
  const days = daysBetween(today, ngayHetHan);
  if (days < 0) return { tone: 'loi', text: `Đã hết hạn ${-days} ngày` };
  if (days === 0) return { tone: 'loi', text: 'Hết hạn hôm nay' };
  if (days <= EXPIRY_WARN_DAYS) return { tone: 'cho', text: `Còn ${days} ngày` };
  return { tone: undefined, text: '' };
}

/** Nhóm tệp bắt buộc còn thiếu của một công trình (chỉ để nhắc người lập; máy chủ quyết định khi lọc). */
export function missingGroups(ref: Pick<ReferenceProject, 'tep'>, required: readonly string[]): string[] {
  const have = new Set(ref.tep.map((f) => f.nhom));
  return required.filter((g) => !have.has(g));
}

export function searchReferences(rows: readonly ReferenceProject[], text: string): ReferenceProject[] {
  const q = text.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((r) => [r.ma, r.ten, r.chuDauTu ?? '', r.diaDiem ?? ''].some((s) => s.toLowerCase().includes(q)));
}

// ---------------------------------------------------------------- Biểu mẫu → nội dung gửi

const digits = (text: string) => text.replace(/[\s.]/g, '');

function money(text: string, field: string, required: boolean): string | undefined {
  const v = digits(text);
  if (v === '') {
    if (required) throw new Error(`Phải ghi ${field}.`);
    return undefined;
  }
  if (!/^\d+$/.test(v)) throw new Error(`${field} phải là số nguyên đồng không âm (ví dụ 95.000.000.000).`);
  return v.replace(/^0+(?=\d)/, '');
}

function year(text: string, field: string): number | null {
  const v = text.trim();
  if (!v) return null;
  if (!/^\d{4}$/.test(v)) throw new Error(`${field} phải là năm bốn chữ số.`);
  return Number(v);
}

const opt = (text: string) => (text.trim() ? text.trim() : null);

export interface ReferenceForm {
  ma: string;
  ten: string;
  tenChuDauTu: string;
  loaiCongTrinh: string;
  capCongTrinh: string;
  diaDiem: string;
  vaiTro: string;
  giaTriHopDong: string;
  giaTriPhan368: string;
  namKhoiCong: string;
  namHoanThanh: string;
  tinhTrang: string;
  ghiChu: string;
}

export const EMPTY_REFERENCE_FORM: ReferenceForm = {
  ma: '', ten: '', tenChuDauTu: '', loaiCongTrinh: '', capCongTrinh: '', diaDiem: '', vaiTro: 'THAU_CHINH', giaTriHopDong: '', giaTriPhan368: '', namKhoiCong: '', namHoanThanh: '', tinhTrang: 'HOAN_THANH', ghiChu: '',
};

export function referenceFormOf(r: ReferenceProject): ReferenceForm {
  return {
    ma: r.ma, ten: r.ten, tenChuDauTu: r.chuDauTu ?? '', loaiCongTrinh: r.loaiCongTrinh, capCongTrinh: r.capCongTrinh ?? '', diaDiem: r.diaDiem ?? '', vaiTro: r.vaiTro,
    giaTriHopDong: r.giaTriHopDong, giaTriPhan368: r.giaTriPhan368, namKhoiCong: r.namKhoiCong?.toString() ?? '', namHoanThanh: r.namHoanThanh?.toString() ?? '', tinhTrang: r.tinhTrang, ghiChu: r.ghiChu ?? '',
  };
}

/**
 * Nội dung gửi khi lập/sửa công trình đã làm. `linked` = công trình gắn hợp đồng trong phần mềm: năm trường giá trị, năm, tình trạng lấy từ
 * M1, M3 nên KHÔNG gửi (máy chủ trả 400 nếu gửi — ghi chú 9.15 số 4). Lập mới thì gửi mã; sửa thì không gửi mã.
 */
export function referencePayload(f: ReferenceForm, mode: 'tao' | 'sua', linked = false): Record<string, unknown> {
  if (mode === 'tao' && !f.ma.trim()) throw new Error('Phải ghi mã công trình.');
  if (!f.ten.trim()) throw new Error('Phải ghi tên công trình.');
  if (!f.loaiCongTrinh) throw new Error('Phải chọn loại công trình.');
  const body: Record<string, unknown> = {
    ten: f.ten.trim(),
    tenChuDauTu: opt(f.tenChuDauTu),
    loaiCongTrinh: f.loaiCongTrinh,
    capCongTrinh: f.capCongTrinh || null,
    diaDiem: opt(f.diaDiem),
    vaiTro: f.vaiTro,
    ghiChu: opt(f.ghiChu),
  };
  if (mode === 'tao') body.ma = f.ma.trim();
  if (!linked) {
    const hd = money(f.giaTriHopDong, 'giá trị hợp đồng', true)!;
    const share = money(f.giaTriPhan368, 'giá trị phần 368', true)!;
    if (BigInt(share) > BigInt(hd)) throw new Error('Giá trị phần 368 không được lớn hơn giá trị hợp đồng.');
    const start = year(f.namKhoiCong, 'Năm khởi công');
    const end = year(f.namHoanThanh, 'Năm hoàn thành');
    if (f.tinhTrang === 'HOAN_THANH' && end === null) throw new Error('Công trình đã hoàn thành phải ghi năm hoàn thành.');
    if (start !== null && end !== null && end < start) throw new Error('Năm hoàn thành không được trước năm khởi công.');
    Object.assign(body, { giaTriHopDong: hd, giaTriPhan368: share, namKhoiCong: start, namHoanThanh: end, tinhTrang: f.tinhTrang });
  }
  return body;
}

export interface CertificateForm {
  loai: string;
  so: string;
  linhVuc: string;
  hang: string;
  coQuanCap: string;
  ngayCap: string;
  ngayHetHan: string;
  ghiChu: string;
}

export const EMPTY_CERTIFICATE_FORM: CertificateForm = { loai: '', so: '', linhVuc: '', hang: '', coQuanCap: '', ngayCap: '', ngayHetHan: '', ghiChu: '' };

export function certificateFormOf(c: CompanyCertificate): CertificateForm {
  return { loai: c.loai, so: c.so, linhVuc: c.linhVuc ?? '', hang: c.hang ?? '', coQuanCap: c.coQuanCap ?? '', ngayCap: c.ngayCap ?? '', ngayHetHan: c.ngayHetHan ?? '', ghiChu: c.ghiChu ?? '' };
}

export function certificatePayload(f: CertificateForm): Record<string, unknown> {
  if (!f.loai) throw new Error('Phải chọn loại chứng chỉ.');
  if (!f.so.trim()) throw new Error('Phải ghi số chứng chỉ.');
  if (f.ngayCap && f.ngayHetHan && f.ngayHetHan < f.ngayCap) throw new Error('Ngày hết hạn không được trước ngày cấp.');
  return { loai: f.loai, so: f.so.trim(), linhVuc: opt(f.linhVuc), hang: opt(f.hang), coQuanCap: opt(f.coQuanCap), ngayCap: f.ngayCap || null, ngayHetHan: f.ngayHetHan || null, ghiChu: opt(f.ghiChu) };
}

export const FINANCIAL_FIELDS = [
  ['doanhThu', 'Doanh thu'],
  ['loiNhuanSauThue', 'Lợi nhuận sau thuế'],
  ['tongTaiSan', 'Tổng tài sản'],
  ['noPhaiTra', 'Nợ phải trả'],
  ['vonChuSoHuu', 'Vốn chủ sở hữu'],
  ['taiSanNganHan', 'Tài sản ngắn hạn'],
  ['noNganHan', 'Nợ ngắn hạn'],
] as const;
export type FinancialKey = (typeof FINANCIAL_FIELDS)[number][0];

export type FinancialForm = { nam: string; daKiemToan: boolean; ghiChu: string } & Record<FinancialKey, string>;

export const EMPTY_FINANCIAL_FORM: FinancialForm = { nam: '', daKiemToan: false, ghiChu: '', doanhThu: '', loiNhuanSauThue: '', tongTaiSan: '', noPhaiTra: '', vonChuSoHuu: '', taiSanNganHan: '', noNganHan: '' };

export function financialFormOf(f: FinancialYear): FinancialForm {
  const form = { ...EMPTY_FINANCIAL_FORM, nam: String(f.nam), daKiemToan: f.daKiemToan, ghiChu: f.ghiChu ?? '' };
  for (const [k] of FINANCIAL_FIELDS) form[k] = f[k] ?? '';
  return form;
}

/**
 * Báo cáo tài chính năm: chỉ số gốc nhập tay theo báo cáo (đồng). Lợi nhuận sau thuế có thể âm (lỗ); các chỉ số khác không âm. Ô trống gửi
 * null. Phần mềm không tính chỉ số phái sinh (docs/51 mục M17.3).
 */
export function financialPayload(f: FinancialForm): { nam: number; body: Record<string, unknown> } {
  const nam = year(f.nam, 'Năm');
  if (nam === null) throw new Error('Phải ghi năm của báo cáo.');
  const body: Record<string, unknown> = { daKiemToan: f.daKiemToan, ghiChu: opt(f.ghiChu) };
  for (const [k, name] of FINANCIAL_FIELDS) {
    const v = digits(f[k]);
    if (v === '') body[k] = null;
    else if (!(k === 'loiNhuanSauThue' ? /^-?\d+$/ : /^\d+$/).test(v)) throw new Error(`${name} phải là số nguyên đồng${k === 'loiNhuanSauThue' ? '' : ' không âm'}.`);
    else body[k] = v.replace(/^(-?)0+(?=\d)/, '$1');
  }
  return { nam, body };
}

// ---------------------------------------------------------------- Lọc theo tiêu chí

export interface FilterForm {
  loaiCongTrinh: string[];
  capCongTrinh: string[];
  soNam: string;
  giaTriToiThieu: string;
  theoGiaTri: 'PHAN_368' | 'HOP_DONG';
  ngayDongThau: string;
}

export const EMPTY_FILTER_FORM: FilterForm = { loaiCongTrinh: [], capCongTrinh: [], soNam: '', giaTriToiThieu: '', theoGiaTri: 'PHAN_368', ngayDongThau: '' };

/** Chuỗi truy vấn cho GET /nang-luc/loc (và xuất Excel, tệp gộp — cùng tham số). Ô trống thì không gửi. */
export function filterQuery(f: FilterForm): string {
  const p = new URLSearchParams();
  if (f.loaiCongTrinh.length) p.set('loaiCongTrinh', f.loaiCongTrinh.join(','));
  if (f.capCongTrinh.length) p.set('capCongTrinh', f.capCongTrinh.join(','));
  if (f.soNam.trim()) {
    const n = Number(f.soNam.trim());
    if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('Số năm gần nhất phải là số nguyên từ 1 đến 50.');
    p.set('soNam', String(n));
  }
  const min = money(f.giaTriToiThieu, 'Giá trị tối thiểu', false);
  if (min !== undefined) {
    p.set('giaTriToiThieu', min);
    p.set('theoGiaTri', f.theoGiaTri);
  }
  if (f.ngayDongThau) p.set('ngayDongThau', f.ngayDongThau);
  const s = p.toString();
  return s ? `?${s}` : '';
}

// ---------------------------------------------------------------- Đường dẫn

/** Đường dẫn trong ứng dụng (không gồm #): thẻ, kèm mã đối tượng cần mở (công trình, chứng chỉ). */
export function capabilityPath(tab: CapabilityTab, id?: string | null): string {
  return id ? `ho-so-nang-luc/${tab}/${id}` : `ho-so-nang-luc/${tab}`;
}

/**
 * Dòng nhắc DAU_THAU về chứng chỉ năng lực doanh nghiệp (khóa `DAU_THAU:<mã chứng chỉ>:<mốc>`, M17-1): mở thẻ Chứng chỉ doanh nghiệp và
 * mở đúng chứng chỉ. Hạn nộp, hạn làm rõ do bidReminderPath xử lý trước.
 */
export function certificateReminderPath(id: string): string {
  return capabilityPath('chung-chi', id);
}
