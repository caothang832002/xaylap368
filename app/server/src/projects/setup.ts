// M26-3 (docs/58 mục C.2, C.6 số 3): bước dẫn khởi tạo dự án tính từ dữ liệu thật.
// Mỗi mã bước là hằng trong mã nguồn. Hàm kiểm tra chỉ đọc sự kiện đã có (hợp đồng, tiến độ, định mức…),
// không có nút "đánh dấu xong". Phân hệ chưa dựng thì bước ẩn. "Không áp dụng" là ngoại lệ có lý do, có vết.
// M22-6 (tọa độ công trường) chưa có: bước thông tin dự án không đòi tọa độ.
// Nhắc tóm tắt cho người theo dõi chưa có kênh gửi (M25). Phần này chỉ lưu danh sách người nhận.

import { z } from 'zod';
import { ROLE_PERMISSIONS, type Permission } from '../access/permissions.js';

export const SETUP_STEPS_KEY = 'khoiTaoDuAn.buoc';
export const SETUP_CATALOG_KEY = 'khoiTaoDuAn.danhMuc';

/** M22-6 còn chờ: chưa có cột tọa độ trên dự án, nên bước 1 không kiểm tra tọa độ. */
export const SITE_COORDINATES_READY = false;

/** Mã giai đoạn "đang thi công" để báo cáo tuần (M25-4, docs/58 mục B.5) chọn dự án. Việc báo cáo tuần chưa làm ở đây. */
export const CONSTRUCTION_PHASE_CODE = 'THI_CONG';

export const DEFAULT_NORM_THRESHOLD_BP = 8000;
export const HIDDEN_REASON = 'Phân hệ chưa có';

/** Bước của phân hệ hồ sơ dự án (M27) — khai được trong cấu hình nhưng luôn ẩn vì phân hệ chưa có. Không nằm trong 8 bước mặc định. */
export const UNBUILT_STEP_CODE = 'HO_SO_DU_AN';

const PROJECT_ROLES = ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG', 'THU_KHO'] as const;

const ROLE_LABEL: Record<(typeof PROJECT_ROLES)[number], string> = {
  GIAM_DOC_DU_AN: 'giám đốc dự án',
  CHI_HUY_TRUONG: 'chỉ huy trưởng',
  THU_KHO: 'thủ kho',
};

/** Mã bước đã biết. Mã không có trong bảng này, hoặc `false`, là phân hệ chưa có → ẩn. */
const MODULE_READY: Readonly<Record<string, boolean>> = {
  THONG_TIN_DU_AN: true,
  HOP_DONG_NHAN_THAU: true,
  TIEN_DO_DANG_DUNG: true,
  DINH_MUC_VAT_TU: true,
  HOP_DONG_GIAO_THAU: true,
  DU_TOAN_NOI_BO: true,
  GAN_NGUOI: true,
  MAU_NHAT_KY_VA_KY: true,
  [UNBUILT_STEP_CODE]: false,
};

export function moduleReady(code: string): boolean {
  return MODULE_READY[code] === true;
}

const codePattern = /^[A-Z0-9_]{1,40}$/;
const Code = z.string().regex(codePattern, 'Mã chỉ gồm chữ in, số và dấu gạch dưới, tối đa 40 ký tự.');
const Item = z.object({
  ma: Code,
  ten: z.string().trim().min(1, 'Phải có tên.').max(80),
});

const StepItem = z.object({
  ma: Code,
  ten: z.string().trim().min(1, 'Phải có tên bước.').max(120),
  batBuoc: z.boolean(),
  duongDan: z.string().trim().min(1).max(200).refine((path) => !path.includes('://') && !path.startsWith('//'), 'Đường dẫn bước phải nằm trong phần mềm.'),
});

export const StepConfigInput = z.object({
  nguongDinhMucPhanVan: z.number().int().min(1).max(10_000),
  buoc: z.array(StepItem).max(30),
}).refine((value) => new Set(value.buoc.map((step) => step.ma)).size === value.buoc.length, 'Mã bước bị lặp.');

export const CatalogInput = z.object({
  nhom: z.array(Item).max(50),
  linhVuc: z.array(Item).max(50),
  giaiDoan: z.array(Item).max(20),
}).refine((value) => new Set(value.nhom.map((item) => item.ma)).size === value.nhom.length, 'Mã nhóm bị lặp.')
  .refine((value) => new Set(value.linhVuc.map((item) => item.ma)).size === value.linhVuc.length, 'Mã lĩnh vực bị lặp.')
  .refine((value) => new Set(value.giaiDoan.map((item) => item.ma)).size === value.giaiDoan.length, 'Mã giai đoạn bị lặp.');

export type StepConfig = z.infer<typeof StepConfigInput>;
export type Catalog = z.infer<typeof CatalogInput>;
export type ConfiguredStep = StepConfig['buoc'][number];
export type CatalogItem = Catalog['nhom'][number];

export type StepStatus = 'DAT' | 'CHUA' | 'KHONG_AP_DUNG';

export interface HiddenStep {
  ma: string;
  ten: string;
  lyDo: string;
}

/** Nhóm chưa có danh mục chính thức của 368: một mã giữ chỗ, sửa bằng cấu hình. */
export function defaultCatalog(): Catalog {
  return {
    nhom: [{ ma: 'CHUNG', ten: 'Chung' }],
    linhVuc: [
      { ma: 'GT_CAU', ten: 'Giao thông – cầu' },
      { ma: 'GT_DUONG', ten: 'Giao thông – đường' },
      { ma: 'DAN_DUNG', ten: 'Dân dụng' },
      { ma: 'KHAC', ten: 'Khác' },
    ],
    giaiDoan: [
      { ma: 'CHUAN_BI', ten: 'Chuẩn bị' },
      { ma: CONSTRUCTION_PHASE_CODE, ten: 'Thi công' },
      { ma: 'BAO_HANH', ten: 'Bảo hành' },
      { ma: 'DA_DONG', ten: 'Đã đóng' },
    ],
  };
}

export function defaultStepConfig(): StepConfig {
  const step = (ma: string, ten: string, batBuoc: boolean, duongDan: string): ConfiguredStep => ({ ma, ten, batBuoc, duongDan });
  return {
    nguongDinhMucPhanVan: DEFAULT_NORM_THRESHOLD_BP,
    buoc: [
      step('THONG_TIN_DU_AN', 'Thông tin dự án', true, 'du-an/{duAnId}'),
      step('HOP_DONG_NHAN_THAU', 'Hợp đồng nhận thầu đã ký có BOQ', true, 'du-an/{duAnId}'),
      step('TIEN_DO_DANG_DUNG', 'Tiến độ đang dùng', true, 'du-an/{duAnId}/tien-do'),
      step('DINH_MUC_VAT_TU', 'Định mức vật tư cho các dòng BOQ chính', true, 'du-an/{duAnId}/kho/dinh-muc'),
      step('HOP_DONG_GIAO_THAU', 'Hợp đồng giao thầu', false, 'du-an/{duAnId}'),
      step('DU_TOAN_NOI_BO', 'Dự toán nội bộ đã duyệt', true, 'du-an/{duAnId}/chi-phi'),
      step('GAN_NGUOI', 'Gán người theo vai trò dự án', true, 'quan-tri/nguoi-dung'),
      step('MAU_NHAT_KY_VA_KY', 'Mẫu nhật ký và thành phần ký nghiệm thu', true, 'du-an/{duAnId}/nhat-ky/mau'),
    ],
  };
}

/** Cấu hình hỏng hoặc thiếu thì dùng mặc định. Danh sách bước rỗng sau khi hợp lệ là cấu hình thật, không đổ về mặc định. */
export function stepConfigOf(value: unknown): StepConfig {
  if (!value || typeof value !== 'object') return defaultStepConfig();
  const raw = value as { nguongDinhMucPhanVan?: unknown; buoc?: unknown };
  const buoc = z.array(StepItem).safeParse(raw.buoc);
  if (!buoc.success || new Set(buoc.data.map((step) => step.ma)).size !== buoc.data.length) return defaultStepConfig();
  const threshold = z.number().int().min(1).max(10_000).safeParse(raw.nguongDinhMucPhanVan ?? DEFAULT_NORM_THRESHOLD_BP);
  return { nguongDinhMucPhanVan: threshold.success ? threshold.data : DEFAULT_NORM_THRESHOLD_BP, buoc: buoc.data };
}

export function catalogOf(value: unknown): Catalog {
  const parsed = CatalogInput.safeParse(value);
  return parsed.success ? parsed.data : defaultCatalog();
}

export function fillPath(template: string, projectId: string): string {
  const filled = template.replaceAll('{duAnId}', projectId).trim();
  if (filled.includes('://') || filled.startsWith('//')) return `du-an/${projectId}`;
  return filled.replace(/^#\//, '').replace(/^\//, '');
}

export interface VersionPick {
  id: string;
  seq: number;
  status: string;
  effectiveDate: Date | null;
}

/** Phiên bản để đo định mức: bản hiệu lực mới nhất (ngày hiệu lực, rồi số thứ tự); chưa có thì bản số thứ tự cao nhất, kể cả nháp. */
export function measuredVersion<T extends VersionPick>(versions: readonly T[]): T | null {
  const effective = versions.filter((version) => version.status === 'HIEU_LUC' && version.effectiveDate);
  if (effective.length) {
    return [...effective].sort((a, b) => b.effectiveDate!.getTime() - a.effectiveDate!.getTime() || b.seq - a.seq)[0] ?? null;
  }
  if (!versions.length) return null;
  return [...versions].sort((a, b) => b.seq - a.seq)[0] ?? null;
}

export interface NormLine {
  amount: bigint;
  hasNorm: boolean;
}

/** Cộng thành tiền các dòng có thành tiền > 0. Dòng thành tiền bằng 0 không vào tử số cũng không vào mẫu số. */
export function coveredAmounts(lines: readonly NormLine[]): { covered: bigint; total: bigint } {
  let covered = 0n;
  let total = 0n;
  for (const line of lines) {
    if (line.amount <= 0n) continue;
    total += line.amount;
    if (line.hasNorm) covered += line.amount;
  }
  return { covered, total };
}

/** Đạt khi thành tiền đã có định mức × 10000 ≥ tổng thành tiền × ngưỡng (phần vạn). Tổng bằng 0 thì chưa đạt. Không dùng số thực. */
export function normRatioMet(covered: bigint, total: bigint, thresholdBp: number): boolean {
  if (total <= 0n) return false;
  return covered * 10_000n >= total * BigInt(thresholdBp);
}

export interface CheckFacts {
  investorId: string | null;
  location: string | null;
  /** Chỉ xét khi `requireCoordinates` bật (M22-6 đã có). */
  hasCoordinates: boolean;
  mainContractWithBoq: boolean;
  activeSchedule: boolean;
  normCovered: bigint;
  normTotal: bigint;
  hasSubcontract: boolean;
  approvedBudget: boolean;
  /** Vai trò gán đúng theo dự án này (vai trò toàn công ty không tính). */
  assignedRoles: readonly string[];
  diaryTemplateSaved: boolean;
  acceptanceSettingSaved: boolean;
}

export interface CheckResult {
  dat: boolean;
  chiTiet: string;
  duongDan?: string;
}

/**
 * GY-0004b: quyền cần có để làm từng bước, đúng quyền mà API của bước đó đòi; không cấp thêm quyền nào.
 * `toanCongTy` = quyền phải có ở phạm vi toàn công ty (quản lý người dùng).
 */
export function stepPermission(code: string, facts: Pick<CheckFacts, 'diaryTemplateSaved'>): { quyen: Permission; toanCongTy: boolean } | null {
  const inProject = (quyen: Permission) => ({ quyen, toanCongTy: false });
  switch (code) {
    case 'THONG_TIN_DU_AN':
      return inProject('DU_AN_SUA');
    case 'HOP_DONG_NHAN_THAU':
    case 'HOP_DONG_GIAO_THAU':
      return inProject('HOP_DONG_SUA');
    case 'TIEN_DO_DANG_DUNG':
      return inProject('TIEN_DO_SUA');
    case 'DINH_MUC_VAT_TU':
      return inProject('KHO_DINH_MUC_SUA');
    case 'DU_TOAN_NOI_BO':
      return inProject('CHI_PHI_DU_TOAN_SUA');
    case 'GAN_NGUOI':
      return { quyen: 'NGUOI_DUNG_QUAN_LY', toanCongTy: true };
    case 'MAU_NHAT_KY_VA_KY':
      // Cùng điều kiện với đường dẫn ở checkStep: lưu mẫu nhật ký trước, xong thì tới thành phần ký.
      return inProject(facts.diaryTemplateSaved ? 'NGHIEM_THU_CAU_HINH_SUA' : 'NHAT_KY_MAU_SUA');
    default:
      return null;
  }
}

/** Mã vai trò đang có quyền này. Quản trị có mọi quyền nên chỉ nêu khi không còn vai trò nào khác. */
export function rolesWith(permission: Permission): string[] {
  const roles = Object.entries(ROLE_PERMISSIONS).filter(([, permissions]) => permissions.includes(permission)).map(([role]) => role);
  const others = roles.filter((role) => role !== 'QUAN_TRI');
  return others.length ? others : roles;
}

export function checkStep(code: string, facts: CheckFacts, thresholdBp: number, projectId: string, requireCoordinates = SITE_COORDINATES_READY): CheckResult {
  switch (code) {
    case 'THONG_TIN_DU_AN': {
      const missing: string[] = [];
      if (!facts.investorId) missing.push('chưa gắn chủ đầu tư');
      if (!facts.location?.trim()) missing.push('chưa có địa điểm');
      if (requireCoordinates && !facts.hasCoordinates) missing.push('chưa có tọa độ công trường');
      return missing.length
        ? { dat: false, chiTiet: `Chưa đủ thông tin dự án: ${missing.join('; ')}.` }
        : { dat: true, chiTiet: 'Đã đủ thông tin dự án.' };
    }
    case 'HOP_DONG_NHAN_THAU':
      return facts.mainContractWithBoq
        ? { dat: true, chiTiet: 'Đã có hợp đồng nhận thầu có BOQ.' }
        : { dat: false, chiTiet: 'Chưa có hợp đồng nhận thầu có BOQ.' };
    case 'TIEN_DO_DANG_DUNG':
      return facts.activeSchedule
        ? { dat: true, chiTiet: 'Đã có bản tiến độ đang dùng.' }
        : { dat: false, chiTiet: 'Chưa có bản tiến độ đang dùng.' };
    case 'DINH_MUC_VAT_TU': {
      if (facts.normTotal <= 0n) return { dat: false, chiTiet: 'Chưa có dòng BOQ nhận thầu có thành tiền để tính định mức.' };
      const dat = normRatioMet(facts.normCovered, facts.normTotal, thresholdBp);
      const ratio = `${facts.normCovered} đồng trên tổng ${facts.normTotal} đồng (ngưỡng ${thresholdBp} phần vạn)`;
      return dat
        ? { dat: true, chiTiet: `Đã có định mức cho ${ratio}.` }
        : { dat: false, chiTiet: `Chưa đủ định mức: ${ratio}.` };
    }
    case 'HOP_DONG_GIAO_THAU':
      return facts.hasSubcontract
        ? { dat: true, chiTiet: 'Đã có hợp đồng giao thầu.' }
        : { dat: false, chiTiet: 'Chưa có hợp đồng giao thầu.' };
    case 'DU_TOAN_NOI_BO':
      return facts.approvedBudget
        ? { dat: true, chiTiet: 'Đã có dự toán nội bộ được duyệt.' }
        : { dat: false, chiTiet: 'Chưa có dự toán nội bộ được duyệt.' };
    case 'GAN_NGUOI': {
      const have = new Set(facts.assignedRoles);
      const missing = PROJECT_ROLES.filter((role) => !have.has(role));
      return missing.length
        ? { dat: false, chiTiet: `Chưa gán: ${missing.map((role) => ROLE_LABEL[role]).join(', ')}.` }
        : { dat: true, chiTiet: 'Đã gán giám đốc dự án, chỉ huy trưởng và thủ kho theo dự án.' };
    }
    case 'MAU_NHAT_KY_VA_KY': {
      const missing = [facts.diaryTemplateSaved ? null : 'chưa lưu mẫu nhật ký', facts.acceptanceSettingSaved ? null : 'chưa lưu thành phần ký nghiệm thu'].filter((item): item is string => !!item);
      const duongDan = facts.diaryTemplateSaved ? `du-an/${projectId}/nghiem-thu/cau-hinh` : `du-an/${projectId}/nhat-ky/mau`;
      return missing.length
        ? { dat: false, chiTiet: `Chưa chọn: ${missing.join('; ')}.`, duongDan }
        : { dat: true, chiTiet: 'Đã chọn mẫu nhật ký và thành phần ký nghiệm thu.', duongDan };
    }
    default:
      return { dat: false, chiTiet: HIDDEN_REASON };
  }
}

export function splitVisible(steps: readonly ConfiguredStep[]): { buoc: ConfiguredStep[]; an: HiddenStep[] } {
  const buoc: ConfiguredStep[] = [];
  const an: HiddenStep[] = [];
  for (const step of steps) {
    if (moduleReady(step.ma)) buoc.push(step);
    else an.push({ ma: step.ma, ten: step.ten, lyDo: HIDDEN_REASON });
  }
  return { buoc, an };
}

export interface WaiverFact {
  stepCode: string;
  reason: string;
  userId: string;
  fullName: string;
  at: string;
}

export interface SetupStepView {
  ma: string;
  ten: string;
  batBuoc: boolean;
  duongDan: string;
  trangThai: StepStatus;
  chiTiet: string;
  lyDo: string | null;
  nguoi: { id: string; hoTen: string } | null;
  luc: string | null;
}

const reached = (status: StepStatus) => status === 'DAT' || status === 'KHONG_AP_DUNG';

/** Ghép trạng thái. Đánh dấu không áp dụng đè kết quả tính được. Bước ẩn không vào mẫu số. Bước không bắt buộc còn thiếu không chặn "xong". */
export function assembleSetup(config: StepConfig, facts: CheckFacts, projectId: string, waivers: readonly WaiverFact[]) {
  const { buoc: visible, an } = splitVisible(config.buoc);
  const byCode = new Map(waivers.map((waiver) => [waiver.stepCode, waiver]));
  const buoc: SetupStepView[] = visible.map((step) => {
    const check = checkStep(step.ma, facts, config.nguongDinhMucPhanVan, projectId);
    const waiver = byCode.get(step.ma);
    const trangThai: StepStatus = waiver ? 'KHONG_AP_DUNG' : check.dat ? 'DAT' : 'CHUA';
    return {
      ma: step.ma,
      ten: step.ten,
      batBuoc: step.batBuoc,
      duongDan: check.duongDan ?? fillPath(step.duongDan, projectId),
      trangThai,
      chiTiet: waiver ? `${check.chiTiet} Không áp dụng: ${waiver.reason}` : check.chiTiet,
      lyDo: waiver?.reason ?? null,
      nguoi: waiver ? { id: waiver.userId, hoTen: waiver.fullName } : null,
      luc: waiver?.at ?? null,
    };
  });
  return {
    xong: buoc.every((step) => !step.batBuoc || reached(step.trangThai)),
    soDat: buoc.filter((step) => reached(step.trangThai)).length,
    soBuoc: buoc.length,
    buoc,
    an,
  };
}

export function catalogRemovalError(next: Catalog, used: readonly { groupCode: string | null; fieldCode: string | null; phaseCode: string | null }[]): string | null {
  const checks: readonly [{ ma: string; ten: string }[], (row: { groupCode: string | null; fieldCode: string | null; phaseCode: string | null }) => string | null, string][] = [
    [next.nhom, (row) => row.groupCode, 'nhóm'],
    [next.linhVuc, (row) => row.fieldCode, 'lĩnh vực'],
    [next.giaiDoan, (row) => row.phaseCode, 'giai đoạn'],
  ];
  for (const [items, pick, label] of checks) {
    const kept = new Set(items.map((item) => item.ma));
    for (const row of used) {
      const code = pick(row);
      if (code && !kept.has(code)) return `Không bỏ được ${label} "${code}" vì đã có dự án dùng.`;
    }
  }
  return null;
}

export function classifierError(kind: 'nhóm' | 'lĩnh vực' | 'giai đoạn'): string {
  const label = kind === 'nhóm' ? 'Nhóm' : kind === 'lĩnh vực' ? 'Lĩnh vực' : 'Giai đoạn';
  return `${label} không có trong danh mục khởi tạo dự án.`;
}

/** Điều kiện dự án đang thi công, để việc M25-4 dùng lại. Chưa gắn vào API báo cáo tuần. */
export function constructionPhaseWhere(): { phaseCode: string } {
  return { phaseCode: CONSTRUCTION_PHASE_CODE };
}
