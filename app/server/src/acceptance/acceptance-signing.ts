// M3-2 (docs/42 mục 2, 3; PL-15, PL-16 chưa đối chiếu bản gốc): hàm thuần cho luồng ký nghiệm thu —
// vai trò ký bắt buộc theo loại nghiệm thu (cấu hình), trạng thái sau chữ ký, chứng cứ bản đã ký, giá trị sự kiện cho M5.
// Tiền là số nguyên đồng (bigint); khối lượng là số nguyên × 10.000. Không qua số thực.
import { createHash } from 'node:crypto';
import { lineAmount, sumMoney, type RoundingRule } from '../money/money.js';
import type { AcceptanceConclusion, AcceptanceType } from './acceptance-calc.js';

export type SignRole = 'CHI_HUY_TRUONG' | 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU';
export type SignForm = 'DUYET_NOI_BO' | 'KY_DIEN_TU' | 'BAN_GIAY_QUET';
export type RequiredSignRoles = Record<AcceptanceType, SignRole[]>;

export const SIGN_ROLES: readonly SignRole[] = ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'];
export const ACCEPTANCE_TYPES: readonly AcceptanceType[] = ['CONG_VIEC', 'GIAI_DOAN', 'HOAN_THANH', 'NOI_BO'];

/**
 * PL-15 — CHUA-DOI-CHIEU: thành phần ký mặc định theo loại nghiệm thu khi dự án chưa cấu hình. Đây là giá trị mặc định
 * hợp lý của phần mềm, CHƯA đối chiếu với văn bản gốc (docs/van-ban-goc chưa có); từng dự án sửa được ở phần cấu hình.
 * Theo dõi đối chiếu: Issue #23.
 */
export const DEFAULT_REQUIRED_SIGN_ROLES: RequiredSignRoles = {
  NOI_BO: ['CHI_HUY_TRUONG'],
  CONG_VIEC: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'],
  GIAI_DOAN: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
  HOAN_THANH: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'],
};
export const DEFAULT_SIGN_ROLES_LEGAL_STATUS = 'CHUA-DOI-CHIEU';

/**
 * Vai trò hệ thống nào ký biên bản với tư cách gì. M8-4: tài khoản ngoài của tư vấn giám sát, chủ đầu tư ký với đúng tư cách
 * của mình (kèm tệp đã ký, không dùng hình thức duyệt nội bộ).
 */
export const SIGN_ROLE_OF_SYSTEM_ROLE: Readonly<Record<string, SignRole>> = { CHI_HUY_TRUONG: 'CHI_HUY_TRUONG', TU_VAN_GIAM_SAT: 'TU_VAN_GIAM_SAT', CHU_DAU_TU: 'CHU_DAU_TU' };

/**
 * Vai trò ký LUÔN có tài khoản trong công ty nên phải tự ký, không ai ghi nhận thay. Tư vấn giám sát, chủ đầu tư không nằm ở
 * đây: dự án nào chưa mời tài khoản ngoài, hoặc bên ngoài ký trên giấy, thì người có quyền vẫn ghi nhận theo tệp như M3-2.
 */
export const INTERNAL_SIGN_ROLES: readonly SignRole[] = ['CHI_HUY_TRUONG'];

export const SIGN_ROLE_LABELS: Record<SignRole, string> = { CHI_HUY_TRUONG: 'chỉ huy trưởng', TU_VAN_GIAM_SAT: 'tư vấn giám sát', CHU_DAU_TU: 'chủ đầu tư' };

/** PL-16: ghi chú đi kèm mọi biên bản — phần mềm chỉ ghi nhận hình thức ký. */
export const SIGNATURE_LEGAL_NOTE =
  'Phần mềm chỉ ghi nhận hình thức ký (duyệt nội bộ, ký điện tử, bản giấy quét) và lưu tệp; không tự khẳng định giá trị pháp lý của chữ ký (PL-16, chưa đối chiếu).';

/** Đọc cấu hình vai trò ký đã lưu (JSON); loại nào thiếu hoặc sai thì dùng mặc định của loại đó. */
export function requiredRolesFrom(saved: unknown): RequiredSignRoles {
  const source = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const result = {} as RequiredSignRoles;
  for (const type of ACCEPTANCE_TYPES) {
    const value = source[type];
    const roles = Array.isArray(value) ? SIGN_ROLES.filter((r) => value.includes(r)) : [];
    result[type] = roles.length ? roles : [...DEFAULT_REQUIRED_SIGN_ROLES[type]];
  }
  return result;
}

export interface SignatureLike {
  role: SignRole;
  decision: 'KY' | 'TRA_LAI';
}

/** Vai trò bắt buộc còn thiếu chữ ký trong LẦN TRÌNH KÝ hiện tại, theo thứ tự cấu hình. */
export function missingRoles(required: readonly SignRole[], signatures: readonly SignatureLike[]): SignRole[] {
  const signed = new Set(signatures.filter((s) => s.decision === 'KY').map((s) => s.role));
  return required.filter((r) => !signed.has(r));
}

/**
 * PL-15 (TC-PL-012): biên bản chỉ sang DA_KY khi ĐỦ vai trò bắt buộc; thiếu thì giữ CHO_KY. Một lần trả lại đưa về NHAP.
 * Danh sách vai trò bắt buộc rỗng không bao giờ coi là đủ (đóng khi không chắc).
 */
export function statusAfterSignatures(required: readonly SignRole[], signatures: readonly SignatureLike[]): 'NHAP' | 'CHO_KY' | 'DA_KY' {
  if (signatures.some((s) => s.decision === 'TRA_LAI')) return 'NHAP';
  return required.length > 0 && missingRoles(required, signatures).length === 0 ? 'DA_KY' : 'CHO_KY';
}

/** Điều kiện trình ký về nội dung; trả về các lỗi (rỗng là được trình). */
export function submitProblems(record: { conclusion: AcceptanceConclusion | null; defects: string | null; type: AcceptanceType; lineCount: number }): string[] {
  const problems: string[] = [];
  if (!record.conclusion) problems.push('Cần ghi kết luận nghiệm thu (đạt, đạt có điều kiện, không đạt) trước khi trình ký.');
  if ((record.conclusion === 'KHONG_DAT' || record.conclusion === 'DAT_CO_DIEU_KIEN') && !record.defects) problems.push('Kết luận không đạt hoặc đạt có điều kiện thì cần ghi tồn tại cần sửa.');
  if (record.type !== 'HOAN_THANH' && record.lineCount === 0) problems.push('Biên bản chưa có dòng khối lượng nghiệm thu.');
  return problems;
}

// ------------------------------------------------------------ Chứng cứ bản đã ký (PL-16, TC-PL-014)

export interface SnapshotSource {
  id: string;
  contractId: string;
  type: string;
  number: string;
  version: number;
  date: Date;
  wbsNodeId: string | null;
  location: string | null;
  basisDrawings: string | null;
  basisStandards: string | null;
  basisTests: string | null;
  basisMaterialCerts: string | null;
  diaryIds: readonly string[];
  internalRecordId: string | null;
  reacceptsId: string | null;
  previousVersionId: string | null;
  conclusion: string | null;
  defects: string | null;
  defectsDueDate: Date | null;
  authorId: string;
  round: number;
  lines: readonly { boqLineKey: string; quantity: { toFixed(digits: number): string }; note: string | null; sortOrder: number }[];
  signatures: readonly { round: number; role: string; decision: string; form: string | null; signerName: string; userId: string; onBehalf: boolean; attachmentId: string | null; comment: string | null; at: Date }[];
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Bản chụp nội dung biên bản tại lúc ký: thứ tự trường cố định để mã băm ổn định. Chỉ lấy chữ ký của lần trình ký hiện tại.
 * Không có đơn giá.
 */
export function signedSnapshotOf(record: SnapshotSource) {
  return {
    id: record.id,
    hopDongId: record.contractId,
    loai: record.type,
    so: record.number,
    phienBan: record.version,
    ngay: day(record.date),
    hangMucId: record.wbsNodeId,
    viTri: record.location,
    canCu: {
      banVe: record.basisDrawings,
      tieuChuan: record.basisStandards,
      thiNghiem: record.basisTests,
      chungChiVatLieu: record.basisMaterialCerts,
      nhatKyIds: [...record.diaryIds],
      bienBanNoiBoId: record.internalRecordId,
    },
    nghiemThuLaiCuaId: record.reacceptsId,
    phienBanTruocId: record.previousVersionId,
    ketLuan: record.conclusion,
    tonTai: record.defects,
    hanSuaTonTai: day(record.defectsDueDate),
    nguoiLapId: record.authorId,
    lanTrinhKy: record.round,
    dong: [...record.lines].sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({ dongBoqKey: l.boqLineKey, khoiLuong: l.quantity.toFixed(4), ghiChu: l.note })),
    chuKy: record.signatures
      .filter((s) => s.round === record.round && s.decision === 'KY')
      .sort((a, b) => a.at.getTime() - b.at.getTime() || a.role.localeCompare(b.role))
      .map((s) => ({ vaiTro: s.role, hinhThuc: s.form, nguoiKy: s.signerName, nguoiThaoTacId: s.userId, ghiNhanThay: s.onBehalf, tepDinhKemId: s.attachmentId, yKien: s.comment, luc: s.at.toISOString() })),
  };
}

export function snapshotHash(snapshot: unknown): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

// ------------------------------------------------------------ Sự kiện "đã nghiệm thu" cho M5 (docs/42 mục 6, bài 6)

export interface PricedBoqLine {
  lineKey: string;
  /** Khối lượng hợp đồng (× 10.000). */
  quantity: bigint;
  unitPrice: bigint;
}

export interface EventLine {
  lineKey: string;
  quantity: bigint;
  unitPrice: bigint | null;
  amount: bigint;
  /** Dòng không có trong phiên bản hợp đồng hiệu lực tại ngày nghiệm thu: chưa có đơn giá, giá trị 0, chờ phát sinh. */
  missingFromVersion: boolean;
}

/**
 * Giá trị nghiệm thu = Σ (khối lượng nghiệm thu × đơn giá của phiên bản hợp đồng hiệu lực tại ngày nghiệm thu),
 * làm tròn THEO TỪNG DÒNG bằng quy tắc làm tròn của hợp đồng rồi cộng (docs/40 mục 4.2, giống thành tiền BOQ).
 * Dòng không có trong phiên bản hiệu lực thì chưa có đơn giá: giá trị 0 và đánh dấu chờ phát sinh.
 */
export function acceptanceEventValue(accepted: readonly { lineKey: string; quantity: bigint }[], boq: readonly PricedBoqLine[], rule: RoundingRule): { amount: bigint; lines: EventLine[]; hasMissingLine: boolean } {
  const priced = new Map(boq.map((b) => [b.lineKey, b]));
  const lines = accepted.map((a): EventLine => {
    const line = priced.get(a.lineKey);
    if (!line) return { lineKey: a.lineKey, quantity: a.quantity, unitPrice: null, amount: 0n, missingFromVersion: true };
    return { lineKey: a.lineKey, quantity: a.quantity, unitPrice: line.unitPrice, amount: lineAmount(a.quantity, line.unitPrice, rule), missingFromVersion: false };
  });
  return { amount: sumMoney(lines.map((l) => l.amount)), lines, hasMissingLine: lines.some((l) => l.missingFromVersion) };
}
