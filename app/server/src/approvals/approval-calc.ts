// M14 (docs/51 mục M14.3, M14.4; IAM-02, QC-02): hàm thuần của bộ luồng duyệt dùng chung — điều kiện bậc, chọn bảng hạn mức hiệu lực,
// chọn bậc, tiến độ các cấp, tách nhiệm vụ, ủy quyền. Không truy cập cơ sở dữ liệu.
//
// Quy ước:
// - Tiền là bigint đồng; so số tiền theo GIÁ TRỊ TUYỆT ĐỐI (thay đổi giảm trừ cũng cần duyệt như tăng), như docs/47 mục 4.2.
// - SO_TIEN: tu ≤ |số tiền| ≤ den (cả hai đầu tính "bằng"; bỏ trống = không giới hạn) → "bằng đúng hạn mức vào bậc đó".
// - TY_LE_HOP_DONG: |số tiền| × 10000 > giá hợp đồng × phần vạn ("vượt", phép nhân số nguyên, không chia, không làm tròn).
// - SO_NGAY: số ngày > vuot.
// - Bậc: điều kiện kết hợp "hoặc"; danh sách rỗng = mọi trường hợp còn lại (bậc cuối bắt buộc rỗng).
import type { Role } from '../generated/prisma/enums.js';

export const RATE_SCALE = 10_000n;

export type TierCondition =
  | { loai: 'SO_TIEN'; tu?: string | null; den?: string | null }
  | { loai: 'TY_LE_HOP_DONG'; vuotPhanVan: number }
  | { loai: 'SO_NGAY'; vuot: number }
  | { loai: 'NGUON_VON'; thuoc: string[] }
  | { loai: 'DON_VI'; thuoc: string[] }
  // M20-6e (docs/53 mục 4.6): chứng từ của một nhân viên thường (không là trưởng đơn vị nào, không giữ vai trò chỉ huy trưởng) và tìm được
  // trưởng đơn vị của nhân viên. Dùng cho bảng mặc định loại KPI: bộ cá nhân của nhân viên thường do trưởng đơn vị duyệt.
  | { loai: 'NHAN_VIEN_THUONG' };

export type LevelScope = 'THEO_DU_AN' | 'TOAN_CONG_TY';
export type LevelMode = 'MOT_NGUOI' | 'TAT_CA';
/**
 * M20-6e (docs/53 mục 4.6): loại người duyệt của một cấp. VAI_TRO — người giữ vai trò ở phạm vi của cấp (như trước). TRUONG_DON_VI_NHAN_VIEN
 * — trưởng đơn vị của nhân viên mà chứng từ nói về (đơn vị của nhân viên; không có trưởng thì đơn vị cha gần nhất; trưởng đã nghỉ việc, tài
 * khoản khóa hoặc chính là nhân viên đó thì bỏ qua lên đơn vị cha). Người cụ thể được tìm và CHỤP vào phiên lúc trình (`nguoiCuThe`).
 */
export const APPROVER_KINDS = ['VAI_TRO', 'TRUONG_DON_VI_NHAN_VIEN'] as const;
export type ApproverKind = (typeof APPROVER_KINDS)[number];

/** Một cấp duyệt (cũng là dạng chụp trong phiên duyệt). */
export interface LevelSpec {
  cap: number;
  vaiTro: Role[];
  phamVi: LevelScope;
  cach: LevelMode;
  soGioNhac: number;
  /** Bỏ trống = VAI_TRO. */
  nguoiDuyet?: ApproverKind;
  /** Chỉ có trong phiên duyệt (chụp lúc trình) khi nguoiDuyet = TRUONG_DON_VI_NHAN_VIEN: người tìm được; rỗng = không tìm được. */
  nguoiCuThe?: string[];
}

export interface TierSpec {
  bac: number;
  dieuKien: TierCondition[];
  cap: LevelSpec[];
}

export interface PolicySpec {
  id: string | null;
  phienBan: number;
  hieuLucTu: Date;
  bac: TierSpec[];
}

/** Giá trị điều kiện của chứng từ, chụp lúc trình. */
export interface DocValues {
  amount: bigint | null;
  /** Giá hợp đồng hiệu lực tại ngày trình (nền tỷ lệ); null = chứng từ không gắn hợp đồng. */
  contractValue: bigint | null;
  days: number | null;
  fundingSource: string | null;
  unitId: string | null;
  /** M20-6e: chứng từ nói về một nhân viên thường có trưởng đơn vị (điều kiện NHAN_VIEN_THUONG). Bỏ trống = không phải. */
  nhanVienThuong?: boolean;
}

const abs = (v: bigint) => (v < 0n ? -v : v);

/** Một điều kiện có đúng với giá trị của chứng từ không. Thiếu giá trị cần so thì điều kiện sai (đóng khi không chắc). */
export function conditionMatches(cond: TierCondition, v: DocValues): boolean {
  switch (cond.loai) {
    case 'SO_TIEN': {
      if (v.amount === null) return false;
      const a = abs(v.amount);
      if (cond.tu != null && a < BigInt(cond.tu)) return false;
      if (cond.den != null && a > BigInt(cond.den)) return false;
      return true;
    }
    case 'TY_LE_HOP_DONG':
      if (v.amount === null || v.contractValue === null) return false;
      return abs(v.amount) * RATE_SCALE > v.contractValue * BigInt(cond.vuotPhanVan);
    case 'SO_NGAY':
      return v.days !== null && v.days > cond.vuot;
    case 'NGUON_VON':
      return v.fundingSource !== null && cond.thuoc.includes(v.fundingSource);
    case 'DON_VI':
      return v.unitId !== null && cond.thuoc.includes(v.unitId);
    case 'NHAN_VIEN_THUONG':
      return v.nhanVienThuong === true;
  }
}

/** Bậc đầu tiên có điều kiện đúng (bậc rỗng điều kiện luôn đúng). */
export function selectTier(tiers: readonly TierSpec[], v: DocValues): TierSpec | null {
  const sorted = [...tiers].sort((a, b) => a.bac - b.bac);
  return sorted.find((t) => t.dieuKien.length === 0 || t.dieuKien.some((c) => conditionMatches(c, v))) ?? null;
}

/** Bảng hiệu lực tại ngày: hiệu lực từ ≤ ngày, muộn nhất (cùng ngày thì phiên bản lớn hơn) — như cách chọn phiên bản hợp đồng (M1). */
export function selectPolicy<T extends { phienBan: number; hieuLucTu: Date }>(policies: readonly T[], at: Date): T | null {
  const ok = policies.filter((p) => p.hieuLucTu.getTime() <= at.getTime());
  ok.sort((a, b) => b.hieuLucTu.getTime() - a.hieuLucTu.getTime() || b.phienBan - a.phienBan);
  return ok[0] ?? null;
}

/** Kiểm tra cấu trúc bảng hạn mức trước khi lưu; trả danh sách lỗi tiếng Việt. */
export function policyProblems(tiers: readonly TierSpec[]): string[] {
  const problems: string[] = [];
  if (tiers.length === 0) return ['Bảng hạn mức phải có ít nhất một bậc.'];
  const sorted = [...tiers].sort((a, b) => a.bac - b.bac);
  if (sorted.at(-1)!.dieuKien.length !== 0) problems.push('Bậc cuối phải là "mọi trường hợp còn lại" (không có điều kiện).');
  sorted.slice(0, -1).forEach((t) => {
    if (t.dieuKien.length === 0) problems.push(`Bậc ${t.bac} không có điều kiện nên các bậc sau không bao giờ được chọn.`);
  });
  for (const t of sorted) {
    if (t.cap.length === 0) problems.push(`Bậc ${t.bac} phải có ít nhất một cấp duyệt.`);
    for (const c of t.cap) if (c.vaiTro.length === 0 && !isPersonLevel(c)) problems.push(`Bậc ${t.bac}, cấp ${c.cap}: phải chọn ít nhất một vai trò.`);
    for (const d of t.dieuKien) {
      if (d.loai === 'SO_TIEN' && d.tu != null && d.den != null && BigInt(d.tu) > BigInt(d.den)) problems.push(`Bậc ${t.bac}: số tiền "từ" lớn hơn "đến".`);
      if (d.loai === 'SO_TIEN' && d.tu == null && d.den == null) problems.push(`Bậc ${t.bac}: điều kiện số tiền phải có "từ" hoặc "đến".`);
      if ((d.loai === 'NGUON_VON' || d.loai === 'DON_VI') && d.thuoc.length === 0) problems.push(`Bậc ${t.bac}: điều kiện ${d.loai === 'NGUON_VON' ? 'nguồn vốn' : 'đơn vị'} phải chọn ít nhất một giá trị.`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Người duyệt được, tiến độ cấp, tách nhiệm vụ
// ---------------------------------------------------------------------------

export interface RoleAssignmentLite {
  userId: string;
  role: Role;
  projectId: string | null;
}

type HolderSpec = Pick<LevelSpec, 'vaiTro' | 'phamVi' | 'nguoiDuyet' | 'nguoiCuThe'>;

/** M20-6e: cấp duyệt theo người cụ thể tìm lúc trình (trưởng đơn vị của nhân viên), không theo vai trò. */
export const isPersonLevel = (level: Pick<LevelSpec, 'nguoiDuyet'>) => level.nguoiDuyet === 'TRUONG_DON_VI_NHAN_VIEN';

/**
 * Người có vai trò của cấp ở phạm vi của cấp: THEO_DU_AN — vai trò gán ở đúng dự án của chứng từ hoặc toàn công ty; TOAN_CONG_TY — chỉ gán toàn
 * công ty. Cấp TRUONG_DON_VI_NHAN_VIEN (M20-6e): đúng người đã chụp lúc trình (tài khoản nội bộ đang hoạt động lúc trình), không xét vai trò.
 */
export function holdsLevel(level: HolderSpec, userId: string, projectId: string | null, roles: readonly RoleAssignmentLite[]): boolean {
  if (isPersonLevel(level)) return (level.nguoiCuThe ?? []).includes(userId);
  return roles.some((r) => r.userId === userId && level.vaiTro.includes(r.role) && (r.projectId === null || (level.phamVi === 'THEO_DU_AN' && projectId !== null && r.projectId === projectId)));
}

export function levelHolders(level: HolderSpec, projectId: string | null, roles: readonly RoleAssignmentLite[]): string[] {
  if (isPersonLevel(level)) return [...new Set(level.nguoiCuThe ?? [])];
  return [...new Set(roles.filter((r) => holdsLevel(level, r.userId, projectId, [r])).map((r) => r.userId))];
}

export interface StepLite {
  level: number;
  decision: 'DUYET' | 'TRA_LAI';
  userId: string;
  onBehalfOfId: string | null;
}

/** Người được tính là đã duyệt một bước (duyệt thay thì tính cho người ủy quyền). */
export const actingFor = (s: Pick<StepLite, 'userId' | 'onBehalfOfId'>) => s.onBehalfOfId ?? s.userId;

/** Người không được duyệt chứng từ này ở bất kỳ cấp nào: người lập, người trình và người phân hệ gốc loại ra (ví dụ người ghi chi). */
export function excludedApprovers(values: { creatorId: string | null; submittedById: string; excluded?: readonly string[] }): Set<string> {
  return new Set([values.creatorId, values.submittedById, ...(values.excluded ?? [])].filter((x): x is string => Boolean(x)));
}

/**
 * Người còn phải duyệt để cấp `level` xong. MOT_NGUOI: rỗng khi đã có một người duyệt, ngược lại là mọi người duyệt được.
 * TAT_CA: mọi người có vai trò ở phạm vi (trừ người bị loại do tách nhiệm vụ và người đã duyệt cấp khác) chưa duyệt cấp này.
 */
export function remainingApprovers(level: LevelSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): string[] {
  const approvedHere = new Set(steps.filter((s) => s.level === level.cap && s.decision === 'DUYET').map(actingFor));
  const approvedElsewhere = new Set(steps.filter((s) => s.level !== level.cap && s.decision === 'DUYET').flatMap((s) => [actingFor(s), s.userId]));
  const candidates = levelHolders(level, projectId, roles).filter((u) => !excluded.has(u) && !approvedElsewhere.has(u));
  if (level.cach === 'MOT_NGUOI') return approvedHere.size > 0 ? [] : candidates;
  return candidates.filter((u) => !approvedHere.has(u));
}

/** Cấp TAT_CA đã xong khi đã có ít nhất một người duyệt và không còn ai phải duyệt. */
export function levelDone(level: LevelSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): boolean {
  const any = steps.some((s) => s.level === level.cap && s.decision === 'DUYET');
  return any && remainingApprovers(level, projectId, roles, steps, excluded).length === 0;
}

/**
 * Lý do một người (`actor`, duyệt cho chính mình hoặc thay `principal`) KHÔNG được duyệt cấp hiện tại; null = được.
 * Tách nhiệm vụ luôn bật: người lập, người trình không duyệt dù có vai trò; một người không duyệt hai cấp của cùng phiên.
 */
export function sodProblem(input: { actor: string; principal: string; level: LevelSpec; steps: readonly StepLite[]; excluded: ReadonlySet<string> }): string | null {
  const { actor, principal, level, steps, excluded } = input;
  if (excluded.has(actor)) return 'Người lập, người trình (hoặc người phân hệ gốc loại ra) không được tự duyệt chứng từ này, dù có vai trò duyệt (IAM-02).';
  if (excluded.has(principal)) return 'Người ủy quyền là người lập hoặc người trình chứng từ này nên không duyệt thay được (IAM-02).';
  const otherLevels = steps.filter((s) => s.level !== level.cap && s.decision === 'DUYET');
  if (otherLevels.some((s) => s.userId === actor || actingFor(s) === actor || actingFor(s) === principal || s.userId === principal)) return 'Một người không được duyệt hai cấp của cùng một chứng từ (IAM-02).';
  if (steps.some((s) => s.level === level.cap && s.decision === 'DUYET' && (actingFor(s) === principal || s.userId === actor))) return 'Bạn đã duyệt cấp này rồi.';
  return null;
}

// ---------------------------------------------------------------------------
// Ủy quyền
// ---------------------------------------------------------------------------

export interface DelegationLite {
  id: string;
  delegatorId: string;
  delegateId: string;
  docTypes: string[];
  projectIds: string[];
  maxAmount: bigint | null;
  validFrom: Date;
  validTo: Date;
  status: 'HIEU_LUC' | 'THU_HOI' | 'HET_HAN';
}

/** Trạng thái thực tế: còn HIEU_LUC trên sổ mà đã qua thời điểm kết thúc thì coi là HET_HAN. */
export function effectiveDelegationStatus(d: Pick<DelegationLite, 'status' | 'validTo'>, now: Date): DelegationLite['status'] {
  if (d.status === 'HIEU_LUC' && d.validTo.getTime() <= now.getTime()) return 'HET_HAN';
  return d.status;
}

/** Lý do ủy quyền không dùng được cho chứng từ này lúc `now`; null = dùng được. Có hiệu lực ngay ở lần duyệt tiếp theo. */
export function delegationProblem(d: DelegationLite, doc: { docType: string; projectId: string | null; amount: bigint | null }, now: Date): string | null {
  const status = effectiveDelegationStatus(d, now);
  if (status === 'THU_HOI') return 'Ủy quyền đã bị thu hồi.';
  if (status === 'HET_HAN') return 'Ủy quyền đã hết hạn.';
  if (d.validFrom.getTime() > now.getTime()) return 'Ủy quyền chưa đến thời điểm bắt đầu.';
  if (d.docTypes.length > 0 && !d.docTypes.includes(doc.docType)) return 'Ủy quyền không gồm loại chứng từ này.';
  if (d.projectIds.length > 0 && (doc.projectId === null || !d.projectIds.includes(doc.projectId))) return 'Ủy quyền không gồm dự án này.';
  if (d.maxAmount !== null && (doc.amount === null || abs(doc.amount) > d.maxAmount)) return 'Số tiền của chứng từ vượt trần của ủy quyền.';
  return null;
}
