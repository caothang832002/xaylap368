// M31-5 (docs/64 mục 6.1, 6.7): hàm thuần và nhãn của màn hình Chất lượng (hồ sơ hạng mục, kế hoạch kiểm tra) và Quản trị → Chất lượng.
// Giao diện không tự quyết quyền, phạm vi hay phép đếm: số lần yêu cầu – đã làm – còn thiếu, số đếm và cờ của cây hạng mục đều do máy
// chủ tính (M31-1, M31-4). Ở đây chỉ dựng cây, đường dẫn, xem trước áp mẫu, đổi chữ nhập thành dữ liệu gửi đi.
// PL-77 (CANH_BAO, CHUA-DOI-CHIEU): phép đếm chỉ để theo dõi, không phải kết luận hồ sơ đủ hay không; tham chiếu tiêu chuẩn luôn hiện
// "Chưa đối chiếu" cho tới khi người có quyền gắn văn bản gốc.

/** Thẻ của trang Chất lượng. M31-6 thêm 'kiem-tra', 'thi-nghiem'; M31-7 thêm 'ncr' (máy chủ đã dùng các đường dẫn này ở hồ sơ hạng mục). */
export const QUALITY_TABS = ['ho-so', 'ke-hoach', 'kiem-tra', 'thi-nghiem', 'ncr'] as const;
export type QualityTab = (typeof QUALITY_TABS)[number];
export const QUALITY_TAB_LABELS: Record<QualityTab, string> = { 'ho-so': 'Hồ sơ hạng mục', 'ke-hoach': 'Kế hoạch kiểm tra', 'kiem-tra': 'Phiếu kiểm tra', 'thi-nghiem': 'Thí nghiệm', ncr: 'NCR' };
export function isQualityTab(value: string | undefined): value is QualityTab {
  return (QUALITY_TABS as readonly string[]).includes(value ?? '');
}

export const CHECK_KIND_LABELS: Record<string, string> = {
  KIEM_TRA_HIEN_TRUONG: 'Kiểm tra hiện trường',
  THI_NGHIEM_VAT_LIEU: 'Thí nghiệm vật liệu',
  THI_NGHIEM_HIEN_TRUONG: 'Thí nghiệm hiện trường',
  NGHIEM_THU_CONG_VIEC: 'Nghiệm thu công việc',
  XEM_HO_SO: 'Xem hồ sơ',
};
export const FREQUENCY_LABELS: Record<string, string> = { MOI_LAN: 'Mỗi đợt thi công', THEO_KHOI_LUONG: 'Theo khối lượng', THEO_SO_LAN: 'Số lần cố định', KHI_CAN: 'Khi cần' };
export const POINT_TYPE_LABELS: Record<string, string> = { DIEM_DUNG: 'Điểm dừng', CHUNG_KIEN: 'Chứng kiến', XEM_HO_SO: 'Xem hồ sơ', NOI_BO: 'Nội bộ' };
export const PERFORMER_LABELS: Record<string, string> = { NHA_THAU: 'Nhà thầu', THAU_PHU: 'Thầu phụ', PHONG_THI_NGHIEM: 'Phòng thí nghiệm', TU_VAN_GIAM_SAT: 'Tư vấn giám sát' };
export const HOLD_RESULT_LABELS: Record<string, string> = { CHAP_THUAN: 'Chấp thuận', KHONG_CHAP_THUAN: 'Không chấp thuận' };
export const DIARY_SOURCE_LABELS: Record<string, string> = { NHAT_KY: 'nhật ký đã xác nhận', NGHIEM_THU: 'nghiệm thu đã ký' };

/** Nhóm hồ sơ chất lượng (cùng thứ tự với máy chủ quality-dossier.ts). */
export const DOSSIER_GROUPS = ['KE_HOACH', 'DIEM_DUNG', 'PHIEU_KIEM_TRA', 'THI_NGHIEM', 'NCR', 'BIEN_BAN_NGHIEM_THU', 'HO_SO_VAT_LIEU', 'BAN_VE_HOAN_CONG', 'NHAT_KY'] as const;
export type DossierGroup = (typeof DOSSIER_GROUPS)[number];
export const DOSSIER_GROUP_LABELS: Record<DossierGroup, string> = {
  KE_HOACH: 'Mục kế hoạch kiểm tra – thử nghiệm',
  DIEM_DUNG: 'Chấp thuận điểm dừng',
  PHIEU_KIEM_TRA: 'Phiếu kiểm tra chất lượng',
  THI_NGHIEM: 'Thí nghiệm',
  NCR: 'Lỗi không phù hợp (NCR)',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  HO_SO_VAT_LIEU: 'Hồ sơ vật liệu',
  BAN_VE_HOAN_CONG: 'Bản vẽ hoàn công',
  NHAT_KY: 'Nhật ký có sự việc chất lượng',
};

export const STANDARD_NOT_VERIFIED = 'CHUA-DOI-CHIEU';
export const STANDARD_VERIFIED = 'DA-DOI-CHIEU';
/** Câu hiện cạnh tham chiếu tiêu chuẩn chưa có văn bản gốc. */
export const STANDARD_NOTE = 'Tham chiếu tiêu chuẩn, chỉ dẫn là chữ do người nhập; phần mềm không nạp sẵn số hiệu tiêu chuẩn. Chưa đối chiếu cho tới khi người có quyền gắn văn bản gốc từ kho hồ sơ.';
export const COUNT_NOTE = 'Số lần yêu cầu – đã làm – còn thiếu là phép đếm để theo dõi, không phải kết luận hồ sơ chất lượng đủ hay không (PL-77, cảnh báo, chưa đối chiếu).';
export const EXAMPLE_TEMPLATE_NOTE = 'Mẫu ví dụ — chưa đối chiếu tiêu chuẩn, 368 nhập mẫu thật.';

// ------------------------------------------------------------ Kiểu dữ liệu máy chủ trả

export interface DossierFlags {
  conThieuTheoKeHoach: number;
  diemDungChuaChapThuan: number;
  ncrMo: number;
  thiNghiemChoKetQua: number;
}
export interface DossierCounts {
  dem: Record<DossierGroup, number>;
  co: DossierFlags;
}
export interface TreeNodeRow extends DossierCounts {
  id: string;
  chaId: string | null;
  ma: string;
  ten: string;
}
export interface DossierTree {
  duAnId: string;
  hangMuc: TreeNodeRow[];
  chuaGanHangMuc: DossierCounts;
  tong: DossierCounts;
  ghiChu: string;
}
export interface DossierRow {
  nhom: DossierGroup;
  id: string;
  so: string | null;
  ten: string;
  ngay: string | null;
  trangThai: string;
  hangMucId: string | null;
  lienKet: string;
  soLanYeuCau?: number | null;
  daLam?: number;
  conThieu?: number | null;
}
export interface NodeDossier extends DossierCounts {
  duAnId: string;
  hangMuc: { id: string; ma: string; ten: string };
  nhom: { ma: DossierGroup; ten: string; soDong: number; dong: DossierRow[] }[];
  ghiChu: string;
}

export interface HoldState {
  viTri: string;
  ketQua: string;
  thoiDiem: string;
  tenNguoiTvgs: string | null;
  ghiNhanHo: boolean;
}
export interface PlanItem {
  id: string;
  keHoachId: string;
  thuTu: number;
  noiDung: string;
  loai: string;
  thamChieuTieuChuan: string | null;
  trangThaiDoiChieu: string;
  taiLieuGocId?: string | null;
  tanSuat: string;
  khoiLuongMoiLan: string | null;
  donVi: string | null;
  soLanCoDinh: number | null;
  loaiDiem: string;
  benThucHien: string;
  loaiThiNghiemId: string | null;
  canNghiemThu: boolean;
  hangMucId: string | null;
  dongBoqKey: string | null;
  khoiLuongThietKe: string | null;
  nguoiPhuTrachId: string | null;
  ghiChu: string | null;
  mau: { ma: string; phienBan: number; dongMauId: string } | null;
  khoiLuongDaThiCong: string | null;
  nguonKhoiLuong: string | null;
  soDotThiCong: number;
  soLanYeuCau: number | null;
  soLanTheoThietKe: number | null;
  daLam: number;
  conThieu: number | null;
  diemDung: HoldState[] | null;
}
export interface Plan {
  id: string;
  duAnId: string;
  ten: string;
  trangThai: string;
  nguoiLapId: string;
  nguoiDuyetId: string | null;
  lyDoTraLai: string | null;
  cacMuc: PlanItem[];
  tongConThieu: number;
  ghiChu: string;
}
export interface PlanSummary {
  id: string;
  ten: string;
  trangThai: string;
  soMuc: number;
}
export interface TemplateLine {
  id?: string;
  thuTu?: number;
  noiDung: string;
  loai: string;
  thamChieuTieuChuan: string | null;
  taiLieuGocId?: string | null;
  trangThaiDoiChieu?: string;
  tanSuat: string;
  khoiLuongMoiLan: string | null;
  donVi: string | null;
  soLanCoDinh: number | null;
  loaiDiem: string;
  benThucHien: string;
  maMauPhieu?: string | null;
  loaiThiNghiemId: string | null;
  canNghiemThu: boolean;
}
export interface Template {
  id: string;
  ma: string;
  phienBan: number;
  ten: string;
  loaiCongViec: string | null;
  trangThai: string;
  cacDong: TemplateLine[];
}
export interface TestType {
  id: string;
  ma: string;
  ten: string;
  donViKetQua: string | null;
  cacTuoi: number[];
  soMauMotTo: number | null;
  dangDung: boolean;
}
export interface QualityConfig {
  duyetLaiKhiSua: boolean;
  tuMoNcrKhiKhongDat: boolean;
  nhomNguyenNhan: string[];
  hanSuaNgayMacDinh: number;
  nhomHoSoHoanThanh: DossierGroup[];
  macDinh?: unknown;
}

// ------------------------------------------------------------ Cây hạng mục

export interface TreeLine<T> {
  node: T;
  depth: number;
}

/** Xếp cây theo thứ tự máy chủ trả, cha trước con; nút có cha không có trong danh sách thì coi là gốc. Có vòng thì bỏ qua phần lặp. */
export function flattenTree<T extends { id: string; chaId: string | null }>(rows: readonly T[]): TreeLine<T>[] {
  const ids = new Set(rows.map((r) => r.id));
  const children = new Map<string | null, T[]>();
  for (const r of rows) {
    const parent = r.chaId && ids.has(r.chaId) && r.chaId !== r.id ? r.chaId : null;
    children.set(parent, [...(children.get(parent) ?? []), r]);
  }
  const out: TreeLine<T>[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const r of children.get(parent) ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ node: r, depth });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Tổng cờ cần chú ý của một hạng mục (để tô dòng). */
export function flagTotal(co: DossierFlags): number {
  return co.conThieuTheoKeHoach + co.diemDungChuaChapThuan + co.ncrMo + co.thiNghiemChoKetQua;
}

/** Các nhãn cờ ngắn của một hạng mục (chỉ cờ khác 0). */
export function flagTexts(co: DossierFlags): string[] {
  const out: string[] = [];
  if (co.conThieuTheoKeHoach) out.push(`Còn thiếu ${co.conThieuTheoKeHoach} lần theo kế hoạch`);
  if (co.diemDungChuaChapThuan) out.push(`${co.diemDungChuaChapThuan} điểm dừng chưa chấp thuận`);
  if (co.ncrMo) out.push(`${co.ncrMo} NCR mở`);
  if (co.thiNghiemChoKetQua) out.push(`${co.thiNghiemChoKetQua} thí nghiệm chờ kết quả`);
  return out;
}

/** Tổng số bản ghi của mọi nhóm. */
export function recordTotal(dem: Record<DossierGroup, number>): number {
  return DOSSIER_GROUPS.reduce((s, g) => s + (dem[g] ?? 0), 0);
}

/** Đường dẫn API tải gói hồ sơ chất lượng (tối đa 50 hạng mục — máy chủ kiểm lại). */
export const MAX_BUNDLE_NODES = 50;
export function bundlePath(projectId: string, nodeIds: readonly string[]): string {
  return `/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=${[...new Set(nodeIds)].map(encodeURIComponent).join(',')}`;
}

/** Đường dẫn trang trong phần mềm của một dòng hồ sơ (máy chủ trả không có dấu #). */
export function recordHref(lienKet: string): string {
  return `#/${lienKet.replace(/^#?\/?/, '')}`;
}

// ------------------------------------------------------------ Kế hoạch kiểm tra

/** Chữ tần suất của một mục hoặc dòng mẫu. */
export function frequencyText(x: { tanSuat: string; khoiLuongMoiLan: string | null; donVi: string | null; soLanCoDinh: number | null }): string {
  if (x.tanSuat === 'THEO_KHOI_LUONG') return `Mỗi ${x.khoiLuongMoiLan ? quantityText(x.khoiLuongMoiLan) : '?'}${x.donVi ? ` ${x.donVi}` : ''} một lần`;
  if (x.tanSuat === 'THEO_SO_LAN') return `${x.soLanCoDinh ?? '?'} lần`;
  return FREQUENCY_LABELS[x.tanSuat] ?? x.tanSuat;
}

/** Khối lượng máy chủ trả (chuỗi "1234.5") hiện kiểu Việt Nam "1.234,5" — chỉ đổi dấu, không qua số thực. */
export function quantityText(value: string | null): string {
  if (value === null || value === '') return '—';
  const negative = value.startsWith('-');
  const [int, frac] = (negative ? value.slice(1) : value).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped}${frac ? `,${frac}` : ''}`;
}

/** Phần trăm đã làm / yêu cầu (0–100, làm tròn xuống) cho thanh tiến trình; không tính được thì null. */
export function progressPercent(done: number, required: number | null): number | null {
  if (required === null) return null;
  if (required <= 0) return 100;
  return Math.min(100, Math.floor((done * 100) / required));
}

/** Chữ "yêu cầu / đã làm / còn thiếu" của một mục. */
export function countText(item: Pick<PlanItem, 'soLanYeuCau' | 'daLam' | 'conThieu' | 'tanSuat'>): string {
  if (item.soLanYeuCau === null) return item.tanSuat === 'KHI_CAN' ? `Khi cần — đã làm ${item.daLam}` : `Đã làm ${item.daLam}`;
  const tail = item.tanSuat === 'MOI_LAN' ? ' (tham khảo)' : '';
  return `Yêu cầu ${item.soLanYeuCau} · đã làm ${item.daLam} · còn thiếu ${item.conThieu ?? 0}${tail}`;
}

export interface ApplyPreviewRow {
  hangMucId: string;
  hangMuc: string;
  noiDung: string;
  loaiDiem: string;
}

/** Xem trước áp mẫu: dòng mẫu × hạng mục, theo thứ tự hạng mục trên cây rồi thứ tự dòng (giống máy chủ). */
export function applyPreview(lines: readonly Pick<TemplateLine, 'noiDung' | 'loaiDiem'>[], nodes: readonly { id: string; ma: string; ten: string }[]): ApplyPreviewRow[] {
  return nodes.flatMap((n) => lines.map((l) => ({ hangMucId: n.id, hangMuc: `${n.ma} ${n.ten}`, noiDung: l.noiDung, loaiDiem: l.loaiDiem })));
}

/** Mục điểm dừng có vị trí nào đang không chấp thuận hoặc chưa có vị trí nào được chấp thuận. */
export function holdPending(item: Pick<PlanItem, 'loaiDiem' | 'diemDung'>): boolean {
  if (item.loaiDiem !== 'DIEM_DUNG') return false;
  const states = item.diemDung ?? [];
  return states.length === 0 || states.some((h) => h.ketQua !== 'CHAP_THUAN');
}

/** Gom mục kế hoạch theo hạng mục để hiện bảng theo hạng mục (giữ thứ tự xuất hiện; mục không gắn hạng mục để cuối). */
export function groupByNode<T extends { hangMucId: string | null }>(items: readonly T[], nodeName: (id: string) => string): { key: string; ten: string; muc: T[] }[] {
  const groups = new Map<string, { key: string; ten: string; muc: T[] }>();
  for (const i of items) {
    const key = i.hangMucId ?? '';
    const g = groups.get(key) ?? { key, ten: i.hangMucId ? nodeName(i.hangMucId) : 'Chưa gắn hạng mục', muc: [] };
    g.muc.push(i);
    groups.set(key, g);
  }
  const list = [...groups.values()];
  return [...list.filter((g) => g.key !== ''), ...list.filter((g) => g.key === '')];
}

// ------------------------------------------------------------ Quản trị → Chất lượng

/** "7, 28" → [7, 28]; trống → []. Sai thì trả chuỗi lỗi. */
export function parseAges(text: string): number[] | string {
  const parts = text.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,4}$/.test(p) || Number(p) > 3650) return `Tuổi thí nghiệm "${p}" không hợp lệ: ghi số ngày nguyên từ 0 đến 3650, cách nhau dấu phẩy.`;
    out.push(Number(p));
  }
  if (new Set(out).size !== out.length) return 'Các tuổi thí nghiệm không được trùng nhau.';
  return out.sort((a, b) => a - b);
}

/** Dòng mẫu trống để thêm vào bảng soạn. */
export function blankLine(): TemplateLine {
  return {
    noiDung: '', loai: 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: null, tanSuat: 'MOI_LAN', khoiLuongMoiLan: null, donVi: null, soLanCoDinh: null,
    loaiDiem: 'NOI_BO', benThucHien: 'NHA_THAU', loaiThiNghiemId: null, canNghiemThu: false,
  };
}

/** Kiểm dòng mẫu trước khi gửi (máy chủ kiểm lại). Trả danh sách lỗi theo số dòng. */
export function lineProblems(lines: readonly TemplateLine[]): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    const n = i + 1;
    if (!l.noiDung.trim()) out.push(`Dòng ${n}: chưa ghi nội dung kiểm tra.`);
    if (l.tanSuat === 'THEO_KHOI_LUONG' && !(l.khoiLuongMoiLan && /^\d{1,15}(\.\d{1,4})?$/.test(l.khoiLuongMoiLan) && /[1-9]/.test(l.khoiLuongMoiLan))) {
      out.push(`Dòng ${n}: tần suất theo khối lượng cần khối lượng mỗi lần lớn hơn 0 (dùng dấu chấm cho phần lẻ).`);
    }
    if (l.tanSuat === 'THEO_SO_LAN' && !(l.soLanCoDinh && l.soLanCoDinh >= 1)) out.push(`Dòng ${n}: tần suất số lần cố định cần số lần từ 1 trở lên.`);
    if ((l.loai === 'THI_NGHIEM_VAT_LIEU' || l.loai === 'THI_NGHIEM_HIEN_TRUONG') && !l.loaiThiNghiemId) out.push(`Dòng ${n}: mục thí nghiệm nên chọn loại thí nghiệm.`);
  });
  return out;
}

/** Thân gửi máy chủ của một dòng mẫu: chỉ các trường máy chủ nhận, bỏ trường phụ thuộc tần suất không dùng. */
export function lineBody(l: TemplateLine) {
  return {
    noiDung: l.noiDung.trim(), loai: l.loai, thamChieuTieuChuan: l.thamChieuTieuChuan?.trim() || null, tanSuat: l.tanSuat,
    khoiLuongMoiLan: l.tanSuat === 'THEO_KHOI_LUONG' ? l.khoiLuongMoiLan : null,
    donVi: l.donVi?.trim() || null,
    soLanCoDinh: l.tanSuat === 'THEO_SO_LAN' ? l.soLanCoDinh : null,
    loaiDiem: l.loaiDiem, benThucHien: l.benThucHien, loaiThiNghiemId: l.loaiThiNghiemId || null, canNghiemThu: l.canNghiemThu,
    taiLieuGocId: l.taiLieuGocId ?? null, maMauPhieu: l.maMauPhieu ?? null,
  };
}

/** Danh sách nhóm nguyên nhân từ ô chữ (mỗi dòng một nhóm). */
export function linesToList(text: string): string[] {
  return text.split('\n').map((s) => s.trim()).filter(Boolean);
}
