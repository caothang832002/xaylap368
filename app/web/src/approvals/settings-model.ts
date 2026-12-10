// M14-3b (docs/51 mục M14.6 màn hình 2, 3): kiểu dữ liệu và hàm thuần của màn hình CẤU HÌNH HẠN MỨC và ỦY QUYỀN.
// - Máy chủ là nơi kiểm bảng hợp lệ (bậc cuối "mọi trường hợp còn lại", từ ≤ đến…), ai được lập, trình, duyệt bảng, ai được ủy quyền.
//   Ở đây chỉ dựng dữ liệu gửi lên từ ô nhập và đổi dữ liệu máy chủ trả thành câu dễ đọc.
// - Tiền là chuỗi số nguyên đồng (không qua số thực); tỷ lệ so với giá hợp đồng gửi lên theo phần vạn (5% = 500).
import { formatMoney, formatRateBp, label, parsePercentBp } from '../format';
import { parseMoneyInput } from '../payments/model';
import { roleNames } from './model';

/** Tên loại chứng từ (khớp `DOC_TYPE_DEFS` của máy chủ) — dùng ở form ủy quyền, nơi người dùng không xem được bảng hạn mức. */
export const DOC_TYPE_NAMES: Record<string, string> = {
  DE_XUAT_VAT_TU: 'Đề xuất vật tư',
  DON_MUA: 'Đơn mua',
  HOA_DON_NCC_TRA: 'Duyệt trả hóa đơn nhà cung cấp',
  KY_THANH_TOAN: 'Kỳ thanh toán',
  THAY_DOI_HOP_DONG: 'Thay đổi hợp đồng',
  DU_TOAN_NOI_BO: 'Dự toán nội bộ',
  BASELINE_TIEN_DO: 'Baseline tiến độ',
  LENH_SUA_CHUA_MAY: 'Lệnh sửa chữa máy',
  HOP_DONG_THUE_MAY: 'Hợp đồng thuê máy',
  GIA_DU_THAU: 'Giá dự thầu',
  QUYET_DINH_DU_THAU: 'Quyết định dự thầu',
  DE_NGHI_CHI: 'Đề nghị chi',
  KPI: 'Kết quả bộ chỉ tiêu',
  BANG_LUONG: 'Bảng lương',
  BANG_THUONG_KPI: 'Bảng thưởng KPI cá nhân',
  KE_HOACH_SAN_LUONG: 'Kế hoạch sản lượng',
  HUY_TAI_LIEU: 'Hủy tài liệu hết hạn lưu trữ',
  VAN_BAN_DI: 'Văn bản đi, nội bộ', // M28-4
  KE_HOACH_CHAT_LUONG: 'Kế hoạch kiểm tra – thử nghiệm', // M31-1b
  DANH_GIA_THAU_PHU: 'Đánh giá nhà thầu phụ', // M31-8
  DE_NGHI_HOAN_UNG: 'Đề nghị hoàn ứng của đội', // M32-15b
  BIEU_MAU_NOI_BO: 'Biểu mẫu nội bộ', // SX-7b
  KHAC: 'Tờ trình khác',
};
export const DOC_TYPE_CODES = Object.keys(DOC_TYPE_NAMES);

/** Vai trò nội bộ chọn được ở một cấp duyệt (vai trò của tài khoản ngoài không duyệt chứng từ nội bộ). */
export const APPROVER_ROLES = ['QUAN_TRI', 'BAN_GIAM_DOC', 'GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG', 'KE_TOAN_TRUONG', 'KE_TOAN', 'PHONG_HOP_DONG', 'PHONG_VAT_TU', 'PHONG_THIET_BI', 'PHAP_CHE', 'KY_THUAT_HIEN_TRUONG', 'THU_KHO', 'DOI_TRUONG'];
export const FUNDING_SOURCES = ['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP'];

// ------------------------------------------------------------------ Dữ liệu máy chủ trả (GET /han-muc, POST /han-muc/xem-truoc)

export type Condition =
  | { loai: 'SO_TIEN'; tu?: string | null; den?: string | null }
  | { loai: 'TY_LE_HOP_DONG'; vuotPhanVan: number }
  | { loai: 'SO_NGAY'; vuot: number }
  | { loai: 'NGUON_VON'; thuoc: string[] }
  | { loai: 'DON_VI'; thuoc: string[] }
  | { loai: 'NHAN_VIEN_THUONG' };

/** M20-6e: loại người duyệt của cấp — theo vai trò, hoặc trưởng đơn vị của nhân viên mà chứng từ nói về (KPI cá nhân). */
export type ApproverKind = 'VAI_TRO' | 'TRUONG_DON_VI_NHAN_VIEN';
export const isPersonLevel = (l: { nguoiDuyet?: ApproverKind }) => l.nguoiDuyet === 'TRUONG_DON_VI_NHAN_VIEN';

/** M32-1/M32-2b (docs/67 mục 3.1): mã số liệu đọc sẵn của việc kiểm — danh sách cố định của máy chủ (`CHECKLIST_LINKS`). */
export const CHECKLIST_LINKS = ['CONG_NO_NCC', 'TAM_UNG_HOP_DONG', 'HOA_DON', 'HO_SO_THANH_TOAN'] as const;
export type ChecklistLink = (typeof CHECKLIST_LINKS)[number];
export const CHECKLIST_LINK_NAMES: Record<ChecklistLink, string> = {
  CONG_NO_NCC: 'Công nợ nhà cung cấp',
  TAM_UNG_HOP_DONG: 'Dư tạm ứng của hợp đồng',
  HOA_DON: 'Hóa đơn gắn chứng từ',
  HO_SO_THANH_TOAN: 'Bộ hồ sơ thanh toán của kỳ',
};
/** Giới hạn khớp máy chủ (`MAX_BRANCHES`, `MAX_CHECKLIST_ITEMS`, `BRANCH_CODE_RE` trong approval-calc.ts). */
export const MAX_BRANCHES = 6;
export const MAX_CHECKLIST_ITEMS = 20;
export const BRANCH_CODE_RE = /^[A-Z0-9_]{1,20}$/;

export interface ChecklistItem {
  ma: string;
  noiDung: string;
  batBuoc: boolean;
  lienKet?: ChecklistLink;
}

/** M32-2b: một nhánh của cấp song song (docs/67 mục 3.1). */
export interface Branch {
  ma: string;
  ten: string;
  nguoiDuyet?: ApproverKind;
  vaiTro: string[];
  phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY';
  cach: 'MOT_NGUOI' | 'TAT_CA';
  soGioNhac: number;
  viecKiem: ChecklistItem[];
}

export interface Level {
  cap: number;
  nguoiDuyet?: ApproverKind;
  vaiTro: string[];
  phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY';
  cach: 'MOT_NGUOI' | 'TAT_CA';
  soGioNhac: number;
  /** M32-1: có giá trị = cấp song song (mọi nhánh duyệt mới sang cấp sau); vai trò của cấp để trống. */
  nhanh?: Branch[];
}

export const isParallelLevel = (l: Pick<Level, 'nhanh'>): l is Level & { nhanh: Branch[] } => Array.isArray(l.nhanh) && l.nhanh.length > 0;

export interface Tier {
  bac: number;
  /** M32-15: TU_QUYET = bậc "đội tự quyết" (không có cấp duyệt). Bỏ trống = THUONG. */
  kieu?: 'THUONG' | 'TU_QUYET';
  dieuKien: Condition[];
  cap: Level[];
}

export type PolicyStatus = 'NHAP' | 'CHO_DUYET' | 'HIEU_LUC' | 'HET_HIEU_LUC';

export interface PolicyVersion {
  id: string;
  loai: string;
  tenLoai: string;
  phienBan: number;
  hieuLucTu: string;
  trangThai: PolicyStatus;
  dangApDung: boolean;
  soQuyetDinh: string | null;
  canCu: string | null;
  ghiChu: string | null;
  nguoiLapId: string;
  trinhLuc: string | null;
  nguoiDuyetId: string | null;
  duyetLuc: string | null;
  bac: Tier[];
}

export interface PolicyType {
  loai: string;
  tenLoai: string;
  soTien: 'SAU_THUE' | 'TRUOC_THUE' | 'KHONG';
  dangDungMacDinh: boolean;
  macDinh: { ghiChu: string; bac: Tier[] };
  phienBan: PolicyVersion[];
}

export interface PolicyList {
  ghiChu: string;
  loai: PolicyType[];
}

export interface PreviewResult {
  ngay: string;
  bangHanMuc: { id: string | null; phienBan: number; macDinh: boolean; ghiChu: string | null };
  bac: number;
  /** M32-15: kiểu bậc được chọn. */
  kieu?: 'THUONG' | 'TU_QUYET';
  dieuKien: Condition[];
  giaHopDong: string | null;
  cap: (Omit<Level, 'nhanh'> & { nguoiDuyetDuoc: PersonLite[] | null; nhanh?: PreviewBranch[] })[];
}

export type PersonLite = { id: string; hoTen: string | null };
/** M32-2b: nhánh trong kết quả xem trước — người duyệt được (null khi chưa chọn dự án mà nhánh theo dự án) và cảnh báo nhánh không ai giữ. */
export type PreviewBranch = Branch & { nguoiDuyetDuoc: PersonLite[] | null; canhBao: string | null };

export const POLICY_STATUS: Record<PolicyStatus, { text: string; tone: 'nhap' | 'cho' | 'dat' | 'loi' }> = {
  NHAP: { text: 'Nháp', tone: 'nhap' },
  CHO_DUYET: { text: 'Chờ duyệt bảng', tone: 'cho' },
  HIEU_LUC: { text: 'Hiệu lực', tone: 'dat' },
  HET_HIEU_LUC: { text: 'Thôi dùng', tone: 'nhap' },
};

export const AMOUNT_BASIS: Record<PolicyType['soTien'], string> = { SAU_THUE: 'sau thuế', TRUOC_THUE: 'trước thuế', KHONG: 'không có số tiền' };

/** Câu đọc được của một điều kiện bậc. "Từ – đến" tính cả hai đầu; "vượt" là lớn hơn hẳn (như máy chủ). */
export function conditionText(c: Condition): string {
  switch (c.loai) {
    case 'SO_TIEN':
      if (c.tu != null && c.den != null) return `số tiền từ ${formatMoney(c.tu)} đến ${formatMoney(c.den)} đồng`;
      if (c.den != null) return `số tiền đến ${formatMoney(c.den)} đồng`;
      return `số tiền từ ${formatMoney(c.tu ?? '0')} đồng trở lên`;
    case 'TY_LE_HOP_DONG':
      return `vượt ${formatRateBp(c.vuotPhanVan)} giá hợp đồng`;
    case 'SO_NGAY':
      return `gia hạn trên ${c.vuot} ngày`;
    case 'NGUON_VON':
      return `nguồn vốn ${c.thuoc.map((v) => label(v)).join(', ')}`;
    case 'DON_VI':
      return `thuộc ${c.thuoc.length} đơn vị đã chọn`;
    case 'NHAN_VIEN_THUONG':
      return 'bộ cá nhân của nhân viên thường (không là trưởng đơn vị, chỉ huy trưởng) có trưởng đơn vị';
  }
}

/** "Khi số tiền đến 500.000.000 đồng hoặc …"; bậc không điều kiện là "mọi trường hợp còn lại". */
export function tierConditionText(t: Pick<Tier, 'dieuKien'>): string {
  return t.dieuKien.length ? `Khi ${t.dieuKien.map(conditionText).join(' hoặc ')}` : 'Mọi trường hợp còn lại';
}

/** Câu đọc của một nhánh: "Phòng tài chính (Kế toán trưởng — người có vai trò toàn công ty, một người, nhắc sau 24 giờ; 2 mục việc kiểm)". */
export function branchText(b: Branch): string {
  const who = isPersonLevel(b) ? 'trưởng đơn vị của nhân viên' : `${roleNames(b.vaiTro)} — ${b.phamVi === 'THEO_DU_AN' ? 'người có vai trò ở dự án của chứng từ' : 'người có vai trò toàn công ty'}`;
  const checks = b.viecKiem.length ? `; ${b.viecKiem.length} mục việc kiểm` : '';
  return `${b.ten} (${who}, ${b.cach === 'TAT_CA' ? 'cần tất cả' : 'một người'}, nhắc sau ${b.soGioNhac} giờ${checks})`;
}

export function levelText(l: Level): string {
  if (isParallelLevel(l)) return `Cấp ${l.cap}: song song ${l.nhanh.length} nhánh, mọi nhánh duyệt mới sang cấp sau — ${l.nhanh.map(branchText).join(' ∥ ')}`;
  const scope = l.phamVi === 'THEO_DU_AN' ? 'người có vai trò ở dự án của chứng từ' : 'người có vai trò toàn công ty';
  const mode = l.cach === 'TAT_CA' ? 'cần tất cả' : 'một người';
  if (isPersonLevel(l)) return `Cấp ${l.cap}: trưởng đơn vị của nhân viên (đơn vị của nhân viên, không có thì đơn vị cha gần nhất; xác định lúc trình; nhắc sau ${l.soGioNhac} giờ)`;
  return `Cấp ${l.cap}: ${roleNames(l.vaiTro)} (${scope}, ${mode}, nhắc sau ${l.soGioNhac} giờ)`;
}

// ------------------------------------------------------------------ Form soạn bảng hạn mức

export interface ConditionDraft {
  loai: Condition['loai'];
  tu: string;
  den: string;
  phanTram: string;
  soNgay: string;
  thuoc: string[];
}

export interface ChecklistDraft {
  ma: string;
  noiDung: string;
  batBuoc: boolean;
  /** '' = không gắn số liệu. */
  lienKet: ChecklistLink | '';
}

export interface BranchDraft {
  ma: string;
  ten: string;
  nguoiDuyet: ApproverKind;
  vaiTro: string[];
  phamVi: Level['phamVi'];
  cach: Level['cach'];
  soGioNhac: string;
  viecKiem: ChecklistDraft[];
}

export interface LevelDraft {
  /** M32-2b: kiểu cấp — "Thường" (như trước) hoặc "Song song" (bảng nhánh). */
  kieu: 'THUONG' | 'SONG_SONG';
  nguoiDuyet: ApproverKind;
  vaiTro: string[];
  phamVi: Level['phamVi'];
  cach: Level['cach'];
  soGioNhac: string;
  nhanh: BranchDraft[];
}

/** M32-15 (docs/67 mục 11 điểm 3): loại chứng từ được dùng bậc "đội tự quyết" (máy chủ cũng kiểm). */
export const SELF_DECIDE_DOC_TYPES: readonly string[] = ['DON_MUA', 'DE_NGHI_CHI'];

export interface TierDraft {
  /** M32-15: bỏ trống = THUONG. */
  kieu?: 'THUONG' | 'TU_QUYET';
  dieuKien: ConditionDraft[];
  cap: LevelDraft[];
}

export interface PolicyDraft {
  hieuLucTu: string;
  soQuyetDinh: string;
  canCu: string;
  ghiChu: string;
  bac: TierDraft[];
}

const moneyShown = (v: string | null | undefined) => (v == null ? '' : formatMoney(v));

export const emptyCondition = (): ConditionDraft => ({ loai: 'SO_TIEN', tu: '', den: '', phanTram: '', soNgay: '', thuoc: [] });
export const emptyLevel = (): LevelDraft => ({ kieu: 'THUONG', nguoiDuyet: 'VAI_TRO', vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: '24', nhanh: [] });
/** Nhánh mới thứ n (1, 2, …): mã gợi ý NHANH_n, người dùng sửa. */
export const emptyBranch = (n: number): BranchDraft => ({ ma: `NHANH_${n}`, ten: `Nhánh ${n}`, nguoiDuyet: 'VAI_TRO', vaiTro: [], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: '24', viecKiem: [] });
export const emptyChecklistItem = (n: number): ChecklistDraft => ({ ma: `KIEM_${n}`, noiDung: '', batBuoc: true, lienKet: '' });

/** Đổi chỗ phần tử i với phần tử kề trên (-1) hoặc kề dưới (+1); ra ngoài danh sách thì giữ nguyên. */
export function moveItem<T>(list: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Chuyển kiểu cấp: sang song song mà chưa có nhánh thì tạo sẵn 2 nhánh (nhánh 1 lấy vai trò đang chọn của cấp); về thường giữ vai trò của cấp. */
export function switchLevelKind(l: LevelDraft, kieu: LevelDraft['kieu']): LevelDraft {
  if (kieu === l.kieu) return l;
  if (kieu === 'THUONG') return { ...l, kieu, vaiTro: l.vaiTro.length ? l.vaiTro : (l.nhanh[0]?.vaiTro ?? []) };
  const nhanh = l.nhanh.length >= 2 ? l.nhanh : [{ ...emptyBranch(1), vaiTro: l.nguoiDuyet === 'VAI_TRO' ? [...l.vaiTro] : [] }, emptyBranch(2)];
  return { ...l, kieu, nguoiDuyet: 'VAI_TRO', nhanh };
}

const branchDraft = (b: Branch): BranchDraft => ({
  ma: b.ma, ten: b.ten, nguoiDuyet: b.nguoiDuyet ?? 'VAI_TRO', vaiTro: [...b.vaiTro], phamVi: b.phamVi, cach: b.cach, soGioNhac: String(b.soGioNhac),
  viecKiem: b.viecKiem.map((v) => ({ ma: v.ma, noiDung: v.noiDung, batBuoc: v.batBuoc, lienKet: v.lienKet && (CHECKLIST_LINKS as readonly string[]).includes(v.lienKet) ? v.lienKet : '' })),
});

export function conditionDraft(c: Condition): ConditionDraft {
  const d = emptyCondition();
  d.loai = c.loai;
  if (c.loai === 'SO_TIEN') Object.assign(d, { tu: moneyShown(c.tu), den: moneyShown(c.den) });
  if (c.loai === 'TY_LE_HOP_DONG') d.phanTram = formatRateBp(c.vuotPhanVan).replace(/\s*%$/, '');
  if (c.loai === 'SO_NGAY') d.soNgay = String(c.vuot);
  if (c.loai === 'NGUON_VON' || c.loai === 'DON_VI') d.thuoc = [...c.thuoc];
  return d;
}

/** Bảng đang áp dụng (hoặc mặc định) → bản nháp để lập phiên bản mới; bậc cuối luôn là "mọi trường hợp còn lại". */
export function draftFromTiers(tiers: readonly Tier[], hieuLucTu: string, base?: Partial<Pick<PolicyVersion, 'soQuyetDinh' | 'canCu' | 'ghiChu'>>): PolicyDraft {
  const sorted = [...tiers].sort((a, b) => a.bac - b.bac);
  const bac: TierDraft[] = sorted.map((t) => ({ ...(t.kieu === 'TU_QUYET' ? { kieu: 'TU_QUYET' as const } : {}), dieuKien: t.dieuKien.map(conditionDraft), cap: [...t.cap].sort((a, b) => a.cap - b.cap).map((l): LevelDraft => ({ kieu: isParallelLevel(l) ? 'SONG_SONG' : 'THUONG', nguoiDuyet: l.nguoiDuyet ?? 'VAI_TRO', vaiTro: [...l.vaiTro], phamVi: l.phamVi, cach: l.cach, soGioNhac: String(l.soGioNhac), nhanh: (l.nhanh ?? []).map(branchDraft) })) }));
  if (bac.length === 0 || bac.at(-1)!.dieuKien.length > 0) bac.push({ dieuKien: [], cap: [emptyLevel()] });
  return { hieuLucTu, soQuyetDinh: base?.soQuyetDinh ?? '', canCu: base?.canCu ?? '', ghiChu: base?.ghiChu ?? '', bac };
}

function parseWhole(text: string, fieldName: string, min: number, max: number): number {
  const v = text.trim();
  if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`${fieldName} phải là số nguyên từ ${min} đến ${max}.`);
  return Number(v);
}

function conditionPayload(d: ConditionDraft, where: string): Condition {
  switch (d.loai) {
    case 'SO_TIEN': {
      const tu = d.tu.trim() ? parseMoneyInput(d.tu, `${where}: số tiền "từ"`) : null;
      const den = d.den.trim() ? parseMoneyInput(d.den, `${where}: số tiền "đến"`) : null;
      if (tu === null && den === null) throw new Error(`${where}: điều kiện số tiền phải có "từ" hoặc "đến".`);
      if (tu !== null && den !== null && BigInt(tu) > BigInt(den)) throw new Error(`${where}: số tiền "từ" lớn hơn "đến".`);
      return { loai: 'SO_TIEN', tu, den };
    }
    case 'TY_LE_HOP_DONG': {
      const bp = parsePercentBp(d.phanTram, `${where}: tỷ lệ so với giá hợp đồng`);
      if (bp === null) throw new Error(`${where}: phải ghi tỷ lệ so với giá hợp đồng (phần trăm).`);
      return { loai: 'TY_LE_HOP_DONG', vuotPhanVan: bp };
    }
    case 'SO_NGAY':
      return { loai: 'SO_NGAY', vuot: parseWhole(d.soNgay, `${where}: số ngày gia hạn`, 0, 36_500) };
    case 'NGUON_VON':
    case 'DON_VI':
      if (d.thuoc.length === 0) throw new Error(`${where}: phải chọn ít nhất một ${d.loai === 'NGUON_VON' ? 'nguồn vốn' : 'đơn vị'}.`);
      return { loai: d.loai, thuoc: [...d.thuoc] };
    case 'NHAN_VIEN_THUONG':
      return { loai: 'NHAN_VIEN_THUONG' };
  }
}

/**
 * M32-2b (docs/67 mục 3.1, 4.1 điểm 8): cấp song song → nội dung gửi. Kiểm trước cùng quy tắc với máy chủ (`branchProblems`, zod của
 * approval-policies.controller.ts): 2–6 nhánh, mã nhánh và mã việc kiểm chữ in hoa/số/gạch dưới ≤ 20 ký tự không trùng, mỗi nhánh có tên và
 * ít nhất một vai trò, tối đa 20 mục việc kiểm có nội dung. Vai trò của cấp gửi rỗng.
 */
function parallelLevelPayload(l: LevelDraft, where: string) {
  if (l.nhanh.length < 2) throw new Error(`${where}: cấp song song cần ít nhất 2 nhánh.`);
  if (l.nhanh.length > MAX_BRANCHES) throw new Error(`${where}: cấp song song tối đa ${MAX_BRANCHES} nhánh.`);
  const codes = new Set<string>();
  const nhanh = l.nhanh.map((b, k) => {
    const ma = b.ma.trim().toUpperCase();
    const at = `${where}, nhánh ${k + 1}`;
    if (!BRANCH_CODE_RE.test(ma)) throw new Error(`${at}: mã nhánh chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.`);
    if (codes.has(ma)) throw new Error(`${at}: mã nhánh "${ma}" bị trùng.`);
    codes.add(ma);
    if (!b.ten.trim()) throw new Error(`${at}: phải ghi tên nhánh.`);
    if (b.nguoiDuyet === 'VAI_TRO' && b.vaiTro.length === 0) throw new Error(`${at}: phải chọn ít nhất một vai trò.`);
    if (b.viecKiem.length > MAX_CHECKLIST_ITEMS) throw new Error(`${at}: tối đa ${MAX_CHECKLIST_ITEMS} mục việc kiểm.`);
    const items = new Set<string>();
    const viecKiem = b.viecKiem.map((v, m) => {
      const vma = v.ma.trim().toUpperCase();
      const vat = `${at}, việc kiểm ${m + 1}`;
      if (!BRANCH_CODE_RE.test(vma)) throw new Error(`${vat}: mã chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.`);
      if (items.has(vma)) throw new Error(`${vat}: mã "${vma}" bị trùng.`);
      items.add(vma);
      if (!v.noiDung.trim()) throw new Error(`${vat}: phải ghi nội dung việc kiểm.`);
      return { ma: vma, noiDung: v.noiDung.trim(), batBuoc: v.batBuoc, ...(v.lienKet ? { lienKet: v.lienKet } : {}) };
    });
    const soGioNhac = parseWhole(b.soGioNhac, `${at}: số giờ chờ trước khi nhắc`, 1, 24 * 60);
    const base = { ma, ten: b.ten.trim(), phamVi: b.phamVi, cach: b.cach, soGioNhac, viecKiem };
    return b.nguoiDuyet === 'VAI_TRO' ? { ...base, vaiTro: [...b.vaiTro] } : { ...base, nguoiDuyet: b.nguoiDuyet };
  });
  // Các trường của cấp (phạm vi, cách, giờ nhắc) máy chủ vẫn đòi đúng kiểu; với cấp song song chúng không dùng — gửi theo nhánh đầu.
  return { vaiTro: [] as string[], phamVi: nhanh[0]!.phamVi, cach: nhanh[0]!.cach, soGioNhac: nhanh[0]!.soGioNhac, nhanh };
}

/** Bản nháp → nội dung gửi POST/PUT /han-muc. Lỗi nhập ném Error tiếng Việt (máy chủ vẫn kiểm lại). */
export function policyPayload(d: PolicyDraft) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.hieuLucTu)) throw new Error('Phải chọn ngày hiệu lực.');
  if (d.bac.length === 0) throw new Error('Bảng hạn mức phải có ít nhất một bậc.');
  const bac = d.bac.map((t, i) => {
    const last = i === d.bac.length - 1;
    const where = `Bậc ${i + 1}`;
    if (!last && t.dieuKien.length === 0) throw new Error(`${where} chưa có điều kiện nên các bậc sau không bao giờ được chọn.`);
    // M32-15: bậc "đội tự quyết" không có cấp duyệt; không được là bậc cuối.
    if (t.kieu === 'TU_QUYET') {
      if (last) throw new Error(`${where}: bậc cuối không được là bậc "đội tự quyết".`);
      return { kieu: 'TU_QUYET' as const, dieuKien: t.dieuKien.map((c) => conditionPayload(c, where)), cap: [] };
    }
    if (t.cap.length === 0) throw new Error(`${where} phải có ít nhất một cấp duyệt.`);
    return {
      dieuKien: last ? [] : t.dieuKien.map((c) => conditionPayload(c, where)),
      cap: t.cap.map((l, j) => {
        if (l.kieu === 'SONG_SONG') return parallelLevelPayload(l, `${where}, cấp ${j + 1}`);
        const soGioNhac = parseWhole(l.soGioNhac, `${where}, cấp ${j + 1}: số giờ chờ trước khi nhắc`, 1, 24 * 60);
        if (l.nguoiDuyet === 'TRUONG_DON_VI_NHAN_VIEN') return { nguoiDuyet: l.nguoiDuyet, phamVi: l.phamVi, cach: l.cach, soGioNhac };
        if (l.vaiTro.length === 0) throw new Error(`${where}, cấp ${j + 1}: phải chọn ít nhất một vai trò.`);
        return { vaiTro: [...l.vaiTro], phamVi: l.phamVi, cach: l.cach, soGioNhac: parseWhole(l.soGioNhac, `${where}, cấp ${j + 1}: số giờ chờ trước khi nhắc`, 1, 24 * 60) };
      }),
    };
  });
  const text = (v: string) => (v.trim() ? v.trim() : null);
  return { hieuLucTu: d.hieuLucTu, soQuyetDinh: text(d.soQuyetDinh), canCu: text(d.canCu), ghiChu: text(d.ghiChu), bac };
}

// ------------------------------------------------------------------ Ủy quyền (GET /uy-quyen)

export type DelegationStatus = 'HIEU_LUC' | 'THU_HOI' | 'HET_HAN';

export interface Delegation {
  id: string;
  nguoiUyQuyen: { id: string; hoTen: string | null };
  nguoiDuocUyQuyen: { id: string; hoTen: string | null };
  loaiChungTu: string[];
  tenLoai: string[];
  duAnIds: string[];
  tranSoTien: string | null;
  tuLuc: string;
  denLuc: string;
  lyDo: string;
  vanBan: string | null;
  trangThai: DelegationStatus;
  nguoiLapId: string;
  lapLuc: string;
  thuHoiLuc: string | null;
}

export interface DelegationList {
  ghiChu: string;
  cuaToi: Delegation[];
  toiNhan: Delegation[];
  tatCa?: Delegation[];
}

export const DELEGATION_STATUS: Record<DelegationStatus, { text: string; tone: 'dat' | 'nhap' }> = {
  HIEU_LUC: { text: 'Hiệu lực', tone: 'dat' },
  THU_HOI: { text: 'Đã thu hồi', tone: 'nhap' },
  HET_HAN: { text: 'Hết hạn', tone: 'nhap' },
};

/** Thời điểm đầy đủ theo giờ máy người dùng: "28/11/2026 08:00". */
export function formatInstant(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Giá trị ô "datetime-local" (giờ máy người dùng) → ISO 8601 có múi giờ để gửi máy chủ. */
export function localToIso(value: string, fieldName: string): string {
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? new Date(value) : new Date(NaN);
  if (Number.isNaN(d.getTime())) throw new Error(`Phải chọn ${fieldName} (ngày và giờ).`);
  return d.toISOString();
}

/** Date → giá trị ô "datetime-local" theo giờ máy người dùng. */
export function isoToLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function scopeText(d: Pick<Delegation, 'tenLoai' | 'duAnIds' | 'tranSoTien'>, projectCode: (id: string) => string): string {
  const kinds = d.tenLoai.length ? d.tenLoai.join(', ') : 'mọi loại chứng từ';
  const projects = d.duAnIds.length ? `dự án ${d.duAnIds.map(projectCode).join(', ')}` : 'mọi dự án';
  const cap = d.tranSoTien === null ? 'không đặt trần' : `trần ${formatMoney(d.tranSoTien)} đồng mỗi chứng từ`;
  return `${kinds}; ${projects}; ${cap}`;
}

export interface DelegationDraft {
  nguoiUyQuyenId: string;
  nguoiDuocUyQuyenId: string;
  loaiChungTu: string[];
  duAnIds: string[];
  tranSoTien: string;
  tuLuc: string;
  denLuc: string;
  lyDo: string;
  vanBan: string;
}

/** Bản nháp → nội dung gửi POST /uy-quyen. `myId` để biết là lập cho mình hay lập hộ (lập hộ phải có văn bản). */
export function delegationPayload(d: DelegationDraft, myId: string | null) {
  if (!d.nguoiDuocUyQuyenId) throw new Error('Phải chọn người được ủy quyền.');
  const onBehalf = d.nguoiUyQuyenId !== '' && d.nguoiUyQuyenId !== myId;
  if (d.nguoiDuocUyQuyenId === (onBehalf ? d.nguoiUyQuyenId : myId)) throw new Error('Không tự ủy quyền cho chính mình.');
  const tuLuc = localToIso(d.tuLuc, 'thời điểm bắt đầu');
  const denLuc = localToIso(d.denLuc, 'thời điểm kết thúc');
  if (new Date(denLuc).getTime() <= new Date(tuLuc).getTime()) throw new Error('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
  if (!d.lyDo.trim()) throw new Error('Phải ghi lý do ủy quyền.');
  if (onBehalf && !d.vanBan.trim()) throw new Error('Lập ủy quyền hộ người khác phải ghi văn bản ủy quyền.');
  const tran = d.tranSoTien.trim() ? parseMoneyInput(d.tranSoTien, 'Trần số tiền') : null;
  return {
    ...(onBehalf ? { nguoiUyQuyenId: d.nguoiUyQuyenId } : {}),
    nguoiDuocUyQuyenId: d.nguoiDuocUyQuyenId,
    loaiChungTu: [...d.loaiChungTu],
    duAnIds: [...d.duAnIds],
    tranSoTien: tran,
    tuLuc,
    denLuc,
    lyDo: d.lyDo.trim(),
    vanBan: d.vanBan.trim() || null,
  };
}
