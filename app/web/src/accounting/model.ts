// M15-4 (docs/51 mục M15.6): kiểu dữ liệu và hàm thuần của màn hình "Kết nối kế toán" và nhãn trạng thái kế toán ở trang chứng từ gốc.
// Phần mềm KHÔNG hạch toán: chỉ xuất chứng từ kèm mã đã ánh xạ; phần mềm kế toán của 368 là sổ chính thức. Giao diện không tự tính tiền —
// số dư, chênh đều do máy chủ tính (chuỗi số nguyên đồng).
import type { Tone } from '../components/ui';
import { canDo, type Me } from '../components/common';

export const ACCOUNTING_TABS = [
  ['hop-thu-di', 'Hộp thư đi'],
  ['loi', 'Lỗi'],
  ['anh-xa', 'Ánh xạ'],
  ['giao-tiep', 'Giao tiếp'],
  ['ky-quan-tri', 'Kỳ quản trị'],
  ['doi-chieu', 'Đối chiếu'],
] as const;
export type AccountingTab = (typeof ACCOUNTING_TABS)[number][0];
export const isAccountingTab = (value: string | undefined): value is AccountingTab => ACCOUNTING_TABS.some(([code]) => code === value);

/** Quyền để hiện mục menu "Kết nối kế toán" (kế toán, kế toán trưởng, quản trị, ban giám đốc mở lại kỳ). */
export const ACCOUNTING_MENU_PERMISSIONS = ['KE_TOAN_KET_NOI', 'KE_TOAN_ANH_XA', 'KY_QUAN_TRI_KHOA', 'KY_QUAN_TRI_MO', 'DOI_CHIEU_KE_TOAN'];

/**
 * KT-VT (issue #53): quyền để thấy từng thẻ, khớp máy chủ (accounting-link.controller.ts requireOutbox, requireMappingView;
 * accounting-exchange.controller.ts; accounting-period.controller.ts). `null` = quyền toàn công ty, 'BAT_KY' = ở bất kỳ phạm vi nào.
 * Thẻ Kỳ quản trị mở cho mọi người thấy mục menu (ban giám đốc chỉ có KY_QUAN_TRI_MO nên vào thẳng thẻ này, không tải chứng từ).
 */
export const ACCOUNTING_TAB_PERMISSIONS: Record<AccountingTab, { quyen: readonly string[]; pham: null | 'BAT_KY' }> = {
  'hop-thu-di': { quyen: ['KE_TOAN_KET_NOI'], pham: 'BAT_KY' },
  loi: { quyen: ['KE_TOAN_KET_NOI'], pham: 'BAT_KY' },
  'anh-xa': { quyen: ['KE_TOAN_ANH_XA', 'KE_TOAN_KET_NOI'], pham: 'BAT_KY' },
  'giao-tiep': { quyen: ['KE_TOAN_KET_NOI'], pham: null },
  'ky-quan-tri': { quyen: ACCOUNTING_MENU_PERMISSIONS, pham: 'BAT_KY' },
  'doi-chieu': { quyen: ['DOI_CHIEU_KE_TOAN'], pham: null },
};

/** Các thẻ người dùng được thấy. Chưa tải được thông tin người dùng thì hiện đủ; máy chủ sẽ từ chối nếu thiếu quyền. */
export function visibleAccountingTabs(me: Me | null): AccountingTab[] {
  return ACCOUNTING_TABS.map(([code]) => code).filter((code) => {
    const rule = ACCOUNTING_TAB_PERMISSIONS[code];
    return me === null || rule.quyen.some((p) => canDo(me, p, rule.pham));
  });
}

export type OutboxStatus = 'CHO_XUAT' | 'LOI' | 'DA_XUAT' | 'DA_HACH_TOAN' | 'CAN_HUY' | 'DA_HUY';
export const OUTBOX_STATUSES: OutboxStatus[] = ['CHO_XUAT', 'LOI', 'DA_XUAT', 'DA_HACH_TOAN', 'CAN_HUY', 'DA_HUY'];

export const OUTBOX_STATUS: Record<OutboxStatus, { text: string; tone: Tone }> = {
  CHO_XUAT: { text: 'Chờ xuất', tone: 'tin' },
  LOI: { text: 'Lỗi ánh xạ', tone: 'loi' },
  DA_XUAT: { text: 'Đã xuất, chưa hạch toán', tone: 'cho' },
  DA_HACH_TOAN: { text: 'Đã hạch toán', tone: 'dat' },
  CAN_HUY: { text: 'Cần hủy bên kế toán', tone: 'cho' },
  DA_HUY: { text: 'Đã hủy bên kế toán', tone: 'nhap' },
};

export const statusText = (s: string) => OUTBOX_STATUS[s as OutboxStatus]?.text ?? s;
export const statusTone = (s: string): Tone => OUTBOX_STATUS[s as OutboxStatus]?.tone ?? 'nhap';

/** Nguồn chứng từ gốc (khớp `AccountingDocKind` ở máy chủ) dùng cho nhãn trạng thái kế toán. */
export type AccountingSource = 'HOA_DON' | 'THU_CHI' | 'HOA_DON_NCC' | 'KY_THANH_TOAN' | 'CHI_NCC' | 'PHIEU_KHO' | 'CHI_PHI_GHI_TAY' | 'BANG_LUONG';

export interface SourceStatus {
  loai: string;
  trangThai: OutboxStatus;
  maHachToan: string | null;
  lanThayDoi: number;
  soLoi: number;
}

/**
 * Nhãn ở trang chứng từ gốc (docs/51 mục M15.6): chưa xuất, đã xuất, đã hạch toán + mã. Lỗi ánh xạ vẫn là "chưa xuất" (kèm lý do) để
 * người ở phân hệ gốc hiểu nghiệp vụ của họ đã thành công. Không có bản ghi (chứng từ chưa đủ điều kiện xuất, ví dụ bản nháp) thì null.
 */
export function sourceStatusLabel(s: SourceStatus | null | undefined): { text: string; tone: Tone; title: string } | null {
  if (!s) return null;
  switch (s.trangThai) {
    case 'CHO_XUAT':
      return { text: 'Kế toán: chưa xuất', tone: 'tin', title: 'Chứng từ đang chờ xuất sang phần mềm kế toán.' };
    case 'LOI':
      return { text: 'Kế toán: chưa xuất (thiếu ánh xạ)', tone: 'cho', title: 'Còn mã chưa ánh xạ sang mã bên kế toán; kế toán bổ sung ở mục Kết nối kế toán.' };
    case 'DA_XUAT':
      return { text: 'Kế toán: đã xuất', tone: 'cho', title: 'Đã xuất tệp, chờ kế toán nhập kết quả hạch toán.' };
    case 'DA_HACH_TOAN':
      return { text: `Kế toán: đã hạch toán${s.maHachToan ? ` · ${s.maHachToan}` : ''}`, tone: 'dat', title: 'Phần mềm kế toán đã ghi sổ chứng từ này.' };
    case 'CAN_HUY':
      return { text: 'Kế toán: cần hủy bên kế toán', tone: 'cho', title: 'Chứng từ đã đổi hoặc hủy sau khi xuất; kế toán phải hủy bút toán cũ.' };
    case 'DA_HUY':
      return { text: 'Kế toán: đã hủy', tone: 'nhap', title: 'Bút toán cũ đã được hủy bên phần mềm kế toán.' };
    default:
      return null;
  }
}

export interface OutboxRow {
  id: string;
  /** null: chứng từ không thuộc dự án (BANG_LUONG — M19-6b). */
  duAnId: string | null;
  loai: string;
  tenLoai: string;
  chungTuGocId: string;
  lanThayDoi: number;
  khoaNghiepVu: string;
  ngay: string;
  so: string;
  noiDung: unknown;
  loi: string[] | null;
  trangThai: OutboxStatus;
  maHachToan: string | null;
  soLanXuat: number;
  xuatLanCuoi: string | null;
}

export interface OutboxList {
  ghiChu: string;
  dem: Record<OutboxStatus, number>;
  cacLoai: { loai: string; ten: string }[];
  muc: OutboxRow[];
}

export interface MappingRef {
  loai: string;
  maNoiBo: string;
  ten: string;
}

export interface ErrorGroups {
  tong: number;
  nhom: { loi: string; anhXa: MappingRef | null; chungTu: { id: string; loai: string; tenLoai: string; so: string; ngay: string }[] }[];
}

export interface MappingRow {
  id: string;
  loai: string;
  maNoiBo: string;
  tenNoiBo: string | null;
  maKeToan: string;
  tenKeToan: string | null;
  hieuLucTu: string;
}

export interface MappingList {
  ghiChu: string;
  cacLoai: { loai: string; ten: string }[];
  muc: MappingRow[];
}

export interface Candidate {
  maNoiBo: string;
  ten: string;
  maKeToan: string | null;
}

export interface Exchange {
  id: string;
  chieu: 'XUAT' | 'NHAP';
  boKetNoi: string;
  tenTep: string;
  kichThuoc: number;
  soChungTu: number;
  soLoi: number;
  ketQua: 'THANH_CONG' | 'CO_LOI' | 'LOI';
  tomTat: unknown;
  phatLaiCua: string | null;
  luc: string;
}

export interface Mismatch {
  id: string;
  chungTuXuatId: string;
  duAnId: string | null;
  khoaNghiepVu: string;
  maHienTai: string | null;
  maNhapVe: string;
  luc: string;
}

export const EXCHANGE_RESULT: Record<Exchange['ketQua'], { text: string; tone: Tone }> = {
  THANH_CONG: { text: 'Thành công', tone: 'dat' },
  CO_LOI: { text: 'Có lỗi', tone: 'cho' },
  LOI: { text: 'Lỗi', tone: 'loi' },
};

export interface Period {
  thang: string;
  trangThai: 'MO' | 'KHOA';
  khoaLuc: string | null;
  moLaiLuc: string | null;
  lyDoMoLai: string | null;
}

export interface BalanceImport {
  id: string;
  ngay: string;
  loai: 'CONG_NO_PHAI_THU' | 'CONG_NO_PHAI_TRA';
  tenTep: string;
  soDong: number;
  luc: string;
}

export interface CauseRow {
  id: string;
  khoa: string;
  loai: string;
  ngay: string;
  so: string;
  soTien: string | null;
  trangThai: string;
  maHachToan: string | null;
  maHienTai?: string | null;
  maNhapVe?: string;
}

export interface ReconcileRow {
  maDoiTuong: string | null;
  maCongTrinh: string | null;
  doiTac: { id: string; ma: string | null; ten: string | null }[];
  duAnId: string | null;
  soDuKeToan: string;
  soDuPhanMem: string;
  chenh: string;
  ghiChu: string | null;
  chungTu?: { chuaXuat: CauseRow[]; daXuatChuaHachToan: CauseRow[]; chenhMa: CauseRow[] };
}

export interface Reconcile {
  id: string;
  ngay: string;
  loai: BalanceImport['loai'];
  tenTep: string;
  tong: { soDuKeToan: string; soDuPhanMem: string; soDong: number; soDongChenh: number };
  chenh: ReconcileRow[];
  khop: ReconcileRow[];
  ghiChu: string;
}

export const BALANCE_KIND: Record<BalanceImport['loai'], string> = { CONG_NO_PHAI_THU: 'Công nợ phải thu', CONG_NO_PHAI_TRA: 'Công nợ phải trả' };

/** "2026-03" → "tháng 3/2026". */
export function monthLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  return m ? `tháng ${Number(m[2])}/${m[1]}` : key;
}

/** Tháng đã kết thúc so với hôm nay (chỉ khóa được tháng đã qua — máy chủ kiểm lại). `today` dạng YYYY-MM-DD. */
export function monthEnded(key: string, today: string): boolean {
  return key < today.slice(0, 7);
}

/** Đường dẫn trang chứng từ gốc của một bản ghi xuất (null khi phân hệ gốc chưa có trang riêng cho chứng từ đó). */
export function sourcePath(loai: string, sourceId: string, projectId: string | null): string | null {
  // Bảng lương (M19-6b) không thuộc dự án; màn hình kỳ lương là việc M19-10 — chưa có trang để mở.
  if (loai === 'BANG_LUONG') return null;
  if (!projectId && loai !== 'KY_THAU_PHU' && loai !== 'NHAP_KHO' && loai !== 'XUAT_KHO') return null;
  switch (loai) {
    case 'HOA_DON_RA':
      return `du-an/${projectId}/dong-tien/hoa-don`;
    case 'THU':
    case 'CHI':
      return `du-an/${projectId}/dong-tien/thu-chi`;
    case 'HOA_DON_VAO':
      return `du-an/${projectId}/kho/hoa-don/${sourceId}`;
    case 'CHI_NCC':
      return `du-an/${projectId}/kho/cong-no`;
    case 'KY_THAU_PHU':
      return `thanh-toan/${sourceId}`;
    case 'NHAP_KHO':
    case 'XUAT_KHO':
      return `phieu-kho/${sourceId}`;
    case 'CHI_PHI_GHI_TAY':
      return `du-an/${projectId}/chi-phi/so`;
    default:
      return null;
  }
}

/** Bộ lọc hộp thư đi → chuỗi truy vấn (bỏ ô trống). */
export function outboxQuery(f: { trangThai: string; loai: string; duAnId: string; thang: string }): string {
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return q ? `?${q}` : '';
}

/** Lọc ánh xạ theo ô tìm (mã nội bộ, tên nội bộ, mã và tên bên kế toán; không phân biệt hoa thường). */
export function filterMappings(rows: readonly MappingRow[], loai: string, term: string): MappingRow[] {
  const t = term.trim().toLowerCase();
  return rows.filter((r) => (!loai || r.loai === loai) && (!t || [r.maNoiBo, r.tenNoiBo ?? '', r.maKeToan, r.tenKeToan ?? ''].some((v) => v.toLowerCase().includes(t))));
}

// M15-4b: nhập ánh xạ từ Excel (xem trước rồi ghi) và tài khoản mặc định theo loại chứng từ.
export interface MappingImportRow {
  dong: number;
  loai: string;
  tenLoai: string;
  maNoiBo: string;
  tenNoiBo: string;
  maKeToan: string;
  tenKeToan: string | null;
  hieuLucTu: string;
  viec: 'TAO' | 'SUA' | 'GIU';
  maCu: string | null;
}

export interface MappingImportResult {
  xemTruoc: boolean;
  tong: { TAO: number; SUA: number; GIU: number };
  dong: MappingImportRow[];
}

export const IMPORT_ACTION: Record<MappingImportRow['viec'], { text: string; tone: Tone }> = {
  TAO: { text: 'Thêm mới', tone: 'tin' },
  SUA: { text: 'Sửa mã', tone: 'cho' },
  GIU: { text: 'Giữ nguyên', tone: 'nhap' },
};

/** "Thêm 3, sửa 1, giữ nguyên 2" — câu tóm tắt lần nhập. */
export function importSummary(t: MappingImportResult['tong']): string {
  return `thêm ${t.TAO}, sửa ${t.SUA}, giữ nguyên ${t.GIU}`;
}

export interface AccountDefaultRow {
  loai: string;
  tenLoai: string;
  no: string | null;
  co: string | null;
  thue: string | null;
}

/** Bảng tài khoản đang sửa → nội dung gửi (chỉ các loại có đổi; ô trống gửi null để xóa). */
export function accountPayload(original: readonly AccountDefaultRow[], edited: readonly AccountDefaultRow[]): Record<string, { no: string | null; co: string | null; thue: string | null }> {
  const clean = (v: string | null) => (v ?? '').trim() || null;
  const out: Record<string, { no: string | null; co: string | null; thue: string | null }> = {};
  for (const e of edited) {
    const o = original.find((x) => x.loai === e.loai);
    const next = { no: clean(e.no), co: clean(e.co), thue: clean(e.thue) };
    if (!o || clean(o.no) !== next.no || clean(o.co) !== next.co || clean(o.thue) !== next.thue) out[e.loai] = next;
  }
  return out;
}
