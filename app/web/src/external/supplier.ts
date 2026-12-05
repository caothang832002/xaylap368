// M8-11 (docs/58 mục G.3): kiểu dữ liệu và hàm thuần của trang rút gọn cho NHÀ CUNG CẤP (tài khoản ngoài vai trò NHA_CUNG_CAP).
// Chỉ gọi các đường dẫn `nha-cung-cap/...` máy chủ đã mở ở M8-10 (app/server/src/external/supplier-portal.controller.ts).
// Giao diện không tự tính tiền: tổng báo giá, đã trả, còn phải trả đều do máy chủ trả về. Ở đây chỉ kiểm dạng ô nhập trước khi gửi
// (máy chủ vẫn kiểm lại) và đổi số người gõ sang chuỗi số nguyên đồng / chuỗi thập phân — không qua số thực.
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { parseMoneyInput } from '../payments/model';
import { parsePercentBp } from '../format';
import type { Me } from '../components/common';

export const SUPPLIER_ROLE = 'NHA_CUNG_CAP';

/** Tài khoản ngoài này có vai trò nhà cung cấp ở ít nhất một dự án không. */
export function isSupplier(me: Me | null): boolean {
  return Boolean(me?.taiKhoanNgoai) && (me?.vaiTro ?? []).some((r) => r.vaiTro === SUPPLIER_ROLE);
}

/** Chỉ là nhà cung cấp (không kiêm vai trò ngoài khác): trang đầu sau đăng nhập là Báo giá. */
export function isSupplierOnly(me: Me | null): boolean {
  return isSupplier(me) && (me?.vaiTro ?? []).every((r) => r.vaiTro === SUPPLIER_ROLE);
}

// ------------------------------------------------------------ Yêu cầu báo giá

export type QuoteState = 'CON_HAN' | 'HET_HAN' | 'DA_DONG' | 'DA_HUY';
export const QUOTE_STATE_LABELS: Record<QuoteState, string> = { CON_HAN: 'Còn hạn', HET_HAN: 'Hết hạn', DA_DONG: 'Đã đóng', DA_HUY: 'Đã hủy' };

export const QUOTE_TABS = ['con-han', 'da-gui', 'da-dong'] as const;
export type QuoteTab = (typeof QUOTE_TABS)[number];
export const QUOTE_TAB_LABELS: Record<QuoteTab, string> = { 'con-han': 'Còn hạn, chưa gửi', 'da-gui': 'Đã gửi', 'da-dong': 'Đã đóng' };

export function isQuoteTab(value: string | undefined | null): value is QuoteTab {
  return (QUOTE_TABS as readonly string[]).includes(value ?? '');
}

export interface QuoteRequestRow {
  id: string;
  so: string;
  ngay: string;
  hanNhan: string;
  duAnId: string | null;
  tenDuAn: string | null;
  trangThai: QuoteState;
  soDong: number;
  soLanDaGui: number;
}

/**
 * Nhóm của một yêu cầu: còn hạn mà mình chưa gửi → "Còn hạn"; còn hạn và đã gửi (vẫn gửi lại được) → "Đã gửi"; hết hạn, đóng, hủy →
 * "Đã đóng" (dù đã gửi hay chưa).
 */
export function quoteTabOf(row: Pick<QuoteRequestRow, 'trangThai' | 'soLanDaGui'>): QuoteTab {
  if (row.trangThai !== 'CON_HAN') return 'da-dong';
  return row.soLanDaGui > 0 ? 'da-gui' : 'con-han';
}

export interface QuoteMaterial {
  ma: string | null;
  ten: string;
  donVi: string | null;
}

export interface QuoteRequestDetail {
  id: string;
  so: string;
  ngay: string;
  hanNhan: string;
  duAnId: string | null;
  tenDuAn: string | null;
  noiGiao: string | null;
  dieuKienGiao: string | null;
  trangThai: QuoteState;
  dong: { id: string; vatTu: QuoteMaterial | null; soLuong: string; ngayCan: string | null; ghiChu: string | null }[];
  baoGiaCuaToi: {
    id: string;
    phienBan: number;
    banMoiNhat: boolean;
    guiLuc: string;
    hieuLucDen: string | null;
    thueSuatPhanVan: number | null;
    dieuKhoanThanhToan: string | null;
    soNgayNo: number | null;
    thoiGianGiaoNgay: number | null;
    ghiChu: string | null;
    trangThai: string;
    lyDoLoai: string | null;
    tienTruocThue: string;
    tienThue: string;
    tongTien: string;
    dong: { dongYeuCauId: string; donGia: string; soLuongCungCap: string; thanhTien: string; vatTuThayThe: string | null; ghiChu: string | null }[];
    /** M8-10b: tệp mình đã gửi kèm lần gửi này. */
    tep?: QuoteFile[];
  }[];
}

export interface QuoteFile {
  id: string;
  tenTep: string;
  loai: string;
  kichThuoc: number;
  taiLuc: string;
}

/** M8-10b: loại tệp máy chủ nhận cho báo giá (giống SUPPLIER_QUOTATION_FILE_EXTENSIONS ở máy chủ; máy chủ vẫn kiểm lại). */
export const QUOTE_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.xls,.xlsx,.doc,.docx';

/** Kiểm đuôi tệp trước khi gửi; trả câu báo lỗi hoặc null. */
export function quoteFileProblem(fileName: string): string | null {
  const ext = fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
  return QUOTE_FILE_ACCEPT.split(',').includes(ext) ? null : `Chỉ nhận tệp ${QUOTE_FILE_ACCEPT.split(',').join(', ')}.`;
}

/** Ô nhập của một dòng báo giá (chuỗi người gõ). Đơn giá để trống = không báo giá dòng này. */
export interface QuoteLineForm {
  donGia: string;
  soLuong: string;
  vatTuThayThe: string;
  ghiChu: string;
}

export interface QuoteForm {
  thoiGianGiaoNgay: string;
  hieuLucDen: string;
  thueSuat: string;
  dieuKhoanThanhToan: string;
  soNgayNo: string;
  ghiChu: string;
  dong: Record<string, QuoteLineForm>;
}

/** Form trống: số lượng mặc định bằng số lượng yêu cầu. Đã gửi trước đó thì điền sẵn bản mới nhất để gửi lại. */
export function initialQuoteForm(detail: QuoteRequestDetail): QuoteForm {
  const latest = detail.baoGiaCuaToi.find((q) => q.banMoiNhat) ?? detail.baoGiaCuaToi[0];
  const sent = new Map((latest?.dong ?? []).map((l) => [l.dongYeuCauId, l]));
  return {
    thoiGianGiaoNgay: latest?.thoiGianGiaoNgay !== null && latest?.thoiGianGiaoNgay !== undefined ? String(latest.thoiGianGiaoNgay) : '',
    hieuLucDen: latest?.hieuLucDen ? latest.hieuLucDen.slice(0, 10) : '',
    thueSuat: latest?.thueSuatPhanVan !== null && latest?.thueSuatPhanVan !== undefined ? bpToInput(latest.thueSuatPhanVan) : '',
    dieuKhoanThanhToan: latest?.dieuKhoanThanhToan ?? '',
    soNgayNo: latest?.soNgayNo !== null && latest?.soNgayNo !== undefined ? String(latest.soNgayNo) : '',
    ghiChu: latest?.ghiChu ?? '',
    dong: Object.fromEntries(
      detail.dong.map((l) => {
        const prev = sent.get(l.id);
        return [l.id, { donGia: prev ? prev.donGia : '', soLuong: quantityToInput(prev ? prev.soLuongCungCap : l.soLuong), vatTuThayThe: prev?.vatTuThayThe ?? '', ghiChu: prev?.ghiChu ?? '' }];
      }),
    ),
  };
}

function bpToInput(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

function wholeDays(text: string, fieldName: string, required: boolean): number | null {
  const value = text.trim();
  if (value === '') {
    if (required) throw new Error(`Cần nhập ${fieldName.toLowerCase()}.`);
    return null;
  }
  if (!/^\d{1,4}$/.test(value) || Number(value) > 3650) throw new Error(`${fieldName} phải là số ngày nguyên từ 0 đến 3650.`);
  return Number(value);
}

export interface QuotePayload {
  thoiGianGiaoNgay: number;
  hieuLucDen: string | null;
  thueSuatPhanVan: number | null;
  dieuKhoanThanhToan: string | null;
  soNgayNo?: number;
  ghiChu: string | null;
  dong: { dongYeuCauId: string; donGia: string; soLuongCungCap: string; vatTuThayThe: string | null; ghiChu: string | null }[];
}

/**
 * Kiểm form và dựng thân gửi `POST nha-cung-cap/yeu-cau-bao-gia/:id/bao-gia`. Lỗi trả về dạng danh sách câu tiếng Việt
 * (`problems`), không ném. Dòng để trống đơn giá thì không báo giá dòng đó; phải có ít nhất một dòng.
 */
export function buildQuotePayload(detail: Pick<QuoteRequestDetail, 'dong'>, form: QuoteForm): { payload: QuotePayload | null; problems: string[] } {
  const problems: string[] = [];
  const attempt = <T>(fn: () => T): T | null => {
    try {
      return fn();
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
      return null;
    }
  };
  const days = attempt(() => wholeDays(form.thoiGianGiaoNgay, 'Thời gian giao (ngày)', true));
  const credit = attempt(() => wholeDays(form.soNgayNo, 'Số ngày nợ', false));
  const vat = attempt(() => parsePercentBp(form.thueSuat, 'Thuế suất'));
  const dong: QuotePayload['dong'] = [];
  detail.dong.forEach((line, index) => {
    const input = form.dong[line.id];
    if (!input || input.donGia.trim() === '') return;
    const name = `Dòng ${index + 1}`;
    const price = attempt(() => parseMoneyInput(input.donGia, `${name}: đơn giá`));
    const quantity = attempt(() => parseQuantityInput(input.soLuong, `${name}: số lượng cung cấp`));
    if (quantity === null && !problems.some((p) => p.startsWith(`${name}: số lượng`))) problems.push(`${name}: cần nhập số lượng cung cấp.`);
    else if (quantity !== null && !/[1-9]/.test(quantity)) problems.push(`${name}: số lượng cung cấp phải lớn hơn 0.`);
    if (price !== null && quantity !== null && /[1-9]/.test(quantity)) {
      dong.push({ dongYeuCauId: line.id, donGia: price, soLuongCungCap: quantity, vatTuThayThe: input.vatTuThayThe.trim() || null, ghiChu: input.ghiChu.trim() || null });
    }
  });
  if (dong.length === 0 && !problems.some((p) => p.startsWith('Dòng '))) problems.push('Cần nhập đơn giá cho ít nhất một dòng.');
  if (problems.length) return { payload: null, problems };
  return {
    payload: {
      thoiGianGiaoNgay: days!,
      hieuLucDen: form.hieuLucDen.trim() || null,
      thueSuatPhanVan: vat,
      dieuKhoanThanhToan: form.dieuKhoanThanhToan.trim() || null,
      ...(credit !== null ? { soNgayNo: credit } : {}),
      ghiChu: form.ghiChu.trim() || null,
      dong,
    },
    problems: [],
  };
}

// ------------------------------------------------------------ Đơn mua

export const ORDER_STATUS_LABELS: Record<string, string> = { DA_DUYET: 'Đang thực hiện', DA_DONG: 'Đã đóng' };
export const PLAN_STATUS_LABELS: Record<string, string> = { DE_XUAT: 'Chờ phòng vật tư xem', CHAP_NHAN: 'Đã chấp nhận', TU_CHOI: 'Không chấp nhận' };
export const INSPECTION_RESULT_LABELS: Record<string, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt', DAT_MOT_PHAN: 'Đạt một phần' };

export interface OrderRow {
  id: string;
  so: string;
  ngay: string;
  duAnId: string;
  tenDuAn: string | null;
  trangThai: string;
  ngayGiaoDuKien: string | null;
  tongTien: string;
  daXacNhan: boolean;
  xacNhanLuc: string | null;
}

export interface OrderDetail {
  id: string;
  so: string;
  ngay: string;
  duAnId: string;
  trangThai: string;
  ngayGiaoDuKien: string | null;
  dieuKhoanThanhToan: string | null;
  dieuKienGiao: string | null;
  thueSuatPhanVan: number | null;
  tienTruocThue: string;
  tienThue: string;
  tongTien: string;
  daXacNhan: boolean;
  xacNhanLuc: string | null;
  ghiChuXacNhan: string | null;
  dong: { id: string; vatTu: QuoteMaterial | null; soLuong: string; donGia: string; thanhTien: string; daNhan: string; giaoThang: boolean }[];
  lichGiao: { id: string; dot: number; ngay: string; trangThai: string; ghiChu: string | null; deXuatLuc: string; xuLyLuc: string | null; ghiChuXuLy: string | null; dong: { dongDonMuaId: string; soLuong: string }[] }[];
  daGiao: { soPhieu: string; ngay: string; dong: { dongDonMuaId: string | null; vatTu: QuoteMaterial | null; soLuong: string }[] }[];
  kiemNhan: {
    so: string;
    luc: string;
    ketQua: string;
    dong: { vatTu: QuoteMaterial | null; soLuongGiao: string; soLuongDat: string; soLuongKhongDat: string; lyDoKhongDat: string | null; ghiChuKhongDat: string | null; chatLuong: string | null }[];
  }[];
  xemHoaDon: boolean;
}

export interface SupplierInvoices {
  donMuaId: string;
  hoaDon: { id: string; so: string; kyHieu: string | null; ngay: string; hanThanhToan: string | null; tongTien: string; doiChieu: 'KHOP' | 'BI_GIU'; lyDoGiu: string | null; daDuyetTra: boolean; daTra: string; conPhaiTra: string }[];
  tong: { tongTien: string; daTra: string; conPhaiTra: string };
}

/** Nút được hiện ở đơn: xác nhận một lần, lịch giao — chỉ khi đơn đang thực hiện (đã duyệt). Máy chủ vẫn kiểm lại. */
export function orderActions(order: Pick<OrderDetail, 'trangThai' | 'daXacNhan'>): { xacNhan: boolean; lichGiao: boolean } {
  const active = order.trangThai === 'DA_DUYET';
  return { xacNhan: active && !order.daXacNhan, lichGiao: active };
}

export function materialName(m: QuoteMaterial | null | undefined): string {
  if (!m) return 'Vật tư';
  return m.ma ? `${m.ma} – ${m.ten}` : m.ten;
}

export interface DeliveryPlanPayload {
  ngay: string;
  ghiChu: string | null;
  dong: { dongDonMuaId: string; soLuong: string }[];
}

/** Kiểm form "Đề xuất lịch giao": có ngày, ít nhất một dòng có số lượng > 0, mỗi dòng không vượt số đặt mua. */
export function buildDeliveryPlan(order: Pick<OrderDetail, 'ngay' | 'dong'>, form: { ngay: string; ghiChu: string; soLuong: Record<string, string> }): { payload: DeliveryPlanPayload | null; problems: string[] } {
  const problems: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.ngay.trim())) problems.push('Cần chọn ngày giao.');
  else if (form.ngay.trim() < order.ngay.slice(0, 10)) problems.push('Ngày giao không được trước ngày đơn mua.');
  const dong: DeliveryPlanPayload['dong'] = [];
  order.dong.forEach((line, index) => {
    const text = form.soLuong[line.id] ?? '';
    let quantity: string | null = null;
    try {
      quantity = parseQuantityInput(text, `Dòng ${index + 1}: số lượng giao`);
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
      return;
    }
    if (quantity === null || !/[1-9]/.test(quantity)) return;
    if (compareDecimal(quantity, line.soLuong) > 0) problems.push(`Dòng ${index + 1}: số lượng giao vượt số đặt mua.`);
    else dong.push({ dongDonMuaId: line.id, soLuong: quantity });
  });
  if (dong.length === 0 && !problems.some((p) => p.startsWith('Dòng '))) problems.push('Cần nhập số lượng giao cho ít nhất một dòng.');
  if (problems.length) return { payload: null, problems };
  return { payload: { ngay: form.ngay.trim(), ghiChu: form.ghiChu.trim() || null, dong }, problems: [] };
}

/** So hai số thập phân không âm dạng chuỗi ("12.5" với "12.5000") bằng số nguyên lớn — không dùng số thực. */
export function compareDecimal(a: string, b: string): number {
  const scale = (v: string) => {
    const [i, f = ''] = v.split('.');
    return BigInt(i || '0') * 10_000n + BigInt((f + '0000').slice(0, 4));
  };
  const x = scale(a);
  const y = scale(b);
  return x === y ? 0 : x > y ? 1 : -1;
}
