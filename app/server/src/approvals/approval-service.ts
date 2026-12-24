// M14 (docs/51 mục M14.4; IAM-02, IAM-03, QC-02): bộ luồng duyệt dùng chung — trình, quyết định, hủy, truy vết, hộp "Chờ tôi duyệt",
// nhắc CHO_DUYET. Các phân hệ (việc M14-2) gọi `submitApproval` khi trình và `decideApproval` khi duyệt, rồi chỉ đổi trạng thái chứng
// từ của mình khi phiên duyệt DA_DUYET hoặc TRA_LAI.
// - Bảng hạn mức: HIEU_LUC của loại chứng từ có hiệu lực ≤ ngày trình, muộn nhất; chưa có thì bảng mặc định (phiên bản 0).
// - Phiên duyệt chụp số tiền, giá trị điều kiện, bảng hạn mức, bậc và các cấp lúc trình; bảng đổi sau đó không ảnh hưởng phiên đang dở.
// - Tách nhiệm vụ luôn bật (không cấu hình tắt được); không bao giờ tự duyệt, tự chuyển cấp khi quá hạn.
import { expandUserAssignments, unitWithAncestors } from '../access/region-scope.js';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import type { Role } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import {
  actingFor,
  branchDone,
  branchRemaining,
  checklistProblem,
  CHECKLIST_LINKS,
  delegationProblem,
  isParallelLevel,
  isSelfDecideTier,
  excludedApprovers,
  holdsLevel,
  isPersonLevel,
  levelDone,
  levelHolders,
  remainingApprovers,
  selectPolicy,
  selectTier,
  SELF_DECIDE_NOTIFY_ROLES,
  selfDecideEligible,
  sodProblem,
  type BranchSpec,
  type ChecklistResultItem,
  type DelegationLite,
  type DocValues,
  type LevelSpec,
  type PolicySpec,
  type RoleAssignmentLite,
  type StepLite,
  type TierCondition,
  type TierSpec,
} from './approval-calc.js';
import { subjectEmployeeOf } from './approval-people.js';
import { DOC_TYPE_DEFS, defaultPolicyFor, type DocInfo, type DocType } from './approval-doc-types.js';
import { notifyApprovalResult } from './approval-result-notify.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface StoredValues {
  giaHopDong: string | null;
  soNgay: number | null;
  nguonVon: string | null;
  donVi: string | null;
  /** M32-3: khu vực của dự án lúc trình (màn hình ghi rõ khi khu vực đổi sau lúc trình — docs/67 mục 4.2 điểm 5). Thiếu ở phiên cũ. */
  khuVuc?: string | null;
  /** M32-5: chiều hợp đồng lúc trình (điều kiện CHIEU_HOP_DONG). Thiếu ở phiên cũ hoặc chứng từ không gắn hợp đồng. */
  chieuHopDong?: string;
  nguoiLapId: string | null;
  loaiTruNguoiDuyet: string[];
  /** M20-6e: chứng từ nói về nhân viên này (KPI cá nhân) và kết quả điều kiện NHAN_VIEN_THUONG lúc trình. */
  nhanVienId?: string;
  nhanVienThuong?: boolean;
  /** M32-15: phiên ghi nhận ngay theo bậc "đội tự quyết" (không có cấp duyệt). */
  tuQuyet?: boolean;
}

type PolicyRow = { id: string; version: number; effectiveFrom: Date; tiers: { seq: number; conditions: unknown; kind?: string; levels: { seq: number; roles: Role[]; scope: LevelSpec['phamVi']; mode: LevelSpec['cach']; remindAfterHours: number; approverKind?: string; branches?: unknown }[] }[] };

/** M32-1: nhánh lưu trong `ApprovalPolicyLevel.branches` → BranchSpec (mã liên kết lạ bị bỏ qua, không lỗi). */
export function branchesOf(raw: unknown): BranchSpec[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return (raw as BranchSpec[]).map((b) => ({
    ma: b.ma,
    ten: b.ten,
    vaiTro: b.vaiTro ?? [],
    phamVi: b.phamVi ?? 'THEO_DU_AN',
    cach: b.cach ?? 'MOT_NGUOI',
    soGioNhac: b.soGioNhac ?? 24,
    ...(b.nguoiDuyet === 'TRUONG_DON_VI_NHAN_VIEN' ? { nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN' as const } : {}),
    viecKiem: (b.viecKiem ?? []).map((v) => ({ ma: v.ma, noiDung: v.noiDung, batBuoc: v.batBuoc === true, ...(v.lienKet && (CHECKLIST_LINKS as readonly string[]).includes(v.lienKet) ? { lienKet: v.lienKet } : {}) })),
  }));
}

export function policySpecOf(p: PolicyRow): PolicySpec {
  return {
    id: p.id,
    phienBan: p.version,
    hieuLucTu: p.effectiveFrom,
    bac: [...p.tiers]
      .sort((a, b) => a.seq - b.seq)
      .map((t) => ({ bac: t.seq, ...(t.kind === 'TU_QUYET' ? { kieu: 'TU_QUYET' as const } : {}), dieuKien: (t.conditions ?? []) as TierCondition[], cap: [...t.levels].sort((a, b) => a.seq - b.seq).map((l) => ({ cap: l.seq, vaiTro: l.roles, phamVi: l.scope, cach: l.mode, soGioNhac: l.remindAfterHours, ...(l.approverKind === 'TRUONG_DON_VI_NHAN_VIEN' ? { nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN' as const } : {}), ...(branchesOf(l.branches) ? { nhanh: branchesOf(l.branches) } : {}) })) })),
  };
}

export const POLICY_INCLUDE = { tiers: { include: { levels: true } } } as const;

/** Bảng hạn mức áp cho loại chứng từ tại ngày `at` (bảng HIEU_LUC hoặc bảng mặc định). */
export async function policyAt(prisma: Db, docType: DocType, at: Date, values?: DocValues): Promise<PolicySpec> {
  const rows = (await prisma.approvalPolicy.findMany({ where: { docType, status: 'HIEU_LUC' }, include: POLICY_INCLUDE })) as PolicyRow[];
  return selectPolicy(rows.map(policySpecOf), at) ?? (await defaultPolicyFor(prisma, docType, values));
}

/**
 * Vai trò người dùng nội bộ đang hoạt động (nguồn của "ai duyệt được"). M32-3 (docs/67 mục 4.2 điểm 2): gán theo khu vực/đội mở thành gán ở
 * từng dự án của đơn vị — cấp THEO_DU_AN nhận người của khu vực chứa dự án, cấp TOAN_CONG_TY vẫn chỉ nhận gán toàn công ty.
 */
export async function activeRoleAssignments(prisma: Db): Promise<RoleAssignmentLite[]> {
  const rows = await prisma.roleAssignment.findMany({ where: { user: { active: true, external: false } }, select: { userId: true, role: true, projectId: true, orgUnitId: true } });
  return expandUserAssignments(prisma, rows);
}

/** Giá trị điều kiện của chứng từ tại ngày trình: giá hợp đồng hiệu lực (nền tỷ lệ), nguồn vốn của dự án. */
export async function docValuesFor(scoped: Db, info: Pick<DocInfo, 'projectId' | 'contractId' | 'amount' | 'days'>, at: Date): Promise<DocValues> {
  let contractValue: bigint | null = null;
  let direction: DocValues['direction'] = null;
  if (info.contractId) {
    const contract = await scoped.contract.findUnique({ where: { id: info.contractId }, select: { id: true, value: true, direction: true } });
    if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng của chứng từ.');
    direction = contract.direction;
    contractValue = (await effectiveVersionAt(scoped, contract.id, at))?.value ?? contract.value;
  }
  const project = info.projectId ? await scoped.project.findUnique({ where: { id: info.projectId }, select: { fundingSource: true, regionUnitId: true, teamUnitId: true } }) : null;
  // M32-3 (docs/67 mục 3.2): đơn vị của chứng từ = đội thi công, không có thì khu vực của dự án; điều kiện DON_VI so cả đơn vị cha.
  const unitId: string | null = project?.teamUnitId ?? project?.regionUnitId ?? null;
  const unitAncestors = await unitWithAncestors(scoped, unitId);
  return { amount: info.amount, contractValue, days: info.days, fundingSource: project?.fundingSource ?? null, unitId, unitAncestors, regionUnitId: project?.regionUnitId ?? null, direction };
}

const storedValues = (v: DocValues, info: DocInfo): StoredValues => ({
  giaHopDong: v.contractValue === null ? null : v.contractValue.toString(),
  soNgay: v.days,
  nguonVon: v.fundingSource,
  donVi: v.unitId,
  khuVuc: v.regionUnitId ?? null,
  ...(v.direction ? { chieuHopDong: v.direction } : {}),
  nguoiLapId: info.creatorId,
  loaiTruNguoiDuyet: info.excludedApproverIds ?? [],
  ...(info.employeeId ? { nhanVienId: info.employeeId, nhanVienThuong: v.nhanVienThuong === true } : {}),
  ...(v.tuQuyet ? { tuQuyet: true } : {}),
});

type RequestRow = {
  id: string; docType: string; docId: string; round: number; projectId: string | null; contractId: string | null; title: string | null; amount: bigint | null;
  values: unknown; policyId: string | null; policyVersion: number; tierSeq: number; levels: unknown; status: string; currentLevel: number | null;
  levelStartedAt: Date; revision: number; creatorId: string | null; submittedById: string; submittedAt: Date; submittedDate: Date; finishedAt: Date | null;
  cancelledById: string | null; cancelReason: string | null; steps?: StepRow[];
};
type StepRow = { id: string; level: number; decision: 'DUYET' | 'TRA_LAI'; userId: string; onBehalfOfId: string | null; delegationId: string | null; comment: string | null; decidedAt: Date; branchCode?: string | null; checklistResult?: unknown };

const levelsOf = (r: Pick<RequestRow, 'levels'>) => r.levels as LevelSpec[];
const valuesOf = (r: Pick<RequestRow, 'values'>) => r.values as StoredValues;
const excludedOf = (r: RequestRow) => excludedApprovers({ creatorId: r.creatorId, submittedById: r.submittedById, excluded: valuesOf(r).loaiTruNguoiDuyet });

/** M32-1: một "ô" đang chờ — cấp thường (branch null) hoặc một nhánh chưa xong của cấp song song — và người còn phải duyệt ô đó. */
interface PendingSlot {
  branch: BranchSpec | null;
  users: string[];
  soGioNhac: number;
}

/** Những người duyệt được cấp đang chờ (trực tiếp) — dùng cho cảnh báo lúc trình, hộp Chờ tôi duyệt, nhắc. Cấp song song: theo từng nhánh chưa xong. */
function currentRemaining(r: RequestRow, roles: readonly RoleAssignmentLite[]): { level: LevelSpec; users: string[]; slots: PendingSlot[] } | null {
  if (r.status !== 'DANG_DUYET' || r.currentLevel === null) return null;
  const level = levelsOf(r).find((l) => l.cap === r.currentLevel);
  if (!level) return null;
  const steps = r.steps ?? [];
  const excluded = excludedOf(r);
  const slots: PendingSlot[] = isParallelLevel(level)
    ? level.nhanh.filter((b) => !branchDone(level, b, r.projectId, roles, steps, excluded)).map((b) => ({ branch: b, users: branchRemaining(level, b, r.projectId, roles, steps, excluded), soGioNhac: b.soGioNhac }))
    : [{ branch: null, users: remainingApprovers(level, r.projectId, roles, steps, excluded), soGioNhac: level.soGioNhac }];
  return { level, users: [...new Set(slots.flatMap((x) => x.users))], slots };
}

export interface SubmitInput {
  docType: DocType;
  docId: string;
  /** Thông tin chứng từ; bỏ trống thì đọc qua hàm của loại chứng từ (client đã lọc phạm vi của người trình). */
  info?: DocInfo;
  /** M14-2: chứng từ đã trình trước khi nối bộ chung (chưa có phiên duyệt) — dựng phiên với người trình, thời điểm trình gốc. */
  legacy?: { submittedById: string; submittedAt: Date | null };
  /**
   * M20-6e: người trình ghi trên phiên khi khác người thao tác. KPI cá nhân (docs/53 mục 4.6): người chốt kỳ thường là trưởng đơn vị — cũng là
   * người duyệt mặc định — nên phiên ghi người trình là chính nhân viên được đánh giá (người này vốn đã bị loại khỏi duyệt).
   */
  submittedById?: string | null;
}

/**
 * Trình duyệt một chứng từ: chọn bảng hạn mức hiệu lực tại hôm nay, chọn bậc, chụp các cấp và giá trị điều kiện. Trả lại rồi sửa và trình
 * lại thì là lần trình mới (round + 1), chọn lại bậc. Chứng từ đang có phiên DANG_DUYET thì không trình được nữa.
 */
export async function submitApproval(db: Db, prisma: PrismaService, me: UserContext, input: SubmitInput) {
  const def = DOC_TYPE_DEFS[input.docType];
  const scoped = prisma.forUser(me);
  let info = input.info;
  if (!info) {
    if (!def.docInfo) throw new BadRequestException(`Loại chứng từ "${def.ten}" chưa có bảng chứng từ để đọc; phân hệ gốc phải đưa thông tin chứng từ.`);
    info = (await def.docInfo(scoped, input.docId)) ?? undefined;
    if (!info) throw new NotFoundException('Không tìm thấy chứng từ.');
  }
  if (info.projectId) {
    const project = await scoped.project.findUnique({ where: { id: info.projectId }, select: { id: true } });
    if (!project) throw new ForbiddenException('Bạn không có quyền với dữ liệu của dự án này.');
  } else if (!info.employeeId && !me.roles.some((s) => s.projectId === null)) {
    // Chứng từ nói về một nhân viên (M20-6e, KPI cá nhân — chỉ phân hệ gốc đưa employeeId, API trình chung không nhận) không qua kiểm này:
    // quyền chốt kỳ do phân hệ KPI đã kiểm, trưởng đơn vị chỉ có vai trò ở dự án vẫn chốt được bộ của nhân viên mình như trước.
    throw new ForbiddenException('Chứng từ không thuộc dự án chỉ người có vai trò toàn công ty trình được.');
  }
  const at = today();
  const values = await docValuesFor(scoped, info, at);
  // M20-6e: chứng từ nói về một nhân viên — tìm trưởng đơn vị (sơ đồ tổ chức, không lọc dự án) cho điều kiện NHAN_VIEN_THUONG và cấp
  // TRUONG_DON_VI_NHAN_VIEN.
  const subject = info.employeeId ? await subjectEmployeeOf(prisma, info.employeeId) : null;
  if (subject) values.nhanVienThuong = !subject.isManagerial && subject.headUserId !== null;
  // M32-15: người lập là đội trưởng của dự án (DON_MUA, DE_NGHI_CHI) thì được xét bậc "đội tự quyết".
  const roles = await activeRoleAssignments(prisma);
  values.tuQuyet = selfDecideEligible(input.docType, info.creatorId, info.projectId, roles);
  const policy = await policyAt(prisma, input.docType, at, values);
  const tier = selectTier(policy.bac, values);
  if (!tier) throw new ConflictException('Bảng hạn mức không có bậc nào áp được cho chứng từ này (bậc cuối phải là "mọi trường hợp còn lại").');
  if (isSelfDecideTier(tier)) return selfDecide(db, me, input, info, values, policy, tier, roles, at);
  // Cấp theo người cụ thể: chụp người tìm được lúc trình; phiên đang dở không đổi khi sơ đồ tổ chức đổi sau đó.
  const person = subject?.headUserId ? [subject.headUserId] : [];
  const levels = [...tier.cap]
    .sort((a, b) => a.cap - b.cap)
    .map((l) => (isPersonLevel(l) ? { ...l, nguoiCuThe: person } : l))
    // M32-1: chụp nguyên danh sách nhánh (kể cả việc kiểm) lúc trình; nhánh theo trưởng đơn vị chụp người cụ thể như cấp thường.
    .map((l) => (isParallelLevel(l) ? { ...l, nhanh: l.nhanh.map((b) => (isPersonLevel(b) ? { ...b, nguoiCuThe: person } : b)) } : l));
  const existing = await db.approvalRequest.findMany({ where: { docType: input.docType, docId: input.docId }, select: { round: true, status: true }, orderBy: { round: 'desc' } });
  if (existing.some((e: { status: string }) => e.status === 'DANG_DUYET')) throw new ConflictException('Chứng từ đang trong luồng duyệt; không trình lại được.');
  const round = (existing[0]?.round ?? 0) + 1;
  const now = new Date();
  const created = (await db.approvalRequest.create({
    data: {
      docType: input.docType, docId: input.docId, round, projectId: info.projectId, contractId: info.contractId, title: info.title, amount: info.amount,
      values: storedValues(values, info), policyId: policy.id, policyVersion: policy.phienBan, tierSeq: tier.bac, levels: levels as unknown as object,
      status: 'DANG_DUYET', currentLevel: levels[0]!.cap, levelStartedAt: input.legacy?.submittedAt ?? now, creatorId: info.creatorId, submittedById: input.legacy?.submittedById ?? input.submittedById ?? me.userId, submittedAt: input.legacy?.submittedAt ?? now, submittedDate: at,
    },
  })) as RequestRow;
  await writeAudit(db, { entityType: 'ApprovalRequest', entityId: created.id, action: 'TRINH', projectId: info.projectId, userId: me.userId, after: { loai: input.docType, chungTu: input.docId, lan: round, bangHanMuc: policy.id, phienBan: policy.phienBan, bac: tier.bac } });
  const excluded = excludedOf(created);
  const noOne = (spec: BranchSpec | LevelSpec) => levelHolders(spec, info.projectId, roles).filter((u) => !excluded.has(u)).length === 0;
  const warn = (where: string, spec: BranchSpec | LevelSpec) =>
    isPersonLevel(spec)
      ? `${where} (trưởng đơn vị của nhân viên): không tìm được trưởng đơn vị đang làm việc ở đơn vị của nhân viên và các đơn vị cha (ngoài người lập, người trình) — cần sửa sơ đồ tổ chức hoặc bảng hạn mức, rồi trả lại và trình lại.`
      : `${where} chưa có ai giữ vai trò ${spec.vaiTro.join(', ')}${spec.phamVi === 'THEO_DU_AN' ? ' ở dự án này' : ' toàn công ty'} (ngoài người lập, người trình) — cần gán vai trò hoặc ủy quyền.`;
  const canhBao = levels.flatMap((l) =>
    isParallelLevel(l) ? l.nhanh.filter(noOne).map((b) => warn(`Cấp ${l.cap}, nhánh ${b.ten}`, b)) : noOne(l) ? [warn(`Cấp ${l.cap}`, l)] : [],
  );
  return { phien: created, canhBao };
}

/** M32-15: lời ghi của bước "tự quyết" (ghi người lập, không phải người duyệt). */
export const SELF_DECIDE_COMMENT = 'Tự quyết theo hạn mức';

/**
 * M32-15 (docs/67 mục 11 điểm 3): bậc "đội tự quyết" — ghi nhận ngay, kiểm sau. Phiên duyệt kết thúc ngay ở DA_DUYET, không có cấp; một bước
 * "Tự quyết theo hạn mức" ghi NGƯỜI LẬP (không phải người duyệt). Gửi thông báo "báo cáo" (không cần thao tác) tới Phòng Tổng hợp và PGĐ khu
 * vực của dự án. Phân hệ gốc đọc `phien.status === 'DA_DUYET'` để chuyển chứng từ sang đã duyệt trong cùng giao dịch.
 */
async function selfDecide(db: Db, me: UserContext, input: SubmitInput, info: DocInfo, values: DocValues, policy: PolicySpec, tier: TierSpec, roles: readonly RoleAssignmentLite[], at: Date) {
  const existing = await db.approvalRequest.findMany({ where: { docType: input.docType, docId: input.docId }, select: { round: true, status: true }, orderBy: { round: 'desc' } });
  if (existing.some((e: { status: string }) => e.status === 'DANG_DUYET')) throw new ConflictException('Chứng từ đang trong luồng duyệt; không trình lại được.');
  const round = (existing[0]?.round ?? 0) + 1;
  const now = new Date();
  const created = (await db.approvalRequest.create({
    data: {
      docType: input.docType, docId: input.docId, round, projectId: info.projectId, contractId: info.contractId, title: info.title, amount: info.amount,
      values: storedValues(values, info), policyId: policy.id, policyVersion: policy.phienBan, tierSeq: tier.bac, levels: [] as unknown as object,
      status: 'DA_DUYET', currentLevel: null, levelStartedAt: now, creatorId: info.creatorId, submittedById: input.submittedById ?? me.userId, submittedAt: now, submittedDate: at, finishedAt: now,
    },
  })) as RequestRow;
  await db.approvalStep.create({ data: { requestId: created.id, projectId: info.projectId, level: 0, decision: 'DUYET', userId: info.creatorId!, comment: SELF_DECIDE_COMMENT } });
  await writeAudit(db, { entityType: 'ApprovalRequest', entityId: created.id, action: 'TU_QUYET', projectId: info.projectId, userId: me.userId, after: { loai: input.docType, chungTu: input.docId, lan: round, bangHanMuc: policy.id, phienBan: policy.phienBan, bac: tier.bac, nguoiLap: info.creatorId } });
  // Thông báo "báo cáo" tới PTH và PGĐ khu vực của dự án (không gồm người lập). Khóa theo phiên nên không gửi trùng.
  const recipients = levelHolders({ vaiTro: SELF_DECIDE_NOTIFY_ROLES, phamVi: 'THEO_DU_AN' }, info.projectId, roles).filter((u) => u !== info.creatorId);
  const message = `${DOC_TYPE_DEFS[input.docType].ten}${info.title ? ` — ${info.title}` : ''}: đội trưởng tự quyết theo hạn mức (ghi nhận ngay, kiểm sau). Thông báo để biết, không cần thao tác.`;
  if (recipients.length) {
    await db.reminderNotification.createMany({
      data: recipients.map((userId) => ({ userId, projectId: info.projectId, key: `TU_QUYET:${created.id}`, kind: 'TU_QUYET', entityId: created.id, message, dueDate: at, level: 'MOC', milestone: null, channels: ['UNG_DUNG'] })),
      skipDuplicates: true,
    });
  }
  return { phien: created, canhBao: [] as string[], tuQuyet: true, thongBao: recipients };
}

export interface DecideInput {
  requestId: string;
  decision: 'DUYET' | 'TRA_LAI';
  comment?: string | null;
  /** Duyệt thay cho người ủy quyền này (bỏ trống: tự chọn — ưu tiên quyền của chính mình). */
  onBehalfOfId?: string | null;
  /** M32-1: mã nhánh khi cấp đang chờ là song song (bỏ trống: tự chọn khi chỉ thuộc một nhánh). */
  branch?: string | null;
  /** M32-1: kết quả việc kiểm của nhánh. */
  checklist?: ChecklistResultItem[] | null;
}

async function delegationsOf(prisma: Db, delegateId: string): Promise<DelegationLite[]> {
  // Lấy cả ủy quyền đã thu hồi để báo đúng lý do; dùng được hay không do delegationProblem quyết định.
  return prisma.approvalDelegation.findMany({ where: { delegateId, status: { in: ['HIEU_LUC', 'THU_HOI'] } }, orderBy: { createdAt: 'asc' } });
}

/**
 * M32-1: chọn tư cách và nhánh ở cấp song song. Nhánh phải chưa xong, người (hoặc người ủy quyền) giữ vai trò của nhánh, qua tách nhiệm vụ.
 * Chỉ thuộc một nhánh thì tự chọn; thuộc nhiều nhánh mà không chỉ rõ thì báo chọn nhánh.
 */
function chooseBranchCapacity(r: RequestRow, level: LevelSpec & { nhanh: BranchSpec[] }, me: string, roles: readonly RoleAssignmentLite[], delegations: readonly DelegationLite[], wanted: string | null | undefined, wantedBranch: string | null | undefined, now: Date) {
  const steps = r.steps ?? [];
  const excluded = excludedOf(r);
  const doc = { docType: r.docType, projectId: r.projectId, amount: r.amount };
  if (wantedBranch && !level.nhanh.some((b) => b.ma === wantedBranch)) throw new BadRequestException(`Cấp ${level.cap} không có nhánh "${wantedBranch}".`);
  const branches = level.nhanh.filter((b) => !wantedBranch || b.ma === wantedBranch);
  const attempts: { principal: string; delegation: DelegationLite | null }[] = [];
  if (!wanted || wanted === me) attempts.push({ principal: me, delegation: null });
  for (const d of delegations) if (!wanted || wanted === d.delegatorId) attempts.push({ principal: d.delegatorId, delegation: d });
  let lastError: string | null = null;
  for (const a of attempts) {
    if (a.delegation) {
      const problem = delegationProblem(a.delegation, doc, now);
      if (problem) { lastError = problem; continue; }
    }
    const held = branches.filter((b) => holdsLevel(b, a.principal, r.projectId, roles));
    if (held.length === 0) {
      lastError = a.delegation ? 'Người ủy quyền không giữ vai trò của nhánh nào ở cấp này.' : `Cấp ${level.cap} của chứng từ này là cấp song song gồm các nhánh: ${level.nhanh.map((b) => `${b.ten} (${b.vaiTro.join(', ') || 'trưởng đơn vị của nhân viên'})`).join('; ')}. Bạn không thuộc ${wantedBranch ? 'nhánh này' : 'nhánh nào'}.`;
      continue;
    }
    const open = held.filter((b) => !branchDone(level, b, r.projectId, roles, steps, excluded));
    if (open.length === 0) { lastError = `Nhánh ${held.map((b) => b.ten).join(', ')} đã duyệt xong.`; continue; }
    const ok: BranchSpec[] = [];
    for (const b of open) {
      const sod = sodProblem({ actor: me, principal: a.principal, level, steps, excluded, branch: b.ma });
      if (sod) lastError = sod;
      else ok.push(b);
    }
    if (ok.length === 0) continue;
    if (ok.length > 1) throw new BadRequestException(`Bạn thuộc nhiều nhánh của cấp ${level.cap} (${ok.map((b) => `${b.ma} — ${b.ten}`).join('; ')}); hãy chọn nhánh khi duyệt.`);
    return { ...a, branch: ok[0]! };
  }
  throw new ForbiddenException(lastError ?? 'Bạn không duyệt được chứng từ này.');
}

/** Chọn tư cách duyệt: của chính mình hoặc thay một người ủy quyền; ném lỗi tiếng Việt nếu không được. */
function chooseCapacity(r: RequestRow, level: LevelSpec, me: string, roles: readonly RoleAssignmentLite[], delegations: readonly DelegationLite[], wanted: string | null | undefined, now: Date) {
  const steps = r.steps ?? [];
  const excluded = excludedOf(r);
  const doc = { docType: r.docType, projectId: r.projectId, amount: r.amount };
  const attempts: { principal: string; delegation: DelegationLite | null }[] = [];
  if (!wanted || wanted === me) attempts.push({ principal: me, delegation: null });
  for (const d of delegations) if (!wanted || wanted === d.delegatorId) attempts.push({ principal: d.delegatorId, delegation: d });
  let lastError: string | null = null;
  for (const a of attempts) {
    if (a.delegation) {
      const problem = delegationProblem(a.delegation, doc, now);
      if (problem) { lastError = problem; continue; }
    }
    // Người được ủy quyền KHÔNG ủy quyền tiếp: người ủy quyền phải tự giữ vai trò của cấp (không tính quyền nhận ủy quyền).
    if (!holdsLevel(level, a.principal, r.projectId, roles)) {
      lastError = isPersonLevel(level)
        ? a.delegation
          ? 'Người ủy quyền không phải trưởng đơn vị của nhân viên ở cấp này.'
          : `Cấp ${level.cap} của chứng từ này do trưởng đơn vị của nhân viên duyệt (người được xác định lúc trình). Bạn không phải người đó.`
        : a.delegation ? 'Người ủy quyền không giữ vai trò duyệt cấp này.' : `Cấp ${level.cap} của chứng từ này thuộc bậc duyệt của: ${level.vaiTro.join(', ')}${level.phamVi === 'THEO_DU_AN' ? ' (ở dự án của chứng từ hoặc toàn công ty)' : ' (toàn công ty)'}. Bạn không thuộc bậc duyệt này.`;
      continue;
    }
    const sod = sodProblem({ actor: me, principal: a.principal, level, steps, excluded });
    if (sod) { lastError = sod; continue; }
    return a;
  }
  throw new ForbiddenException(lastError ?? 'Bạn không duyệt được chứng từ này.');
}

/** Ghi quyết định ở cấp đang chờ. Trả phiên duyệt sau khi ghi (DA_DUYET / TRA_LAI / còn DANG_DUYET ở cấp kế). */
export async function decideApproval(db: Db, prisma: PrismaService, me: UserContext, input: DecideInput) {
  const r = (await db.approvalRequest.findUnique({ where: { id: input.requestId }, include: { steps: { orderBy: { decidedAt: 'asc' } } } })) as RequestRow | null;
  if (!r) throw new NotFoundException('Không tìm thấy phiên duyệt.');
  if (r.status !== 'DANG_DUYET' || r.currentLevel === null) {
    // M32-1 (docs/67 mục 4.1 điểm 2): phiên bị trả lại ở một nhánh thì các nhánh khác không quyết định được nữa.
    const back = r.status === 'TRA_LAI' ? (r.steps ?? []).find((s) => s.decision === 'TRA_LAI' && s.branchCode) : undefined;
    if (back) {
      const ten = levelsOf(r).find((l) => l.cap === back.level)?.nhanh?.find((b) => b.ma === back.branchCode)?.ten ?? back.branchCode;
      throw new ConflictException(`Hồ sơ đã bị trả lại ở nhánh ${ten} (cấp ${back.level}).`);
    }
    throw new ConflictException('Phiên duyệt đã kết thúc.');
  }
  const levels = levelsOf(r);
  const level = levels.find((l) => l.cap === r.currentLevel)!;
  const roles = await activeRoleAssignments(prisma);
  const now = new Date();
  const delegations = await delegationsOf(prisma, me.userId);
  let branch: BranchSpec | null = null;
  let capacity: { principal: string; delegation: DelegationLite | null };
  if (isParallelLevel(level)) {
    const chosen = chooseBranchCapacity(r, level, me.userId, roles, delegations, input.onBehalfOfId, input.branch, now);
    branch = chosen.branch;
    capacity = chosen;
  } else {
    if (input.branch) throw new BadRequestException(`Cấp ${level.cap} không phải cấp song song nên không chọn nhánh.`);
    if (input.checklist?.length) throw new BadRequestException(`Cấp ${level.cap} không có việc kiểm.`);
    capacity = chooseCapacity(r, level, me.userId, roles, delegations, input.onBehalfOfId, now);
  }
  if (input.decision === 'TRA_LAI' && !input.comment?.trim()) throw new BadRequestException('Trả lại phải ghi ý kiến (lý do).');
  const checklist = input.checklist ?? [];
  if (branch) {
    const problem = checklistProblem(branch, checklist, input.decision);
    if (problem) throw new BadRequestException(problem);
  }
  const step: StepLite = { level: level.cap, decision: input.decision, userId: me.userId, onBehalfOfId: capacity.delegation ? capacity.principal : null, branchCode: branch?.ma ?? null };
  const steps = [...(r.steps ?? []), step];
  let data: Record<string, unknown>;
  if (input.decision === 'TRA_LAI') {
    data = { status: 'TRA_LAI', currentLevel: null, finishedAt: now };
  } else if (!levelDone(level, r.projectId, roles, steps, excludedOf(r))) {
    data = {};
  } else {
    const next = levels.filter((l) => l.cap > level.cap).sort((a, b) => a.cap - b.cap)[0];
    data = next ? { currentLevel: next.cap, levelStartedAt: now } : { status: 'DA_DUYET', currentLevel: null, finishedAt: now };
  }
  const changed = await db.approvalRequest.updateMany({ where: { id: r.id, revision: r.revision, status: 'DANG_DUYET' }, data: { ...data, revision: r.revision + 1 } });
  if (changed.count !== 1) throw new ConflictException('Phiên duyệt vừa được người khác xử lý. Hãy tải lại.');
  const checklistResult = branch && checklist.length ? checklist.map((c) => ({ ma: c.ma, ketQua: c.ketQua, ghiChu: c.ghiChu?.trim() || null })) : undefined;
  await db.approvalStep.create({ data: { requestId: r.id, projectId: r.projectId, level: level.cap, decision: input.decision, userId: me.userId, onBehalfOfId: step.onBehalfOfId, delegationId: capacity.delegation?.id ?? null, comment: input.comment?.trim() || null, decidedAt: now, ...(branch ? { branchCode: branch.ma } : {}), ...(checklistResult ? { checklistResult } : {}) } });
  await writeAudit(db, { entityType: 'ApprovalRequest', entityId: r.id, action: input.decision, projectId: r.projectId, userId: me.userId, before: { trangThai: r.status, cap: r.currentLevel }, after: { trangThai: data.status ?? r.status, cap: data.currentLevel === undefined ? r.currentLevel : data.currentLevel, thayCho: step.onBehalfOfId, uyQuyen: capacity.delegation?.id ?? null, ...(branch ? { nhanh: branch.ma, viecKiem: checklistResult ?? [] } : {}) } });
  // GY-0041: phiên kết thúc (duyệt xong cấp cuối hoặc trả lại) thì báo người lập, người trình trong ứng dụng.
  if (data.status === 'DA_DUYET' || data.status === 'TRA_LAI') await notifyApprovalResult(db, r, data.status, me.userId, input.comment, now);
  return db.approvalRequest.findUniqueOrThrow({ where: { id: r.id }, include: { steps: { orderBy: { decidedAt: 'asc' } } } }) as Promise<RequestRow>;
}

/** Hủy phiên đang duyệt (phân hệ gốc hủy chứng từ, hoặc người trình rút lại). */
export async function cancelApproval(db: Db, me: UserContext, requestId: string, reason: string) {
  const r = (await db.approvalRequest.findUnique({ where: { id: requestId } })) as RequestRow | null;
  if (!r) throw new NotFoundException('Không tìm thấy phiên duyệt.');
  if (r.status !== 'DANG_DUYET') throw new ConflictException('Phiên duyệt đã kết thúc.');
  const changed = await db.approvalRequest.updateMany({ where: { id: r.id, revision: r.revision, status: 'DANG_DUYET' }, data: { status: 'HUY', currentLevel: null, finishedAt: new Date(), cancelledById: me.userId, cancelReason: reason, revision: r.revision + 1 } });
  if (changed.count !== 1) throw new ConflictException('Phiên duyệt vừa được người khác xử lý. Hãy tải lại.');
  await writeAudit(db, { entityType: 'ApprovalRequest', entityId: r.id, action: 'HUY', projectId: r.projectId, userId: me.userId, after: { lyDo: reason } });
}

/** Người ủy quyền mà `me` đang duyệt thay được ở cấp đang chờ của phiên (đã kiểm hạn, trần, loại, dự án, tách nhiệm vụ). */
function delegatorsFor(r: RequestRow, remaining: readonly string[], me: string, delegations: readonly DelegationLite[], now: Date): string[] {
  const doc = { docType: r.docType, projectId: r.projectId, amount: r.amount };
  const excluded = excludedOf(r);
  return delegations.filter((d) => remaining.includes(d.delegatorId) && !excluded.has(me) && delegationProblem(d, doc, now) === null).map((d) => d.delegatorId);
}

/** M32-1: nhánh đang chờ `me` (trực tiếp hoặc thay người ủy quyền) ở cấp song song. */
export interface PendingBranch {
  branch: BranchSpec;
  direct: boolean;
  soGioNhac: number;
}

/** Phiên đang chờ đúng `me` (trực tiếp hoặc thay người ủy quyền). */
export async function pendingFor(prisma: PrismaService, me: UserContext, now = new Date()) {
  const requests = (await prisma.approvalRequest.findMany({ where: { status: 'DANG_DUYET' }, include: { steps: true }, orderBy: { levelStartedAt: 'asc' } })) as RequestRow[];
  if (requests.length === 0) return [];
  const roles = await activeRoleAssignments(prisma);
  const delegations = await delegationsOf(prisma, me.userId);
  const out: { request: RequestRow; level: LevelSpec; direct: boolean; thayCho: string[]; branches: PendingBranch[]; openBranches: number }[] = [];
  for (const r of requests) {
    const cur = currentRemaining(r, roles);
    if (!cur) continue;
    let direct = false;
    const thayCho = new Set<string>();
    const branches: PendingBranch[] = [];
    // M32-1: cấp song song — xét từng nhánh chưa xong; chứng từ hiện với người thuộc nhánh chưa xong (docs/67 mục 4.1 điểm 7).
    for (const slot of cur.slots) {
      const slotDirect = slot.users.includes(me.userId);
      const slotFor = delegatorsFor(r, slot.users, me.userId, delegations, now).filter((u) => u !== me.userId && sodProblem({ actor: me.userId, principal: u, level: cur.level, steps: r.steps ?? [], excluded: excludedOf(r), branch: slot.branch?.ma ?? null }) === null);
      if (!slotDirect && slotFor.length === 0) continue;
      direct ||= slotDirect;
      slotFor.forEach((u) => thayCho.add(u));
      if (slot.branch) branches.push({ branch: slot.branch, direct: slotDirect, soGioNhac: slot.soGioNhac });
    }
    if (direct || thayCho.size) out.push({ request: r, level: cur.level, direct, thayCho: [...thayCho], branches, openBranches: cur.slots.filter((x) => x.branch).length });
  }
  return out;
}

/**
 * Ai đang được chờ ở cấp hiện tại: người duyệt trực tiếp và người được ủy quyền hợp lệ của họ.
 * M7-2c: nơi xét nhiều phiên một lượt truyền sẵn `loaded` (các ủy quyền HIEU_LUC đã đọc chung) để không đọc lại theo từng phiên.
 */
export async function waitingUsers(prisma: PrismaService, r: RequestRow, roles: readonly RoleAssignmentLite[], now = new Date(), loaded?: readonly DelegationLite[]) {
  const cur = currentRemaining(r, roles);
  if (!cur) return { level: null, direct: [] as string[], delegates: [] as { userId: string; thayCho: string }[], byBranch: new Map<string, { direct: string[]; delegates: { userId: string; thayCho: string }[] }>() };
  const ds = loaded ? loaded.filter((d) => cur.users.includes(d.delegatorId)) : ((await prisma.approvalDelegation.findMany({ where: { delegatorId: { in: cur.users }, status: 'HIEU_LUC' } })) as DelegationLite[]);
  const doc = { docType: r.docType, projectId: r.projectId, amount: r.amount };
  const excluded = excludedOf(r);
  const delegatesIn = (users: readonly string[], branch: string | null) =>
    ds.filter((d) => users.includes(d.delegatorId) && delegationProblem(d, doc, now) === null && !excluded.has(d.delegateId) && sodProblem({ actor: d.delegateId, principal: d.delegatorId, level: cur.level, steps: r.steps ?? [], excluded, branch }) === null).map((d) => ({ userId: d.delegateId, thayCho: d.delegatorId }));
  // M32-1: người đang được chờ theo từng nhánh chưa xong.
  const byBranch = new Map(cur.slots.filter((x) => x.branch).map((x) => [x.branch!.ma, { direct: x.users, delegates: delegatesIn(x.users, x.branch!.ma) }]));
  const delegates = cur.slots.flatMap((x) => delegatesIn(x.users, x.branch?.ma ?? null)).filter((d, i, all) => all.findIndex((e) => e.userId === d.userId && e.thayCho === d.thayCho) === i);
  return { level: cur.level, direct: cur.users, delegates, byBranch };
}

/**
 * GY-0042b (anh Cao Thắng duyệt 24/12): phiên đang duyệt của MỘT chứng từ có đang chờ đúng `me` không (trực tiếp hoặc thay người ủy quyền).
 * null = chứng từ chưa có phiên đang duyệt. Bảng hạn mức quyết định ai duyệt (docs/67 mục 4.2 điểm 7), nên người đang đến lượt được mở và
 * quyết định đúng chứng từ đó dù vai trò không có quyền duyệt chung của phân hệ; quyền gốc của vai trò không đổi, hết lượt thì hết xem.
 */
export async function awaitsDecisionOf(prisma: PrismaService, me: UserContext, docType: DocType, docId: string): Promise<boolean | null> {
  const r = (await prisma.approvalRequest.findFirst({ where: { docType, docId, status: 'DANG_DUYET' }, include: { steps: true } })) as RequestRow | null;
  if (!r) return null;
  const waiting = await waitingUsers(prisma, r, await activeRoleAssignments(prisma));
  return waiting.direct.includes(me.userId) || waiting.delegates.some((d) => d.userId === me.userId);
}

const ddmmyyyy = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Nhắc CHO_DUYET (docs/51 mục M14.4; docs/46 mục M7): bước chờ quá số giờ của cấp → nhắc những người duyệt được (kể cả người được ủy
 * quyền). Khóa theo phiên + cấp nên không nhắc trùng trong cùng mốc; sang cấp mới là mốc mới. Không tự chuyển cấp, không tự duyệt.
 * Mốc thời gian so: hôm nay → lúc gọi; ngày khác → cuối ngày đó.
 */
export async function approvalReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const ref = at.getTime() === today().getTime() ? new Date() : new Date(at.getTime() + 86_400_000 - 1);
  const mine = await pendingFor(prisma, me, ref);
  return mine.flatMap(({ request: r, level, direct, branches }) => {
    if (!r.projectId) return [];
    const total = levelsOf(r).length;
    // M32-1 (docs/67 mục 4.1 điểm 6): cấp song song nhắc theo từng nhánh chưa xong, khóa phiên + cấp + nhánh; cấp thường như trước.
    const slots = isParallelLevel(level) ? branches.map((b) => ({ hours: b.soGioNhac, direct: b.direct, key: `${r.id}:cap-${level.cap}:nhanh-${b.branch.ma}`, where: `cấp ${level.cap}/${total} — nhánh ${b.branch.ten}` })) : [{ hours: level.soGioNhac, direct, key: `${r.id}:cap-${level.cap}`, where: `cấp ${level.cap}/${total}` }];
    return slots.flatMap((slot) => {
      const due = new Date(r.levelStartedAt.getTime() + slot.hours * 3_600_000);
      if (due.getTime() > ref.getTime()) return [];
      const dueDate = new Date(`${due.toISOString().slice(0, 10)}T00:00:00.000Z`);
      const who = slot.direct ? '' : ' (thay người ủy quyền)';
      return [{
        loai: 'CHO_DUYET' as const,
        id: r.id,
        khoaId: slot.key,
        duAnId: r.projectId!,
        moTa: `${DOC_TYPE_DEFS[r.docType as DocType]?.ten ?? r.docType}${r.title ? ` — ${r.title}` : ''} chờ bạn duyệt ${slot.where}${who} từ ${ddmmyyyy(r.levelStartedAt)}, quá ${slot.hours} giờ`,
        hetHan: dueDate,
        muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, dueDate) },
      }];
    });
  });
}

/** Số tiền có được hiện với người xem không (theo quyền xem của phân hệ gốc). */
export function canSeeAmount(me: UserContext, docType: string, projectId: string | null): boolean {
  const perm = DOC_TYPE_DEFS[docType as DocType]?.quyenXemTien ?? null;
  return perm === null || can(me, perm, projectId);
}

/** Dạng trả ra của phiên duyệt (truy vết IAM-03): bảng hạn mức, bậc, các cấp, ai đã duyệt, thay cho ai, đang chờ ai. */
export async function requestView(prisma: PrismaService, me: UserContext, r: RequestRow) {
  const roles = await activeRoleAssignments(prisma);
  const waiting = await waitingUsers(prisma, r, roles);
  const steps = r.steps ?? [];
  const userIds = [...new Set([...steps.flatMap((s) => [s.userId, s.onBehalfOfId]), r.submittedById, r.creatorId, ...waiting.direct, ...waiting.delegates.flatMap((d) => [d.userId, d.thayCho])].filter((x): x is string => Boolean(x)))];
  const stepView = (s: StepRow) => ({ quyetDinh: s.decision, nguoi: person(s.userId), thayCho: person(s.onBehalfOfId), uyQuyenId: s.delegationId, yKien: s.comment, luc: s.decidedAt, nhanh: s.branchCode ?? null, ketQuaKiem: (s.checklistResult as ChecklistResultItem[] | null | undefined) ?? null });
  const names = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const person = (id: string | null) => (id ? { id, hoTen: names.get(id) ?? null } : null);
  const delegationIds = [...new Set(steps.map((s) => s.delegationId).filter((x): x is string => Boolean(x)))];
  const showMoney = canSeeAmount(me, r.docType, r.projectId);
  const values = valuesOf(r);
  return {
    id: r.id,
    loai: r.docType,
    tenLoai: DOC_TYPE_DEFS[r.docType as DocType]?.ten ?? r.docType,
    chungTuId: r.docId,
    lan: r.round,
    duAnId: r.projectId,
    hopDongId: r.contractId,
    tieuDe: r.title,
    soTien: showMoney && r.amount !== null ? r.amount.toString() : null,
    giaTriDieuKien: { giaHopDong: showMoney ? values.giaHopDong : null, soNgay: values.soNgay, nguonVon: values.nguonVon, donVi: values.donVi },
    bangHanMuc: { id: r.policyId, phienBan: r.policyVersion, macDinh: r.policyId === null, bac: r.tierSeq },
    trangThai: r.status,
    capDangCho: r.currentLevel,
    choTu: r.status === 'DANG_DUYET' ? r.levelStartedAt : null,
    nguoiLap: person(r.creatorId),
    nguoiTrinh: person(r.submittedById),
    trinhLuc: r.submittedAt,
    ngayTrinh: r.submittedDate.toISOString().slice(0, 10),
    ketThucLuc: r.finishedAt,
    lyDoHuy: r.cancelReason,
    uyQuyenDaDung: delegationIds,
    // M32-15: phiên ghi nhận ngay theo bậc "đội tự quyết" — bước ghi người lập, không phải người duyệt.
    tuQuyet: values.tuQuyet === true ? (steps.filter((s) => s.level === 0).map((s) => ({ nguoiLap: person(s.userId), luc: s.decidedAt, ghiChu: s.comment }))[0] ?? null) : null,
    cap: levelsOf(r).map((l) => ({
      cap: l.cap,
      vaiTro: l.vaiTro,
      phamVi: l.phamVi,
      cach: l.cach,
      soGioNhac: l.soGioNhac,
      buoc: steps.filter((s) => s.level === l.cap).map(stepView),
      dangCho: waiting.level?.cap === l.cap ? { nguoiDuyet: waiting.direct.map(person), nguoiDuocUyQuyen: waiting.delegates.map((d) => ({ ...person(d.userId)!, thayCho: person(d.thayCho) })) } : null,
      // M32-1 (docs/67 mục 4.1 điểm 9): cấp song song — mỗi nhánh: ai duyệt, lúc nào, thay cho ai, kết quả việc kiểm, nhánh nào trả lại.
      songSong: isParallelLevel(l),
      nhanh: isParallelLevel(l)
        ? l.nhanh.map((b) => {
            const own = steps.filter((s) => s.level === l.cap && s.branchCode === b.ma);
            const wait = waiting.level?.cap === l.cap ? waiting.byBranch.get(b.ma) : undefined;
            const trangThai = own.some((s) => s.decision === 'TRA_LAI') ? 'TRA_LAI' : wait ? 'CHO' : own.some((s) => s.decision === 'DUYET') ? 'DA_DUYET' : 'CHUA_DEN';
            return {
              ma: b.ma, ten: b.ten, vaiTro: b.vaiTro, phamVi: b.phamVi, cach: b.cach, soGioNhac: b.soGioNhac, viecKiem: b.viecKiem, trangThai,
              buoc: own.map(stepView),
              dangCho: wait ? { nguoiDuyet: wait.direct.map(person), nguoiDuocUyQuyen: wait.delegates.map((d) => ({ ...person(d.userId)!, thayCho: person(d.thayCho) })) } : null,
            };
          })
        : null,
    })),
  };
}

export type ApprovalRequestRow = RequestRow;
export { actingFor };
