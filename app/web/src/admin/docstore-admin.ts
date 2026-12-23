// M28-12 (docs/61 mục 3.1–3.4, 3.7, 3.8, 6 số 5; PL-72, PL-73 — CHUA-DOI-CHIEU): kiểu dữ liệu và hàm thuần của Quản trị → Kho hồ sơ.
// Cây mẫu công ty – đơn vị, loại hồ sơ, nhóm thời hạn lưu, sổ văn thư và mẫu số, độ khẩn và hạn mặc định, từ điển tìm, trích chữ.
// Mọi giá trị là cấu hình của 368 (CLAUDE.md: không viết cứng); máy chủ kiểm lại khi lưu (KHO_HO_SO_CAU_HINH). Giao diện chỉ dựng
// bảng sửa và báo trước vài lỗi dễ thấy (mã lặp, cha không có) để người sửa không phải chờ máy chủ.

export type CellValue = string | number | boolean | null | string[];
export type ConfigRow = Record<string, CellValue>;

export interface Option {
  value: string;
  label: string;
}

/** Kiểu ô của bảng sửa. `nullable`: ô trống lưu là null (không phải chuỗi rỗng). */
export type CellKind =
  | { kind: 'text'; nullable?: boolean }
  | { kind: 'number'; nullable?: boolean }
  | { kind: 'select'; options: Option[]; nullable?: boolean; emptyLabel?: string }
  | { kind: 'check' }
  | { kind: 'list' }
  | { kind: 'multi'; options: Option[] };

export interface EditorColumn {
  key: string;
  label: string;
  cell: CellKind;
}

/** Chữ người gõ → giá trị lưu của ô. Số không hợp lệ giữ nguyên chuỗi để máy chủ báo lỗi đúng chỗ. */
export function parseCell(cell: CellKind, raw: string | boolean): CellValue {
  switch (cell.kind) {
    case 'check':
      return Boolean(raw);
    case 'list':
      return String(raw).split(',').map((item) => item.trim()).filter(Boolean);
    case 'number': {
      const text = String(raw).trim();
      if (text === '') return cell.nullable ? null : '';
      const n = Number(text);
      return Number.isFinite(n) ? n : text;
    }
    case 'text':
    case 'select': {
      const text = String(raw);
      return cell.nullable && text.trim() === '' ? null : text;
    }
    case 'multi':
      return [];
  }
}

/** Giá trị lưu → chữ hiện trong ô. */
export function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

/** Bật, tắt một lựa chọn của ô nhiều lựa chọn, giữ thứ tự của danh sách lựa chọn. */
export function toggleMulti(current: CellValue | undefined, value: string, options: Option[]): string[] {
  const set = new Set(Array.isArray(current) ? current : []);
  if (set.has(value)) set.delete(value);
  else set.add(value);
  return options.map((option) => option.value).filter((code) => set.has(code));
}

/** Dòng trống theo cột (ô chọn bắt buộc lấy lựa chọn đầu). */
export function blankRow(columns: EditorColumn[], patch: ConfigRow = {}): ConfigRow {
  const row: ConfigRow = {};
  for (const column of columns) {
    const cell = column.cell;
    row[column.key] = cell.kind === 'check' ? false
      : cell.kind === 'list' || cell.kind === 'multi' ? []
      : cell.kind === 'select' && !cell.nullable ? cell.options[0]?.value ?? ''
      : cell.kind === 'number' ? (cell.nullable ? null : 0)
      : (cell.kind === 'text' || cell.kind === 'select') && cell.nullable ? null
      : '';
  }
  return { ...row, ...patch };
}

/** Lỗi thấy được trước khi gửi: mã trống, mã lặp (không phân biệt hoa thường nếu `ignoreCase`). */
export function codeProblems(rows: readonly ConfigRow[], key: string, label: string, ignoreCase = false): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const raw = cellText(row[key]).trim();
    if (!raw) {
      problems.push(`Dòng ${index + 1}: thiếu ${label}.`);
      return;
    }
    const code = ignoreCase ? raw.toLowerCase() : raw;
    if (seen.has(code)) problems.push(`${label} "${raw}" bị lặp.`);
    seen.add(code);
  });
  return problems;
}

/** Cây mẫu: mã cha phải có trong cây và không tự trỏ về mình. */
export function templateProblems(rows: readonly ConfigRow[]): string[] {
  const problems = codeProblems(rows, 'ma', 'Mã thư mục');
  const codes = new Set(rows.map((row) => cellText(row.ma).trim()));
  for (const row of rows) {
    const parent = cellText(row.maCha).trim();
    if (!parent) continue;
    if (parent === cellText(row.ma).trim()) problems.push(`Thư mục "${cellText(row.ma)}" không được là cha của chính nó.`);
    else if (!codes.has(parent)) problems.push(`Thư mục "${cellText(row.ma)}": mã cha "${parent}" không có trong cây.`);
  }
  return problems;
}

/** Nhãn căn cứ của nhóm thời hạn lưu: trống số năm hoặc căn cứ → CHUA-DOI-CHIEU (PL-73; không tự đặt số năm theo trí nhớ). */
export function retentionLegalLabel(row: ConfigRow): 'CHUA-DOI-CHIEU' | 'CO-CAN-CU' {
  const hasYears = typeof row.soNam === 'number' || row.vinhVien === true;
  return hasYears && cellText(row.canCu).trim() ? 'CO-CAN-CU' : 'CHUA-DOI-CHIEU';
}

/** Thời hạn hiển thị: "10 năm", "Vĩnh viễn", "Chưa có số năm — không đến hạn". */
export function retentionText(row: ConfigRow): string {
  if (row.vinhVien === true) return 'Vĩnh viễn';
  if (typeof row.soNam === 'number') return `${row.soNam} năm`;
  return 'Chưa có số năm — không đến hạn';
}

/** Biểu thức mẫu trích chữ: mỗi dòng một biểu thức. */
export function linesToList(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter(Boolean);
}

/** Mẫu số văn thư phải có {so} (máy chủ cũng kiểm). */
export function numberPatternProblems(rows: readonly ConfigRow[]): string[] {
  return rows.filter((row) => !cellText(row.mauSo).includes('{so}')).map((row) => `Sổ "${cellText(row.ma)}": mẫu số phải có {so}.`);
}

export const COLLECT_OPTIONS: Option[] = [
  { value: 'VAN_BAN_DEN', label: 'Văn bản đến' },
  { value: 'VAN_BAN_DI', label: 'Văn bản đi' },
  { value: 'NOI_BO', label: 'Văn bản nội bộ' },
  { value: 'NHAN_SU', label: 'Nhân sự (M19)' },
  { value: 'DAU_THAU', label: 'Đấu thầu (M17)' },
  { value: 'MAY', label: 'Thiết bị, xe máy (M13)' },
  { value: 'AN_TOAN', label: 'An toàn (M23)' },
  { value: 'LUU_TRU_DU_AN', label: 'Lưu trữ dự án đã kết thúc' },
];

export const CONFIDENTIALITY_OPTIONS: Option[] = [
  { value: 'BINH_THUONG', label: 'Bình thường' },
  { value: 'HAN_CHE', label: 'Hạn chế' },
  { value: 'MAT', label: 'Mật' },
];

export const DESCRIPTION_FIELD_OPTIONS: Option[] = [
  { value: 'soVanBan', label: 'Số' },
  { value: 'ngayVanBan', label: 'Ngày' },
  { value: 'noiBanHanh', label: 'Nơi ban hành' },
  { value: 'trichYeu', label: 'Trích yếu' },
  { value: 'nguoiKy', label: 'Người ký' },
];

export const ANCHOR_OPTIONS: Option[] = [
  { value: 'NGAY_VAN_BAN', label: 'Ngày văn bản' },
  { value: 'KET_THUC_NAM', label: 'Hết năm' },
  { value: 'KET_THUC_DU_AN', label: 'Dự án kết thúc' },
  { value: 'KET_THUC_HOP_DONG', label: 'Hợp đồng kết thúc' },
];

export const DIRECTION_OPTIONS: Option[] = [
  { value: 'DEN', label: 'Đến' },
  { value: 'DI', label: 'Đi' },
  { value: 'NOI_BO', label: 'Nội bộ' },
];

export function templateColumns(docTypes: Option[]): EditorColumn[] {
  return [
    { key: 'ma', label: 'Mã', cell: { kind: 'text' } },
    { key: 'ten', label: 'Tên thư mục', cell: { kind: 'text' } },
    { key: 'maCha', label: 'Mã cha', cell: { kind: 'text', nullable: true } },
    { key: 'thuTu', label: 'Thứ tự', cell: { kind: 'number' } },
    { key: 'tuGom', label: 'Tự gom', cell: { kind: 'select', options: COLLECT_OPTIONS, nullable: true, emptyLabel: '— Không —' } },
    { key: 'loaiMacDinh', label: 'Loại mặc định', cell: { kind: 'select', options: docTypes, nullable: true, emptyLabel: '— Không —' } },
    { key: 'doMatMacDinh', label: 'Độ mật mặc định', cell: { kind: 'select', options: CONFIDENTIALITY_OPTIONS, nullable: true, emptyLabel: '— Theo loại —' } },
    { key: 'quyenXem', label: 'Quyền cần có', cell: { kind: 'text', nullable: true } },
  ];
}

export function docTypeColumns(groups: Option[]): EditorColumn[] {
  return [
    { key: 'ma', label: 'Mã', cell: { kind: 'text' } },
    { key: 'ten', label: 'Tên loại', cell: { kind: 'text' } },
    { key: 'nhomThoiHan', label: 'Nhóm thời hạn', cell: { kind: 'select', options: groups, nullable: true, emptyLabel: '— Chưa xếp —' } },
    { key: 'doMatMacDinh', label: 'Độ mật', cell: { kind: 'select', options: CONFIDENTIALITY_OPTIONS } },
    { key: 'truongBatBuoc', label: 'Trường bắt buộc', cell: { kind: 'multi', options: DESCRIPTION_FIELD_OPTIONS } },
    { key: 'khoaKhiBanHanh', label: 'Khóa khi ban hành', cell: { kind: 'check' } },
    { key: 'canOcr', label: 'Nhận dạng chữ', cell: { kind: 'check' } },
    { key: 'tuKhoa', label: 'Từ khóa tìm', cell: { kind: 'list' } },
  ];
}

export const RETENTION_COLUMNS: EditorColumn[] = [
  { key: 'ma', label: 'Mã', cell: { kind: 'text' } },
  { key: 'ten', label: 'Tên nhóm', cell: { kind: 'text' } },
  { key: 'soNam', label: 'Số năm', cell: { kind: 'number', nullable: true } },
  { key: 'vinhVien', label: 'Vĩnh viễn', cell: { kind: 'check' } },
  { key: 'mocTinh', label: 'Mốc tính', cell: { kind: 'select', options: ANCHOR_OPTIONS } },
  { key: 'canCu', label: 'Căn cứ', cell: { kind: 'text', nullable: true } },
];

export const BOOK_COLUMNS: EditorColumn[] = [
  { key: 'ma', label: 'Mã sổ', cell: { kind: 'text' } },
  { key: 'ten', label: 'Tên sổ', cell: { kind: 'text' } },
  { key: 'chieu', label: 'Chiều', cell: { kind: 'select', options: DIRECTION_OPTIONS } },
  { key: 'mauSo', label: 'Mẫu số', cell: { kind: 'text' } },
  { key: 'loaiVanBan', label: 'Loại văn bản', cell: { kind: 'list' } },
];

export const URGENCY_COLUMNS: EditorColumn[] = [
  { key: 'ma', label: 'Mã', cell: { kind: 'text' } },
  { key: 'ten', label: 'Tên độ khẩn', cell: { kind: 'text' } },
  { key: 'hanNgayLamViec', label: 'Hạn xử lý (ngày làm việc)', cell: { kind: 'number', nullable: true } },
];

export const CHANNEL_COLUMNS: EditorColumn[] = [
  { key: 'ma', label: 'Mã', cell: { kind: 'text' } },
  { key: 'ten', label: 'Cách nhận, gửi', cell: { kind: 'text' } },
];

export const DICTIONARY_COLUMNS: EditorColumn[] = [
  { key: 'vietTat', label: 'Viết tắt, đồng nghĩa', cell: { kind: 'text' } },
  { key: 'dayDu', label: 'Cụm đầy đủ', cell: { kind: 'text' } },
];

/** Mẫu trích chữ: năm nhóm biểu thức. */
export const PATTERN_GROUPS: { key: 'so' | 'ngay' | 'trichYeu' | 'noiBanHanh' | 'nguoiKy'; label: string }[] = [
  { key: 'so', label: 'Số văn bản' },
  { key: 'ngay', label: 'Ngày (nhóm đặt tên d, m, y)' },
  { key: 'trichYeu', label: 'Trích yếu' },
  { key: 'noiBanHanh', label: 'Nơi ban hành' },
  { key: 'nguoiKy', label: 'Người ký' },
];

export interface TrichChuConfig {
  bat: boolean;
  soTrangOcrToiDa: number;
  kyTuToiThieuMoiTrang: number;
  soTrangLon: number;
  gioChayLon: { tu: string; den: string };
  mau: Record<'so' | 'ngay' | 'trichYeu' | 'noiBanHanh' | 'nguoiKy', string[]>;
}

export interface VanThuConfig {
  doKhan: { ma: string; ten: string; hanNgayLamViec: number | null }[];
  doKhanMacDinh: string;
  cachNhanGui: { ma: string; ten: string }[];
  soCongTy: { ma: string; ten: string; chieu: string; mauSo: string; loaiVanBan: string[] }[];
  soDuAn: { ma: string; ten: string; chieu: string; mauSo: string; loaiVanBan: string[] }[];
  noiBanHanh: string;
}

/** M28-13 (docs/61 mục 4.8): cấu hình `khoHoSo.timTheoNghia`. */
export interface TimTheoNghiaConfig {
  bat: boolean;
  diaChi: string;
  moHinh: string;
  loaiTep: string[];
  dungLuongToiDaMb: number;
  gioChay: { tu: string; den: string };
  soDoanToiDaMoiTep: number;
  diemToiThieu: number;
  /** M28-13c: điểm tối thiểu riêng cho ảnh, cảnh video; trống = như điểm tối thiểu chung. */
  diemToiThieuAnh?: number;
  /** RS-2312b: khoảng cách tối đa tới điểm cao nhất của cùng nhóm (chữ / hình) trong một lượt tìm; trống = không cắt. */
  khoangCachToiDa?: number;
  soKetQuaNghiaToiDa: number;
  /** M28-13e: lập chỉ mục cả ảnh hiện trường đính kèm nhật ký thi công (máy chủ M28-13d). Cấu hình cũ chưa có → bật. */
  anhNhatKy?: boolean;
}

/** Trạng thái chỉ mục (GET /kho-ho-so/tim-theo-nghia/trang-thai). */
export interface SemanticStatus {
  bat: boolean;
  daCaiTienTrinh: boolean;
  dangChay: boolean;
  trongKhungGio: boolean;
  moHinh: string;
  viec: { cho: number; dangChay: number; xong: number; loi: number };
  soDoan: number;
  loiGanNhat: { tepId: string; tenTep: string; loi: string | null; luc: string | null }[];
  thongBao: string | null;
}

/** Cùng quy tắc máy chủ: tiến trình mô hình chỉ ở chính máy chủ (localhost, 127.x, ::1). */
export function isLocalModelAddress(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

/** Lỗi của ô nhập cấu hình tìm theo nghĩa (tiếng Việt); rỗng = gửi được. */
export function semanticConfigProblems(config: TimTheoNghiaConfig): string[] {
  const problems: string[] = [];
  const address = config.diaChi.trim();
  if (address && !isLocalModelAddress(address)) problems.push('Địa chỉ tiến trình mô hình phải ở trên chính máy chủ (localhost, 127.0.0.1 hoặc ::1) — tài liệu kho không gửi ra ngoài.');
  if (config.bat && !address) problems.push('Muốn bật tìm theo nghĩa phải ghi địa chỉ tiến trình mô hình đã cài trên máy chủ.');
  if (!config.moHinh.trim()) problems.push('Ghi tên mô hình.');
  if (config.loaiTep.length === 0) problems.push('Chọn ít nhất một loại tệp.');
  if (config.loaiTep.some((ext) => !/^[a-z0-9]{2,5}$/.test(ext))) problems.push('Đuôi tệp chỉ gồm chữ và số, không có dấu chấm.');
  if (!Number.isInteger(config.dungLuongToiDaMb) || config.dungLuongToiDaMb < 1 || config.dungLuongToiDaMb > 4096) problems.push('Dung lượng tối đa từ 1 đến 4096 MB.');
  if (!Number.isInteger(config.diemToiThieu) || config.diemToiThieu < 0 || config.diemToiThieu > 10_000) problems.push('Điểm tối thiểu từ 0 đến 10.000.');
  if (config.diemToiThieuAnh !== undefined && (!Number.isInteger(config.diemToiThieuAnh) || config.diemToiThieuAnh < 0 || config.diemToiThieuAnh > 10_000)) problems.push('Điểm tối thiểu cho ảnh từ 0 đến 10.000, hoặc để trống.');
  if (config.khoangCachToiDa !== undefined && (!Number.isInteger(config.khoangCachToiDa) || config.khoangCachToiDa < 0 || config.khoangCachToiDa > 10_000)) problems.push('Khoảng cách tới điểm cao nhất từ 0 đến 10.000, hoặc để trống.');
  if (!Number.isInteger(config.soDoanToiDaMoiTep) || config.soDoanToiDaMoiTep < 1) problems.push('Số đoạn tối đa mỗi tệp phải là số nguyên dương.');
  if (!Number.isInteger(config.soKetQuaNghiaToiDa) || config.soKetQuaNghiaToiDa < 1 || config.soKetQuaNghiaToiDa > 1000) problems.push('Số kết quả theo nghĩa từ 1 đến 1000.');
  return problems;
}

export interface DocStoreAdminConfig {
  cayMauCongTy: ConfigRow[];
  cayMauDonVi: ConfigRow[];
  loaiHoSo: ConfigRow[];
  thoiHanLuu: ConfigRow[];
  trichChu: TrichChuConfig;
  tuDienTim: ConfigRow[];
  /** M28-13; máy chủ cũ chưa có thì thiếu. */
  timTheoNghia?: TimTheoNghiaConfig;
  macDinh: {
    cayMauCongTy: ConfigRow[];
    cayMauDonVi: ConfigRow[];
    loaiHoSo: ConfigRow[];
    thoiHanLuu: ConfigRow[];
    trichChu: TrichChuConfig;
    tuDienTim: ConfigRow[];
    timTheoNghia?: TimTheoNghiaConfig;
  };
  phapLy?: { thoiHanLuu?: string };
}

/** Thứ tự cây mẫu để xem: cha trước con, cùng cha theo thứ tự rồi mã. Dòng có cha không có trong cây đứng cuối. */
export function orderedTemplateRows(rows: readonly ConfigRow[]): (ConfigRow & { cap: number })[] {
  const byParent = new Map<string, ConfigRow[]>();
  const codes = new Set(rows.map((row) => cellText(row.ma)));
  for (const row of rows) {
    const parent = cellText(row.maCha);
    const key = parent && codes.has(parent) ? parent : '';
    byParent.set(key, [...(byParent.get(key) ?? []), row]);
  }
  const out: (ConfigRow & { cap: number })[] = [];
  const seen = new Set<ConfigRow>();
  const walk = (parent: string, depth: number) => {
    const children = [...(byParent.get(parent) ?? [])].sort((a, b) => Number(a.thuTu ?? 0) - Number(b.thuTu ?? 0) || cellText(a.ma).localeCompare(cellText(b.ma)));
    for (const child of children) {
      if (seen.has(child)) continue;
      seen.add(child);
      out.push({ ...child, cap: depth });
      walk(cellText(child.ma), depth + 1);
    }
  };
  walk('', 0);
  for (const row of rows) if (!seen.has(row)) out.push({ ...row, cap: 0 });
  return out;
}
