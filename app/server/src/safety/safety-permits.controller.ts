// M23-3b (docs/56 mục 3.3, 4.3, 5; kiểm thử M23 số 5, 6): giấy phép làm việc — API.
// - Số GP-0001 theo dự án. Luồng: NHAP → (gửi) CHO_CAP → (cấp) DA_CAP hoặc TU_CHOI (lý do) → DONG (người giám sát tại chỗ hoặc người cấp
//   đóng, xác nhận hiện trường đã an toàn). Người đề nghị hủy được khi NHAP, CHO_CAP.
// - DA_CAP quá giờ hiệu lực → HET_HAN (tiến trình 15 phút, safety-permit-jobs.ts) và nhắc AN_TOAN. TAM_DUNG khi có lệnh dừng mới phủ hạng
//   mục (PL-08), hoặc người cấp tạm dừng (sự cố gắn giấy phép: chỗ nối M23-5); mở lại cần người cấp ghi lý do.
// - Thời hạn tối đa theo loại việc, trống thì theo `anToan` (vượt bị từ chối — quy trình nội bộ). Gia hạn là bản ghi WorkPermitExtension,
//   không sửa giờ gốc.
// - Bắt buộc phân tích rủi ro ĐÃ DUYỆT còn hiệu lực khi loại việc cần và cấu hình `anToan.giayPhepCanPhanTichDaDuyet` bật (quy trình nội
//   bộ, chặn được vì không phải quy tắc pháp lý; 368 tắt được).
// - Kiểm khi cấp: TẤT CẢ CHỈ CẢNH BÁO (PL-67, PL-54, PL-11, PL-08, PL-68 chưa được pháp chế xác nhận) — ghi LegalCheckResult và bản chụp
//   trên giấy phép; có cảnh báo thì người cấp phải bấm "Đã xem cảnh báo, vẫn cấp" kèm lý do (không phải chặn pháp lý).
// - Người đề nghị không tự cấp (IAM-02). Vai trò được cấp theo loại việc (`issuerRoles`, trống = mọi người có GIAY_PHEP_CAP).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { equipmentEligibility } from '../deadlines/deadlines-calc.js';
import type { HazardousWorkType, Prisma, WorkPermit, WorkPermitExtension } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { checkResult, type RuleCheck } from '../legal/rules.js';
import { operatorCertificateProblem } from '../machines/machine-calc.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { inductedWorkerIds } from './safety-briefing-calc.js';
import { keyPersonActiveOn, PL67_CODE, PL68_CODE, safetyConfig, type SafetyConfig } from './safety-config.js';
import { hasRoleAt, jhaUsableOn } from './safety-jha-calc.js';
import {
  certificateProblems, effectiveEnd, extensionProblem, failedPreChecks, numberOfPermit, PERMIT_CHECK_RESULTS, PERMIT_LIVE_STATUSES, permitMaxHours, permitsOverlap,
  stopOrderCovers, validityProblem, vietnamDay, type PreCheckItem,
} from './safety-permit-calc.js';
import { expirePermits, pausePermit, pausePermitsForStopOrders } from './safety-permit-jobs.js';

export const PL08_SAFETY_CODE = 'PL-08-AN-TOAN-CONG-TRUONG';
export const PL11_CODE = 'PL-11-KIEM-DINH-MAY';
export const PL54_CODE = 'PL-54-CHUNG-CHI-VAN-HANH';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zDateTime = z.iso.datetime({ offset: true, message: 'Giờ phải có dạng ngày giờ ISO (ví dụ 2026-12-04T07:00:00+07:00).' }).transform((s) => new Date(s));
const uniqueIds = (label: string) => z.array(zUuid).max(100).refine((a) => new Set(a).size === a.length, `${label} không được trùng nhau.`);
const PreCheck = z.object({ muc: z.string().trim().min(1, 'Mục kiểm không được để trống.').max(500), ketQua: z.enum(PERMIT_CHECK_RESULTS), ghiChu: zText(1000), anhIds: z.array(zUuid).max(20).optional() }).strict();
const MachineLine = z.object({ mayId: zUuid, nguoiVanHanhId: zUuid.nullable().optional() }).strict();
const Content = z
  .object({
    loaiViecId: zUuid,
    phanTichId: zUuid.nullable().optional(),
    viTri: z.string().trim().min(1, 'Phải ghi vị trí làm việc.').max(500),
    hangMucId: zUuid.nullable().optional(),
    tuGio: zDateTime,
    denGio: zDateTime,
    toDoiId: zUuid.nullable().optional(),
    thauPhuId: zUuid.nullable().optional(),
    congNhanIds: uniqueIds('Công nhân').optional(),
    nhanVienIds: uniqueIds('Nhân viên').optional(),
    giamSatId: zUuid.nullable().optional(),
    thietBiIds: uniqueIds('Thiết bị').optional(),
    may: z.array(MachineLine).max(50).refine((a) => new Set(a.map((m) => m.mayId)).size === a.length, 'Máy không được trùng nhau.').optional(),
    kiemTraTruoc: z.array(PreCheck).max(100).optional(),
    ghiChu: zText(2000),
  })
  .strict();
type ContentInput = z.infer<typeof Content>;
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) }).strict();
const IssueInput = z.object({ daXemCanhBao: z.boolean().optional(), lyDo: zText(1000) }).strict();
const ExtendInput = z.object({ denGio: zDateTime, lyDo: z.string().trim().min(1, 'Phải ghi lý do gia hạn.').max(1000) }).strict();
const CloseInput = z
  .object({ hienTruongAnToan: z.boolean(), ghiChu: zText(2000) })
  .strict()
  .refine((v) => v.hienTruongAnToan, { message: 'Phải xác nhận hiện trường đã an toàn, đã thu dọn trước khi đóng giấy phép.', path: ['hienTruongAnToan'] });
const MachinesJson = z.array(MachineLine);
const PreChecksJson = z.array(PreCheck);

type PermitRow = WorkPermit & { extensions: WorkPermitExtension[] };
const WITH_EXT = { extensions: { orderBy: { createdAt: 'asc' } } } as const;

/** Một cảnh báo khi cấp: mã (quy tắc hoặc kiểm nội bộ), nội dung, màu (DO = lệnh dừng). */
export type IssueWarning = {
  ma: string;
  noiDung: string;
  mau: 'DO' | 'VANG';
};

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

const machinesOf = (p: { machines: unknown }) => {
  const parsed = MachinesJson.safeParse(p.machines);
  return parsed.success ? parsed.data : [];
};
const preChecksOf = (p: { preChecks: unknown }): PreCheckItem[] => {
  const parsed = PreChecksJson.safeParse(p.preChecks);
  return parsed.success ? parsed.data : [];
};

@Controller()
export class SafetyPermitsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Danh sách, chi tiết, xem trước cảnh báo

  @Get('du-an/:projectId/an-toan/giay-phep')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    await this.refresh(scoped, projectId);
    const rows = await scoped.workPermit.findMany({ where: { projectId }, include: WITH_EXT, orderBy: { seq: 'desc' } });
    return rows.filter((r) => !status || r.status === status).map((r) => this.out(r, me));
  }

  @Get('an-toan/giay-phep/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const first = await this.permitOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', first.projectId);
    await this.refresh(scoped, first.projectId);
    const p = await this.permitOr404(scoped, id);
    const legal = await scoped.legalCheckResult.findMany({ where: { entityType: 'WorkPermit', entityId: id }, orderBy: { checkedAt: 'asc' } });
    return { ...this.out(p, me), kiemTraPhapLy: legal.map((r) => ({ maQuyTac: r.ruleCode, phienBan: r.ruleVersion, ketQua: r.outcome, noiDung: r.message, luc: r.checkedAt })) };
  }

  /** Xem trước cảnh báo khi cấp (người cấp xem trước khi bấm cấp). Không ghi gì. */
  @Get('an-toan/giay-phep/:id/kiem-tra-cap')
  async preview(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const p = await this.permitOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', p.projectId);
    const workType = await this.workTypeOf(p.workTypeId);
    const result = await this.issueChecks(scoped, p, workType, me.userId, new Date());
    return { canhBao: result.canhBao, coCanhBao: result.canhBao.length > 0, ketQuaPhapLy: result.checks.map((c) => ({ maQuyTac: c.ruleCode, ketQua: c.outcome, noiDung: c.message })) };
  }

  // ---------------------------------------------------------------- Lập, sửa, gửi, hủy

  @Post('du-an/:projectId/an-toan/giay-phep')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', projectId);
    const input = parseInput(Content, body);
    const data = await this.contentData(scoped, projectId, input);
    try {
      const row = await scoped.$transaction(async (tx) => {
        const seq = ((await tx.workPermit.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const r = await tx.workPermit.create({ data: { projectId, seq, number: numberOfPermit(seq), createdById: me.userId, ...data }, include: WITH_EXT });
        await writeAudit(tx, { entityType: 'WorkPermit', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
        return r;
      });
      return this.out(row, me);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Số giấy phép vừa được cấp cho người khác, hãy gửi lại.');
      throw error;
    }
  }

  /** Sửa: chỉ người đề nghị, khi còn NHAP. */
  @Put('an-toan/giay-phep/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được giấy phép nháp.');
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người đề nghị sửa được giấy phép.');
    const input = parseInput(Content, body);
    const data = await this.contentData(scoped, before.projectId, input);
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.workPermit.update({ where: { id }, data, include: WITH_EXT });
      await writeAudit(tx, { entityType: 'WorkPermit', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
      return r;
    });
    return this.out(after, me);
  }

  /** Gửi đề nghị cấp: kiểm lại thời hạn và phân tích rủi ro đã duyệt (khi loại việc cần và cấu hình bật — kiểm thử M23 số 5). */
  @Post('an-toan/giay-phep/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không gửi được.`);
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người đề nghị gửi được giấy phép.');
    const [workType, config] = await Promise.all([this.workTypeOf(before.workTypeId), safetyConfig(this.prisma)]);
    const problems = await this.readinessProblems(scoped, before, workType, config, new Date());
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.workPermit.update({ where: { id }, data: { status: 'CHO_CAP', submittedAt: new Date() }, include: WITH_EXT });
      await writeAudit(tx, { entityType: 'WorkPermit', entityId: id, action: 'GUI', projectId: before.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'CHO_CAP' } });
      return r;
    });
    return this.out(after, me);
  }

  @Post('an-toan/giay-phep/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', before.projectId);
    if (before.status !== 'NHAP' && before.status !== 'CHO_CAP') throw new ConflictException('Chỉ hủy được giấy phép nháp hoặc đang chờ cấp.');
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người đề nghị hủy được giấy phép.');
    return this.transition(scoped, me, before, 'HUY', { status: 'HUY', cancelledAt: new Date() });
  }

  // ---------------------------------------------------------------- Cấp, từ chối

  @Post('an-toan/giay-phep/:id/cap')
  async issue(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    const workType = await this.workTypeOf(before.workTypeId);
    this.requireIssuer(me, before, workType);
    if (before.status !== 'CHO_CAP') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không cấp được.`);
    requireDifferentApprover(before.createdById, me.userId);
    const input = parseInput(IssueInput, body ?? {});
    const now = new Date();
    const config = await safetyConfig(this.prisma);
    const problems = await this.readinessProblems(scoped, before, workType, config, now);
    if (before.validTo <= now) problems.push('Giờ kết thúc hiệu lực đã qua — lập giấy phép mới.');
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });

    const result = await this.issueChecks(scoped, before, workType, me.userId, now);
    const reason = input.lyDo?.trim() || null;
    if (result.canhBao.length && !(input.daXemCanhBao && reason)) {
      // Không phải chặn pháp lý: mọi kiểm đều chỉ cảnh báo; người cấp phải xác nhận đã xem kèm lý do (docs/56 mục 4.3).
      throw new BadRequestException({
        message: 'Có cảnh báo khi cấp. Bấm "Đã xem cảnh báo, vẫn cấp" và ghi lý do nếu vẫn cấp.',
        canXacNhan: true,
        canhBao: result.canhBao,
      });
    }
    const snapshot = {
      luc: now.toISOString(),
      canhBao: result.canhBao,
      ketQuaPhapLy: result.checks.map((c) => ({ maQuyTac: c.ruleCode, phienBan: c.rule?.version ?? null, ketQua: c.outcome, noiDung: c.message })),
    };
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.workPermit.update({
        where: { id },
        data: {
          status: 'DA_CAP', issuedById: me.userId, issuedAt: now, issueChecks: snapshot, issueOverrideReason: result.canhBao.length ? reason : null,
          handledStopOrderIds: [...new Set([...before.handledStopOrderIds, ...result.activeStopOrderIds])],
        },
        include: WITH_EXT,
      });
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'WorkPermit', entityId: id }, result.checks, me.userId);
      await writeAudit(tx, { entityType: 'WorkPermit', entityId: id, action: 'CAP', projectId: before.projectId, userId: me.userId, before: { trangThai: 'CHO_CAP' }, after: { trangThai: 'DA_CAP', canhBao: result.canhBao.length, lyDo: reason } });
      return r;
    });
    return this.out(after, me);
  }

  @Post('an-toan/giay-phep/:id/tu-choi')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    this.requireIssuer(me, before, await this.workTypeOf(before.workTypeId));
    if (before.status !== 'CHO_CAP') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không từ chối được.`);
    const input = parseInput(ReasonInput, body);
    return this.transition(scoped, me, before, 'TU_CHOI', { status: 'TU_CHOI', rejectedById: me.userId, rejectedAt: new Date(), rejectReason: input.lyDo }, input.lyDo);
  }

  // ---------------------------------------------------------------- Tạm dừng, mở lại, gia hạn, đóng

  @Post('an-toan/giay-phep/:id/tam-dung')
  async pause(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    this.requireIssuer(me, before, await this.workTypeOf(before.workTypeId));
    if (before.status !== 'DA_CAP') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không tạm dừng được.`);
    const input = parseInput(ReasonInput, body);
    await scoped.$transaction((tx) => pausePermit(tx, before, input.lyDo, me.userId));
    return this.out(await this.permitOr404(scoped, id), me);
  }

  /** Mở lại sau tạm dừng: người cấp ghi lý do; quá giờ hiệu lực thì không mở lại được (lập giấy phép mới). */
  @Post('an-toan/giay-phep/:id/mo-lai')
  async reopen(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    this.requireIssuer(me, before, await this.workTypeOf(before.workTypeId));
    if (before.status !== 'TAM_DUNG') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không mở lại được.`);
    const input = parseInput(ReasonInput, body);
    if (effectiveEnd(before.validTo, before.extensions) <= new Date()) throw new ConflictException('Giấy phép đã quá giờ hiệu lực, không mở lại được — lập giấy phép mới.');
    const out = await this.transition(scoped, me, before, 'MO_LAI', { status: 'DA_CAP', reopenedById: me.userId, reopenedAt: new Date(), reopenReason: input.lyDo }, input.lyDo);
    // Lệnh dừng vẫn còn hiệu lực ở hạng mục: chỉ cảnh báo (người cấp đã ghi lý do mở lại).
    const stops = await this.coveringStopOrders(scoped, before);
    return { ...out, canhBao: stops.map((s) => `Hạng mục vẫn có lệnh dừng thi công đang hiệu lực: ${s.reason} (PL-08, chỉ cảnh báo).`) };
  }

  /** Gia hạn: bản ghi WorkPermitExtension (giờ mới, lý do, người duyệt) — giờ gốc trên giấy phép giữ nguyên (kiểm thử M23 số 5). */
  @Post('an-toan/giay-phep/:id/gia-han')
  async extend(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    const workType = await this.workTypeOf(before.workTypeId);
    this.requireIssuer(me, before, workType);
    if (before.status !== 'DA_CAP') throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không gia hạn được.`);
    const input = parseInput(ExtendInput, body);
    const config = await safetyConfig(this.prisma);
    const currentEnd = effectiveEnd(before.validTo, before.extensions);
    const problem = extensionProblem(currentEnd, input.denGio, permitMaxHours(workType, config));
    if (problem) throw new BadRequestException(problem);
    await scoped.$transaction(async (tx) => {
      const e = await tx.workPermitExtension.create({ data: { projectId: before.projectId, permitId: id, previousTo: currentEnd, newTo: input.denGio, reason: input.lyDo, approvedById: me.userId } });
      await writeAudit(tx, { entityType: 'WorkPermit', entityId: id, action: 'GIA_HAN', projectId: before.projectId, userId: me.userId, before: { hieuLucDen: currentEnd }, after: { hieuLucDen: e.newTo, lyDo: e.reason } });
    });
    return this.out(await this.permitOr404(scoped, id), me);
  }

  /** Đóng: người giám sát tại chỗ hoặc người cấp, xác nhận hiện trường đã an toàn, đã thu dọn. */
  @Post('an-toan/giay-phep/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.permitOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', before.projectId);
    if (!['DA_CAP', 'TAM_DUNG', 'HET_HAN'].includes(before.status)) throw new ConflictException(`Giấy phép đang ở trạng thái ${before.status}, không đóng được.`);
    if (me.userId !== before.supervisorUserId && me.userId !== before.issuedById) throw new ForbiddenException('Chỉ người giám sát tại chỗ hoặc người cấp đóng được giấy phép.');
    const input = parseInput(CloseInput, body);
    return this.transition(scoped, me, before, 'DONG', { status: 'DONG', closedById: me.userId, closedAt: new Date(), closeNote: input.ghiChu || null, siteSafeConfirmed: true });
  }

  // ---------------------------------------------------------------- Phần trong

  private requireIssuer(me: UserContext, p: { projectId: string }, workType: HazardousWorkType) {
    requirePermission(me, 'GIAY_PHEP_CAP', p.projectId);
    if (workType.issuerRoles.length && !hasRoleAt(me, workType.issuerRoles, p.projectId)) {
      throw new ForbiddenException(`Loại việc "${workType.name}" chỉ người có vai trò ${workType.issuerRoles.join(', ')} được cấp, tạm dừng, mở lại, gia hạn giấy phép.`);
    }
  }

  private async transition(scoped: ScopedPrisma, me: UserContext, before: PermitRow, action: string, data: Prisma.WorkPermitUncheckedUpdateInput, reason?: string) {
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.workPermit.update({ where: { id: before.id }, data, include: WITH_EXT });
      await writeAudit(tx, { entityType: 'WorkPermit', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: r.status, ...(reason ? { lyDo: reason } : {}) } });
      return r;
    });
    return this.out(after, me);
  }

  /** Hết hạn và tạm dừng theo lệnh dừng mới — chạy khi đọc, trong lớp lọc phạm vi của người xem. */
  private async refresh(scoped: ScopedPrisma, projectId: string) {
    await expirePermits(scoped, new Date(), projectId);
    await pausePermitsForStopOrders(scoped, projectId, null);
  }

  private async workTypeOf(id: string): Promise<HazardousWorkType> {
    const w = await this.prisma.hazardousWorkType.findUnique({ where: { id } });
    if (!w) throw new BadRequestException('Loại việc nguy hiểm không có trong danh mục.');
    return w;
  }

  /** Điều kiện để gửi và cấp: thời hạn tối đa, phân tích rủi ro đã duyệt còn hiệu lực (khi loại việc cần và cấu hình bật). */
  private async readinessProblems(scoped: ScopedPrisma, p: WorkPermit, workType: HazardousWorkType, config: SafetyConfig, now: Date): Promise<string[]> {
    const out: string[] = [];
    const v = validityProblem(p.validFrom, p.validTo, permitMaxHours(workType, config));
    if (v) out.push(v);
    if (workType.needsJha && config.giayPhepCanPhanTichDaDuyet) {
      const jha = p.jhaId ? await scoped.jobHazardAnalysis.findUnique({ where: { id: p.jhaId }, select: { projectId: true, status: true, fromDate: true, toDate: true } }) : null;
      const day = vietnamDay(p.validFrom > now ? p.validFrom : now);
      if (!jha || jha.projectId !== p.projectId || !jhaUsableOn(jha, day)) out.push(`Loại việc "${workType.name}" cần phân tích rủi ro đã duyệt còn hiệu lực (cấu hình an toàn) — chưa chọn hoặc phân tích chưa duyệt, đã hết hiệu lực.`);
    }
    return out;
  }

  private async coveringStopOrders(db: ScopedPrisma, p: { projectId: string; wbsNodeId: string | null }) {
    const orders = await db.stopWorkOrder.findMany({ where: { projectId: p.projectId, status: 'DANG_DUNG' }, select: { id: true, wbsNodeId: true, reason: true } });
    if (!orders.length) return [];
    const nodes = await db.wbsNode.findMany({ where: { projectId: p.projectId }, select: { id: true, parentId: true } });
    const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
    return orders.filter((o) => stopOrderCovers(o, p.wbsNodeId, parentOf));
  }

  /**
   * Kiểm khi cấp (docs/56 mục 4.3; kiểm thử M23 số 6). Tất cả chỉ cảnh báo; kết quả theo quy tắc pháp lý (PL-67, PL-54, PL-11, PL-08,
   * PL-68) trả về để ghi LegalCheckResult (mã và phiên bản quy tắc). Danh mục kiểm "không đạt" và chồng giờ là kiểm nội bộ.
   */
  private async issueChecks(scoped: ScopedPrisma, p: PermitRow, workType: HazardousWorkType, issuerId: string, now: Date) {
    const canhBao: IssueWarning[] = [];
    const checks: RuleCheck[] = [];
    const today = vietnamDay(now);
    const endDay = vietnamDay(effectiveEnd(p.validTo, p.extensions));
    const ctx = { date: today, fundingSource: null };
    const [pl08, pl11, pl54, pl67, pl68] = await Promise.all([
      this.rules.findRule(PL08_SAFETY_CODE, ctx), this.rules.findRule(PL11_CODE, ctx), this.rules.findRule(PL54_CODE, ctx), this.rules.findRule(PL67_CODE, ctx), this.rules.findRule(PL68_CODE, ctx),
    ]);
    const warn = (ma: string, noiDung: string, mau: 'DO' | 'VANG' = 'VANG') => canhBao.push({ ma, noiDung, mau });
    const machineLines = machinesOf(p);
    const operatorIds = machineLines.map((m) => m.nguoiVanHanhId).filter((v): v is string => Boolean(v));
    const [workers, employees, machines, equipment] = await Promise.all([
      this.prisma.worker.findMany({ where: { id: { in: [...new Set([...p.workerIds, ...operatorIds])] } }, select: { id: true, fullName: true, employeeId: true } }),
      p.employeeIds.length ? this.prisma.employee.findMany({ where: { id: { in: p.employeeIds } }, select: { id: true, fullName: true } }) : [],
      machineLines.length ? this.prisma.machine.findMany({ where: { id: { in: machineLines.map((m) => m.mayId) } }, select: { id: true, code: true, name: true, machineType: true, requiresInspection: true } }) : [],
      p.equipmentIds.length ? scoped.equipment.findMany({ where: { id: { in: p.equipmentIds } }, select: { id: true, code: true, name: true, requiresInspection: true } }) : [],
    ]);
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const employeeIdsAll = [...new Set([...p.employeeIds, ...workers.map((w) => w.employeeId).filter((v): v is string => Boolean(v))])];
    // M23-6: chứng chỉ, thẻ ghi theo công nhân (không có hồ sơ nhân viên) cũng tính.
    const workerIdsAll = workers.map((w) => w.id);
    const certs = employeeIdsAll.length || workerIdsAll.length
      ? await this.prisma.employeeCertificate.findMany({ where: { OR: [{ employeeId: { in: employeeIdsAll } }, { workerId: { in: workerIdsAll } }] }, select: { employeeId: true, workerId: true, certType: true, machineType: true, number: true, expiryDate: true } })
      : [];
    const certsOf = (employeeId: string | null, workerId: string | null = null) => certs.filter((c) => (employeeId !== null && c.employeeId === employeeId) || (workerId !== null && c.workerId === workerId));

    // PL-67: chứng chỉ, thẻ, huấn luyện loại việc yêu cầu (đề xuất, CHUA-DOI-CHIEU). Loại việc không yêu cầu loại nào thì không xét.
    if (workType.requiredCertTypes.length) {
      const people = [
        ...p.workerIds.map((id) => ({ ten: workerOf.get(id)?.fullName ?? 'Công nhân', employeeId: workerOf.get(id)?.employeeId ?? null, workerId: id as string | null, chiTiet: { congNhanId: id } })),
        ...employees.map((e) => ({ ten: e.fullName, employeeId: e.id, workerId: null, chiTiet: { nhanVienId: e.id } })),
      ];
      for (const person of people) {
        const problems = certificateProblems(workType.requiredCertTypes, certsOf(person.employeeId, person.workerId), endDay);
        if (problems.length) {
          const text = `${person.ten}: ${problems.join('; ')} (PL-67, chỉ cảnh báo).`;
          warn('PL-67', text);
          checks.push(checkResult(PL67_CODE, pl67, true, text, person.chiTiet));
        } else checks.push(checkResult(PL67_CODE, pl67, false, `${person.ten}: đủ chứng chỉ/thẻ loại việc yêu cầu.`, person.chiTiet));
      }
    }

    // PL-54: người vận hành máy có chứng chỉ loại máy còn hạn (chứng chỉ ở hồ sơ công nhân và hồ sơ nhân viên đã nối).
    for (const line of machineLines) {
      const m = machines.find((x) => x.id === line.mayId);
      const op = line.nguoiVanHanhId ? workerOf.get(line.nguoiVanHanhId) : undefined;
      if (!m || !op) continue;
      // M23-6b: một nguồn — bảng chứng chỉ chung (theo công nhân và hồ sơ nhân viên đã nối); Worker.certificates đã chuyển về đây.
      const all = certsOf(op.employeeId, op.id).filter((c) => c.machineType).map((c) => ({ loaiMay: c.machineType!, so: c.number, hetHan: c.expiryDate ? c.expiryDate.toISOString().slice(0, 10) : null }));
      const problem = operatorCertificateProblem(all, m.machineType, endDay);
      const details = { mayId: m.id, congNhanId: op.id };
      if (problem) {
        const text = `${op.fullName} vận hành máy ${m.code}: ${problem} (PL-54, chỉ cảnh báo).`;
        warn('PL-54', text);
        checks.push(checkResult(PL54_CODE, pl54, true, text, details));
      } else checks.push(checkResult(PL54_CODE, pl54, false, `${op.fullName} có chứng chỉ vận hành loại máy ${m.machineType}.`, details));
    }

    // PL-11: thiết bị, máy hết hạn kiểm định hoặc kiểm định không đạt (đọc của M7/M13) — khi loại việc cần thiết bị còn kiểm định.
    if (workType.needsInspectedEquipment) {
      const machineIds = machines.map((m) => m.id);
      const inspections = equipment.length || machineIds.length
        ? await this.prisma.equipmentInspection.findMany({ where: { OR: [{ equipmentId: { in: equipment.map((e) => e.id) } }, { machineId: { in: machineIds } }] } })
        : [];
      const items = [
        ...equipment.map((e) => ({ ten: `Thiết bị ${e.code} – ${e.name}`, requiresInspection: e.requiresInspection, list: inspections.filter((i) => i.equipmentId === e.id), chiTiet: { thietBiId: e.id } })),
        ...machines.map((m) => ({ ten: `Máy ${m.code} – ${m.name}`, requiresInspection: m.requiresInspection, list: inspections.filter((i) => i.machineId === m.id), chiTiet: { mayId: m.id } })),
      ];
      for (const it of items) {
        if (!it.requiresInspection) continue;
        const e = equipmentEligibility(it, it.list, endDay);
        if (!e.duDieuKienSuDung) {
          const text = `${it.ten}: ${e.lyDo.join(' ')} (PL-11, chỉ cảnh báo).`;
          warn('PL-11', text);
          checks.push(checkResult(PL11_CODE, pl11, true, text, it.chiTiet));
        } else checks.push(checkResult(PL11_CODE, pl11, false, `${it.ten}: còn hạn kiểm định.`, it.chiTiet));
      }
    }

    // PL-08: người làm chưa phổ biến nội quy dự án; lệnh dừng thi công đang hiệu lực phủ hạng mục (cảnh báo đỏ).
    if (p.workerIds.length) {
      const inducted = await inductedWorkerIds(this.prisma, p.projectId, p.workerIds);
      for (const id of p.workerIds) {
        const name = workerOf.get(id)?.fullName ?? 'Công nhân';
        if (!inducted.has(id)) {
          const text = `${name} chưa được phổ biến nội quy công trường của dự án (PL-08, chỉ cảnh báo).`;
          warn('PL-08', text);
          checks.push(checkResult(PL08_SAFETY_CODE, pl08, true, text, { congNhanId: id }));
        }
      }
    }
    const stops = await this.coveringStopOrders(scoped, p);
    for (const s of stops) {
      const text = `Hạng mục đang có lệnh dừng thi công: ${s.reason} (PL-08, chỉ cảnh báo).`;
      warn('PL-08', text, 'DO');
      checks.push(checkResult(PL08_SAFETY_CODE, pl08, true, text, { lenhDungId: s.id }));
    }
    if (!stops.length) checks.push(checkResult(PL08_SAFETY_CODE, pl08, false, 'Không có lệnh dừng thi công đang hiệu lực phủ hạng mục.'));

    // Danh mục kiểm trước khi làm: mục "không đạt" (kiểm nội bộ).
    for (const item of failedPreChecks(preChecksOf(p))) warn('KIEM_TRA_TRUOC', `Mục kiểm trước khi làm không đạt: ${item.muc}${item.ghiChu ? ` (${item.ghiChu})` : ''}.`);

    // PL-68: loại việc có cờ "yêu cầu nghiêm ngặt" (pháp chế đặt) mà người cấp không phải người phụ trách an toàn của dự án.
    if (workType.strictRegulated) {
      const keys = await scoped.keyPersonnel.findMany({ where: { projectId: p.projectId, role: 'PHU_TRACH_AN_TOAN', userId: issuerId }, select: { fromDate: true, toDate: true } });
      const isOfficer = keys.some((k) => keyPersonActiveOn(k, today));
      if (!isOfficer) {
        const text = `Loại việc "${workType.name}" thuộc danh mục yêu cầu nghiêm ngặt mà người cấp không phải người phụ trách an toàn của dự án (PL-68, chỉ cảnh báo).`;
        warn('PL-68', text);
      }
      checks.push(checkResult(PL68_CODE, pl68, !isOfficer, isOfficer ? 'Người cấp là người phụ trách an toàn của dự án.' : `Người cấp không phải người phụ trách an toàn của dự án (loại việc "${workType.name}").`, { nguoiCapId: issuerId }));
    }

    // Hai giấy phép cùng loại, cùng vị trí, chồng giờ (kiểm nội bộ).
    const others = await scoped.workPermit.findMany({
      where: { projectId: p.projectId, id: { not: p.id }, workTypeId: p.workTypeId, status: { in: [...PERMIT_LIVE_STATUSES] } },
      include: WITH_EXT,
    });
    const mine = { workTypeId: p.workTypeId, location: p.location, from: p.validFrom, to: effectiveEnd(p.validTo, p.extensions) };
    for (const o of others) {
      if (permitsOverlap(mine, { workTypeId: o.workTypeId, location: o.location, from: o.validFrom, to: effectiveEnd(o.validTo, o.extensions) })) {
        warn('CHONG_GIO', `Giấy phép ${o.number} cùng loại việc, cùng vị trí "${o.location}" chồng giờ với giấy phép này.`);
      }
    }
    return { canhBao, checks, activeStopOrderIds: stops.map((s) => s.id) };
  }

  private async contentData(scoped: ScopedPrisma, projectId: string, input: ContentInput) {
    const workType = await this.prisma.hazardousWorkType.findUnique({ where: { id: input.loaiViecId } });
    if (!workType || !workType.active) throw new BadRequestException('Loại việc nguy hiểm không có trong danh mục (hoặc đã ngừng dùng).');
    if (!workType.needsPermit) throw new BadRequestException(`Loại việc "${workType.name}" không cần giấy phép làm việc.`);
    const config = await safetyConfig(this.prisma);
    const errors: string[] = [];
    const v = validityProblem(input.tuGio, input.denGio, permitMaxHours(workType, config));
    if (v) errors.push(v);
    if (input.phanTichId) {
      const j = await scoped.jobHazardAnalysis.findUnique({ where: { id: input.phanTichId }, select: { projectId: true, status: true, fromDate: true, toDate: true } });
      if (!j || j.projectId !== projectId) errors.push('Phân tích rủi ro không thuộc dự án.');
      // docs/56 mục 4.2: giấy phép mới không chọn được phân tích đã hết hiệu lực.
      else if (j.status === 'HET_HIEU_LUC' || j.status === 'TRA_LAI' || (j.status === 'DA_DUYET' && !jhaUsableOn(j, vietnamDay(input.tuGio)))) errors.push('Phân tích rủi ro đã hết hiệu lực hoặc bị trả lại, không chọn được.');
    }
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) errors.push('Hạng mục không thuộc dự án.');
    }
    const workerIds = input.congNhanIds ?? [];
    const employeeIds = input.nhanVienIds ?? [];
    const equipmentIds = input.thietBiIds ?? [];
    const machines = input.may ?? [];
    const operatorIds = [...new Set(machines.map((m) => m.nguoiVanHanhId).filter((x): x is string => Boolean(x)))];
    const [crew, partner, workers, employees, supervisor, equipment, machineCount, operators] = await Promise.all([
      input.toDoiId ? this.prisma.crew.findUnique({ where: { id: input.toDoiId }, select: { id: true } }) : true,
      input.thauPhuId ? this.prisma.partner.findUnique({ where: { id: input.thauPhuId }, select: { id: true } }) : true,
      workerIds.length ? this.prisma.worker.count({ where: { id: { in: workerIds } } }) : 0,
      employeeIds.length ? this.prisma.employee.count({ where: { id: { in: employeeIds } } }) : 0,
      input.giamSatId ? this.prisma.user.findUnique({ where: { id: input.giamSatId }, select: { id: true } }) : true,
      equipmentIds.length ? scoped.equipment.count({ where: { id: { in: equipmentIds }, projectId } }) : 0,
      machines.length ? this.prisma.machine.count({ where: { id: { in: machines.map((m) => m.mayId) } } }) : 0,
      operatorIds.length ? this.prisma.worker.count({ where: { id: { in: operatorIds } } }) : 0,
    ]);
    if (!crew) errors.push('Tổ đội không tồn tại.');
    if (!partner) errors.push('Thầu phụ không tồn tại.');
    if (workers !== workerIds.length) errors.push('Có công nhân không tồn tại.');
    if (employees !== employeeIds.length) errors.push('Có nhân viên không tồn tại.');
    if (!supervisor) errors.push('Người giám sát tại chỗ không tồn tại.');
    if (equipment !== equipmentIds.length) errors.push('Có thiết bị không thuộc dự án.');
    if (machineCount !== machines.length) errors.push('Có máy thi công không tồn tại.');
    if (operators !== operatorIds.length) errors.push('Có người vận hành máy không tồn tại.');
    if (errors.length) throw new BadRequestException({ message: errors.join(' '), loi: errors });
    return {
      workTypeId: input.loaiViecId, jhaId: input.phanTichId ?? null, location: input.viTri, wbsNodeId: input.hangMucId ?? null, validFrom: input.tuGio, validTo: input.denGio,
      crewId: input.toDoiId ?? null, partnerId: input.thauPhuId ?? null, workerIds, employeeIds, supervisorUserId: input.giamSatId ?? null, equipmentIds,
      machines: machines.map((m) => ({ mayId: m.mayId, nguoiVanHanhId: m.nguoiVanHanhId ?? null })),
      preChecks: (input.kiemTraTruoc ?? []).map((c) => ({ muc: c.muc, ketQua: c.ketQua, ghiChu: c.ghiChu || null, anhIds: c.anhIds ?? [] })),
      note: input.ghiChu || null,
    };
  }

  private out(p: PermitRow, me: UserContext) {
    const end = effectiveEnd(p.validTo, p.extensions);
    const issuer = can(me, 'GIAY_PHEP_CAP', p.projectId);
    return {
      id: p.id, duAnId: p.projectId, so: p.number, loaiViecId: p.workTypeId, phanTichId: p.jhaId, viTri: p.location, hangMucId: p.wbsNodeId,
      tuGio: p.validFrom, denGio: p.validTo, hieuLucDen: end, daGiaHan: p.extensions.length > 0,
      toDoiId: p.crewId, thauPhuId: p.partnerId, congNhanIds: p.workerIds, nhanVienIds: p.employeeIds, giamSatId: p.supervisorUserId, thietBiIds: p.equipmentIds,
      may: machinesOf(p), kiemTraTruoc: preChecksOf(p), ghiChu: p.note, trangThai: p.status,
      nguoiDeNghiId: p.createdById, guiLuc: p.submittedAt, nguoiCapId: p.issuedById, capLuc: p.issuedAt, canhBaoKhiCap: p.issueChecks ?? null, lyDoVanCap: p.issueOverrideReason,
      nguoiTuChoiId: p.rejectedById, lyDoTuChoi: p.rejectReason, tamDungLuc: p.pausedAt, lyDoTamDung: p.pauseReason, moLaiLuc: p.reopenedAt, lyDoMoLai: p.reopenReason,
      nguoiDongId: p.closedById, dongLuc: p.closedAt, ghiChuDong: p.closeNote, hienTruongAnToan: p.siteSafeConfirmed, hetHanLuc: p.expiredAt, huyLuc: p.cancelledAt,
      giaHan: p.extensions.map((e) => ({ id: e.id, tuGio: e.previousTo, denGio: e.newTo, lyDo: e.reason, nguoiDuyetId: e.approvedById, luc: e.createdAt })),
      suaDuoc: p.status === 'NHAP' && p.createdById === me.userId,
      capDuoc: p.status === 'CHO_CAP' && issuer && p.createdById !== me.userId,
      dongDuoc: ['DA_CAP', 'TAM_DUNG', 'HET_HAN'].includes(p.status) && (me.userId === p.supervisorUserId || me.userId === p.issuedById),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async permitOr404(scoped: ScopedPrisma, id: string): Promise<PermitRow> {
    const p = zUuid.safeParse(id).success ? await scoped.workPermit.findUnique({ where: { id }, include: WITH_EXT }) : null;
    if (!p) throw new NotFoundException('Không tìm thấy giấy phép làm việc.');
    return p;
  }
}
