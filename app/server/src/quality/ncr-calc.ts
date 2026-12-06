// M31-3 (docs/64 mục 3.4, 4.4; kiểm thử M31 số 5; PL-77 — chỉ CANH_BAO, CHUA-DOI-CHIEU): hàm thuần của NCR.
// NCR là tồn tại chất lượng (SiteIssue loại CHAT_LUONG) có bản ghi mở rộng NonConformance. Trạng thái vẫn là của SiteIssue;
// ở đây chỉ là các điều kiện thêm: báo đã sửa cần đủ phân tích, đóng cần lần kiểm tra lại đạt và điều kiện theo hướng xử lý,
// người mở và người chịu trách nhiệm xử lý không tự đóng.
import { numberOf } from '../fieldwork/fieldwork-calc.js';

export const NCR_DETECTION_SOURCES = ['KIEM_TRA_NOI_BO', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THI_NGHIEM', 'NGHIEM_THU', 'KHAC'] as const;
export const NCR_DISPOSITIONS = ['SUA_CHUA', 'LAM_LAI', 'CHAP_NHAN_NHUONG_BO', 'LOAI_BO'] as const;
export const NCR_CONCESSION_PARTIES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;
export const NCR_SYSTEM_SOURCES = ['KIEM_TRA_CHAT_LUONG', 'THI_NGHIEM', 'NGHIEM_THU'] as const;

export type NcrDispositionCode = (typeof NCR_DISPOSITIONS)[number];

export const ncrNumberOf = (seq: number) => numberOf('NCR', seq);

export const DISPOSITION_LABELS: Record<NcrDispositionCode, string> = {
  SUA_CHUA: 'Sửa chữa',
  LAM_LAI: 'Làm lại',
  CHAP_NHAN_NHUONG_BO: 'Chấp nhận nhượng bộ (nguyên trạng hoặc hạ cấp)',
  LOAI_BO: 'Loại bỏ',
};

export interface NcrAnalysis {
  causeGroups: readonly string[];
  causeDescription: string | null;
  disposition: string | null;
  correctiveAction: string | null;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

/** Danh sách còn thiếu để được "báo đã sửa" (docs/64 mục 4.4 bước 1). Rỗng = đủ. */
export function analysisMissing(a: NcrAnalysis): string[] {
  const out: string[] = [];
  if (!a.causeGroups.length) out.push('nhóm nguyên nhân');
  if (blank(a.causeDescription)) out.push('mô tả nguyên nhân');
  if (blank(a.disposition)) out.push('hướng xử lý');
  if (blank(a.correctiveAction)) out.push('biện pháp khắc phục');
  return out;
}

export interface NcrCloseFacts {
  disposition: string | null;
  /** Đã ghi nhận chấp thuận của tư vấn giám sát/chủ đầu tư (người, thời điểm, tệp). */
  hasConcession: boolean;
  disposalNote: string | null;
  /** Ảnh sau sửa của tồn tại + ảnh của lần kiểm tra lại này. */
  photoCount: number;
}

/**
 * Điều kiện đóng khi lần kiểm tra lại là DAT (docs/64 mục 4.4 bước 2). Với SUA_CHUA, LAM_LAI chính lần kiểm tra lại DAT là điều kiện
 * (không đóng khi chưa có lần đạt). Rỗng = đóng được.
 */
export function closeBlockers(f: NcrCloseFacts): string[] {
  const out: string[] = [];
  if (blank(f.disposition)) out.push('Chưa có hướng xử lý.');
  if (f.disposition === 'CHAP_NHAN_NHUONG_BO' && !f.hasConcession) {
    out.push('Hướng chấp nhận nhượng bộ cần ghi nhận chấp thuận của tư vấn giám sát hoặc chủ đầu tư (người, thời điểm, tệp văn bản) trước khi đóng.');
  }
  if (f.disposition === 'LOAI_BO') {
    if (blank(f.disposalNote)) out.push('Hướng loại bỏ cần ghi chú cách loại bỏ trước khi đóng.');
    if (f.photoCount === 0) out.push('Hướng loại bỏ cần ít nhất một ảnh trước khi đóng.');
  }
  return out;
}

/** Người mở và người chịu trách nhiệm xử lý không tự đóng NCR (IAM-02 của M10 áp nguyên, thêm người xử lý). */
export function ncrSelfCloseBlocked(verifierId: string, creatorId: string | null, handlerId: string): string | null {
  if (creatorId && verifierId === creatorId) return 'Người mở NCR không tự đóng NCR (IAM-02). Cần người khác có quyền kiểm tra lại.';
  if (verifierId === handlerId) return 'Người chịu trách nhiệm xử lý không tự đóng NCR. Cần người khác có quyền kiểm tra lại.';
  return null;
}

/** Nhóm nguyên nhân phải nằm trong cấu hình chatLuong.nhomNguyenNhan (so không phân biệt hoa thường). Trả các tên lạ. */
export function unknownCauseGroups(chosen: readonly string[], allowed: readonly string[]): string[] {
  const set = new Set(allowed.map((x) => x.trim().toLowerCase()));
  return chosen.filter((x) => !set.has(x.trim().toLowerCase()));
}

// ---------------------------------------------------------------- PL-77 khi lập nghiệm thu (chỉ cảnh báo)

export const NCR_WARNING_CODE = 'PL-77';

export interface AcceptanceWarningInput {
  /** Có mã dự án thì mỗi dòng kèm đường dẫn. Thiếu mã thì duongDan là null (các lời gọi cũ). */
  projectId?: string | null;
  openNcrs: { id?: string | null; number: string; issueNumber: string; severity: string; title: string }[];
  missingItems: { content: string; missing: number; wbsNodeId?: string | null }[];
  pendingHolds: { content: string; wbsNodeId?: string | null }[];
}

export interface AcceptanceWarning {
  ma: string;
  muc: 'CANH_BAO';
  loai: 'NCR_CHUA_DONG' | 'MUC_KIEM_TRA_THIEU' | 'DIEM_DUNG_CHUA_CHAP_THUAN';
  noiDung: string;
  /** Tô đỏ ở màn hình (NCR mức nghiêm trọng). */
  nghiemTrong: boolean;
  /** Đường dẫn tương đối, không có dấu thăng. Null khi không đủ mã để dẫn. */
  duongDan: string | null;
}

function ncrPath(projectId: string | null | undefined, id: string | null | undefined): string | null {
  if (!projectId || !id) return null;
  return `du-an/${projectId}/chat-luong/ncr/${id}`;
}

function planPath(projectId: string | null | undefined, wbsNodeId: string | null | undefined): string | null {
  if (!projectId) return null;
  return wbsNodeId ? `du-an/${projectId}/chat-luong/ho-so/${wbsNodeId}` : `du-an/${projectId}/chat-luong/ke-hoach`;
}

/** Cảnh báo PL-77 khi lập biên bản nghiệm thu: luôn CANH_BAO, không bao giờ chặn (không có đường nào bật CHAN). */
export function acceptanceWarnings(input: AcceptanceWarningInput): AcceptanceWarning[] {
  const out: AcceptanceWarning[] = [];
  for (const n of input.openNcrs) {
    out.push({
      ma: NCR_WARNING_CODE, muc: 'CANH_BAO', loai: 'NCR_CHUA_DONG', nghiemTrong: n.severity === 'NGHIEM_TRONG',
      noiDung: `${n.number} (tồn tại ${n.issueNumber}) chưa đóng: ${n.title}`,
      duongDan: ncrPath(input.projectId, n.id),
    });
  }
  for (const m of input.missingItems) {
    out.push({
      ma: NCR_WARNING_CODE, muc: 'CANH_BAO', loai: 'MUC_KIEM_TRA_THIEU', nghiemTrong: false,
      noiDung: `Mục kế hoạch "${m.content}" còn thiếu ${m.missing} lần.`,
      duongDan: planPath(input.projectId, m.wbsNodeId),
    });
  }
  for (const h of input.pendingHolds) {
    out.push({
      ma: NCR_WARNING_CODE, muc: 'CANH_BAO', loai: 'DIEM_DUNG_CHUA_CHAP_THUAN', nghiemTrong: false,
      noiDung: `Điểm dừng "${h.content}" chưa có chấp thuận của tư vấn giám sát.`,
      duongDan: planPath(input.projectId, h.wbsNodeId),
    });
  }
  return out;
}
