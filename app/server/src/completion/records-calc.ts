// M6-2 (docs/46 mục M6; PL-06, PL-07): hồ sơ vật liệu và bản vẽ — hàm thuần.
//
// PL-06: chứng từ nào bắt buộc cho một lô vật liệu là CẤU HÌNH (AppSetting), trạng thái CHUA-DOI-CHIEU (chưa đối chiếu
// NĐ 207/2026 Đ14 và TT 32/2026/TT-BXD bản gốc, Issue #34). Chứng nhận hợp quy CHỈ bắt buộc khi vật tư được đánh dấu thuộc diện.
// Thiếu chứng từ chỉ CẢNH BÁO (ở hồ sơ lô và ở biên bản nghiệm thu có gắn lô), không chặn nghiệp vụ nào.
// PL-07: bản hiện hành là bản ĐÃ DUYỆT mới nhất; bản điều chỉnh chưa duyệt không bao giờ thành bản hiện hành.

export const MATERIAL_DOC_SETTING_KEY = 'ho-so-vat-lieu.cau-hinh';
export const MATERIAL_DOC_STATUS = 'CHUA-DOI-CHIEU';

export const MATERIAL_DOC_KINDS = ['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM', 'HOP_QUY'] as const;
export type MaterialDocKind = (typeof MATERIAL_DOC_KINDS)[number];

export const MATERIAL_DOC_LABELS: Record<MaterialDocKind, string> = {
  XUAT_XU: 'chứng từ xuất xứ',
  CHAT_LUONG: 'chứng chỉ chất lượng',
  THI_NGHIEM: 'kết quả thí nghiệm',
  HOP_QUY: 'chứng nhận hợp quy',
};

/** Loại đối tượng đính kèm của từng loại chứng từ (cùng mã hồ sơ lô). */
export const MATERIAL_DOC_ATTACHMENT: Record<MaterialDocKind, string> = {
  XUAT_XU: 'MaterialDocOrigin',
  CHAT_LUONG: 'MaterialDocQuality',
  THI_NGHIEM: 'MaterialDocTest',
  HOP_QUY: 'MaterialDocConformity',
};

export interface MaterialDocConfig {
  trangThaiDoiChieu: string;
  /** Chứng từ bắt buộc cho MỌI lô. Hợp quy không nằm ở đây: nó bắt buộc theo đánh dấu của vật tư. */
  batBuoc: Exclude<MaterialDocKind, 'HOP_QUY'>[];
}

/** Mặc định do phiên tự động tạm đặt (CHUA-DOI-CHIEU): xuất xứ và chứng chỉ chất lượng; thí nghiệm tùy lô. */
export const DEFAULT_MATERIAL_DOC_CONFIG: MaterialDocConfig = { trangThaiDoiChieu: MATERIAL_DOC_STATUS, batBuoc: ['XUAT_XU', 'CHAT_LUONG'] };

export function materialDocConfigFrom(value: unknown): MaterialDocConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const kinds = v.batBuoc;
  if (!Array.isArray(kinds)) return DEFAULT_MATERIAL_DOC_CONFIG;
  return { trangThaiDoiChieu: MATERIAL_DOC_STATUS, batBuoc: (['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'] as const).filter((k) => kinds.includes(k)) };
}

/** Chứng từ bắt buộc của một lô: theo cấu hình, cộng chứng nhận hợp quy NẾU vật tư thuộc diện (PL-06). */
export function requiredDocKinds(config: MaterialDocConfig, conformityRequired: boolean): MaterialDocKind[] {
  return MATERIAL_DOC_KINDS.filter((k) => (k === 'HOP_QUY' ? conformityRequired : config.batBuoc.includes(k)));
}

export type DocCounts = Partial<Record<MaterialDocKind, number>>;

export function lotStatus(config: MaterialDocConfig, conformityRequired: boolean, counts: DocCounts) {
  const required = requiredDocKinds(config, conformityRequired);
  const missing = required.filter((k) => !(counts[k] ?? 0));
  return {
    taiLieu: MATERIAL_DOC_KINDS.map((loai) => ({ loai, batBuoc: required.includes(loai), soTep: counts[loai] ?? 0 })),
    du: missing.length === 0,
    thieu: missing,
  };
}

/** Lời cảnh báo của một lô (hiện ở hồ sơ lô và ở biên bản nghiệm thu gắn lô đó). Chỉ cảnh báo, không chặn. */
export function lotWarnings(lot: { number: string; lotNumber: string; materialName: string; testResult: 'DAT' | 'KHONG_DAT' | null }, missing: readonly MaterialDocKind[]): string[] {
  const name = `Vật liệu "${lot.materialName}" lô ${lot.lotNumber} (${lot.number})`;
  const out: string[] = [];
  if (missing.includes('HOP_QUY')) out.push(`${name} thuộc diện phải có chứng nhận hợp quy nhưng hồ sơ chưa có chứng nhận hợp quy (PL-06).`);
  const others = missing.filter((k) => k !== 'HOP_QUY');
  if (others.length) out.push(`${name} còn thiếu ${others.map((k) => MATERIAL_DOC_LABELS[k]).join(', ')} (PL-06).`);
  if (lot.testResult === 'KHONG_DAT') out.push(`${name} có kết quả thí nghiệm KHÔNG ĐẠT.`);
  return out;
}

// ------------------------------------------------------------ Bản vẽ (PL-07)

export const DRAWING_KINDS = ['THIET_KE', 'DIEU_CHINH', 'HOAN_CONG'] as const;
export type DrawingKind = (typeof DRAWING_KINDS)[number];
export type RevisionStatus = 'NHAP' | 'DA_DUYET' | 'HUY';

export interface RevisionState {
  id: string;
  seq: number;
  kind: DrawingKind;
  status: RevisionStatus;
}

/**
 * Bản hiện hành của một bản vẽ (PL-07):
 * - bản để thi công: bản thiết kế hoặc bản điều chỉnh ĐÃ DUYỆT mới nhất. Bản điều chỉnh còn nháp (chưa có duyệt) hoặc đã hủy
 *   không bao giờ là bản hiện hành — bản đã duyệt trước nó vẫn là bản hiện hành;
 * - bản hoàn công: bản hoàn công đã duyệt mới nhất.
 */
export function currentRevisions<T extends RevisionState>(revisions: readonly T[]): { thiCong: T | null; hoanCong: T | null } {
  const approved = revisions.filter((r) => r.status === 'DA_DUYET').sort((a, b) => b.seq - a.seq);
  return { thiCong: approved.find((r) => r.kind !== 'HOAN_CONG') ?? null, hoanCong: approved.find((r) => r.kind === 'HOAN_CONG') ?? null };
}

// ------------------------------------------------------------ Bản vẽ số (M28-5, docs/61 mục 3.6)

export type DrawingUseStatus = 'NHAP' | 'DANG_THI_CONG' | 'BI_THAY_THE' | 'HOAN_CONG' | 'HUY';

/**
 * Trạng thái sử dụng của từng phiên bản — SUY RA từ phiên bản, không lưu cột (tránh hai nguồn sự thật):
 * - nháp = NHAP, hủy = HUY;
 * - bản thiết kế hoặc điều chỉnh đã duyệt mới nhất = DANG_THI_CONG; các bản đã duyệt cũ hơn = BI_THAY_THE (kèm bản thay = bản đang thi công);
 * - bản hoàn công đã duyệt mới nhất = HOAN_CONG; bản hoàn công đã duyệt cũ hơn = BI_THAY_THE (bản thay = bản hoàn công mới nhất).
 */
export function drawingUseStatus<T extends RevisionState>(revisions: readonly T[]): Map<string, { trangThai: DrawingUseStatus; thayBoiId: string | null }> {
  const current = currentRevisions(revisions);
  const out = new Map<string, { trangThai: DrawingUseStatus; thayBoiId: string | null }>();
  for (const r of revisions) {
    if (r.status === 'NHAP') out.set(r.id, { trangThai: 'NHAP', thayBoiId: null });
    else if (r.status === 'HUY') out.set(r.id, { trangThai: 'HUY', thayBoiId: null });
    else if (r.kind === 'HOAN_CONG') out.set(r.id, current.hoanCong?.id === r.id ? { trangThai: 'HOAN_CONG', thayBoiId: null } : { trangThai: 'BI_THAY_THE', thayBoiId: current.hoanCong?.id ?? null });
    else out.set(r.id, current.thiCong?.id === r.id ? { trangThai: 'DANG_THI_CONG', thayBoiId: null } : { trangThai: 'BI_THAY_THE', thayBoiId: current.thiCong?.id ?? null });
  }
  return out;
}

/** Cấu hình `banVe` (AppSetting): vai trò nhận thông báo mặc định và số ngày chưa xác nhận thì vào nhắc hạn. */
export const DRAWING_SETTING_KEY = 'banVe';
export const DRAWING_DEFAULT_RECIPIENT_ROLES = ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN'] as const;
export type DrawingRecipientRole = (typeof DRAWING_DEFAULT_RECIPIENT_ROLES)[number] | 'PHONG_VAT_TU' | 'THU_KHO' | 'DOI_TRUONG';
export const DRAWING_RECIPIENT_ROLE_CHOICES = ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN', 'PHONG_VAT_TU', 'THU_KHO', 'DOI_TRUONG'] as const;
export const DEFAULT_DRAWING_ACK_DAYS = 2;

export interface DrawingConfig {
  nguoiNhanMacDinh: DrawingRecipientRole[];
  soNgayNhacChuaXacNhan: number;
}

export const DEFAULT_DRAWING_CONFIG: DrawingConfig = { nguoiNhanMacDinh: [...DRAWING_DEFAULT_RECIPIENT_ROLES], soNgayNhacChuaXacNhan: DEFAULT_DRAWING_ACK_DAYS };

export function drawingConfigFrom(value: unknown): DrawingConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const roles = Array.isArray(v.nguoiNhanMacDinh) ? DRAWING_RECIPIENT_ROLE_CHOICES.filter((r) => (v.nguoiNhanMacDinh as unknown[]).includes(r)) : null;
  const days = typeof v.soNgayNhacChuaXacNhan === 'number' && Number.isInteger(v.soNgayNhacChuaXacNhan) && v.soNgayNhacChuaXacNhan >= 1 && v.soNgayNhacChuaXacNhan <= 60 ? v.soNgayNhacChuaXacNhan : DEFAULT_DRAWING_ACK_DAYS;
  return { nguoiNhanMacDinh: roles ?? [...DRAWING_DEFAULT_RECIPIENT_ROLES], soNgayNhacChuaXacNhan: days };
}

/** Khóa phạm vi theo dõi: một bản vẽ, một hạng mục hoặc cả dự án. */
export const watchScopeKey = (scope: { bangVe: string } | { hangMuc: string } | 'DU_AN'): string => (scope === 'DU_AN' ? 'P' : 'bangVe' in scope ? `D:${scope.bangVe}` : `H:${scope.hangMuc}`);

/** Loại tệp xem trực tuyến được (PDF bằng trình xem PDF, ảnh bằng thẻ ảnh). DWG, DXF và loại khác chỉ tải về (docs/61 mục 4.6, docs/32). */
export const ONLINE_VIEW_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const canViewOnline = (mimeType: string): boolean => (ONLINE_VIEW_MIME as readonly string[]).includes(mimeType.toLowerCase());
export const isDwgLike = (fileName: string): boolean => /\.(dwg|dxf)$/i.test(fileName);

/** Bản điều chỉnh chỉ lập được khi bản vẽ đã có bản thiết kế được duyệt (điều chỉnh là điều chỉnh của một bản đã duyệt). */
export function canAddRevision(kind: DrawingKind, revisions: readonly RevisionState[]): boolean {
  return kind !== 'DIEU_CHINH' || revisions.some((r) => r.kind === 'THIET_KE' && r.status === 'DA_DUYET');
}

/**
 * PL-07 ("không để cán bộ thi công tự hợp thức hóa thay đổi thiết kế"; IAM-02): người lập bản điều chỉnh hoặc bản hoàn công
 * không tự ghi nhận duyệt cho bản của mình. Bản thiết kế gốc (do chủ đầu tư giao, đã được duyệt sẵn) thì người nhập ghi luôn.
 */
export function selfApprovalBlocked(kind: DrawingKind, creatorId: string | null, recorderId: string): boolean {
  return kind !== 'THIET_KE' && Boolean(creatorId) && creatorId === recorderId;
}

/** Tên thư mục, tên tệp an toàn trong gói nén: bỏ ký tự không dùng được trong đường dẫn, gọn khoảng trắng, giới hạn độ dài. */
export function safePathPart(text: string, max = 80): string {
  const cleaned = text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  return (cleaned || 'khong-ten').slice(0, max).trim();
}

/** Tên tệp an toàn, giữ phần mở rộng. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 10 && /^[\p{L}\p{N}]+$/u.test(name.slice(dot + 1)) ? name.slice(dot) : '';
  return `${safePathPart(ext ? name.slice(0, dot) : name, 100)}${ext}`;
}

/** Tránh trùng tên trong cùng thư mục: thêm " (2)", " (3)"… trước phần mở rộng. */
export function uniqueName(name: string, used: Set<string>): string {
  const key = (n: string) => n.toLowerCase();
  if (!used.has(key(name))) { used.add(key(name)); return name; }
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let i = 2; ; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!used.has(key(candidate))) { used.add(key(candidate)); return candidate; }
  }
}

// ------------------------------------------------------------ Vòng đời thông tin bốn trạng thái (VC-1, docs/74; PL-85 CHUA-DOI-CHIEU)

/**
 * Bốn trạng thái của thông tin theo TCVN 14177-1:2024 (ISO 19650) — CHUA-DOI-CHIEU, chỉ là cách gọi, không thêm quy tắc chặn pháp lý.
 * Nối với trạng thái sẵn có, KHÔNG làm lại vòng duyệt M6-2 và trạng thái sử dụng M28-5:
 * - DANG_SOAN: phiên bản nháp (NHAP) chưa chia sẻ — người lập còn sửa, thêm bớt tệp;
 * - CHIA_SE: phiên bản nháp đã chia sẻ để xem xét (`sharedAt` có giá trị) — khóa sửa và tệp, chờ người có quyền ghi nhận duyệt;
 * - PHAT_HANH: đã ghi nhận duyệt và đang là bản hiện hành (DANG_THI_CONG hoặc HOAN_CONG của M28-5);
 * - LUU_TRU: bản đã bị thay thế hoặc đã hủy — giữ lại để tra cứu, không dùng.
 * Chỉ bản PHAT_HANH loại thiết kế / điều chỉnh (DANG_THI_CONG) mới là "được dùng thi công".
 */
export const CDE_STATES = ['DANG_SOAN', 'CHIA_SE', 'PHAT_HANH', 'LUU_TRU'] as const;
export type CdeState = (typeof CDE_STATES)[number];
export const CDE_STATE_LABELS: Record<CdeState, string> = { DANG_SOAN: 'Đang soạn', CHIA_SE: 'Chia sẻ', PHAT_HANH: 'Phát hành', LUU_TRU: 'Lưu trữ' };

export function cdeState(useStatus: DrawingUseStatus, sharedAt: Date | null): CdeState {
  if (useStatus === 'NHAP') return sharedAt ? 'CHIA_SE' : 'DANG_SOAN';
  if (useStatus === 'DANG_THI_CONG' || useStatus === 'HOAN_CONG') return 'PHAT_HANH';
  return 'LUU_TRU';
}

/** Chỉ bản đang thi công (bản thiết kế hoặc điều chỉnh đã duyệt mới nhất) mới hiện là "được dùng thi công". Bản hoàn công phát hành để lưu hồ sơ, không để thi công. */
export const usableForConstruction = (useStatus: DrawingUseStatus): boolean => useStatus === 'DANG_THI_CONG';

/**
 * Cấu hình `vongDoiThongTin` (AppSetting) — luồng duyệt riêng của 368 là cấu hình, không viết cứng.
 * `batBuocChiaSeTruocPhatHanh`: bật thì phiên bản phải qua Chia sẻ rồi mới ghi nhận duyệt (Phát hành) được. Mặc định tắt để giữ cách làm cũ.
 */
export const CDE_SETTING_KEY = 'vongDoiThongTin';
export interface CdeConfig {
  batBuocChiaSeTruocPhatHanh: boolean;
  /**
   * VC-1d: mã loại hồ sơ (cấu hình khoHoSo.loaiHoSo) của kho hồ sơ M28 được coi là hồ sơ thiết kế và đi theo vòng đời bốn trạng thái.
   * Mặc định chỉ loại "BAN_VE" (Bản vẽ) của danh mục mẫu; 368 thêm loại riêng (ví dụ thuyết minh thiết kế) khi muốn.
   */
  loaiHoSoThietKe: string[];
}
export const DEFAULT_CDE_CONFIG: CdeConfig = { batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE'] };
export function cdeConfigFrom(value: unknown): CdeConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const types = Array.isArray(v.loaiHoSoThietKe) ? [...new Set(v.loaiHoSoThietKe.filter((x): x is string => typeof x === 'string' && /^[A-Z0-9_]{1,40}$/.test(x)))] : DEFAULT_CDE_CONFIG.loaiHoSoThietKe;
  return { batBuocChiaSeTruocPhatHanh: v.batBuocChiaSeTruocPhatHanh === true, loaiHoSoThietKe: types };
}

/**
 * VC-1d: trạng thái vòng đời của một tài liệu kho hồ sơ loại hồ sơ thiết kế — nối trạng thái sẵn có của M28-2, không lưu cột mới ngoài mốc chia sẻ:
 * chưa ban hành = Đang soạn (hoặc Chia sẻ khi có `sharedAt`); đã ban hành và còn hiện hành = Phát hành (được dùng thi công);
 * đã bị thay thế hoặc đã hủy = Lưu trữ. Dùng đúng `cdeState` qua trạng thái sử dụng tương ứng.
 */
export function documentUseStatus(doc: { status: 'HIEN_HANH' | 'THAY_THE' | 'HUY'; issuedAt: Date | null }): DrawingUseStatus {
  if (doc.status === 'HUY') return 'HUY';
  if (doc.status === 'THAY_THE') return 'BI_THAY_THE';
  return doc.issuedAt ? 'DANG_THI_CONG' : 'NHAP';
}
