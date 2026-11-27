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
