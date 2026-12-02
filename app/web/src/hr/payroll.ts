// M19-10 (docs/52 mục 6.5; mục 4.6, 4.10): kiểu dữ liệu, nhãn và hàm thuần của màn hình bảng lương — danh sách kỳ, một kỳ (bảng lương,
// kiểm tra, phân bổ, luồng duyệt, xuất), tạm ứng lương, thành phần lương. Tính lương, che lương, tách nhiệm vụ đều ở máy chủ; giao diện chỉ
// ẩn bớt nút theo quyền và hiện ô "Không được xem" khi máy chủ trả null. Tiền là chuỗi số nguyên đồng (không qua số thực).
import type { Me } from '../components/common';
import type { Tone } from '../components/ui';

export type PeriodStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_CHOT' | 'DA_CHI';
export type ItemSource = 'TINH' | 'NHAP_TAY' | 'GOI_Y_CHUA_XAC_NHAN' | 'NHAP_TEP';
export type ComponentKind = 'THU_NHAP' | 'KHAU_TRU' | 'DONG_GOP_CONG_TY';
export type CalcMethod = 'CO_DINH_THEO_HD' | 'THEO_CONG' | 'THEO_GIO' | 'NHAP_TAY' | 'NHAP_TEP' | 'CONG_THUC_NOI_BO' | 'THEO_QUY_TAC_PHAP_LY' | 'KPI';
export type AdvanceStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'TU_CHOI' | 'DA_TRU' | 'HUY';

export const PERIOD_STATUS_LABELS: Record<PeriodStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', DA_CHOT: 'Đã chốt', DA_CHI: 'Đã chi' };
export const periodTone = (s: PeriodStatus): Tone => (s === 'DA_CHOT' || s === 'DA_CHI' ? 'dat' : s === 'NHAP' ? 'nhap' : s === 'DA_DUYET' ? 'tin' : 'cho');
export const SOURCE_LABELS: Record<ItemSource, string> = { TINH: 'Tính tự động', NHAP_TAY: 'Nhập tay', GOI_Y_CHUA_XAC_NHAN: 'Gợi ý chưa xác nhận', NHAP_TEP: 'Nhập từ tệp' };
export const KIND_LABELS: Record<ComponentKind, string> = { THU_NHAP: 'Thu nhập', KHAU_TRU: 'Khấu trừ', DONG_GOP_CONG_TY: 'Công ty đóng' };
export const METHOD_LABELS: Record<CalcMethod, string> = {
  CO_DINH_THEO_HD: 'Cố định theo hợp đồng',
  THEO_CONG: 'Theo công',
  THEO_GIO: 'Theo giờ làm thêm',
  NHAP_TAY: 'Nhập tay',
  NHAP_TEP: 'Nhập từ tệp',
  CONG_THUC_NOI_BO: 'Công thức nội bộ',
  THEO_QUY_TAC_PHAP_LY: 'Theo quy tắc pháp lý',
  KPI: 'Thưởng theo KPI cá nhân',
};
export const HOUR_KIND_LABELS: Record<string, string> = { THUONG: 'Ngày thường', NGAY_NGHI: 'Ngày nghỉ', NGAY_LE: 'Ngày lễ', TONG: 'Tổng các loại' };
export const ADVANCE_STATUS_LABELS: Record<AdvanceStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TU_CHOI: 'Từ chối', DA_TRU: 'Đã trừ vào lương', HUY: 'Đã hủy' };
export const advanceTone = (s: AdvanceStatus): Tone => (s === 'DA_DUYET' || s === 'DA_TRU' ? 'dat' : s === 'TU_CHOI' ? 'loi' : s === 'CHO_DUYET' ? 'cho' : 'nhap');

// Thẻ của một kỳ lương (đường dẫn #/nhan-su/luong/:id/<thẻ>).
export type PayrollTab = 'bang' | 'kiem-tra' | 'phan-bo' | 'duyet' | 'xuat';
export const PAYROLL_TABS: { id: PayrollTab; label: string }[] = [
  { id: 'bang', label: 'Bảng lương' },
  { id: 'kiem-tra', label: 'Kiểm tra' },
  { id: 'phan-bo', label: 'Phân bổ chi phí' },
  { id: 'duyet', label: 'Luồng duyệt' },
  { id: 'xuat', label: 'Xuất' },
];
export const isPayrollTab = (v: string | undefined): v is PayrollTab => PAYROLL_TABS.some((t) => t.id === v);

// ---------------------------------------------------------------- Kiểu dữ liệu từ máy chủ

export interface PeriodHead {
  id: string;
  thang: string;
  phamVi: string;
  donViId: string | null;
  trangThai: PeriodStatus;
  congChuan: number;
  lanChot: number;
  nguoiLapId: string | null;
  trinhLuc: string | null;
  duyetLuc: string | null;
  chotLuc: string | null;
  huyChotLuc: string | null;
  lyDoHuyChot: string | null;
  ghiChu: string | null;
  ngayChi: string | null;
  chungTuChi: string | null;
}

export interface PeriodListItem extends PeriodHead {
  soNguoi: number;
  tongThuNhap: string | null;
  tongThucLinh: string | null;
  tongCongTyDong: string | null;
}

export interface PeriodComponent { id: string; ma: string; ten: string; loai: ComponentKind; cachTinh: CalcMethod; maQuyTac: string | null }

export interface LineItem {
  thanhPhanId: string;
  soTien: string | null;
  nguon: ItemSource;
  goiY: string | null;
  maQuyTac: string | null;
  phienBanQuyTac: number | null;
  daSuaTay: boolean;
  lyDoSua: string | null;
}

export interface PeriodLine {
  id: string;
  nhanVienId: string;
  ma: string;
  hoTen: string;
  laCuaToi: boolean;
  congTinhLuong: number;
  congChuan: number;
  khoan: LineItem[];
  tongThuNhap: string | null;
  tongKhauTru: string | null;
  truTamUng: string | null;
  thucLinh: string | null;
  congTyDong: string | null;
}

export interface PeriodDetail extends PeriodHead {
  thongBaoPhapLy: string | null;
  thanhPhan: PeriodComponent[];
  dong: PeriodLine[];
  /** M20-6c: hiện nút "Lấy gợi ý thưởng từ KPI" (kỳ nháp, người lập lương, có thành phần KPI, bảng thưởng không trống). */
  coGoiYThuongKpi?: boolean;
  bangThuongKpiDaDuyet?: boolean;
  canhBaoDuyet?: string[];
  canhBao?: CheckItem[];
}

export interface CheckItem { loai: string; nhanVienId: string | null; noiDung: string }
export interface CheckResult { chan: CheckItem[]; canhBao: CheckItem[] }

export interface SplitView {
  kyId: string;
  thang: string;
  trangThai: PeriodStatus;
  theoNoi: { duAnId: string | null; donViId: string | null; ten: string; soNguoi: number; soTien: string; ghiSoChiPhi: string }[];
  theoNguoi: { nhanVienId: string; ma: string; hoTen: string; ten: string; tyTrongPhanVan: number; soTien: string; coCongTheM13: boolean }[] | null;
}

export interface AdvanceRow {
  id: string;
  nhanVienId: string;
  ma: string;
  hoTen: string;
  ngay: string;
  soTien: string | null;
  lyDo: string;
  truVaoThang: string;
  trangThai: AdvanceStatus;
  daTruVaoKy: string | null;
  nguoiLapId: string | null;
  yKien: string | null;
}

/** Nút của một tạm ứng theo trạng thái (người lập lương; duyệt do M14 quyết người duyệt). */
export function advanceActions(a: Pick<AdvanceRow, 'trangThai'>, rights: ReturnType<typeof payrollRights>): ('SUA' | 'TRINH' | 'DUYET' | 'TU_CHOI' | 'HUY')[] {
  const out: ('SUA' | 'TRINH' | 'DUYET' | 'TU_CHOI' | 'HUY')[] = [];
  if ((a.trangThai === 'NHAP' || a.trangThai === 'TU_CHOI') && rights.lap) out.push('SUA');
  if (a.trangThai === 'NHAP' && rights.lap) out.push('TRINH');
  if (a.trangThai === 'CHO_DUYET' && rights.vao) out.push('DUYET', 'TU_CHOI');
  if (['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI'].includes(a.trangThai) && rights.lap) out.push('HUY');
  return out;
}

export interface PayComponentView {
  id: string;
  ma: string;
  ten: string;
  loai: ComponentKind;
  cachTinh: CalcMethod;
  khoanHopDong: string | null;
  soTien: string | null;
  loaiGio: string | null;
  bieuThuc: string | null;
  maQuyTac: string | null;
  phanQuyTac: string | null;
  chiuThue: boolean;
  tinhBaoHiem: boolean;
  thuTu: number;
  lamTron: 'HALF_UP' | 'DOWN' | 'UP';
  donViLamTron: string;
  dangDung: boolean;
  ghiChu: string | null;
}

export interface PreviewResult {
  khoan: { ma: string; ten: string; loai: ComponentKind; laBanNhap: boolean; soTien: string | null; nguon: ItemSource; goiY: string | null; ghiChu: string | null }[];
  tongThuNhap: string;
  tongKhauTru: string;
  thucLinh: string;
  congTyDong: string;
  thongBaoPhapLy: string | null;
}

// ---------------------------------------------------------------- Quyền (chỉ để ẩn bớt nút; máy chủ quyết định)

function hasCompany(me: Me | null, permission: string): boolean {
  return Boolean(me && !me.taiKhoanNgoai && (me.vaiTro ?? []).some((r) => r.duAnId === null && r.quyen.includes(permission)));
}

export function payrollRights(me: Me | null) {
  const xem = hasCompany(me, 'LUONG_XEM');
  const lap = hasCompany(me, 'LUONG_LAP');
  const chot = hasCompany(me, 'LUONG_CHOT');
  return { vao: xem || lap || chot, xemLuong: xem, lap, chot, suaThanhPhan: chot };
}

export const PAYROLL_MENU_PERMISSIONS = ['LUONG_XEM', 'LUONG_LAP', 'LUONG_CHOT'];

/**
 * Nút làm được ở trạng thái kỳ (docs/52 mục 4.6): người lập không chốt kỳ của mình (máy chủ chặn — ở đây ẩn cho gọn). Duyệt, trả lại do M14
 * quyết người duyệt nên luôn hiện khi chờ duyệt; máy chủ trả lỗi nếu không phải lượt của người này.
 */
export type PeriodAction = 'TINH_LAI' | 'TRINH' | 'XOA' | 'DUYET' | 'TRA_LAI' | 'CHOT' | 'HUY_CHOT' | 'DA_CHI';

export function periodActions(p: Pick<PeriodHead, 'trangThai' | 'nguoiLapId' | 'lanChot'>, rights: ReturnType<typeof payrollRights>, myUserId: string | null): PeriodAction[] {
  const out: PeriodAction[] = [];
  if (p.trangThai === 'NHAP' && rights.lap) {
    out.push('TINH_LAI', 'TRINH');
    if (p.lanChot === 0) out.push('XOA');
  }
  if (p.trangThai === 'CHO_DUYET' && rights.vao) out.push('DUYET', 'TRA_LAI');
  const maker = myUserId !== null && p.nguoiLapId === myUserId;
  if (p.trangThai === 'DA_DUYET' && rights.chot && !maker) out.push('CHOT');
  if (p.trangThai === 'DA_CHOT' && rights.chot) out.push('HUY_CHOT', 'DA_CHI');
  return out;
}

// ---------------------------------------------------------------- Hàm thuần của bảng lương

/** Tháng "2036-05" → "05/2036". */
export const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

/** Phạm vi kỳ: "CT" → toàn công ty; "DV:<id>" → tên đơn vị nếu biết. */
export function scopeLabel(scope: string, units: readonly { id: string; name?: string; ten?: string }[] = []): string {
  if (scope === 'CT') return 'Toàn công ty';
  const id = scope.startsWith('DV:') ? scope.slice(3) : scope;
  const u = units.find((x) => x.id === id);
  return `Đơn vị ${u?.name ?? u?.ten ?? ''}`.trim();
}

/** Công dạng số máy chủ trả (đã chia phần vạn, ví dụ 21.5) → chữ "21,5". Chỉ để hiển thị. */
export const dayText = (n: number) => String(n).replace('.', ',');

/** Mục của một dòng theo thành phần. */
export const itemOf = (line: PeriodLine, componentId: string) => line.khoan.find((k) => k.thanhPhanId === componentId) ?? null;

/**
 * Các ô của một cột có gợi ý mà chưa lấy (nguồn khác GOI_Y_CHUA_XAC_NHAN, có goiY, giá trị đang khác gợi ý), bỏ dòng của chính người xem
 * (máy chủ chặn sửa dòng của mình). Dùng cho nút "Lấy gợi ý cả cột".
 */
export function suggestTargets(lines: readonly PeriodLine[], componentId: string): { lineId: string; hoTen: string }[] {
  const out: { lineId: string; hoTen: string }[] = [];
  for (const l of lines) {
    if (l.laCuaToi) continue;
    const it = itemOf(l, componentId);
    if (!it || it.goiY === null || it.nguon === 'GOI_Y_CHUA_XAC_NHAN') continue;
    if (it.soTien === it.goiY && it.daSuaTay) continue;
    out.push({ lineId: l.id, hoTen: l.hoTen });
  }
  return out;
}

/** Cột có ít nhất một ô có gợi ý (để hiện nút "Lấy gợi ý cả cột"). */
export const hasSuggestions = (lines: readonly PeriodLine[], componentId: string) => lines.some((l) => itemOf(l, componentId)?.goiY !== null && itemOf(l, componentId)?.goiY !== undefined);

/** Cộng chuỗi số nguyên đồng (BigInt, không qua số thực). Ô bị che (null) thì cả tổng là null. */
export function sumMoney(values: readonly (string | null)[]): string | null {
  let total = 0n;
  for (const v of values) {
    if (v === null) return null;
    total += BigInt(v);
  }
  return total.toString();
}

/** Ghi đè một mục tính tự động lần đầu phải có lý do (máy chủ cũng chặn). */
export const needsReason = (item: LineItem) => item.nguon === 'TINH' && !item.daSuaTay;

export const CHECK_LABELS: Record<string, string> = {
  THUC_LINH_AM: 'Thực lĩnh âm',
  CONG_KHONG_HOP_DONG: 'Có công mà không có hợp đồng',
  KHONG_CO_CONG: 'Có hợp đồng mà không có dòng công',
  THEO_LUAT_TRONG: 'Thành phần theo luật còn trống',
  TAM_UNG_CHUA_TRU: 'Tạm ứng đã duyệt chưa trừ',
  CONG_NGOAI_HOP_DONG: 'Công ngoài thời hạn hợp đồng',
};

/** Gom mục kiểm tra theo loại (hiện thành từng nhóm). */
export function groupChecks(items: readonly CheckItem[]): { loai: string; ten: string; muc: CheckItem[] }[] {
  const out: { loai: string; ten: string; muc: CheckItem[] }[] = [];
  for (const c of items) {
    let g = out.find((x) => x.loai === c.loai);
    if (!g) {
      g = { loai: c.loai, ten: CHECK_LABELS[c.loai] ?? c.loai, muc: [] };
      out.push(g);
    }
    g.muc.push(c);
  }
  return out;
}

/** Công nhập dạng "26" hoặc "21,5" → phần vạn (không qua số thực). Sai thì ném lỗi tiếng Việt. */
export function parseDaysBp(text: string, fieldName: string): number {
  const t = text.trim().replace('.', ',');
  if (!/^\d{1,2}(,\d{1,4})?$/.test(t)) throw new Error(`${fieldName} phải là số ngày công, ví dụ 26 hoặc 21,5.`);
  const [w, f = ''] = t.split(',');
  return Number(w) * 10_000 + Number(f.padEnd(4, '0'));
}

/** Tháng kế tiếp của "YYYY-MM" (gợi ý tháng lập kỳ mới). */
export function nextMonth(m: string): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
}
