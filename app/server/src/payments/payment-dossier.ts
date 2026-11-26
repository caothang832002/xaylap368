// M4-3 (docs/43 mục 2, 3; PL-03, PL-04): bộ hồ sơ thanh toán theo cấu hình, định nghĩa cột của biểu mẫu xuất, đối chiếu
// thanh toán thầu phụ với khối lượng chủ đầu tư đã nghiệm thu. Tệp này chỉ có hàm thuần (không truy vấn).
//
// CHUA-DOI-CHIEU: danh mục tài liệu và định nghĩa cột mặc định dưới đây dựng theo mô tả trong docs/43 mục 2 và docs/10
// (PL-03, PL-04), CHƯA đối chiếu với văn bản gốc (chưa có trong docs/van-ban-goc/, xem Issue #31). Phần mềm KHÔNG khẳng định bản xuất là
// đúng mẫu nhà nước (Mẫu 03.a/TT); mọi thứ là cấu hình, sửa được khi đối chiếu hoặc khi chủ đầu tư yêu cầu mẫu riêng.
import { formatQuantity, sumMoney, type Money } from '../money/money.js';

export const FORM_STATUS = 'CHUA-DOI-CHIEU';
export const HIDDEN_TEXT = '(không có quyền xem)';

export type PriceType = 'TRON_GOI' | 'DON_GIA_CO_DINH' | 'DON_GIA_DIEU_CHINH' | 'THEO_THOI_GIAN';
export type FundingSource = 'DAU_TU_CONG' | 'PPP' | 'TU_NHAN' | 'HON_HOP';
export type Direction = 'NHAN_THAU' | 'GIAO_THAU';

// ------------------------------------------------------------ Bộ hồ sơ (PL-03)

export const DOSSIER_SETTING_KEY = 'THANH_TOAN_DANH_MUC_HO_SO';

export interface DossierItemDef {
  ma: string;
  ten: string;
  batBuoc: boolean;
  /** PHAN_MEM: phần mềm tự xuất (bảng giá trị khối lượng, giấy đề nghị) nên luôn có; TEP: người lập đính kèm tệp. */
  nguon: 'PHAN_MEM' | 'TEP';
  /** Chỉ áp cho hợp đồng có ít nhất một phần thuộc các loại giá này. Bỏ trống: mọi loại giá. */
  loaiGia?: PriceType[];
  /** Chỉ áp cho các nguồn vốn này. Bỏ trống: mọi nguồn vốn (kể cả chưa xác định). */
  nguonVon?: FundingSource[];
  /** Chỉ áp cho chiều hợp đồng này. Bỏ trống: cả hai chiều. */
  chieu?: Direction[];
  /** Chỉ áp khi kỳ có phát sinh đã duyệt hoặc có điều chỉnh giá. */
  dieuKien?: 'CO_PHAT_SINH' | 'CO_DIEU_CHINH_GIA';
}

export interface DossierConfig {
  phienBan: number;
  trangThaiDoiChieu: string;
  taiLieu: DossierItemDef[];
}

const BY_QUANTITY: PriceType[] = ['DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN'];

/** Danh mục mặc định (CHUA-DOI-CHIEU). PL-03 (TC-PL-009): phần trọn gói không đòi khối lượng chi tiết. */
export const DEFAULT_DOSSIER_CONFIG: DossierConfig = {
  phienBan: 0,
  trangThaiDoiChieu: FORM_STATUS,
  taiLieu: [
    { ma: 'BANG_GIA_TRI_KHOI_LUONG', ten: 'Bảng xác định giá trị khối lượng hoàn thành', batBuoc: true, nguon: 'PHAN_MEM' },
    { ma: 'GIAY_DE_NGHI', ten: 'Giấy đề nghị thanh toán', batBuoc: true, nguon: 'PHAN_MEM' },
    { ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu khối lượng của kỳ (đã ký)', batBuoc: true, nguon: 'TEP', loaiGia: BY_QUANTITY },
    { ma: 'XAC_NHAN_TY_LE', ten: 'Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói', batBuoc: true, nguon: 'TEP', loaiGia: ['TRON_GOI'] },
    { ma: 'VAN_BAN_PHAT_SINH', ten: 'Văn bản duyệt phát sinh', batBuoc: true, nguon: 'TEP', dieuKien: 'CO_PHAT_SINH' },
    { ma: 'CAN_CU_DIEU_CHINH_GIA', ten: 'Căn cứ điều chỉnh giá', batBuoc: true, nguon: 'TEP', dieuKien: 'CO_DIEU_CHINH_GIA' },
    { ma: 'TAI_LIEU_KHAC', ten: 'Tài liệu khác theo yêu cầu của bên giao thầu', batBuoc: false, nguon: 'TEP' },
  ],
};

export interface DossierContext {
  priceTypes: readonly PriceType[];
  fundingSource: FundingSource | null;
  direction: Direction;
  hasVariation: boolean;
  hasPriceAdjustment: boolean;
}

/** Tài liệu của danh mục áp cho kỳ này (theo loại giá của các phần hợp đồng, nguồn vốn, chiều, nội dung kỳ). */
export function applicableItems(config: DossierConfig, ctx: DossierContext): DossierItemDef[] {
  return config.taiLieu.filter((item) => {
    if (item.loaiGia?.length && !item.loaiGia.some((p) => ctx.priceTypes.includes(p))) return false;
    if (item.nguonVon?.length && (!ctx.fundingSource || !item.nguonVon.includes(ctx.fundingSource))) return false;
    if (item.chieu?.length && !item.chieu.includes(ctx.direction)) return false;
    if (item.dieuKien === 'CO_PHAT_SINH' && !ctx.hasVariation) return false;
    if (item.dieuKien === 'CO_DIEU_CHINH_GIA' && !ctx.hasPriceAdjustment) return false;
    return true;
  });
}

/** Trạng thái lưu theo kỳ của từng tài liệu (cột `dossier` của kỳ thanh toán). */
export interface DossierEntry {
  tepId: string | null;
  khongApDung: boolean;
  ghiChu: string | null;
  capNhatBoi: string | null;
  capNhatLuc: string | null;
}
export type DossierState = Record<string, DossierEntry>;

export function parseDossierState(value: unknown): DossierState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const state: DossierState = {};
  for (const [ma, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    state[ma] = {
      tepId: typeof e.tepId === 'string' ? e.tepId : null,
      khongApDung: e.khongApDung === true,
      ghiChu: typeof e.ghiChu === 'string' ? e.ghiChu : null,
      capNhatBoi: typeof e.capNhatBoi === 'string' ? e.capNhatBoi : null,
      capNhatLuc: typeof e.capNhatLuc === 'string' ? e.capNhatLuc : null,
    };
  }
  return state;
}

export type DossierItemStatus = 'DU' | 'THIEU' | 'KHONG_AP_DUNG';

export interface DossierRow extends DossierItemDef {
  trangThai: DossierItemStatus;
  tepId: string | null;
  ghiChu: string | null;
}

/** Bộ hồ sơ của kỳ: từng tài liệu đủ, thiếu hay không áp dụng; `du` khi mọi tài liệu BẮT BUỘC đã có hoặc được ghi không áp dụng. */
export function dossierRows(items: readonly DossierItemDef[], state: DossierState, existingFileIds: ReadonlySet<string>): { taiLieu: DossierRow[]; du: boolean; thieu: string[] } {
  const taiLieu = items.map((item): DossierRow => {
    const entry = state[item.ma];
    const tepId = entry?.tepId && existingFileIds.has(entry.tepId) ? entry.tepId : null;
    const trangThai: DossierItemStatus = entry?.khongApDung ? 'KHONG_AP_DUNG' : item.nguon === 'PHAN_MEM' || tepId ? 'DU' : 'THIEU';
    return { ...item, trangThai, tepId, ghiChu: entry?.ghiChu ?? null };
  });
  const thieu = taiLieu.filter((t) => t.batBuoc && t.trangThai === 'THIEU').map((t) => t.ten);
  return { taiLieu, du: thieu.length === 0, thieu };
}

// ------------------------------------------------------------ Biểu mẫu xuất (PL-04)

export const FORMS_SETTING_KEY = 'THANH_TOAN_BIEU_MAU';

/** Nguồn dữ liệu của một cột bảng giá trị khối lượng. Thêm nguồn mới: bổ sung ở đây và ở cellOf(). */
export const COLUMN_SOURCES = {
  STT: 'Số thứ tự',
  MA_HIEU: 'Mã hiệu',
  NOI_DUNG: 'Nội dung công việc',
  DON_VI: 'Đơn vị',
  KL_HOP_DONG: 'Khối lượng theo hợp đồng',
  KL_KY_TRUOC: 'Khối lượng lũy kế đến hết kỳ trước',
  KL_KY_NAY: 'Khối lượng thực hiện kỳ này',
  KL_LUY_KE: 'Khối lượng lũy kế đến hết kỳ này',
  TY_LE_LUY_KE: 'Tỷ lệ hoàn thành lũy kế (phần trọn gói)',
  DON_GIA: 'Đơn giá',
  GIA_TRI_HOP_DONG: 'Thành tiền theo hợp đồng',
  TT_KY_TRUOC: 'Thành tiền lũy kế đến hết kỳ trước',
  TT_KY_NAY: 'Thành tiền kỳ này',
  TT_LUY_KE: 'Thành tiền lũy kế đến hết kỳ này',
} as const;
export type ColumnSource = keyof typeof COLUMN_SOURCES;
const MONEY_SOURCES: readonly ColumnSource[] = ['DON_GIA', 'GIA_TRI_HOP_DONG', 'TT_KY_TRUOC', 'TT_KY_NAY', 'TT_LUY_KE'];
const TOTAL_SOURCES: readonly ColumnSource[] = ['GIA_TRI_HOP_DONG', 'TT_KY_TRUOC', 'TT_KY_NAY', 'TT_LUY_KE'];
const QUANTITY_SOURCES: readonly ColumnSource[] = ['KL_HOP_DONG', 'KL_KY_TRUOC', 'KL_KY_NAY', 'KL_LUY_KE'];

/** Nguồn dữ liệu của một dòng giấy đề nghị thanh toán (lấy từ tổng hợp kỳ của M4-2). */
export const REQUEST_SOURCES = {
  GIA_TRI_THUC_HIEN: 'Giá trị thực hiện kỳ này',
  PHAT_SINH: 'Phát sinh đã duyệt',
  DIEU_CHINH_GIA: 'Điều chỉnh giá',
  GIA_TRI_KY: 'Giá trị kỳ',
  THUE_GTGT: 'Thuế GTGT',
  GIA_TRI_SAU_THUE: 'Giá trị kỳ sau thuế',
  THU_HOI_TAM_UNG: 'Thu hồi tạm ứng',
  GIU_LAI: 'Tiền giữ lại',
  KHAU_TRU_KHAC: 'Khấu trừ khác',
  GIA_TRI_DE_NGHI: 'Giá trị đề nghị thanh toán kỳ này',
  LUY_KE_DE_NGHI: 'Lũy kế giá trị đề nghị đến hết kỳ này',
} as const;
export type RequestSource = keyof typeof REQUEST_SOURCES;

export interface ColumnDef {
  ma: string;
  tieuDe: string;
  nguon: ColumnSource;
  rong?: number;
}

export interface FormsConfig {
  phienBan: number;
  trangThaiDoiChieu: string;
  bangGiaTri: { ten: string; cot: ColumnDef[] };
  giayDeNghi: { ten: string; dong: { ma: string; nhan: string; nguon: RequestSource }[] };
}

/** Định nghĩa mặc định (CHUA-DOI-CHIEU): các cột của "dòng kỳ" nêu ở docs/43 mục 2. */
export const DEFAULT_FORMS_CONFIG: FormsConfig = {
  phienBan: 0,
  trangThaiDoiChieu: FORM_STATUS,
  bangGiaTri: {
    ten: 'Bảng xác định giá trị khối lượng hoàn thành',
    cot: [
      { ma: 'stt', tieuDe: 'STT', nguon: 'STT', rong: 6 },
      { ma: 'maHieu', tieuDe: 'Mã hiệu', nguon: 'MA_HIEU', rong: 14 },
      { ma: 'noiDung', tieuDe: 'Nội dung công việc', nguon: 'NOI_DUNG', rong: 48 },
      { ma: 'donVi', tieuDe: 'Đơn vị', nguon: 'DON_VI', rong: 10 },
      { ma: 'klHopDong', tieuDe: 'Khối lượng theo hợp đồng', nguon: 'KL_HOP_DONG', rong: 16 },
      { ma: 'klKyTruoc', tieuDe: 'Lũy kế đến hết kỳ trước', nguon: 'KL_KY_TRUOC', rong: 16 },
      { ma: 'klKyNay', tieuDe: 'Thực hiện kỳ này', nguon: 'KL_KY_NAY', rong: 16 },
      { ma: 'klLuyKe', tieuDe: 'Lũy kế đến hết kỳ này', nguon: 'KL_LUY_KE', rong: 16 },
      { ma: 'tyLe', tieuDe: 'Tỷ lệ hoàn thành lũy kế', nguon: 'TY_LE_LUY_KE', rong: 14 },
      { ma: 'donGia', tieuDe: 'Đơn giá (đồng)', nguon: 'DON_GIA', rong: 18 },
      { ma: 'ttHopDong', tieuDe: 'Thành tiền theo hợp đồng (đồng)', nguon: 'GIA_TRI_HOP_DONG', rong: 22 },
      { ma: 'ttKyTruoc', tieuDe: 'Thành tiền lũy kế đến hết kỳ trước (đồng)', nguon: 'TT_KY_TRUOC', rong: 22 },
      { ma: 'ttKyNay', tieuDe: 'Thành tiền kỳ này (đồng)', nguon: 'TT_KY_NAY', rong: 22 },
      { ma: 'ttLuyKe', tieuDe: 'Thành tiền lũy kế đến hết kỳ này (đồng)', nguon: 'TT_LUY_KE', rong: 22 },
    ],
  },
  giayDeNghi: {
    ten: 'Giấy đề nghị thanh toán',
    dong: [
      { ma: 'thucHien', nhan: 'Giá trị thực hiện kỳ này', nguon: 'GIA_TRI_THUC_HIEN' },
      { ma: 'phatSinh', nhan: 'Phát sinh đã duyệt', nguon: 'PHAT_SINH' },
      { ma: 'dieuChinh', nhan: 'Điều chỉnh giá', nguon: 'DIEU_CHINH_GIA' },
      { ma: 'thue', nhan: 'Thuế GTGT', nguon: 'THUE_GTGT' },
      { ma: 'sauThue', nhan: 'Giá trị kỳ sau thuế', nguon: 'GIA_TRI_SAU_THUE' },
      { ma: 'thuHoi', nhan: 'Thu hồi tạm ứng', nguon: 'THU_HOI_TAM_UNG' },
      { ma: 'giuLai', nhan: 'Tiền giữ lại', nguon: 'GIU_LAI' },
      { ma: 'khauTru', nhan: 'Khấu trừ khác', nguon: 'KHAU_TRU_KHAC' },
      { ma: 'deNghi', nhan: 'Giá trị đề nghị thanh toán kỳ này', nguon: 'GIA_TRI_DE_NGHI' },
      { ma: 'luyKe', nhan: 'Lũy kế giá trị đề nghị đến hết kỳ này', nguon: 'LUY_KE_DE_NGHI' },
    ],
  },
};

/** Ô của bảng xuất: chữ, số nguyên đồng (chuỗi số, giữ chính xác), khối lượng (chuỗi thập phân) hoặc ô bị che. */
export type ExportCell = { loai: 'CHU'; giaTri: string } | { loai: 'TIEN'; giaTri: string } | { loai: 'KHOI_LUONG'; giaTri: string } | { loai: 'CHE' } | { loai: 'TRONG' };

/** Dòng của kỳ SAU KHI đã qua lớp che trường (toOutput): tiền là chuỗi số hoặc null khi bị che. */
export interface ExportLine {
  maHieu: string | null;
  noiDung: string;
  donVi: string | null;
  cachTinh: 'KHOI_LUONG' | 'TY_LE';
  khoiLuongHopDong: string;
  khoiLuongKyTruoc: string | null;
  khoiLuongKyNay: string | null;
  khoiLuongLuyKe: string | null;
  tyLeLuyKe: number | null;
  unitPrice: string | null;
  lineValue: string | null;
  previousAmount: string | null;
  amount: string | null;
  cumulativeAmount: string | null;
  daCheDonGia?: boolean;
}

const text = (value: string | null | undefined): ExportCell => (value ? { loai: 'CHU', giaTri: value } : { loai: 'TRONG' });
const money = (value: string | null, hidden: boolean | undefined): ExportCell => (value === null ? (hidden ? { loai: 'CHE' } : { loai: 'TRONG' }) : { loai: 'TIEN', giaTri: value });
const quantity = (value: string | null): ExportCell => (value === null ? { loai: 'TRONG' } : { loai: 'KHOI_LUONG', giaTri: value });

/** Tỷ lệ phần vạn → "12,5%". */
export function percentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return `${whole}${frac ? `,${frac}` : ''}%`;
}

function cellOf(source: ColumnSource, line: ExportLine, index: number): ExportCell {
  switch (source) {
    case 'STT': return { loai: 'CHU', giaTri: String(index + 1) };
    case 'MA_HIEU': return text(line.maHieu);
    case 'NOI_DUNG': return text(line.noiDung);
    case 'DON_VI': return text(line.donVi);
    // PL-03 (TC-PL-009): phần trọn gói không có khối lượng chi tiết — các cột khối lượng để trống, có cột tỷ lệ.
    case 'KL_HOP_DONG': return line.cachTinh === 'TY_LE' ? { loai: 'TRONG' } : quantity(line.khoiLuongHopDong);
    case 'KL_KY_TRUOC': return quantity(line.khoiLuongKyTruoc);
    case 'KL_KY_NAY': return quantity(line.khoiLuongKyNay);
    case 'KL_LUY_KE': return quantity(line.khoiLuongLuyKe);
    case 'TY_LE_LUY_KE': return line.tyLeLuyKe === null ? { loai: 'TRONG' } : { loai: 'CHU', giaTri: percentText(line.tyLeLuyKe) };
    // Phần trọn gói không có đơn giá theo khối lượng: giá trị của dòng nằm ở cột thành tiền theo hợp đồng.
    case 'DON_GIA': return line.cachTinh === 'TY_LE' ? { loai: 'TRONG' } : money(line.unitPrice, line.daCheDonGia);
    case 'GIA_TRI_HOP_DONG': return money(line.lineValue, line.daCheDonGia);
    case 'TT_KY_TRUOC': return money(line.previousAmount, line.daCheDonGia);
    case 'TT_KY_NAY': return money(line.amount, line.daCheDonGia);
    case 'TT_LUY_KE': return money(line.cumulativeAmount, line.daCheDonGia);
  }
}

export interface ExportTable {
  cot: { ma: string; tieuDe: string; nguon: ColumnSource; rong: number; so: boolean }[];
  dong: ExportCell[][];
  /** Dòng tổng cộng: ô tiền của các cột thành tiền; `CHE` khi người xem không được xem số tổng. */
  tong: ExportCell[];
}

/**
 * Dựng bảng theo định nghĩa cột của cấu hình. `totals` là số tổng CỦA HỆ THỐNG (không cộng lại từ ô đã che); null khi người
 * xem không có quyền xem số tổng của hợp đồng (hợp đồng giao thầu, docs/40 mục 5).
 */
export function buildExportTable(columns: readonly ColumnDef[], lines: readonly ExportLine[], totals: Partial<Record<ColumnSource, Money>> | null): ExportTable {
  return {
    cot: columns.map((c) => ({ ma: c.ma, tieuDe: c.tieuDe, nguon: c.nguon, rong: c.rong ?? 16, so: MONEY_SOURCES.includes(c.nguon) || QUANTITY_SOURCES.includes(c.nguon) })),
    dong: lines.map((line, i) => columns.map((c) => cellOf(c.nguon, line, i))),
    tong: columns.map((c, i): ExportCell => {
      if (i === 0) return { loai: 'CHU', giaTri: 'Tổng cộng' };
      if (!TOTAL_SOURCES.includes(c.nguon)) return { loai: 'TRONG' };
      const value = totals?.[c.nguon];
      return totals === null ? { loai: 'CHE' } : value === undefined ? { loai: 'TRONG' } : { loai: 'TIEN', giaTri: value.toString() };
    }),
  };
}

/** Cộng các ô tiền của một cột trong bảng đã dựng (để đối chiếu tổng trong tệp với tổng của hệ thống). */
export function sumColumn(table: ExportTable, source: ColumnSource): Money | null {
  const index = table.cot.findIndex((c) => c.nguon === source);
  if (index < 0) return null;
  const cells = table.dong.map((row) => row[index]);
  if (cells.some((c) => c.loai === 'CHE')) return null;
  return sumMoney(cells.map((c) => (c.loai === 'TIEN' ? BigInt(c.giaTri) : 0n)));
}

// ------------------------------------------------------------ Kỳ thầu phụ: đối chiếu với khối lượng chủ đầu tư nghiệm thu

export interface SubcontractCheckRow {
  dongChaLineKey: string;
  noiDung: string;
  /** Lũy kế khối lượng đã đưa vào các kỳ thanh toán với thầu phụ (mọi hợp đồng giao thầu của cùng hợp đồng cha). */
  thanhToanThauPhu: string;
  /** Lũy kế khối lượng của 368 đã được chủ đầu tư nghiệm thu trên dòng cha. */
  chuDauTuNghiemThu: string;
  vuot: boolean;
}

/**
 * docs/43 mục 3: tổng thanh toán thầu phụ theo dòng không vượt khối lượng của 368 được chủ đầu tư nghiệm thu — CẢNH BÁO,
 * không chặn. Khối lượng dạng số nguyên đã nhân 10^4.
 */
export function subcontractCheck(paidToSubs: ReadonlyMap<string, bigint>, acceptedByOwner: ReadonlyMap<string, bigint>, descriptionOf: (parentLineKey: string) => string): { dong: SubcontractCheckRow[]; canhBao: string[] } {
  const dong = [...paidToSubs.entries()].map(([key, paid]): SubcontractCheckRow => {
    const accepted = acceptedByOwner.get(key) ?? 0n;
    return { dongChaLineKey: key, noiDung: descriptionOf(key), thanhToanThauPhu: formatQuantity(paid), chuDauTuNghiemThu: formatQuantity(accepted), vuot: paid > accepted };
  });
  return {
    dong,
    canhBao: dong.filter((d) => d.vuot).map((d) => `Dòng "${d.noiDung}": lũy kế thanh toán cho thầu phụ ${d.thanhToanThauPhu} vượt khối lượng chủ đầu tư đã nghiệm thu ${d.chuDauTuNghiemThu}.`),
  };
}
