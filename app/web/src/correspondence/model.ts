// M28-10 (docs/61 mục 6 số 2; PL-72 CHUA-DOI-CHIEU): dữ liệu, nhãn và hàm thuần của màn hình Văn thư.
// - Thẻ Sổ đến · Sổ đi · Nội bộ · Việc của tôi; bảng sổ, lọc theo sổ, năm, trạng thái, dự án, quá hạn.
// - Vào sổ đến từ bản quét: bản nháp số, ký hiệu, ngày, nơi gửi, trích yếu do máy chủ trích (M28-6) điền sẵn vào form; ô tô VÀNG khi
//   giá trị lấy từ bản nháp (người kiểm phải đối chiếu), tô ĐỎ khi độ tin cậy thấp hoặc ô bắt buộc còn trống. Phần mềm không tự vào sổ.
// - Chụp nhiều trang trên điện thoại: ghép các ảnh JPEG thành MỘT tệp PDF ngay trên máy (không thư viện ngoài, không gửi ảnh đi đâu khác).

export type CorrespondenceTab = 'den' | 'di' | 'noi-bo' | 'viec-cua-toi';
export const CORRESPONDENCE_TABS: readonly CorrespondenceTab[] = ['den', 'di', 'noi-bo', 'viec-cua-toi'];
export function isCorrespondenceTab(value: string | undefined): value is CorrespondenceTab {
  return CORRESPONDENCE_TABS.includes(value as CorrespondenceTab);
}
export const TAB_DIRECTION: Record<Exclude<CorrespondenceTab, 'viec-cua-toi'>, Direction> = { den: 'DEN', di: 'DI', 'noi-bo': 'NOI_BO' };
export const TAB_LABELS: Record<CorrespondenceTab, string> = { den: 'Sổ đến', di: 'Sổ đi', 'noi-bo': 'Nội bộ', 'viec-cua-toi': 'Việc của tôi' };

/** Quyền cho thấy mục menu Văn thư (máy chủ vẫn quyết). */
export const CORRESPONDENCE_MENU_PERMISSIONS = ['VAN_THU_SO', 'VAN_THU_SOAN', 'VAN_THU_CHI_DAO'];

export type Direction = 'DEN' | 'DI' | 'NOI_BO';

export const STATUS_LABELS: Record<string, string> = {
  MOI_VAO_SO: 'Mới vào sổ',
  CHO_Y_KIEN: 'Chờ ý kiến',
  DANG_XU_LY: 'Đang xử lý',
  DA_XU_LY: 'Đã xử lý',
  LUU_THAM_KHAO: 'Lưu tham khảo',
  NHAP: 'Nháp',
  CHO_DUYET: 'Chờ duyệt',
  DA_DUYET: 'Đã duyệt',
  DA_PHAT_HANH: 'Đã phát hành',
  HUY: 'Đã hủy',
};
export const INCOMING_STATUSES = ['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY', 'DA_XU_LY', 'LUU_THAM_KHAO', 'HUY'];
export const OUTGOING_STATUSES = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_PHAT_HANH', 'HUY'];
export const OPEN_INCOMING = ['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY'];

export const ROUTING_ROLE_LABELS: Record<string, string> = {
  CHO_Y_KIEN: 'Cho ý kiến',
  XU_LY_CHINH: 'Xử lý chính',
  PHOI_HOP: 'Phối hợp',
  DE_BIET: 'Để biết',
};
export const CONFIDENTIALITY_LABELS: Record<string, string> = { BINH_THUONG: 'Bình thường', HAN_CHE: 'Hạn chế', MAT: 'Mật' };
export const DIRECTION_LABELS: Record<Direction, string> = { DEN: 'Văn bản đến', DI: 'Văn bản đi', NOI_BO: 'Văn bản nội bộ' };

export interface BookView {
  id: string;
  ma: string;
  nam: number;
  ten: string;
  chieu: Direction;
  phamVi: 'CONG_TY' | 'DON_VI' | 'DU_AN';
  duAnId: string | null;
  donViId: string | null;
  mauSo: string;
  soHienTai: number;
  loaiVanBan: string[];
  dangDung: boolean;
  giuSo: boolean;
  soanDuoc: boolean;
}

export interface Recipient {
  loai: 'DOI_TAC' | 'DON_VI' | 'KHAC';
  id: string | null;
  ten: string;
}

export interface EntryView {
  id: string;
  soId: string;
  tenSo: string | null;
  namSo: number | null;
  chieu: Direction;
  phamVi: string;
  duAnId: string | null;
  so: number | null;
  kyHieu: string | null;
  ngayDen: string | null;
  ngayPhatHanh: string | null;
  trangThai: string;
  doMat: string;
  mucXem: 'DAY_DU' | 'HAN_CHE';
  hanChe: boolean;
  trichYeu: string;
  soKyHieuGoc?: string | null;
  loai?: string | null;
  ngayVanBan?: string | null;
  noiGui?: string | null;
  noiNhan?: Recipient[] | null;
  nguoiKy?: string | null;
  doKhan?: string | null;
  soTrang?: number | null;
  soBan?: number | null;
  cachNhanGui?: string | null;
  hopDongId?: string | null;
  hanXuLy?: string | null;
  taiLieuId?: string | null;
  duocTaiTep?: boolean;
  traLoiChoId?: string | null;
  ghiChuKetQua?: string | null;
  nguoiLapId?: string;
  lyDoHuy?: string | null;
  nguoiXuLyChinh?: string | null;
}

export interface EntryDetail extends EntryView {
  traLoiCho: LinkedEntry | null;
  duocTraLoiBoi: LinkedEntry[];
  giuSo?: boolean;
}

export interface LinkedEntry {
  id: string;
  chieu: Direction;
  so: number | null;
  kyHieu: string | null;
  trangThai: string;
  trichYeu: string;
}

export interface RoutingView {
  id: string;
  vaiTro: string;
  nguoiChuyen: string | null;
  tenNhan: string | null;
  nguoiNhanThucTe: string | null;
  donViId: string | null;
  yKienChiDao: string | null;
  han: string | null;
  viec: { id: string; so: string | null; trangThai: string | null } | null;
  daXemLuc: string | null;
  luc: string;
}

export interface MyItem {
  muc: EntryView;
  han: string | null;
  viecCuaToi: { chuyenXuLyId: string; vaiTro: string; nguoiChuyen: string | null; yKienChiDao: string | null; han: string | null; viec: { id: string; so: string; trangThai: string } | null }[];
}

export interface ApprovalView {
  id: string;
  lan: number;
  trangThai: string;
  capDangCho: number | null;
  buoc: { cap: number; quyetDinh: string; nguoiId: string; yKien: string | null; luc: string }[];
}

export interface VanThuConfig {
  doKhan: { ma: string; ten: string; hanNgayLamViec: number | null }[];
  doKhanMacDinh: string;
  cachNhanGui: { ma: string; ten: string }[];
}

export interface EntryPage {
  tong: number;
  trang: number;
  coTrang: number;
  muc: EntryView[];
}

export interface ListFilters {
  soId: string;
  nam: string;
  trangThai: string;
  duAnId: string;
  quaHan: boolean;
  q: string;
}

/** Chuỗi truy vấn của bảng sổ theo thẻ và bộ lọc. */
export function entryQuery(direction: Direction, filters: ListFilters, page: number): string {
  const params = new URLSearchParams({ chieu: direction });
  if (filters.soId) params.set('soId', filters.soId);
  if (filters.nam) params.set('nam', filters.nam);
  if (filters.trangThai) params.set('trangThai', filters.trangThai);
  if (filters.duAnId) params.set('duAnId', filters.duAnId);
  if (filters.quaHan && direction === 'DEN') params.set('quaHan', 'true');
  if (filters.q.trim()) params.set('q', filters.q.trim());
  params.set('trang', String(page));
  return params.toString();
}

/** Quá hạn xử lý: văn bản đến còn mở có hạn trước hôm nay (ngày dạng YYYY-MM-DD, giờ Việt Nam). */
export function isOverdue(entry: Pick<EntryView, 'chieu' | 'trangThai' | 'hanXuLy'>, today: string): boolean {
  return entry.chieu === 'DEN' && OPEN_INCOMING.includes(entry.trangThai) && Boolean(entry.hanXuLy) && entry.hanXuLy! < today;
}

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. */
export function vnToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Số – ký hiệu hiển thị: "12/2026/CV-368"; chưa cấp số thì "Chưa có số". */
export function referenceText(entry: Pick<EntryView, 'so' | 'kyHieu'>): string {
  if (entry.kyHieu) return entry.kyHieu;
  return entry.so != null ? String(entry.so) : 'Chưa có số';
}

export function counterpartText(entry: EntryView): string {
  if (entry.hanChe) return '—';
  if (entry.chieu === 'DEN') return entry.noiGui ?? '—';
  const list = entry.noiNhan ?? [];
  return list.length ? list.map((item) => item.ten).join('; ') : '—';
}

// ---------------------------------------------------------------- bản nháp trích từ bản quét (M28-6)

export const DRAFT_FIELDS = ['soVanBan', 'kyHieu', 'ngayVanBan', 'noiBanHanh', 'trichYeu', 'nguoiKy'] as const;
export type DraftFieldName = (typeof DRAFT_FIELDS)[number];
export interface DraftField {
  giaTri: string;
  doTinCay: number;
  cauGoc: string;
}
export interface InfoDraft {
  truong?: Partial<Record<DraftFieldName, DraftField>>;
  loaiDoan?: DraftField | null;
  documentId?: string;
}
export interface TextStatus {
  trangThaiChu: string;
  nhanDangChu: { sanSang: boolean; lyDo?: string };
  banNhap: { id: string; deXuat: InfoDraft; nguoiKiem: unknown } | null;
}

/** Dưới ngưỡng này (trên thang 10000) thì ô bản nháp tô đỏ: cần đọc kỹ bản quét. */
export const LOW_CONFIDENCE = 7000;

/** Form vào sổ đến (chuỗi, để gắn thẳng vào ô nhập). */
export interface IncomingForm {
  soKyHieuGoc: string;
  ngayVanBan: string;
  noiGui: string;
  trichYeu: string;
  nguoiKy: string;
  loai: string;
  doKhan: string;
  ngayDen: string;
  hanXuLy: string;
  cachNhan: string;
  soTrang: string;
  doMat: string;
}

export const EMPTY_INCOMING: IncomingForm = {
  soKyHieuGoc: '', ngayVanBan: '', noiGui: '', trichYeu: '', nguoiKy: '', loai: '', doKhan: '', ngayDen: '', hanXuLy: '', cachNhan: '', soTrang: '', doMat: '',
};

export type FilledFrom = Partial<Record<keyof IncomingForm, DraftField>>;

/**
 * Điền sẵn form từ bản nháp: số và ký hiệu gốc ghép "số/ký hiệu" (ký hiệu đã chứa số thì giữ ký hiệu), nơi ban hành → nơi gửi.
 * Chỉ điền ô còn trống (không đè chữ người dùng đã gõ). Trả form mới và nguồn bản nháp của từng ô đã điền.
 */
export function fillFromDraft(form: IncomingForm, draft: InfoDraft | null | undefined): { form: IncomingForm; from: FilledFrom } {
  const out = { ...form };
  const from: FilledFrom = {};
  const fields = draft?.truong ?? {};
  const put = (key: keyof IncomingForm, value: string | undefined, source: DraftField | undefined) => {
    if (!value || !source || out[key].trim()) return;
    out[key] = value;
    from[key] = source;
  };
  const number = fields.soVanBan;
  const symbol = fields.kyHieu;
  if (symbol) {
    const text = number && !symbol.giaTri.startsWith(number.giaTri) ? `${number.giaTri}/${symbol.giaTri}` : symbol.giaTri;
    const weakest = number && number.doTinCay < symbol.doTinCay ? number : symbol;
    put('soKyHieuGoc', text, { ...weakest, giaTri: text });
  } else if (number) {
    put('soKyHieuGoc', number.giaTri, number);
  }
  put('ngayVanBan', fields.ngayVanBan?.giaTri, fields.ngayVanBan);
  put('noiGui', fields.noiBanHanh?.giaTri, fields.noiBanHanh);
  put('trichYeu', fields.trichYeu?.giaTri, fields.trichYeu);
  put('nguoiKy', fields.nguoiKy?.giaTri, fields.nguoiKy);
  if (draft?.loaiDoan) put('loai', draft.loaiDoan.giaTri, draft.loaiDoan);
  return { form: out, from };
}

export type FieldTone = 'vang' | 'do' | null;
export const REQUIRED_INCOMING: readonly (keyof IncomingForm)[] = ['trichYeu', 'noiGui'];

/** Màu ô: đỏ khi ô bắt buộc trống hoặc giá trị bản nháp độ tin cậy thấp và chưa sửa; vàng khi giá trị đang là của bản nháp. */
export function fieldTone(key: keyof IncomingForm, form: IncomingForm, from: FilledFrom): FieldTone {
  const value = form[key].trim();
  if (REQUIRED_INCOMING.includes(key) && !value) return 'do';
  const source = from[key];
  if (!source || value !== source.giaTri.trim()) return null;
  return source.doTinCay < LOW_CONFIDENCE ? 'do' : 'vang';
}

/**
 * Ghi nhận người kiểm cho bản nháp (PUT …/ban-nhap/:id/kiem): mỗi trường bản nháp có giá trị — chấp nhận khi ô giữ nguyên, ngược lại
 * gửi giá trị người kiểm đã sửa (trống = null).
 */
export function reviewOf(draft: InfoDraft | null | undefined, form: IncomingForm): Partial<Record<DraftFieldName, { giaTri: string | null; chapNhan: boolean }>> {
  const fields = draft?.truong ?? {};
  const target: Record<DraftFieldName, keyof IncomingForm | null> = {
    soVanBan: null, kyHieu: 'soKyHieuGoc', ngayVanBan: 'ngayVanBan', noiBanHanh: 'noiGui', trichYeu: 'trichYeu', nguoiKy: 'nguoiKy',
  };
  const out: Partial<Record<DraftFieldName, { giaTri: string | null; chapNhan: boolean }>> = {};
  for (const name of DRAFT_FIELDS) {
    const source = fields[name];
    if (!source) continue;
    const key = target[name] ?? 'soKyHieuGoc';
    const value = form[key].trim();
    // Số và ký hiệu gộp chung một ô "số, ký hiệu gốc": chấp nhận khi ô còn chứa đúng phần bản nháp đọc được.
    const merged = name === 'soVanBan' || name === 'kyHieu';
    const accepted = merged ? value.includes(source.giaTri.trim()) : value === source.giaTri.trim();
    out[name] = { giaTri: accepted ? source.giaTri : (name === 'soVanBan' ? null : value || null), chapNhan: accepted };
  }
  return out;
}

/** Thân yêu cầu vào sổ từ form (bỏ ô trống). */
export function incomingBody(form: IncomingForm, documentId: string | null): Record<string, unknown> {
  const body: Record<string, unknown> = { trichYeu: form.trichYeu.trim(), noiGui: form.noiGui.trim() };
  const text: (keyof IncomingForm)[] = ['soKyHieuGoc', 'nguoiKy', 'loai', 'doKhan', 'cachNhan', 'doMat', 'ngayVanBan', 'ngayDen', 'hanXuLy'];
  for (const key of text) if (form[key].trim()) body[key] = form[key].trim();
  if (form.soTrang.trim()) body.soTrang = Number(form.soTrang);
  if (documentId) body.taiLieuId = documentId;
  return body;
}

// ---------------------------------------------------------------- ghép ảnh chụp thành PDF

/** Kích thước ảnh JPEG đọc từ đoạn SOF (không giải mã ảnh). Không phải JPEG hợp lệ → null. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number; components: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      const components = bytes[i + 9]!;
      return width > 0 && height > 0 ? { width, height, components } : null;
    }
    i += 2 + length;
  }
  return null;
}

/**
 * Ghép các trang ảnh JPEG thành một PDF (mỗi ảnh một trang, giữ tỷ lệ, cạnh dài 842 điểm ~ khổ A4). Ảnh nhúng nguyên bản (DCTDecode),
 * không nén lại. Trả về byte của tệp PDF.
 */
export function imagesToPdf(pages: readonly { bytes: Uint8Array; width: number; height: number; components?: number }[]): Uint8Array {
  if (!pages.length) throw new Error('Chưa có trang nào.');
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (id: number, body: string) => {
    offsets[id] = size;
    push(`${id} 0 obj\n${body}\nendobj\n`);
  };
  push('%PDF-1.4\n');
  const total = 2 + pages.length * 3;
  const pageIds = pages.map((_, index) => 3 + index * 3);
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((page, index) => {
    const pageId = pageIds[index]!;
    const imageId = pageId + 1;
    const contentId = pageId + 2;
    const scale = 842 / Math.max(page.width, page.height);
    const w = Math.max(1, Math.round(page.width * scale));
    const h = Math.max(1, Math.round(page.height * scale));
    object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${index} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    offsets[imageId] = size;
    push(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /${page.components === 1 ? 'DeviceGray' : page.components === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\nstream\n`);
    push(page.bytes);
    push('\nendstream\nendobj\n');
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im${index} Do Q`;
    object(contentId, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const xref = size;
  let table = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= total; id += 1) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(`${table}trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
