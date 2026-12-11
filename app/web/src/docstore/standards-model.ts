// AI-1b (docs/75; API AI-1 ở app/server/src/doc-store/standards/standards.controller.ts; PL-18 — CHUA-DOI-CHIEU): kiểu dữ liệu và
// hàm thuần của màn hình Kho hồ sơ → Văn bản kỹ thuật và ô hỏi đáp tiêu chuẩn. Giao diện không soạn câu trả lời: chỉ hiện nguyên văn
// đoạn trích máy chủ trả, kèm số hiệu, điều, khoản, trang. Quyền xem văn bản do máy chủ lọc.

export const STANDARDS_PATH = 'kho-ho-so/van-ban-ky-thuat';
/** Câu máy chủ trả khi không có đoạn nào đủ khớp (giữ đúng chữ, docs/75). */
export const NO_DOCUMENT_ANSWER = 'Chưa có văn bản trong kho cho câu hỏi này';

export type StandardKind = 'TCVN' | 'QCVN' | 'DINH_MUC' | 'CHI_DAN_KY_THUAT' | 'KHAC';
export type StandardValidity = 'CON_HIEU_LUC' | 'HET_HIEU_LUC' | 'BI_THAY_THE';

export const KIND_OPTIONS: { value: StandardKind; label: string }[] = [
  { value: 'TCVN', label: 'Tiêu chuẩn quốc gia' },
  { value: 'QCVN', label: 'Quy chuẩn kỹ thuật quốc gia' },
  { value: 'DINH_MUC', label: 'Định mức' },
  { value: 'CHI_DAN_KY_THUAT', label: 'Chỉ dẫn kỹ thuật' },
  { value: 'KHAC', label: 'Khác' },
];
export const VALIDITY_OPTIONS: { value: StandardValidity; label: string }[] = [
  { value: 'CON_HIEU_LUC', label: 'Còn hiệu lực' },
  { value: 'HET_HIEU_LUC', label: 'Hết hiệu lực' },
  { value: 'BI_THAY_THE', label: 'Bị thay thế' },
];

/** Một dòng GET /van-ban-ky-thuat. */
export interface StandardRow {
  id: string;
  taiLieuId: string;
  tenTaiLieu: string | null;
  soHieu: string;
  ten: string;
  nam: number | null;
  loai: StandardKind;
  loaiNhan: string;
  hieuLuc: StandardValidity;
  hieuLucNhan: string;
  thayBoi: string | null;
  cachTach: string | null;
  phienBanDaTachId: string | null;
  tachLuc: string | null;
  soDoan: number;
  capNhatLuc: string;
  /** Có khi vừa khai báo hoặc tách lại mà chưa tách được. */
  thongBao?: string | null;
}

export interface OutlineItem {
  dieu: string | null;
  khoan: string | null;
  tieuDe: string | null;
  trang: number;
  viTri: string;
}

export interface StandardDetail extends StandardRow {
  mucLuc: OutlineItem[];
}

export interface Excerpt {
  vanBanId: string;
  taiLieuId: string;
  phienBanId: string | null;
  soHieu: string;
  ten: string;
  nam: number | null;
  hieuLuc: StandardValidity;
  hieuLucNhan: string;
  thayBoi: string | null;
  dieu: string | null;
  khoan: string | null;
  tieuDe: string | null;
  trang: number;
  viTri: string;
  trichDan: string;
  diem: number;
}

export interface AskResult {
  cheDo: string;
  traLoi: string;
  tuKhoa: string[];
  doan: Excerpt[];
}

export interface StandardForm {
  soHieu: string;
  ten: string;
  nam: string;
  loai: StandardKind;
  hieuLuc: StandardValidity;
  thayBoi: string;
}

export const EMPTY_FORM: StandardForm = { soHieu: '', ten: '', nam: '', loai: 'TCVN', hieuLuc: 'CON_HIEU_LUC', thayBoi: '' };

export function standardPath(id?: string | null): string {
  return id ? `${STANDARDS_PATH}/${id}` : STANDARDS_PATH;
}

/** Đường mở đúng trang tài liệu trong kho (trang xem tài liệu của tìm hồ sơ, M28-12). */
export function openPagePath(documentId: string, page: number): string {
  return `tim-ho-so/mo/${documentId}/trang/${page}`;
}

export function validityTone(v: StandardValidity): 'dat' | 'cho' | 'loi' {
  return v === 'CON_HIEU_LUC' ? 'dat' : v === 'BI_THAY_THE' ? 'cho' : 'loi';
}

/** Nhãn hiệu lực đầy đủ: "Bị thay thế bởi TCVN …". */
export function validityText(row: { hieuLuc: StandardValidity; hieuLucNhan: string; thayBoi: string | null }): string {
  return row.hieuLuc === 'BI_THAY_THE' && row.thayBoi ? `${row.hieuLucNhan} bởi ${row.thayBoi}` : row.hieuLucNhan;
}

/** Dòng trích dẫn dưới mỗi đoạn: "TCVN 4453:1995 — Kết cấu bê tông… (1995), Điều 6 khoản 2, trang 12". */
export function citationText(e: Excerpt): string {
  return `${e.soHieu} — ${e.ten}${e.nam ? ` (${e.nam})` : ''}, ${e.viTri}`;
}

/** Lọc danh sách theo loại và chữ gõ (số hiệu, tên; không phân biệt dấu). Hiệu lực lọc ở máy chủ. */
export function filterStandards(rows: StandardRow[], kind: string, text: string): StandardRow[] {
  const q = fold(text.trim());
  return rows.filter((r) => (!kind || r.loai === kind) && (!q || fold(`${r.soHieu} ${r.ten}`).includes(q)));
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/** Kiểm form trước khi gửi (máy chủ kiểm lại). Trả câu lỗi hoặc null. */
export function formProblem(f: StandardForm): string | null {
  if (!f.soHieu.trim()) return 'Nhập số hiệu văn bản.';
  if (!f.ten.trim()) return 'Nhập tên văn bản.';
  if (f.nam.trim() && !/^\d{4}$/.test(f.nam.trim())) return 'Năm ban hành gồm 4 chữ số.';
  if (f.hieuLuc === 'BI_THAY_THE' && !f.thayBoi.trim()) return 'Văn bản bị thay thế: ghi số hiệu văn bản thay thế.';
  return null;
}

/** Thân yêu cầu khai báo, sửa (PATCH gửi đủ trường để sửa được về trống). */
export function formBody(f: StandardForm) {
  return {
    soHieu: f.soHieu.trim(),
    ten: f.ten.trim(),
    nam: f.nam.trim() ? Number(f.nam.trim()) : null,
    loai: f.loai,
    hieuLuc: f.hieuLuc,
    thayBoi: f.hieuLuc === 'BI_THAY_THE' ? f.thayBoi.trim() : null,
  };
}

export function formOf(row: StandardRow): StandardForm {
  return { soHieu: row.soHieu, ten: row.ten, nam: row.nam ? String(row.nam) : '', loai: row.loai, hieuLuc: row.hieuLuc, thayBoi: row.thayBoi ?? '' };
}

/** Câu tình trạng tách điều khoản của một văn bản. */
export function splitText(row: StandardRow): string {
  if (row.soDoan > 0) return `${row.soDoan} đoạn (${row.cachTach === 'DIEU_KHOAN' ? 'theo điều, khoản' : 'theo mục'}).`;
  return 'Chưa có điều khoản: tệp chưa trích chữ xong hoặc là bản quét chưa nhận dạng chữ. Bấm "Tách lại" sau khi trích chữ xong.';
}
