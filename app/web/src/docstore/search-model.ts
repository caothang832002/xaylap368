// M28-12 (docs/61 mục 4.8, 6 số 4): kiểu dữ liệu và hàm thuần của màn hình Tìm hồ sơ — thẻ bộ lọc đã hiểu (bấm để sửa, bỏ),
// đổi bộ lọc đã hiểu thành bộ lọc chọn tay gửi lại máy chủ, tách trích đoạn thành phần thường / phần tô, đường dẫn "Mở đúng trang".
// M28-13b (docs/61 mục 4.8): kết quả khớp theo nghĩa — nhãn "khớp nội dung ảnh", "trang … (theo nghĩa)", "nghe thấy ở phút …",
// "cảnh ở giây …"; đường dẫn mở tài liệu phát từ đúng giây (`tim-ho-so/mo/<tài liệu>/giay/<số>`).
// Lọc quyền hoàn toàn ở máy chủ (lọc trong câu truy vấn, trước khi xếp hạng); giao diện không lọc, không đếm thêm.

/** Bộ lọc máy chủ đã hiểu (ParsedFilters của M28-7). */
export interface ParsedFilters {
  loai: { ma: string; ten: string } | null;
  duAn: { id: string; ten: string } | null;
  hangMuc: { ten: string; ids: string[] } | null;
  donVi: { id: string; ten: string } | null;
  chieu: 'DEN' | 'DI' | null;
  tuNgay: string | null;
  denNgay: string | null;
  noiGui: { id: string; ten: string } | null;
  tuKhoa: string[];
}

/** Bộ lọc chọn tay gửi kèm câu hỏi (`boLoc` của POST /kho-ho-so/tim-bang-loi) khi người tìm sửa, bỏ thẻ. */
export interface ManualFilters {
  loai?: string;
  duAnId?: string;
  donViId?: string;
  hangMuc?: string;
  chieu?: 'DEN' | 'DI';
  tuNgay?: string;
  denNgay?: string;
  noiGui?: string;
  tuKhoa?: string[];
}

export interface SearchHit {
  taiLieuId: string;
  ten: string;
  phamVi: string;
  duAn: { id: string; ma: string; ten: string } | null;
  thuMuc: { id: string; ten: string };
  loai: string | null;
  doMat: string;
  trangThai: string;
  soVanBan: string | null;
  ngayVanBan: string | null;
  trichYeu: string | null;
  tep: { id: string; tenTep: string; phienBanId: string } | null;
  trang: number | null;
  khop: 'SO_VAN_BAN' | 'TEN_TRICH_YEU' | 'NOI_DUNG' | 'MO_TA' | 'BO_LOC' | 'NGHIA';
  /** M28-13: đoạn khớp nghĩa tốt nhất (trống khi tìm theo nghĩa chưa bật hoặc không khớp nghĩa). */
  khopNghia?: SemanticMatch | null;
  trichDoan: { chu: string; toSang: [number, number][] } | null;
}

export interface SemanticMatch {
  loai: 'TRANG' | 'ANH' | 'AM_THANH' | 'VIDEO';
  trang: number | null;
  giayBatDau: number | null;
  giayKetThuc: number | null;
  /** 0–10.000. */
  diem: number;
}

export interface SearchResponse {
  nhatKyId: string;
  nhaCungCap: string | null;
  boLoc: ParsedFilters;
  boLocDaHieu: string[];
  tong: number;
  trang: number;
  soDong: number;
  ketQua: SearchHit[];
  thongBao: string | null;
  /** M28-13: mã nhà cung cấp véc-tơ khi lượt này có tìm theo nghĩa; null/thiếu = chỉ tìm theo chữ. */
  nhaCungCapNghia?: string | null;
  /** M28-13e: ảnh hiện trường nhật ký M2 khớp nghĩa (máy chủ đã lọc quyền; chỉ trang 1). Không tính vào `tong`. */
  anhNhatKy?: DiaryPhotoHit[];
  /** GY-0020: biên bản lập ở mục Nghiệm thu khớp câu hỏi (máy chủ đã lọc quyền; chỉ trang 1). Không tính vào `tong`. */
  bienBanNghiemThu?: { tong: number; muc: AcceptanceHit[] };
}

/** GY-0020: một biên bản của mục Nghiệm thu. */
export interface AcceptanceHit {
  id: string;
  so: string;
  phienBan: number;
  /** Ngày biên bản YYYY-MM-DD. */
  ngay: string;
  loai: string;
  trangThai: string;
  ketLuan: string | null;
  duAn: { id: string; ma: string; ten: string };
  hangMuc: string | null;
  viTri: string | null;
}

/** M28-13d/13e: một ảnh hiện trường đính kèm nhật ký thi công khớp nghĩa với câu hỏi. */
export interface DiaryPhotoHit {
  nhatKyId: string;
  duAnId: string;
  tenDuAn: string;
  /** Ngày nhật ký YYYY-MM-DD. */
  ngay: string;
  tepId: string;
  tenTep: string;
  /** Độ giống × 10.000. */
  diem: number;
}

/** Đường dẫn mở nhật ký chứa ảnh. */
export function diaryPhotoPath(hit: Pick<DiaryPhotoHit, 'nhatKyId'>): string {
  return `nhat-ky/${hit.nhatKyId}`;
}

/** Ngày YYYY-MM-DD → dd/mm/yyyy; không đúng dạng thì giữ nguyên. */
export function diaryPhotoDate(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : day;
}

export type FilterKey = 'loai' | 'duAn' | 'hangMuc' | 'donVi' | 'chieu' | 'thoiGian' | 'noiGui' | 'tuKhoa';

export interface FilterChip {
  key: FilterKey;
  /** Nhãn hiện trên thẻ, cùng cách viết với `boLocDaHieu` của máy chủ. */
  label: string;
}

export const MATCH_LABELS: Record<SearchHit['khop'], string> = {
  SO_VAN_BAN: 'Khớp số văn bản',
  TEN_TRICH_YEU: 'Khớp tên, trích yếu',
  NOI_DUNG: 'Khớp nội dung',
  MO_TA: 'Khớp mô tả, tên tệp',
  BO_LOC: 'Theo bộ lọc',
  NGHIA: 'Khớp theo nghĩa',
};

/** Giây → "m:ss" (dưới 1 giờ) hoặc "h:mm:ss". */
export function clockText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Nhãn chỗ khớp nghĩa: "khớp nội dung ảnh", "trang 3 (theo nghĩa)", "nghe thấy ở phút 2:00", "cảnh ở giây 15". */
export function semanticText(match: SemanticMatch | null | undefined): string | null {
  if (!match) return null;
  switch (match.loai) {
    case 'ANH':
      return 'khớp nội dung ảnh';
    case 'TRANG':
      return match.trang ? `trang ${match.trang} (theo nghĩa)` : 'khớp nội dung trang (theo nghĩa)';
    case 'AM_THANH':
      return match.giayBatDau == null ? 'nghe thấy trong đoạn ghi âm' : `nghe thấy ở phút ${clockText(match.giayBatDau)}`;
    case 'VIDEO':
      return match.giayBatDau == null ? 'cảnh trong video' : `cảnh ở giây ${match.giayBatDau}`;
  }
}

/** Giây cần phát khi mở kết quả (ghi âm, video khớp nghĩa); không phải thì null. */
export function playSecond(hit: Pick<SearchHit, 'khopNghia'>): number | null {
  const match = hit.khopNghia;
  if (!match || (match.loai !== 'AM_THANH' && match.loai !== 'VIDEO') || match.giayBatDau == null) return null;
  return match.giayBatDau;
}

/** Chữ trên nút mở kết quả. */
export function openLabel(hit: Pick<SearchHit, 'trang' | 'khopNghia'>): string {
  const second = playSecond(hit);
  if (second !== null) return hit.khopNghia!.loai === 'AM_THANH' ? `Nghe từ ${clockText(second)}` : `Xem từ giây ${second}`;
  return hit.trang ? `Mở đúng trang ${hit.trang}` : 'Mở tài liệu';
}

export const PAGE_SIZE = 20;

/** YYYY-MM-DD → dd/mm/yyyy. */
export function viDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function timeLabel(from: string, to: string): string {
  const [a, b] = [viDate(from), viDate(to)];
  if (a === b) return a;
  return `${from.slice(0, 4) === to.slice(0, 4) ? a.slice(0, 5) : a}–${b}`;
}

/** Thẻ bộ lọc đã hiểu, mỗi thẻ một khóa để bỏ hoặc sửa riêng. Thứ tự và chữ theo `filterLabels` của máy chủ. */
export function filterChips(filters: ParsedFilters): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.loai) chips.push({ key: 'loai', label: `Loại: ${filters.loai.ten.toLowerCase()}` });
  if (filters.chieu && !(filters.loai && /(đến|đi)$/i.test(filters.loai.ten))) chips.push({ key: 'chieu', label: `Chiều: ${filters.chieu === 'DEN' ? 'đến' : 'đi'}` });
  if (filters.duAn) chips.push({ key: 'duAn', label: `Dự án: ${filters.duAn.ten}` });
  if (filters.hangMuc) chips.push({ key: 'hangMuc', label: `Hạng mục: ${filters.hangMuc.ten}` });
  if (filters.donVi) chips.push({ key: 'donVi', label: `Đơn vị: ${filters.donVi.ten}` });
  if (filters.noiGui) chips.push({ key: 'noiGui', label: `Nơi gửi: ${filters.noiGui.ten}` });
  if (filters.tuNgay && filters.denNgay) chips.push({ key: 'thoiGian', label: `Thời gian: ${timeLabel(filters.tuNgay, filters.denNgay)}` });
  else if (filters.tuNgay) chips.push({ key: 'thoiGian', label: `Thời gian: từ ${viDate(filters.tuNgay)}` });
  else if (filters.denNgay) chips.push({ key: 'thoiGian', label: `Thời gian: đến ${viDate(filters.denNgay)}` });
  if (filters.tuKhoa.length) chips.push({ key: 'tuKhoa', label: `Từ khóa: ${filters.tuKhoa.join(', ')}` });
  return chips;
}

/** Bộ lọc đã hiểu → bộ lọc chọn tay để gửi lại (máy chủ đối chiếu lại với danh mục trong phạm vi người tìm). */
export function toManual(filters: ParsedFilters): ManualFilters {
  const out: ManualFilters = {};
  if (filters.loai) out.loai = filters.loai.ma;
  if (filters.duAn) out.duAnId = filters.duAn.id;
  if (filters.donVi) out.donViId = filters.donVi.id;
  if (filters.hangMuc) out.hangMuc = filters.hangMuc.ten;
  if (filters.chieu) out.chieu = filters.chieu;
  if (filters.tuNgay) out.tuNgay = filters.tuNgay;
  if (filters.denNgay) out.denNgay = filters.denNgay;
  if (filters.noiGui) out.noiGui = filters.noiGui.ten;
  if (filters.tuKhoa.length) out.tuKhoa = [...filters.tuKhoa];
  return out;
}

/** Bỏ một thẻ: trả bộ lọc chọn tay còn lại. Bỏ loại "công văn đến/đi" thì bỏ luôn chiều đi kèm (thẻ chiều đang ẩn trong thẻ loại). */
export function withoutChip(filters: ParsedFilters, key: FilterKey): ManualFilters {
  const out = toManual(filters);
  switch (key) {
    case 'loai':
      delete out.loai;
      if (filters.loai && /(đến|đi)$/i.test(filters.loai.ten)) delete out.chieu;
      break;
    case 'duAn':
      delete out.duAnId;
      break;
    case 'hangMuc':
      delete out.hangMuc;
      break;
    case 'donVi':
      delete out.donViId;
      break;
    case 'chieu':
      delete out.chieu;
      break;
    case 'thoiGian':
      delete out.tuNgay;
      delete out.denNgay;
      break;
    case 'noiGui':
      delete out.noiGui;
      break;
    case 'tuKhoa':
      delete out.tuKhoa;
      break;
  }
  return out;
}

/** Còn điều kiện nào không (bỏ hết thẻ thì không gửi tìm — tránh trả cả kho). */
export function hasCondition(filters: ManualFilters): boolean {
  return Object.entries(filters).some(([key, value]) => (key === 'tuKhoa' ? Array.isArray(value) && value.length > 0 : Boolean(value)));
}

/** Ô nhập của hộp sửa bộ lọc (chuỗi; trống = bỏ). */
export interface FilterForm {
  loai: string;
  duAnId: string;
  hangMuc: string;
  chieu: '' | 'DEN' | 'DI';
  tuNgay: string;
  denNgay: string;
  noiGui: string;
  tuKhoa: string;
}

export function filterForm(filters: ParsedFilters): FilterForm {
  return {
    loai: filters.loai?.ma ?? '',
    duAnId: filters.duAn?.id ?? '',
    hangMuc: filters.hangMuc?.ten ?? '',
    chieu: filters.chieu ?? '',
    tuNgay: filters.tuNgay ?? '',
    denNgay: filters.denNgay ?? '',
    noiGui: filters.noiGui?.ten ?? '',
    tuKhoa: filters.tuKhoa.join(', '),
  };
}

/** Hộp sửa → bộ lọc chọn tay. Giữ đơn vị đã hiểu (hộp không sửa đơn vị, chỉ bỏ được bằng thẻ). Lỗi trả chuỗi tiếng Việt. */
export function formToManual(form: FilterForm, previous: ParsedFilters): ManualFilters | string {
  if (form.tuNgay && form.denNgay && form.tuNgay > form.denNgay) return 'Từ ngày phải trước đến ngày.';
  const out: ManualFilters = {};
  if (form.loai) out.loai = form.loai;
  if (form.duAnId) out.duAnId = form.duAnId;
  if (previous.donVi) out.donViId = previous.donVi.id;
  if (form.hangMuc.trim()) out.hangMuc = form.hangMuc.trim();
  if (form.chieu) out.chieu = form.chieu;
  if (form.tuNgay) out.tuNgay = form.tuNgay;
  if (form.denNgay) out.denNgay = form.denNgay;
  if (form.noiGui.trim()) out.noiGui = form.noiGui.trim();
  const words = form.tuKhoa.split(',').map((word) => word.trim()).filter(Boolean);
  if (words.length > 20) return 'Tối đa 20 từ khóa.';
  if (words.length) out.tuKhoa = words;
  if (!hasCondition(out)) return 'Giữ lại ít nhất một điều kiện.';
  return out;
}

/** Trích đoạn → các phần liên tiếp, phần nào cần tô. Khoảng tô lệch, chồng nhau được gộp và cắt trong độ dài chữ. */
export function snippetParts(snippet: { chu: string; toSang: [number, number][] } | null): { text: string; mark: boolean }[] {
  if (!snippet || !snippet.chu) return [];
  const text = snippet.chu;
  const ranges = snippet.toSang
    .map(([from, to]) => [Math.max(0, Math.min(from, text.length)), Math.max(0, Math.min(to, text.length))] as [number, number])
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  const parts: { text: string; mark: boolean }[] = [];
  let at = 0;
  for (const [from, to] of merged) {
    if (from > at) parts.push({ text: text.slice(at, from), mark: false });
    parts.push({ text: text.slice(from, to), mark: true });
    at = to;
  }
  if (at < text.length) parts.push({ text: text.slice(at), mark: false });
  return parts;
}

/** "trang 3 / tệp X.pdf" — chỉ khi có tệp; không có trang (khớp mô tả) thì chỉ tên tệp. */
export function locationText(hit: Pick<SearchHit, 'tep' | 'trang'>): string | null {
  if (!hit.tep) return null;
  return hit.trang ? `trang ${hit.trang} / tệp ${hit.tep.tenTep}` : `tệp ${hit.tep.tenTep}`;
}

/** Số – ngày của kết quả: "12/QĐ-GL · 01/09/2026", thiếu phần nào bỏ phần đó. */
export function numberDateText(hit: Pick<SearchHit, 'soVanBan' | 'ngayVanBan'>): string {
  return [hit.soVanBan, hit.ngayVanBan ? viDate(hit.ngayVanBan) : null].filter(Boolean).join(' · ') || '—';
}

/** Đường dẫn trang tìm kèm câu hỏi: `tim-ho-so/hoi/<câu hỏi mã hóa>`. */
export function searchPath(question?: string | null): string {
  const text = question?.trim();
  return text ? `tim-ho-so/hoi/${encodeURIComponent(text)}` : 'tim-ho-so';
}

/** "Mở đúng trang": `tim-ho-so/mo/<tài liệu>[/trang/<số>]` — mở chi tiết tài liệu (mọi phạm vi) với khung xem đặt sẵn ở trang đó. */
export function openPath(hit: Pick<SearchHit, 'taiLieuId' | 'trang'> & Partial<Pick<SearchHit, 'khopNghia'>>): string {
  const second = playSecond(hit);
  if (second !== null) return `tim-ho-so/mo/${hit.taiLieuId}/giay/${second}`;
  return hit.trang ? `tim-ho-so/mo/${hit.taiLieuId}/trang/${hit.trang}` : `tim-ho-so/mo/${hit.taiLieuId}`;
}
