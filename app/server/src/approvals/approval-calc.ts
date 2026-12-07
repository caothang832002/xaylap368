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

export const CONTRACT_DIRECTIONS = ['NHAN_THAU', 'GIAO_THAU'] as const;
export type ContractDirectionCode = (typeof CONTRACT_DIRECTIONS)[number];

export type TierCondition =
  | { loai: 'SO_TIEN'; tu?: string | null; den?: string | null }
  | { loai: 'TY_LE_HOP_DONG'; vuotPhanVan: number }
  | { loai: 'SO_NGAY'; vuot: number }
  | { loai: 'NGUON_VON'; thuoc: string[] }
  | { loai: 'DON_VI'; thuoc: string[] }
  // M32-3 (docs/67 mục 3.2): khu vực của dự án chứng từ thuộc danh sách (đơn vị loại KHU_VUC).
  | { loai: 'KHU_VUC'; thuoc: string[] }
  // M32-5 (docs/67 mục 2, mục 4.3 dòng KY_THANH_TOAN): chiều hợp đồng của chứng từ (nhận thầu QC-04, giao thầu QC-05).
  | { loai: 'CHIEU_HOP_DONG'; thuoc: ContractDirectionCode[] }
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
  /**
   * M32-1 (docs/67 mục 3.1, 4.1): cấp song song — 2–6 nhánh, mọi nhánh duyệt xong mới sang cấp sau. Bỏ trống = cấp thường (như trước).
   * Cấp song song thì `vaiTro` của cấp để trống; vai trò, phạm vi, cách, số giờ nhắc là của từng nhánh.
   */
  nhanh?: BranchSpec[];
}

/** M32-1: mã liên kết số liệu đọc sẵn cho việc kiểm (danh sách cố định trong mã; mã lạ bị bỏ qua khi lưu). THUE_VANG_LAI đã bỏ (docs/67 mục 11.1). */
export const CHECKLIST_LINKS = ['CONG_NO_NCC', 'TAM_UNG_HOP_DONG', 'HOA_DON', 'HO_SO_THANH_TOAN'] as const;
export type ChecklistLink = (typeof CHECKLIST_LINKS)[number];

/** M32-1: một mục việc kiểm của nhánh. */
export interface ChecklistItemSpec {
  ma: string;
  noiDung: string;
  batBuoc: boolean;
  lienKet?: ChecklistLink;
}

/** M32-1: một nhánh của cấp song song (cũng là dạng chụp trong phiên duyệt, kèm `nguoiCuThe` khi nhánh theo trưởng đơn vị). */
export interface BranchSpec {
  ma: string;
  ten: string;
  vaiTro: Role[];
  phamVi: LevelScope;
  cach: LevelMode;
  soGioNhac: number;
  nguoiDuyet?: ApproverKind;
  nguoiCuThe?: string[];
  viecKiem: ChecklistItemSpec[];
}

export const CHECK_RESULTS = ['DAT', 'KHONG_DAT', 'KHONG_AP_DUNG'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
/** M32-1: kết quả việc kiểm của một bước duyệt nhánh (`ApprovalStep.checklistResult`). */
export interface ChecklistResultItem {
  ma: string;
  ketQua: CheckResult;
  ghiChu?: string | null;
}

/** M32-1: mã nhánh, mã việc kiểm — chữ in hoa, số, gạch dưới, tối đa 20 ký tự. */
export const BRANCH_CODE_RE = /^[A-Z0-9_]{1,20}$/;
export const MAX_BRANCHES = 6;
export const MAX_CHECKLIST_ITEMS = 20;

export const isParallelLevel = (level: Pick<LevelSpec, 'nhanh'>): level is LevelSpec & { nhanh: BranchSpec[] } => Array.isArray(level.nhanh) && level.nhanh.length > 0;

/**
 * M32-15 (docs/67 mục 11 điểm 3): kiểu bậc. THUONG — có các cấp duyệt (như trước). TU_QUYET — "đội tự quyết": không có cấp duyệt; chứng từ do
 * đội trưởng của dự án lập được ghi nhận ngay (ghi nhận ngay, kiểm sau), người khác lập cùng số tiền thì đi bậc kế tiếp. Chỉ cho DON_MUA,
 * DE_NGHI_CHI. Ngưỡng là cấu hình của bảng hạn mức (không viết cứng số tiền trong mã).
 */
export const TIER_KINDS = ['THUONG', 'TU_QUYET'] as const;
export type TierKind = (typeof TIER_KINDS)[number];
export const SELF_DECIDE_DOC_TYPES: readonly string[] = ['DON_MUA', 'DE_NGHI_CHI'];
export const SELF_DECIDE_ROLE: Role = 'DOI_TRUONG';
/** M32-15: người nhận thông báo "báo cáo" khi có khoản tự quyết — Phòng Tổng hợp và PGĐ khu vực của dự án. */
export const SELF_DECIDE_NOTIFY_ROLES: Role[] = ['PHONG_TONG_HOP', 'PHO_GIAM_DOC_KHU_VUC'];

export interface TierSpec {
  bac: number;
  /** M32-15: bỏ trống = THUONG. */
  kieu?: TierKind;
  dieuKien: TierCondition[];
  cap: LevelSpec[];
}

export const isSelfDecideTier = (t: Pick<TierSpec, 'kieu'>) => t.kieu === 'TU_QUYET';

/**
 * M32-15: người lập có được dùng bậc TU_QUYET không — loại chứng từ thuộc DON_MUA / DE_NGHI_CHI, chứng từ thuộc dự án, người lập giữ vai trò
 * DOI_TRUONG gán ở ĐÚNG dự án đó (gán theo đội thi công đã được mở thành gán ở từng dự án của đội). Vai trò toàn công ty không tính.
 */
export function selfDecideEligible(docType: string, creatorId: string | null, projectId: string | null, roles: readonly RoleAssignmentLite[]): boolean {
  if (!SELF_DECIDE_DOC_TYPES.includes(docType) || !creatorId || !projectId) return false;
  return roles.some((r) => r.userId === creatorId && r.role === SELF_DECIDE_ROLE && r.projectId === projectId);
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
  /**
   * M32-3 (docs/67 mục 3.2): `unitId` và mọi đơn vị cha của nó — điều kiện DON_VI so cả đơn vị cha (dự án thuộc đội D03 thì đúng với "thuộc
   * BĐH miền Bắc"). Bỏ trống = chỉ `unitId`.
   */
  unitAncestors?: string[];
  /** M32-3: khu vực của dự án chứng từ (điều kiện KHU_VUC). Bỏ trống = không có. */
  regionUnitId?: string | null;
  /** M32-5: chiều của hợp đồng chứng từ (điều kiện CHIEU_HOP_DONG). Bỏ trống = chứng từ không gắn hợp đồng. */
  direction?: ContractDirectionCode | null;
  /** M20-6e: chứng từ nói về một nhân viên thường có trưởng đơn vị (điều kiện NHAN_VIEN_THUONG). Bỏ trống = không phải. */
  nhanVienThuong?: boolean;
  /** M32-15: người lập được dùng bậc TU_QUYET (selfDecideEligible). Bỏ trống = không — bậc TU_QUYET bị bỏ qua, đi bậc kế tiếp. */
  tuQuyet?: boolean;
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
    case 'DON_VI': {
      const units = v.unitAncestors ?? (v.unitId !== null ? [v.unitId] : []);
      return units.some((id) => cond.thuoc.includes(id));
    }
    case 'KHU_VUC':
      return v.regionUnitId != null && cond.thuoc.includes(v.regionUnitId);
    case 'CHIEU_HOP_DONG':
      return v.direction != null && cond.thuoc.includes(v.direction);
    case 'NHAN_VIEN_THUONG':
      return v.nhanVienThuong === true;
  }
}

/** Bậc đầu tiên có điều kiện đúng (bậc rỗng điều kiện luôn đúng). M32-15: bậc TU_QUYET chỉ xét khi người lập được tự quyết. */
export function selectTier(tiers: readonly TierSpec[], v: DocValues): TierSpec | null {
  const sorted = [...tiers].sort((a, b) => a.bac - b.bac);
  return sorted.find((t) => (!isSelfDecideTier(t) || v.tuQuyet === true) && (t.dieuKien.length === 0 || t.dieuKien.some((c) => conditionMatches(c, v)))) ?? null;
}

/** Bảng hiệu lực tại ngày: hiệu lực từ ≤ ngày, muộn nhất (cùng ngày thì phiên bản lớn hơn) — như cách chọn phiên bản hợp đồng (M1). */
export function selectPolicy<T extends { phienBan: number; hieuLucTu: Date }>(policies: readonly T[], at: Date): T | null {
  const ok = policies.filter((p) => p.hieuLucTu.getTime() <= at.getTime());
  ok.sort((a, b) => b.hieuLucTu.getTime() - a.hieuLucTu.getTime() || b.phienBan - a.phienBan);
  return ok[0] ?? null;
}

/** Kiểm tra cấu trúc bảng hạn mức trước khi lưu; trả danh sách lỗi tiếng Việt. `docType` (M32-15) để kiểm loại được dùng bậc TU_QUYET. */
export function policyProblems(tiers: readonly TierSpec[], docType?: string): string[] {
  const problems: string[] = [];
  if (tiers.length === 0) return ['Bảng hạn mức phải có ít nhất một bậc.'];
  const sorted = [...tiers].sort((a, b) => a.bac - b.bac);
  if (sorted.at(-1)!.dieuKien.length !== 0) problems.push('Bậc cuối phải là "mọi trường hợp còn lại" (không có điều kiện).');
  if (isSelfDecideTier(sorted.at(-1)!)) problems.push('Bậc cuối không được là bậc "đội tự quyết" (người không phải đội trưởng cần có bậc để đi tiếp).');
  sorted.slice(0, -1).forEach((t) => {
    if (t.dieuKien.length === 0) problems.push(`Bậc ${t.bac} không có điều kiện nên các bậc sau không bao giờ được chọn.`);
  });
  for (const t of sorted) {
    if (isSelfDecideTier(t)) {
      // M32-15 (docs/67 mục 11 điểm 3): chỉ DON_MUA, DE_NGHI_CHI; không có cấp duyệt; phải có trần số tiền.
      if (docType !== undefined && !SELF_DECIDE_DOC_TYPES.includes(docType)) problems.push(`Bậc ${t.bac}: bậc "đội tự quyết" chỉ dùng cho đơn mua và đề nghị chi.`);
      if (t.cap.length !== 0) problems.push(`Bậc ${t.bac}: bậc "đội tự quyết" không có cấp duyệt.`);
      if (!t.dieuKien.some((d) => d.loai === 'SO_TIEN' && d.den != null)) problems.push(`Bậc ${t.bac}: bậc "đội tự quyết" phải có điều kiện số tiền có mức "đến".`);
    } else if (t.cap.length === 0) problems.push(`Bậc ${t.bac} phải có ít nhất một cấp duyệt.`);
    for (const c of t.cap) {
      if (isParallelLevel(c)) problems.push(...branchProblems(`Bậc ${t.bac}, cấp ${c.cap}`, c));
      else if (c.vaiTro.length === 0 && !isPersonLevel(c)) problems.push(`Bậc ${t.bac}, cấp ${c.cap}: phải chọn ít nhất một vai trò.`);
    }
    for (const d of t.dieuKien) {
      if (d.loai === 'SO_TIEN' && d.tu != null && d.den != null && BigInt(d.tu) > BigInt(d.den)) problems.push(`Bậc ${t.bac}: số tiền "từ" lớn hơn "đến".`);
      if (d.loai === 'SO_TIEN' && d.tu == null && d.den == null) problems.push(`Bậc ${t.bac}: điều kiện số tiền phải có "từ" hoặc "đến".`);
      if ((d.loai === 'NGUON_VON' || d.loai === 'DON_VI' || d.loai === 'KHU_VUC' || d.loai === 'CHIEU_HOP_DONG') && d.thuoc.length === 0)
        problems.push(`Bậc ${t.bac}: điều kiện ${d.loai === 'NGUON_VON' ? 'nguồn vốn' : d.loai === 'KHU_VUC' ? 'khu vực' : d.loai === 'CHIEU_HOP_DONG' ? 'chiều hợp đồng' : 'đơn vị'} phải chọn ít nhất một giá trị.`);
    }
  }
  return problems;
}

/** M32-1 (docs/67 mục 4.1 điểm 8): kiểm cấp song song — ít nhất 2 nhánh (tối đa 6), mỗi nhánh có người duyệt, việc kiểm ≤ 20, mã không trùng. */
export function branchProblems(where: string, level: Pick<LevelSpec, 'vaiTro' | 'nhanh'>): string[] {
  const out: string[] = [];
  const branches = level.nhanh ?? [];
  if (level.vaiTro.length > 0) out.push(`${where}: cấp song song thì vai trò đặt ở từng nhánh, không đặt ở cấp.`);
  if (branches.length < 2) out.push(`${where}: cấp song song cần ít nhất 2 nhánh.`);
  if (branches.length > MAX_BRANCHES) out.push(`${where}: cấp song song tối đa ${MAX_BRANCHES} nhánh.`);
  const seen = new Set<string>();
  for (const b of branches) {
    if (!BRANCH_CODE_RE.test(b.ma)) out.push(`${where}: mã nhánh "${b.ma}" chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.`);
    if (seen.has(b.ma)) out.push(`${where}: mã nhánh "${b.ma}" bị trùng.`);
    seen.add(b.ma);
    if (b.vaiTro.length === 0 && !isPersonLevel(b)) out.push(`${where}, nhánh ${b.ma}: phải chọn ít nhất một vai trò.`);
    if (b.viecKiem.length > MAX_CHECKLIST_ITEMS) out.push(`${where}, nhánh ${b.ma}: tối đa ${MAX_CHECKLIST_ITEMS} mục việc kiểm.`);
    const items = new Set<string>();
    for (const v of b.viecKiem) {
      if (!BRANCH_CODE_RE.test(v.ma)) out.push(`${where}, nhánh ${b.ma}: mã việc kiểm "${v.ma}" chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.`);
      if (items.has(v.ma)) out.push(`${where}, nhánh ${b.ma}: mã việc kiểm "${v.ma}" bị trùng.`);
      items.add(v.ma);
    }
  }
  return out;
}

/**
 * M32-1 (docs/67 mục 4.1 điểm 3): kiểm kết quả việc kiểm khi quyết định ở một nhánh; trả lỗi tiếng Việt hoặc null.
 * - Mã lạ, trùng mã: lỗi. KHONG_AP_DUNG phải kèm ghi chú.
 * - DUYET: mọi mục bắt buộc phải có kết quả DAT hoặc KHONG_AP_DUNG; có mục KHONG_DAT thì chỉ trả lại được. Mục không bắt buộc để trống được.
 * - TRA_LAI: không bắt buộc ghi đủ.
 */
export function checklistProblem(branch: Pick<BranchSpec, 'ten' | 'viecKiem'>, results: readonly ChecklistResultItem[], decision: 'DUYET' | 'TRA_LAI'): string | null {
  const known = new Map(branch.viecKiem.map((v) => [v.ma, v]));
  const seen = new Set<string>();
  for (const r of results) {
    if (!known.has(r.ma)) return `Mục việc kiểm "${r.ma}" không thuộc nhánh ${branch.ten}.`;
    if (seen.has(r.ma)) return `Mục việc kiểm "${r.ma}" ghi hai lần.`;
    seen.add(r.ma);
    if (r.ketQua === 'KHONG_AP_DUNG' && !r.ghiChu?.trim()) return `Mục "${known.get(r.ma)!.noiDung}" ghi "Không áp dụng" phải kèm ghi chú.`;
  }
  if (decision === 'TRA_LAI') return null;
  if (results.some((r) => r.ketQua === 'KHONG_DAT')) return 'Có mục việc kiểm "Không đạt" nên chỉ trả lại được, không duyệt được.';
  const missing = branch.viecKiem.filter((v) => v.batBuoc && !seen.has(v.ma));
  if (missing.length) return `Chưa ghi kết quả việc kiểm bắt buộc: ${missing.map((v) => v.noiDung).join('; ')}.`;
  return null;
}

// ---------------------------------------------------------------------------
// Người duyệt được, tiến độ cấp, tách nhiệm vụ
// ---------------------------------------------------------------------------

export interface RoleAssignmentLite {
  userId: string;
  role: Role;
  projectId: string | null;
}

type HolderSpec = Pick<BranchSpec, 'vaiTro' | 'phamVi' | 'nguoiDuyet' | 'nguoiCuThe'>;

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
  /** M32-1: mã nhánh của bước ở cấp song song; bỏ trống / null = bước của cấp thường. */
  branchCode?: string | null;
}

/** Người được tính là đã duyệt một bước (duyệt thay thì tính cho người ủy quyền). */
export const actingFor = (s: Pick<StepLite, 'userId' | 'onBehalfOfId'>) => s.onBehalfOfId ?? s.userId;

/** Người không được duyệt chứng từ này ở bất kỳ cấp nào: người lập, người trình và người phân hệ gốc loại ra (ví dụ người ghi chi). */
export function excludedApprovers(values: { creatorId: string | null; submittedById: string; excluded?: readonly string[] }): Set<string> {
  return new Set([values.creatorId, values.submittedById, ...(values.excluded ?? [])].filter((x): x is string => Boolean(x)));
}

/** M32-1: bước có thuộc "ô" (cấp, nhánh) này không. Cấp thường: nhánh null. */
const inSlot = (s: Pick<StepLite, 'level' | 'branchCode'>, cap: number, branch: string | null) => s.level === cap && (s.branchCode ?? null) === branch;

/** Ô duyệt: cấp thường (nhánh null) hoặc một nhánh của cấp song song — có người giữ, cách duyệt riêng. */
type SlotSpec = HolderSpec & Pick<LevelSpec, 'cach'>;

function remainingInSlot(spec: SlotSpec, cap: number, branch: string | null, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): string[] {
  const approvedHere = new Set(steps.filter((s) => inSlot(s, cap, branch) && s.decision === 'DUYET').map(actingFor));
  // Đã duyệt ô khác (cấp khác, hoặc nhánh khác của cùng cấp) thì không còn được đòi ở ô này (IAM-02; docs/67 mục 4.1 điểm 4).
  const approvedElsewhere = new Set(steps.filter((s) => !inSlot(s, cap, branch) && s.decision === 'DUYET').flatMap((s) => [actingFor(s), s.userId]));
  const candidates = levelHolders(spec, projectId, roles).filter((u) => !excluded.has(u) && !approvedElsewhere.has(u));
  if (spec.cach === 'MOT_NGUOI') return approvedHere.size > 0 ? [] : candidates;
  return candidates.filter((u) => !approvedHere.has(u));
}

function slotDone(spec: SlotSpec, cap: number, branch: string | null, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): boolean {
  const any = steps.some((s) => inSlot(s, cap, branch) && s.decision === 'DUYET');
  return any && remainingInSlot(spec, cap, branch, projectId, roles, steps, excluded).length === 0;
}

/** M32-1: nhánh `ma` của cấp song song đã xong chưa (theo `cach` của nhánh). */
export function branchDone(level: LevelSpec, branch: BranchSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): boolean {
  return slotDone(branch, level.cap, branch.ma, projectId, roles, steps, excluded);
}

/** M32-1: người còn phải duyệt để nhánh xong. */
export function branchRemaining(level: LevelSpec, branch: BranchSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): string[] {
  return remainingInSlot(branch, level.cap, branch.ma, projectId, roles, steps, excluded);
}

/**
 * Người còn phải duyệt để cấp `level` xong. MOT_NGUOI: rỗng khi đã có một người duyệt, ngược lại là mọi người duyệt được.
 * TAT_CA: mọi người có vai trò ở phạm vi (trừ người bị loại do tách nhiệm vụ và người đã duyệt cấp khác) chưa duyệt cấp này.
 * Cấp song song (M32-1): hợp người còn phải duyệt của các nhánh chưa xong.
 */
export function remainingApprovers(level: LevelSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): string[] {
  if (isParallelLevel(level)) {
    return [...new Set(level.nhanh.filter((b) => !branchDone(level, b, projectId, roles, steps, excluded)).flatMap((b) => branchRemaining(level, b, projectId, roles, steps, excluded)))];
  }
  return remainingInSlot(level, level.cap, null, projectId, roles, steps, excluded);
}

/** Cấp TAT_CA đã xong khi đã có ít nhất một người duyệt và không còn ai phải duyệt. Cấp song song (M32-1): mọi nhánh xong. */
export function levelDone(level: LevelSpec, projectId: string | null, roles: readonly RoleAssignmentLite[], steps: readonly StepLite[], excluded: ReadonlySet<string>): boolean {
  if (isParallelLevel(level)) return level.nhanh.every((b) => branchDone(level, b, projectId, roles, steps, excluded));
  return slotDone(level, level.cap, null, projectId, roles, steps, excluded);
}

/**
 * Lý do một người (`actor`, duyệt cho chính mình hoặc thay `principal`) KHÔNG được duyệt cấp hiện tại; null = được.
 * Tách nhiệm vụ luôn bật: người lập, người trình không duyệt dù có vai trò; một người không duyệt hai cấp của cùng phiên.
 * M32-1: với cấp song song truyền `branch` — một người không duyệt hai nhánh của cùng cấp, cũng không duyệt một nhánh và một cấp khác.
 */
export function sodProblem(input: { actor: string; principal: string; level: LevelSpec; steps: readonly StepLite[]; excluded: ReadonlySet<string>; branch?: string | null }): string | null {
  const { actor, principal, level, steps, excluded } = input;
  const branch = input.branch ?? null;
  if (excluded.has(actor)) return 'Người lập, người trình (hoặc người phân hệ gốc loại ra) không được tự duyệt chứng từ này, dù có vai trò duyệt (IAM-02).';
  if (excluded.has(principal)) return 'Người ủy quyền là người lập hoặc người trình chứng từ này nên không duyệt thay được (IAM-02).';
  const same = (s: StepLite) => s.userId === actor || actingFor(s) === actor || actingFor(s) === principal || s.userId === principal;
  const otherLevels = steps.filter((s) => s.level !== level.cap && s.decision === 'DUYET');
  if (otherLevels.some(same)) return 'Một người không được duyệt hai cấp của cùng một chứng từ (IAM-02).';
  const otherBranches = steps.filter((s) => s.level === level.cap && (s.branchCode ?? null) !== branch && s.decision === 'DUYET');
  if (otherBranches.some(same)) return 'Một người không được duyệt hai nhánh của cùng một cấp (IAM-02).';
  if (steps.some((s) => inSlot(s, level.cap, branch) && s.decision === 'DUYET' && (actingFor(s) === principal || s.userId === actor))) return branch ? 'Bạn đã duyệt nhánh này rồi.' : 'Bạn đã duyệt cấp này rồi.';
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
