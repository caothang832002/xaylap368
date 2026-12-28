// M4-4 (docs/43 mục 5): kiểu dữ liệu và hàm thuần của màn hình thanh toán. Tiền là chuỗi số nguyên đồng từ máy chủ; giao diện
// không tự tính tiền, chỉ gửi khối lượng, tỷ lệ và các số nhập tay rồi hiện lại số máy chủ tính (docs/40 mục 4.2).
import type { Tone } from '../components/ui';
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { formatMoney, formatQuantity, formatRateBp, parsePercentBp } from '../format';

export const HIDDEN_TEXT = '(không có quyền xem)';

export type PeriodStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_GUI' | 'DUOC_CHAP_NHAN' | 'DA_CHOT' | 'HUY';

export const STATUS_TONE: Record<PeriodStatus, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'tin', DA_GUI: 'tin', DUOC_CHAP_NHAN: 'tin', DA_CHOT: 'dat', HUY: 'nhap' };

/** GY-0045: kỳ có phần đề nghị không được chấp nhận. */
export const hasGap = (value: string | null | undefined): boolean => !!value && value !== '0';

/** Một kỳ trong danh sách kỳ của hợp đồng (GET /hop-dong/:id/thanh-toan/ky). */
export interface PeriodRow {
  id: string;
  periodNo: number;
  fromDate: string;
  toDate: string;
  status: PeriodStatus;
  soDong: number;
  giaTriKyNay: string | null;
  luyKeDenKyNay: string | null;
  giaTriDeNghi: string | null;
  giaTriDuocChapNhan: string | null;
  /** GY-0045: đề nghị − được chấp nhận (chỉ để xem); null khi chưa ghi giá trị được chấp nhận. */
  chuaDuocChapNhan?: string | null;
  lyDoKhongChapNhan?: string | null;
  daCheDonGia?: boolean;
}

export interface PeriodLine {
  lineKey: string;
  phanId: string;
  loaiGia: string;
  cachTinh: 'KHOI_LUONG' | 'TY_LE';
  maHieu: string | null;
  noiDung: string;
  donVi: string | null;
  khoiLuongHopDong: string;
  luyKeNghiemThu: string | null;
  khoiLuongKyTruoc: string | null;
  khoiLuongKyNay: string | null;
  khoiLuongLuyKe: string | null;
  toiDaKyNay: string | null;
  phatSinhChoDuyet: string | null;
  tyLeKyTruoc: number | null;
  tyLeLuyKe: number | null;
  unitPrice: string | null;
  lineValue: string | null;
  previousAmount: string | null;
  amount: string | null;
  cumulativeAmount: string | null;
  coTrongKy: boolean;
  daCheDonGia?: boolean;
}

export interface PeriodSummary {
  giaTriThucHien: string;
  phatSinhDaDuyet: string;
  canCuPhatSinh: string | null;
  dieuChinhGia: string;
  canCuDieuChinhGia: string | null;
  /** M11-4: `phatSinhDaDuyet`, `dieuChinhGia` là tổng (gồm phần theo thay đổi hợp đồng); đây là phần nhập tay. Bảng theo thay đổi: việc M11-6. */
  phatSinhNhapTay?: string;
  dieuChinhGiaNhapTay?: string;
  /** M11-6: các khoản của kỳ theo thay đổi hợp đồng đã chấp thuận (máy chủ tính; kỳ đã trình duyệt thì là số đã chụp). */
  thayDoi?: PeriodChangeAmounts;
  giaTriKy: string;
  congThueGtgt: boolean;
  thueSuatHopDongPhanVan: number | null;
  thueGtgt: string;
  giaTriSauThue: string;
  tamUng: { soDuTruocKy: string; thuHoiDuKien: string; lyDoDuKien: string[]; thuHoi: string; suaTay: boolean; lyDoSuaTay: string | null; soDuSauKy: string };
  giuLai: { daGiuLaiTruocKy: string; duKien: string; giuLai: string; suaTay: boolean; lyDoSuaTay: string | null; tran: string | null };
  khauTruKhac: { id: string; loai: string; dienGiai: string; soTien: string }[];
  /** M9-4: khoản khấu trừ vật tư cấp hộ thầu phụ do hệ thống sinh từ phiếu xuất kho (không sửa tay). */
  khauTruCapHo?: { id: string; loai: string; dienGiai: string; soTien: string; phieuKhoId: string | null; veGiaoId?: string | null }[];
  tongKhauTruKhac: string;
  giaTriDeNghi: string;
  giaTriDuocChapNhan: string | null;
  chuaDuocChapNhan?: string | null;
  lyDoKhongChapNhan?: string | null;
  luyKe: { giaTriSauThueKyTruoc: string; giaTriSauThueDenKyNay: string; deNghiDenKyNay: string };
  tranThanhToan: string | null;
  vuotTran: boolean;
  loi: string[];
  canhBao: string[];
  canDieuChinh: { id: string; lyDo: string }[];
}

export interface PeriodDetail {
  /** GY-0042b: kỳ đang chờ đúng tôi duyệt; null = chưa có phiên duyệt (máy chủ cũ không gửi). */
  choToiDuyet?: boolean | null;
  id: string;
  projectId: string;
  contractId: string;
  periodNo: number;
  fromDate: string;
  toDate: string;
  status: PeriodStatus;
  note: string | null;
  returnReason?: string | null;
  cancelReason?: string | null;
  unlockReason?: string | null;
  phienBan: { seq: number; number: string | null };
  dong: PeriodLine[];
  tong: { giaTriKyNay: string; luyKeKyTruoc: string; luyKeDenKyNay: string } | null;
  tongHop: PeriodSummary | null;
  daCheDonGia?: boolean;
}

/** Giá trị ô nhập của từng dòng: khối lượng kỳ này (kiểu Việt Nam) hoặc tỷ lệ hoàn thành lũy kế (%). */
export type LineInputs = Record<string, string>;

/** Ô nhập ban đầu lấy từ số của máy chủ: dòng có trong kỳ thì điền, dòng chưa có thì để trống. */
export function initialInputs(lines: readonly PeriodLine[]): LineInputs {
  const inputs: LineInputs = {};
  for (const l of lines) {
    if (!l.coTrongKy) inputs[l.lineKey] = '';
    else inputs[l.lineKey] = l.cachTinh === 'TY_LE' ? (l.tyLeLuyKe === null ? '' : formatRateBp(l.tyLeLuyKe).replace('%', '')) : quantityToInput(l.khoiLuongKyNay);
  }
  return inputs;
}

/**
 * Ô nhập → dữ liệu gửi máy chủ (PUT /thanh-toan/ky/:id). Dòng để trống hoặc 0 thì không đưa vào kỳ. PL-03 (TC-PL-009): dòng
 * trọn gói gửi tỷ lệ hoàn thành lũy kế, không gửi khối lượng chi tiết. Sai dạng thì ném lỗi tiếng Việt kèm tên dòng.
 */
export function toLinesPayload(lines: readonly PeriodLine[], inputs: LineInputs): { dongBoqKey: string; khoiLuong?: string; tyLeLuyKe?: number }[] {
  const payload: { dongBoqKey: string; khoiLuong?: string; tyLeLuyKe?: number }[] = [];
  for (const l of lines) {
    const text = (inputs[l.lineKey] ?? '').trim();
    if (text === '') continue;
    if (l.cachTinh === 'TY_LE') {
      const bp = parsePercentBp(text, `Tỷ lệ hoàn thành của dòng "${l.noiDung}"`);
      // Tỷ lệ lũy kế bằng kỳ trước nghĩa là kỳ này không tính thêm dòng đó.
      if (bp !== null && bp > (l.tyLeKyTruoc ?? 0)) payload.push({ dongBoqKey: l.lineKey, tyLeLuyKe: bp });
      else if (bp !== null && bp < (l.tyLeKyTruoc ?? 0)) throw new Error(`Tỷ lệ hoàn thành lũy kế của dòng "${l.noiDung}" không được thấp hơn kỳ trước (${formatRateBp(l.tyLeKyTruoc ?? 0)}).`);
    } else {
      const quantity = parseQuantityInput(text, `Khối lượng của dòng "${l.noiDung}"`);
      if (quantity !== null && /[1-9]/.test(quantity)) payload.push({ dongBoqKey: l.lineKey, khoiLuong: quantity });
    }
  }
  return payload;
}

/** Số tiền người dùng gõ ("1.234.567" hoặc "1234567", cho phép âm khi `signed`) → chuỗi số nguyên đồng. */
export function parseMoneyInput(text: string, fieldName: string, signed = false): string {
  const value = text.replace(/[\s.]/g, '');
  if (value === '') return '0';
  if (!(signed ? /^-?\d+$/ : /^\d+$/).test(value)) throw new Error(`${fieldName} phải là số nguyên đồng${signed ? '' : ' không âm'} (ví dụ 1.250.000).`);
  return value.replace(/^(-?)0+(?=\d)/, '$1');
}

/** Bước của luồng duyệt mà người dùng làm được ở trạng thái hiện tại, theo quyền (chỉ để ẩn bớt nút; máy chủ quyết định). */
export type Step = 'TRINH_DUYET' | 'XOA_NHAP' | 'HUY' | 'DUYET' | 'TRA_LAI' | 'GUI' | 'CHAP_NHAN' | 'CHOT' | 'HUY_CHOT';

export function availableSteps(status: PeriodStatus, can: { lap: boolean; duyet: boolean; chot: boolean; huyChot: boolean }, myTurn: boolean | null = null): Step[] {
  const steps: Step[] = [];
  if (status === 'NHAP' && can.lap) steps.push('TRINH_DUYET', 'XOA_NHAP', 'HUY');
  // GY-0042b: kỳ đã vào luồng duyệt thì chỉ người đúng lượt thấy nút duyệt, trả lại; chưa có phiên (null) thì theo quyền duyệt kỳ.
  if (status === 'CHO_DUYET' && (myTurn ?? can.duyet)) steps.push('DUYET', 'TRA_LAI');
  if (status === 'CHO_DUYET' && can.duyet) steps.push('HUY');
  if (status === 'DA_DUYET') {
    if (can.lap) steps.push('GUI');
    if (can.duyet) steps.push('TRA_LAI');
  }
  if (status === 'DA_GUI') {
    if (can.chot) steps.push('CHAP_NHAN');
    if (can.duyet) steps.push('TRA_LAI');
  }
  if (status === 'DUOC_CHAP_NHAN' && can.chot) steps.push('CHOT');
  if (status === 'DA_CHOT' && can.huyChot) steps.push('HUY_CHOT');
  return steps;
}

// ------------------------------------------------------------ Bộ hồ sơ, bản in (M4-3)

export interface DossierItem {
  ma: string;
  ten: string;
  batBuoc: boolean;
  nguon: 'PHAN_MEM' | 'TEP';
  trangThai: 'DU' | 'THIEU' | 'KHONG_AP_DUNG';
  ghiChu: string | null;
  tep: { id: string; fileName: string } | null;
}

export interface Dossier {
  danhMuc: { phienBan: number; trangThaiDoiChieu: string };
  taiLieu: DossierItem[];
  du: boolean;
  thieu: string[];
  ghiChuPhapLy: string;
}

export type PrintCell = { loai: 'CHU' | 'TIEN' | 'KHOI_LUONG'; giaTri: string } | { loai: 'CHE' } | { loai: 'TRONG' };

export interface PrintModel {
  bieuMau: { phienBan: number; trangThaiDoiChieu: string; bangGiaTri: string; giayDeNghi: string };
  ghiChuDoiChieu: string;
  hopDong: { so: string; chieu: string; benGiao: string; benNhan: string };
  ky: { so: number; tuNgay: string; denNgay: string; trangThai: PeriodStatus };
  bang: { cot: { ma: string; tieuDe: string; so: boolean }[]; dong: PrintCell[][]; tong: PrintCell[] };
  giayDeNghi: { ma: string; nhan: string; soTien: string }[] | null;
  daCheDonGia?: boolean;
}

// ---------------------------------------------------------------- M11-6: phát sinh, điều chỉnh giá theo thay đổi hợp đồng (docs/47 mục 4.5, 6.4)

export interface PeriodChangeAmounts {
  daChup?: boolean;
  phatSinhTong: string;
  dieuChinhGiaTong: string;
  phatSinh: { thayDoiId: string; so: string; tieuDe: string; soTien: string }[];
  chenhDonGia: { dongId: string; thayDoiId: string; so: string; noiDung: string; khoiLuong: string; donGiaHopDong: string; donGiaDieuChinh: string; soTien: string }[];
  dieuChinhSoTien: { dongId: string; thayDoiId: string; so: string; dienGiai: string; soTien: string }[];
  dieuChinhKyTruoc: { id: string; thayDoiId: string | null; so: string; lyDo: string; soTien: string }[];
}

/** GET /thanh-toan/ky/:id/thay-doi: khoản đã đưa vào kỳ và khoản còn đưa vào được. */
export interface PeriodChangeChoices {
  kyId: string;
  trangThai: string;
  choThanhToanTruocPhuLuc: boolean;
  daDua: PeriodChangeAmounts;
  coTheDua: {
    phatSinh: { thayDoiId: string; so: string; tieuDe: string; giaTriChapThuan: string; daDuaVaoCacKy: string; conLai: string }[];
    dieuChinhSoTien: { dongId: string; thayDoiId: string; so: string; dienGiai: string; soTien: string; daChon: boolean }[];
    dieuChinhKyTruoc: { id: string; thayDoiId: string | null; kyBiAnhHuong: number; lyDo: string; soTien: string | null; daChon: boolean }[];
  };
}

export interface ChangeAmountRow {
  key: string;
  loai: string;
  thayDoiId: string | null;
  so: string;
  dienGiai: string;
  soTien: string;
}

/** Các hàng của bảng "Phát sinh và điều chỉnh giá theo thay đổi". Chỉ xếp hàng để hiện — mọi số tiền là số máy chủ trả. */
export function changeAmountRows(a: PeriodChangeAmounts): ChangeAmountRow[] {
  return [
    ...a.phatSinh.map((r) => ({ key: `ps:${r.thayDoiId}`, loai: 'Phát sinh đã chấp thuận, chưa vào phụ lục', thayDoiId: r.thayDoiId, so: r.so, dienGiai: r.tieuDe, soTien: r.soTien })),
    ...a.chenhDonGia.map((r) => ({ key: `cl:${r.dongId}`, loai: 'Chênh đơn giá điều chỉnh', thayDoiId: r.thayDoiId, so: r.so, dienGiai: `${r.noiDung}: khối lượng kỳ ${formatQuantity(r.khoiLuong)}, đơn giá ${formatMoney(r.donGiaHopDong)} → ${formatMoney(r.donGiaDieuChinh)}`, soTien: r.soTien })),
    ...a.dieuChinhSoTien.map((r) => ({ key: `st:${r.dongId}`, loai: 'Điều chỉnh giá theo số tiền', thayDoiId: r.thayDoiId, so: r.so, dienGiai: r.dienGiai, soTien: r.soTien })),
    ...a.dieuChinhKyTruoc.map((r) => ({ key: `kt:${r.id}`, loai: 'Điều chỉnh cho kỳ trước', thayDoiId: r.thayDoiId, so: r.so, dienGiai: r.lyDo, soTien: r.soTien })),
  ];
}

export interface PeriodChangeForm {
  /** Số tiền phát sinh đưa vào kỳ theo mã thay đổi; chuỗi rỗng = không đưa. */
  phatSinh: Record<string, string>;
  dieuChinhSoTien: string[];
  dieuChinhKyTruoc: string[];
}

export function initialPeriodChangeForm(view: PeriodChangeChoices): PeriodChangeForm {
  return {
    phatSinh: Object.fromEntries(view.daDua.phatSinh.map((p) => [p.thayDoiId, p.soTien])),
    dieuChinhSoTien: view.coTheDua.dieuChinhSoTien.filter((l) => l.daChon).map((l) => l.dongId),
    dieuChinhKyTruoc: view.coTheDua.dieuChinhKyTruoc.filter((l) => l.daChon).map((l) => l.id),
  };
}

/**
 * Thân yêu cầu PUT /thanh-toan/ky/:id/thay-doi. TC-PL-018: chỉ chọn trong các thay đổi ĐÃ chấp thuận máy chủ trả về; hợp đồng chưa
 * bật cờ thanh toán trước phụ lục thì không gửi `phatSinh`. Tiền là chuỗi số nguyên đồng.
 */
export function toPeriodChangePayload(view: PeriodChangeChoices, form: PeriodChangeForm): Record<string, unknown> {
  const phatSinh = view.coTheDua.phatSinh.flatMap((c) => {
    const text = (form.phatSinh[c.thayDoiId] ?? '').trim();
    if (text === '') return [];
    const amount = parseMoneyInput(text, `Số tiền đưa vào kỳ của ${c.so}`);
    return /[1-9]/.test(amount) ? [{ thayDoiId: c.thayDoiId, soTien: amount }] : [];
  });
  return { ...(view.choThanhToanTruocPhuLuc ? { phatSinh } : {}), dieuChinhSoTien: [...form.dieuChinhSoTien], dieuChinhKyTruoc: [...form.dieuChinhKyTruoc] };
}
