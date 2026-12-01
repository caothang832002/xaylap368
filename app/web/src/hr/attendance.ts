// M19-9 (docs/52 mục 6.3, 6.4, 6.7): kiểu dữ liệu và hàm thuần của chấm công văn phòng, ngày lễ – phép năm, đơn nghỉ, trang Của tôi.
// Công và ngày phép đi qua máy chủ dạng chữ "1", "0,5" (phần vạn đổi ra) — ở đây chỉ đổi qua lại bằng thao tác chuỗi, không dùng số thực.

export interface AttendanceSymbol { ma: string; ten: string; congPhanVan: number; tinhLuong: boolean; truPhepNam: boolean; loai: string }

export interface GridCell { ngay: string; kyHieu: string | null; cong: string; nguon: 'NHAP_TAY' | 'DON_NGHI' | 'THE_CHAM_CONG' | 'TRONG' | string; loaiNgay: 'THUONG' | 'NGHI_TUAN' | 'LE' | string; chiDoc: boolean }

export interface SheetRow {
  nhanVienId: string;
  ma: string;
  hoTen: string;
  congThucTe: string;
  nghiCoLuong: Record<string, string>;
  congKhongLuong: string;
  phutLamThemThuong: number;
  phutLamThemNgayNghi: number;
  phutLamThemNgayLe: number;
  ngay: GridCell[];
}

export interface SheetPreview {
  thang: string;
  phamVi: string;
  trangThai: 'MO' | 'DA_CHOT';
  bangCongId: string | null;
  congChuan: string;
  dong: SheetRow[];
  thieu: {
    ngayChuaCham: { nhanVienId: string; hoTen: string; ngay: string[] }[];
    donNghiChoDuyet: { id: string; hoTen: string; tuNgay: string; denNgay: string }[];
    theChuaDuyet: { theId: string; ngay: string; hoTen: string }[];
  };
  pl52: { nhanVienId: string; hoTen: string; noiDung: string[] }[];
}

export type LeaveStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'TU_CHOI' | 'HUY';
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TU_CHOI: 'Từ chối', HUY: 'Đã hủy' };
export const leaveTone = (s: LeaveStatus) => (s === 'DA_DUYET' ? 'dat' : s === 'CHO_DUYET' ? 'cho' : s === 'TU_CHOI' ? 'loi' : 'nhap') as 'dat' | 'cho' | 'loi' | 'nhap';

export interface LeaveRow {
  id: string;
  nhanVienId: string;
  kyHieu: string;
  tuNgay: string;
  denNgay: string;
  nuaNgayDau: boolean;
  nuaNgayCuoi: boolean;
  lyDo: string | null;
  trangThai: LeaveStatus;
  soNgay: string;
  vuotPhep: boolean;
  yKien: string | null;
  nhanVien?: { ma: string | null; hoTen: string | null };
  phepConLai?: string | null;
}

export interface LeaveBalanceView { nam: number; daNhap: boolean; canCu: string | null; duocHuong: string; chuyenSang: string; daDung: string; conLai: string; conLaiPhanVan: number }

export const SOURCE_LABELS: Record<string, string> = { THE_CHAM_CONG: 'Thẻ công trường', DON_NGHI: 'Đơn nghỉ', NHAP_TAY: 'Văn phòng', TRONG: '—' };

/** "1" → 10000, "0,5" → 5000, "12,25" → 122500; chữ không hợp lệ → null. Không qua số thực. */
export function parseBp(text: string): number | null {
  const t = text.trim().replace('.', ',');
  const m = /^(\d{1,4})(?:,(\d{1,4}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 10_000 + Number((m[2] ?? '').padEnd(4, '0') || '0');
}

/** 15000 → "1,5". */
export function bpLabel(bp: number): string {
  const whole = Math.floor(bp / 10_000);
  const rest = bp % 10_000;
  return rest === 0 ? String(whole) : `${whole},${String(rest).padStart(4, '0').replace(/0+$/, '')}`;
}

/** Tổng công của các ô (chữ dạng "1", "0,5"). */
export function sumCells(cells: readonly { cong: string }[]): string {
  return bpLabel(cells.reduce((sum, c) => sum + (parseBp(c.cong) ?? 0), 0));
}

/** Tổng theo ký hiệu (ô có ký hiệu văn phòng hoặc đơn nghỉ) — cột tổng theo loại của lưới. Ô từ thẻ M13 gom vào "THE". */
export function totalsBySymbol(cells: readonly GridCell[]): Record<string, string> {
  const out = new Map<string, number>();
  for (const c of cells) {
    if (c.nguon === 'TRONG') continue;
    const key = c.nguon === 'THE_CHAM_CONG' ? 'THE' : (c.kyHieu ?? '?');
    out.set(key, (out.get(key) ?? 0) + (parseBp(c.cong) ?? 0));
  }
  return Object.fromEntries([...out.entries()].map(([k, v]) => [k, bpLabel(v)]));
}

/** Chữ trong ô của lưới: ký hiệu văn phòng/đơn nghỉ, "T" + công cho thẻ công trường, trống cho ô chưa chấm. */
export function cellText(c: GridCell): string {
  if (c.nguon === 'THE_CHAM_CONG') return `T${c.cong === '1' ? '' : c.cong}`;
  if (c.nguon === 'TRONG') return '';
  return c.kyHieu ?? '';
}

/** Lớp màu của ô: thẻ công trường, đơn nghỉ là nhãn khác màu, không sửa được; ngày nghỉ tuần, lễ tô nền nhạt. */
export function cellClass(c: GridCell): string {
  const parts = ['ui-o-cong'];
  if (c.nguon === 'THE_CHAM_CONG') parts.push('ui-o-cong-the');
  if (c.nguon === 'DON_NGHI') parts.push('ui-o-cong-nghi');
  if (c.loaiNgay !== 'THUONG') parts.push('ui-o-cong-nghi-tuan');
  return parts.join(' ');
}

/** Ký hiệu dùng cho đơn nghỉ: chỉ loại nghỉ có lương / không lương. */
export const leaveSymbols = (symbols: readonly AttendanceSymbol[]) => symbols.filter((s) => s.loai === 'NGHI_CO_LUONG' || s.loai === 'NGHI_KHONG_LUONG');

/** Đơn "chờ tôi duyệt": đang chờ duyệt và không phải đơn của chính tôi. */
export function waitingForMe(rows: readonly LeaveRow[], myEmployeeId: string | null): LeaveRow[] {
  return rows.filter((r) => r.trangThai === 'CHO_DUYET' && r.nhanVienId !== myEmployeeId);
}

/** Kiểm đơn nghỉ trước khi gửi (máy chủ vẫn kiểm lại). */
export function leaveProblems(d: { kyHieu: string; tuNgay: string; denNgay: string }): string[] {
  const out: string[] = [];
  if (!d.kyHieu) out.push('Chọn loại nghỉ.');
  if (!d.tuNgay || !d.denNgay) out.push('Chọn từ ngày, đến ngày.');
  else if (d.denNgay < d.tuNgay) out.push('Đến ngày phải sau hoặc bằng từ ngày.');
  return out;
}

/** Số ngày phép nhập dạng "12" hoặc "12,5" → phần vạn; sai → null. */
export const leaveDaysToBp = parseBp;
