// M14 (docs/51 mục M14.3–M14.5; IAM-02, QC-02): bảng hạn mức duyệt có phiên bản.
// - HAN_MUC_CAU_HINH (quản trị, toàn công ty): lập, sửa bảng nháp, trình duyệt bảng.
// - HAN_MUC_DUYET (ban giám đốc, toàn công ty): duyệt hoặc trả lại bảng; người lập bảng không tự duyệt.
// - Bảng đã HIEU_LUC không sửa; đổi = phiên bản mới. Phiên duyệt đang dở giữ bảng đã chụp lúc trình.
// - Chưa có bảng HIEU_LUC thì dùng bảng mặc định do phần mềm đặt (giữ hành vi hiện tại) — CHƯA PHẢI QUY CHẾ CỦA 368.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { subjectEmployeeOf } from './approval-people.js';
import { APPROVER_KINDS, TIER_KINDS, BRANCH_CODE_RE, CONTRACT_DIRECTIONS, CHECKLIST_LINKS, isParallelLevel, isPersonLevel, levelHolders, MAX_BRANCHES, MAX_CHECKLIST_ITEMS, policyProblems, selectPolicy, selectTier, selfDecideEligible, type BranchSpec, type ChecklistLink, type LevelSpec, type PolicySpec, type TierSpec } from './approval-calc.js';
import { DOC_TYPE_DEFS, DOC_TYPES, defaultPolicyFor, isDocType, type DocType } from './approval-doc-types.js';
import { activeRoleAssignments, docValuesFor, POLICY_INCLUDE, policySpecOf } from './approval-service.js';

export const DEFAULT_POLICY_NOTE = 'Mặc định do phần mềm đặt để giữ cách duyệt hiện có, chưa phải quy chế của 368.';

const zDocType = z.enum(DOC_TYPES);
const zMoneyText = zMoney.transform((v) => v.toString());
const ConditionInput = z.discriminatedUnion('loai', [
  z.object({ loai: z.literal('SO_TIEN'), tu: zMoneyText.nullable().optional(), den: zMoneyText.nullable().optional() }).strict(),
  z.object({ loai: z.literal('TY_LE_HOP_DONG'), vuotPhanVan: z.number().int().min(0).max(1_000_000) }).strict(),
  z.object({ loai: z.literal('SO_NGAY'), vuot: z.number().int().min(0).max(36_500) }).strict(),
  z.object({ loai: z.literal('NGUON_VON'), thuoc: z.array(z.enum(['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP'])).min(1) }).strict(),
  z.object({ loai: z.literal('DON_VI'), thuoc: z.array(zUuid).min(1) }).strict(),
  // M32-3 (docs/67 mục 3.2): điều kiện khu vực của dự án.
  z.object({ loai: z.literal('KHU_VUC'), thuoc: z.array(zUuid).min(1) }).strict(),
  // M32-5 (docs/67 mục 2): chiều hợp đồng (QC-04 nhận thầu, QC-05 giao thầu).
  z.object({ loai: z.literal('CHIEU_HOP_DONG'), thuoc: z.array(z.enum(CONTRACT_DIRECTIONS)).min(1) }).strict(),
  z.object({ loai: z.literal('NHAN_VIEN_THUONG') }).strict(),
]);
const zRoles = z.array(z.enum(Object.values(Role) as [Role, ...Role[]]));
const zCode = z.string().trim().regex(BRANCH_CODE_RE, 'Mã chỉ gồm chữ in hoa, số, gạch dưới, tối đa 20 ký tự.');
// M32-1 (docs/67 mục 3.1): việc kiểm của nhánh; `lienKet` lạ thì bỏ qua (không lỗi).
const ChecklistItemInput = z
  .object({ ma: zCode, noiDung: z.string().trim().min(1, 'Phải ghi nội dung việc kiểm.').max(500), batBuoc: z.boolean().default(true), lienKet: z.string().trim().max(50).nullable().optional() })
  .strict()
  .transform(({ lienKet, ...rest }) => (lienKet && (CHECKLIST_LINKS as readonly string[]).includes(lienKet) ? { ...rest, lienKet: lienKet as ChecklistLink } : rest));
const BranchInput = z
  .object({
    ma: zCode,
    ten: z.string().trim().min(1, 'Phải ghi tên nhánh.').max(200),
    nguoiDuyet: z.enum(APPROVER_KINDS).default('VAI_TRO'),
    vaiTro: zRoles.default([]),
    phamVi: z.enum(['THEO_DU_AN', 'TOAN_CONG_TY']).default('THEO_DU_AN'),
    cach: z.enum(['MOT_NGUOI', 'TAT_CA']).default('MOT_NGUOI'),
    soGioNhac: z.number().int().min(1).max(24 * 60).default(24),
    viecKiem: z.array(ChecklistItemInput).max(MAX_CHECKLIST_ITEMS).default([]),
  })
  .strict()
  .refine((b) => b.nguoiDuyet !== 'VAI_TRO' || b.vaiTro.length > 0, { message: 'Mỗi nhánh phải có ít nhất một vai trò.', path: ['vaiTro'] })
  .transform(({ nguoiDuyet, ...rest }): BranchSpec => (nguoiDuyet === 'VAI_TRO' ? rest : { ...rest, vaiTro: [] as Role[], nguoiDuyet }));
// M20-6e: `nguoiDuyet` = TRUONG_DON_VI_NHAN_VIEN thì cấp do trưởng đơn vị của nhân viên duyệt, không cần vai trò.
// M32-1: `nhanh` có giá trị = cấp song song (2–6 nhánh); khi đó vai trò của cấp phải để trống.
const LevelInput = z
  .object({
    nguoiDuyet: z.enum(APPROVER_KINDS).default('VAI_TRO'),
    vaiTro: zRoles.default([]),
    phamVi: z.enum(['THEO_DU_AN', 'TOAN_CONG_TY']).default('THEO_DU_AN'),
    cach: z.enum(['MOT_NGUOI', 'TAT_CA']).default('MOT_NGUOI'),
    soGioNhac: z.number().int().min(1).max(24 * 60).default(24),
    nhanh: z.array(BranchInput).min(2, 'Cấp song song cần ít nhất 2 nhánh.').max(MAX_BRANCHES).nullable().optional(),
  })
  .strict()
  .refine((l) => !l.nhanh || (l.vaiTro.length === 0 && l.nguoiDuyet === 'VAI_TRO'), { message: 'Cấp song song thì vai trò đặt ở từng nhánh, không đặt ở cấp.', path: ['vaiTro'] })
  .refine((l) => Boolean(l.nhanh) || l.nguoiDuyet !== 'VAI_TRO' || l.vaiTro.length > 0, { message: 'Mỗi cấp phải có ít nhất một vai trò.', path: ['vaiTro'] })
  .transform(({ nguoiDuyet, nhanh, ...rest }) => (nhanh ? { ...rest, vaiTro: [] as Role[], nhanh } : nguoiDuyet === 'VAI_TRO' ? rest : { ...rest, vaiTro: [] as Role[], nguoiDuyet }));
// M32-15: `kieu` = TU_QUYET là bậc "đội tự quyết" (không có cấp duyệt); THUONG cần ít nhất một cấp (kiểm ở policyProblems).
const TierInput = z.object({ kieu: z.enum(TIER_KINDS).default('THUONG'), dieuKien: z.array(ConditionInput).max(10).default([]), cap: z.array(LevelInput).max(10).default([]) }).strict();
export const PolicyInput = z
  .object({
    loai: zDocType,
    hieuLucTu: zDate,
    soQuyetDinh: z.string().trim().max(200).nullable().optional(),
    canCu: z.string().trim().max(2000).nullable().optional(),
    ghiChu: z.string().trim().max(2000).nullable().optional(),
    bac: z.array(TierInput).min(1).max(20),
  })
  .strict();
const PolicyUpdate = PolicyInput.omit({ loai: true });
const ReturnInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do trả lại.').max(2000) }).strict();
const PreviewInput = z
  .object({
    loai: zDocType,
    soTien: zMoney.nullable().optional(),
    duAnId: zUuid.nullable().optional(),
    hopDongId: zUuid.nullable().optional(),
    soNgay: z.number().int().min(0).nullable().optional(),
    /** M20-6e: chứng từ nói về nhân viên này (KPI cá nhân) — điều kiện NHAN_VIEN_THUONG và cấp trưởng đơn vị của nhân viên. */
    nhanVienId: zUuid.nullable().optional(),
    /** M32-15: người lập (để xét bậc "đội tự quyết": người lập là đội trưởng của dự án). Bỏ trống = không xét bậc tự quyết. */
    nguoiLapId: zUuid.nullable().optional(),
    ngay: zDate.optional(),
    /** Xem trước một bảng chưa hiệu lực (nháp, chờ duyệt). */
    bangHanMucId: zUuid.optional(),
  })
  .strict();

export const tiersFrom = (bac: z.infer<typeof TierInput>[]): TierSpec[] => bac.map((t, i) => ({ bac: i + 1, ...(t.kieu === 'TU_QUYET' ? { kieu: 'TU_QUYET' as const } : {}), dieuKien: t.dieuKien, cap: t.cap.map((c, j) => ({ cap: j + 1, ...c })) }));

export function tierCreates(tiers: TierSpec[]) {
  return tiers.map((t) => ({ seq: t.bac, kind: t.kieu ?? 'THUONG', conditions: t.dieuKien as unknown as object, levels: { create: t.cap.map((c) => ({ seq: c.cap, roles: c.vaiTro, scope: c.phamVi, mode: c.cach, remindAfterHours: c.soGioNhac, approverKind: c.nguoiDuyet ?? 'VAI_TRO', ...(isParallelLevel(c) ? { branches: c.nhanh as unknown as object } : {}) })) } }));
}

type PolicyRow = Awaited<ReturnType<PrismaService['approvalPolicy']['findUniqueOrThrow']>> & { tiers: Parameters<typeof policySpecOf>[0]['tiers'] };

function policyView(p: PolicyRow, inUse: string | null) {
  const spec = policySpecOf(p);
  return {
    id: p.id,
    loai: p.docType,
    tenLoai: DOC_TYPE_DEFS[p.docType as DocType]?.ten ?? p.docType,
    phienBan: p.version,
    hieuLucTu: p.effectiveFrom.toISOString().slice(0, 10),
    trangThai: p.status,
    dangApDung: p.id === inUse,
    soQuyetDinh: p.basisNumber,
    canCu: p.basisNote,
    ghiChu: p.note,
    nguoiLapId: p.createdById,
    trinhLuc: p.submittedAt,
    nguoiDuyetId: p.approvedById,
    duyetLuc: p.approvedAt,
    bac: spec.bac,
  };
}

@Controller()
export class ApprovalPoliciesController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext) {
    if (!canAnywhere(me, 'HAN_MUC_CAU_HINH') && !canAnywhere(me, 'HAN_MUC_DUYET')) throw new ForbiddenException('Bạn không có quyền xem bảng hạn mức duyệt (cần HAN_MUC_CAU_HINH hoặc HAN_MUC_DUYET).');
  }

  private async load(id: string): Promise<PolicyRow> {
    const p = await this.prisma.approvalPolicy.findUnique({ where: { id }, include: POLICY_INCLUDE });
    if (!p) throw new NotFoundException('Không tìm thấy bảng hạn mức.');
    return p as PolicyRow;
  }

  private async inUseId(docType: string, at: Date): Promise<string | null> {
    const rows = (await this.prisma.approvalPolicy.findMany({ where: { docType, status: 'HIEU_LUC' }, include: POLICY_INCLUDE })) as PolicyRow[];
    return selectPolicy(rows.map(policySpecOf), at)?.id ?? null;
  }

  /** Danh sách loại chứng từ, bảng mặc định và các phiên bản bảng hạn mức. */
  @Get('han-muc')
  async list(@CurrentUser() me: UserContext, @Query('loai') loai?: string) {
    this.requireView(me);
    if (loai && !isDocType(loai)) throw new BadRequestException('Loại chứng từ không hợp lệ.');
    const types = loai ? [loai as DocType] : [...DOC_TYPES];
    const rows = (await this.prisma.approvalPolicy.findMany({ where: { docType: { in: types } }, include: POLICY_INCLUDE, orderBy: [{ docType: 'asc' }, { version: 'desc' }] })) as PolicyRow[];
    const at = today();
    const out = [];
    for (const type of types) {
      const mine = rows.filter((r) => r.docType === type);
      const inUse = selectPolicy(mine.filter((r) => r.status === 'HIEU_LUC').map(policySpecOf), at)?.id ?? null;
      out.push({ loai: type, tenLoai: DOC_TYPE_DEFS[type].ten, soTien: DOC_TYPE_DEFS[type].soTien, dangDungMacDinh: inUse === null, macDinh: { ghiChu: DEFAULT_POLICY_NOTE, bac: (await defaultPolicyFor(this.prisma, type)).bac }, phienBan: mine.map((r) => policyView(r, inUse)) });
    }
    return { ghiChu: DEFAULT_POLICY_NOTE, loai: out };
  }

  @Get('han-muc/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const p = await this.load(parseInput(zUuid, id));
    return policyView(p, await this.inUseId(p.docType, today()));
  }

  /** Lập bảng hạn mức nháp (phiên bản kế tiếp của loại chứng từ). */
  @Post('han-muc')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'HAN_MUC_CAU_HINH', null);
    const input = parseInput(PolicyInput, body);
    const tiers = tiersFrom(input.bac);
    const problems = policyProblems(tiers, input.loai);
    if (problems.length) throw new BadRequestException({ message: 'Bảng hạn mức chưa hợp lệ.', chiTiet: problems });
    const created = await this.prisma.$transaction(async (tx) => {
      const last = await tx.approvalPolicy.findFirst({ where: { docType: input.loai }, orderBy: { version: 'desc' }, select: { version: true } });
      const p = await tx.approvalPolicy.create({
        data: { docType: input.loai, version: (last?.version ?? 0) + 1, effectiveFrom: input.hieuLucTu, basisNumber: input.soQuyetDinh ?? null, basisNote: input.canCu ?? null, note: input.ghiChu ?? null, createdById: me.userId, tiers: { create: tierCreates(tiers) } },
        include: POLICY_INCLUDE,
      });
      await writeAudit(tx, { entityType: 'ApprovalPolicy', entityId: p.id, action: 'TAO', projectId: null, userId: me.userId, after: policyView(p as PolicyRow, null) });
      return p as PolicyRow;
    });
    return policyView(created, null);
  }

  /** Sửa bảng còn nháp (thay toàn bộ bậc, cấp). Bảng đã trình, đã hiệu lực thì không sửa. */
  @Put('han-muc/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'HAN_MUC_CAU_HINH', null);
    const before = await this.load(parseInput(zUuid, id));
    if (before.status !== 'NHAP') throw new ConflictException(before.status === 'HIEU_LUC' ? 'Bảng hạn mức đã hiệu lực thì không sửa; hãy lập phiên bản mới.' : 'Chỉ sửa được bảng hạn mức còn nháp.');
    const input = parseInput(PolicyUpdate, body);
    const tiers = tiersFrom(input.bac);
    const problems = policyProblems(tiers, before.docType);
    if (problems.length) throw new BadRequestException({ message: 'Bảng hạn mức chưa hợp lệ.', chiTiet: problems });
    const saved = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.approvalPolicy.updateMany({ where: { id: before.id, status: 'NHAP' }, data: { effectiveFrom: input.hieuLucTu, basisNumber: input.soQuyetDinh ?? null, basisNote: input.canCu ?? null, note: input.ghiChu ?? null } });
      if (changed.count !== 1) throw new ConflictException('Bảng hạn mức vừa được người khác xử lý. Hãy tải lại.');
      await tx.approvalPolicyTier.deleteMany({ where: { policyId: before.id } });
      for (const t of tierCreates(tiers)) await tx.approvalPolicyTier.create({ data: { ...t, policyId: before.id } });
      const p = (await tx.approvalPolicy.findUniqueOrThrow({ where: { id: before.id }, include: POLICY_INCLUDE })) as PolicyRow;
      await writeAudit(tx, { entityType: 'ApprovalPolicy', entityId: p.id, action: 'SUA', projectId: null, userId: me.userId, before: policyView(before, null), after: policyView(p, null) });
      return p;
    });
    return policyView(saved, null);
  }

  private async transition(me: UserContext, p: PolicyRow, from: string, data: Record<string, unknown>, action: string, extra: Record<string, unknown> = {}) {
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.approvalPolicy.updateMany({ where: { id: p.id, status: from as never }, data });
      if (changed.count !== 1) throw new ConflictException('Bảng hạn mức vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'ApprovalPolicy', entityId: p.id, action, projectId: null, userId: me.userId, before: { trangThai: p.status }, after: { trangThai: data.status, ...extra } });
      return (await tx.approvalPolicy.findUniqueOrThrow({ where: { id: p.id }, include: POLICY_INCLUDE })) as PolicyRow;
    });
  }

  @Post('han-muc/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'HAN_MUC_CAU_HINH', null);
    const p = await this.load(parseInput(zUuid, id));
    if (p.status !== 'NHAP') throw new ConflictException('Chỉ trình được bảng hạn mức còn nháp.');
    const saved = await this.transition(me, p, 'NHAP', { status: 'CHO_DUYET', submittedAt: new Date() }, 'TRINH');
    return policyView(saved, null);
  }

  /** Duyệt bảng: người lập bảng không tự duyệt (IAM-02). Từ ngày hiệu lực, chứng từ trình mới dùng bảng này. */
  @Post('han-muc/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'HAN_MUC_DUYET', null);
    const p = await this.load(parseInput(zUuid, id));
    if (p.status !== 'CHO_DUYET') throw new ConflictException('Chỉ duyệt được bảng hạn mức đang chờ duyệt.');
    requireDifferentApprover(p.createdById, me.userId);
    const saved = await this.transition(me, p, 'CHO_DUYET', { status: 'HIEU_LUC', approvedById: me.userId, approvedAt: new Date() }, 'DUYET');
    return policyView(saved, await this.inUseId(saved.docType, today()));
  }

  @Post('han-muc/:id/tra-lai')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'HAN_MUC_DUYET', null);
    const { lyDo } = parseInput(ReturnInput, body);
    const p = await this.load(parseInput(zUuid, id));
    if (p.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được bảng hạn mức đang chờ duyệt.');
    const saved = await this.transition(me, p, 'CHO_DUYET', { status: 'NHAP', submittedAt: null }, 'TRA_LAI', { lyDo });
    return policyView(saved, null);
  }

  /** Thôi dùng một bảng đã hiệu lực (loại chứng từ quay về phiên bản hiệu lực trước đó, hoặc bảng mặc định). */
  @Post('han-muc/:id/het-hieu-luc')
  async retire(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'HAN_MUC_DUYET', null);
    const { lyDo } = parseInput(ReturnInput, body);
    const p = await this.load(parseInput(zUuid, id));
    if (p.status !== 'HIEU_LUC') throw new ConflictException('Chỉ thôi dùng được bảng đang hiệu lực.');
    const saved = await this.transition(me, p, 'HIEU_LUC', { status: 'HET_HIEU_LUC' }, 'HET_HIEU_LUC', { lyDo });
    return policyView(saved, null);
  }

  /** Xem trước: với chứng từ X đồng, dự án Y (hợp đồng, số ngày) thì cần ai duyệt. */
  @Post('han-muc/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireView(me);
    const input = parseInput(PreviewInput, body);
    const at = input.ngay ?? today();
    let policy: PolicySpec | null;
    if (input.bangHanMucId) {
      const p = await this.load(input.bangHanMucId);
      if (p.docType !== input.loai) throw new BadRequestException('Bảng hạn mức không thuộc loại chứng từ này.');
      policy = policySpecOf(p);
    } else {
      policy = null;
    }
    const scoped = this.prisma.forUser(me);
    const values = await docValuesFor(scoped, { projectId: input.duAnId ?? null, contractId: input.hopDongId ?? null, amount: input.soTien ?? null, days: input.soNgay ?? null }, at);
    const subject = input.nhanVienId ? await subjectEmployeeOf(this.prisma, input.nhanVienId) : null;
    if (subject) values.nhanVienThuong = !subject.isManagerial && subject.headUserId !== null;
    const roles = input.duAnId ? await activeRoleAssignments(this.prisma) : [];
    values.tuQuyet = selfDecideEligible(input.loai, input.nguoiLapId ?? null, input.duAnId ?? null, roles);
    if (!policy) {
      const rows = (await this.prisma.approvalPolicy.findMany({ where: { docType: input.loai, status: 'HIEU_LUC' }, include: POLICY_INCLUDE })) as PolicyRow[];
      policy = selectPolicy(rows.map(policySpecOf), at) ?? (await defaultPolicyFor(this.prisma, input.loai, values));
    }
    const picked = selectTier(policy.bac, values);
    if (!picked) throw new ConflictException('Bảng hạn mức không có bậc nào áp được.');
    const person = subject?.headUserId ? [subject.headUserId] : [];
    const tier = { ...picked, cap: picked.cap.map((c): LevelSpec => (isPersonLevel(c) ? { ...c, nguoiCuThe: person } : isParallelLevel(c) ? { ...c, nhanh: c.nhanh.map((b) => (isPersonLevel(b) ? { ...b, nguoiCuThe: person } : b)) } : c)) };
    const ids = [...new Set(tier.cap.flatMap((c) => [...levelHolders(c, input.duAnId ?? null, roles), ...(c.nhanh ?? []).flatMap((b) => levelHolders(b, input.duAnId ?? null, roles))]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return {
      ngay: at.toISOString().slice(0, 10),
      bangHanMuc: { id: policy.id, phienBan: policy.phienBan, macDinh: policy.id === null, ghiChu: policy.id === null ? DEFAULT_POLICY_NOTE : null },
      bac: tier.bac,
      // M32-15: bậc "đội tự quyết" — ghi nhận ngay, không có cấp duyệt.
      kieu: tier.kieu ?? 'THUONG',
      dieuKien: tier.dieuKien,
      giaHopDong: values.contractValue === null || !can(me, 'XEM_DON_GIA_GIAO_THAU', input.duAnId ?? null) ? null : values.contractValue.toString(),
      cap: tier.cap.map((c) => {
        const known = (spec: Parameters<typeof levelHolders>[0]) => Boolean(input.duAnId) || isPersonLevel(spec);
        const who = (spec: Parameters<typeof levelHolders>[0]) => (known(spec) ? levelHolders(spec, input.duAnId ?? null, roles).map((id) => ({ id, hoTen: names.get(id) ?? null })) : null);
        if (!isParallelLevel(c)) return { ...c, nguoiDuyetDuoc: who(c) };
        // M32-1 (docs/67 mục 4.1 điểm 8): xem trước hiện nhánh và người duyệt được từng nhánh; nhánh không có ai duyệt được thì cảnh báo (không chặn).
        const nhanh = c.nhanh.map((b) => {
          const list = who(b);
          return { ...b, nguoiDuyetDuoc: list, canhBao: list && list.length === 0 ? `Nhánh ${b.ten} chưa có ai duyệt được${isPersonLevel(b) ? ' (không tìm được trưởng đơn vị của nhân viên)' : ` (vai trò ${b.vaiTro.join(', ')})`}.` : null };
        });
        return { ...c, nguoiDuyetDuoc: null, nhanh };
      }),
    };
  }
}
