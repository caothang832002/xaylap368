// M23-3 (docs/56 mục 3.3, 4.2, 5; kiểm thử M23 số 4): phân tích rủi ro công việc — API.
// - Số PTR-0001 theo dự án; bước công việc chấm điểm theo ma trận `anToan` (công cụ nội bộ, không phải quy định).
// - Gửi duyệt: phải có bước; bước có mối nguy mà thiếu biện pháp thì không gửi được (lỗi theo dòng, tiếng Việt).
// - Rủi ro còn lại từ ngưỡng cấu hình trở lên: người duyệt phải có vai trò cấp cao hơn (cấu hình `vaiTroDuyetCapCao`, mặc định giám đốc
//   dự án) — luồng duyệt nội bộ. Người lập không tự duyệt (IAM-02).
// - Sửa bản đã duyệt = phiên bản mới, duyệt lại; bản mới được duyệt thì bản cũ HET_HIEU_LUC. Hết "đến ngày" → HET_HIEU_LUC.
// - Mẫu dùng lại cấp công ty (JhaTemplate): lưu một phân tích thành mẫu (AN_TOAN_CAU_HINH), lập mới từ mẫu thì chép các bước.
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser). Giấy phép làm việc: việc M23-3b.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { JhaStep, JobHazardAnalysis } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { RISK_LEVEL_LABELS, safetyConfig, type RiskLevel, type SafetyConfig } from './safety-config.js';
import { hasRoleAt, needsSeniorApproval, numberOfJha, residualMax, stepRisk, stepScoreProblems, submitProblems, type JhaStepLike } from './safety-jha-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zLevel = z.number().int('Bậc phải là số nguyên.').min(1).max(10);
const StepInput = z
  .object({
    buoc: z.string().trim().min(1, 'Bước công việc không được để trống.').max(1000),
    moiNguyIds: z.array(zUuid).max(30).optional(),
    moiNguyKhac: zText(1000),
    khaNangTruoc: zLevel,
    hauQuaTruoc: zLevel,
    bienPhap: z.array(z.string().trim().min(1).max(1000)).max(30).optional(),
    khaNangSau: zLevel.nullable().optional(),
    hauQuaSau: zLevel.nullable().optional(),
    nguoiChiuTrachNhiem: zText(200),
  })
  .strict();
type StepInputT = z.infer<typeof StepInput>;
const Header = {
  loaiViecId: zUuid,
  hangMucId: zUuid.nullable().optional(),
  moTa: z.string().trim().min(1, 'Phải mô tả công việc.').max(5000),
  tuNgay: zDate,
  denNgay: zDate,
  toDoiId: zUuid.nullable().optional(),
  thauPhuId: zUuid.nullable().optional(),
};
const datesOk = (v: { tuNgay: Date; denNgay: Date }) => v.tuNgay <= v.denNgay;
const DATE_MSG = { message: 'Từ ngày phải trước hoặc bằng đến ngày.', path: ['denNgay'] };
const CreateInput = z.object({ ...Header, mauId: zUuid.optional(), cacBuoc: z.array(StepInput).max(100).optional() }).strict().refine(datesOk, DATE_MSG);
const UpdateInput = z.object({ ...Header, cacBuoc: z.array(StepInput).max(100) }).strict().refine(datesOk, DATE_MSG);
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) }).strict();
const TemplateInput = z.object({
  ma: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.'),
  ten: z.string().trim().min(1).max(300),
}).strict();
const TemplatePatch = z.object({ ten: z.string().trim().min(1).max(300).optional(), dangDung: z.boolean().optional() }).strict();
/** Bước lưu trong mẫu (JSON) — cùng dạng với đầu vào. */
const TemplateSteps = z.array(StepInput);

type JhaRow = JobHazardAnalysis & { steps: JhaStep[] };
const WITH_STEPS = { steps: { orderBy: { sortOrder: 'asc' } } } as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

const toStepLike = (s: StepInputT): JhaStepLike => ({
  step: s.buoc, hazardIds: s.moiNguyIds ?? [], hazardText: s.moiNguyKhac || null, likelihoodBefore: s.khaNangTruoc, consequenceBefore: s.hauQuaTruoc,
  controls: s.bienPhap ?? [], likelihoodAfter: s.khaNangSau ?? null, consequenceAfter: s.hauQuaSau ?? null,
});
const fromRow = (s: JhaStep): StepInputT => ({
  buoc: s.step, moiNguyIds: s.hazardIds, moiNguyKhac: s.hazardText, khaNangTruoc: s.likelihoodBefore, hauQuaTruoc: s.consequenceBefore, bienPhap: s.controls,
  khaNangSau: s.likelihoodAfter, hauQuaSau: s.consequenceAfter, nguoiChiuTrachNhiem: s.responsible,
});

@Controller()
export class SafetyJhaController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Danh sách, chi tiết

  @Get('du-an/:projectId/an-toan/phan-tich-rui-ro')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tatCaPhienBan') allVersions?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    await this.expireOverdue(scoped, projectId);
    const config = await safetyConfig(this.prisma);
    const rows = await scoped.jobHazardAnalysis.findMany({ where: { projectId }, include: WITH_STEPS, orderBy: [{ seq: 'desc' }, { version: 'desc' }] });
    const shown = allVersions === '1' ? rows : this.current(rows);
    return shown.filter((r) => !status || r.status === status).map((r) => this.out(r, config, me));
  }

  @Get('an-toan/phan-tich-rui-ro/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const first = await this.jhaOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', first.projectId);
    await this.expireOverdue(scoped, first.projectId);
    const j = await this.jhaOr404(scoped, id);
    const config = await safetyConfig(this.prisma);
    const versions = await scoped.jobHazardAnalysis.findMany({ where: { projectId: j.projectId, seq: j.seq }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, approvedAt: true } });
    return { ...this.out(j, config, me), phienBan: versions.map((v) => ({ id: v.id, phienBan: v.version, trangThai: v.status, duyetLuc: v.approvedAt })) };
  }

  // ---------------------------------------------------------------- Lập, sửa, gửi, duyệt, trả lại, phiên bản mới

  @Post('du-an/:projectId/an-toan/phan-tich-rui-ro')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', projectId);
    const input = parseInput(CreateInput, body);
    const config = await safetyConfig(this.prisma);
    let steps = input.cacBuoc;
    let templateId: string | null = null;
    if (input.mauId) {
      const tpl = await this.prisma.jhaTemplate.findUnique({ where: { id: input.mauId } });
      if (!tpl || !tpl.active) throw new BadRequestException('Không tìm thấy mẫu phân tích rủi ro (hoặc mẫu đã ngừng dùng).');
      templateId = tpl.id;
      if (!steps) {
        const parsed = TemplateSteps.safeParse(tpl.steps);
        steps = parsed.success ? parsed.data : [];
      }
    }
    const data = await this.headerData(scoped, projectId, input, config, steps ?? []);
    try {
      const row = await scoped.$transaction(async (tx) => {
        const seq = ((await tx.jobHazardAnalysis.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const r = await tx.jobHazardAnalysis.create({
          data: { projectId, seq, number: numberOfJha(seq), version: 1, templateId, createdById: me.userId, ...data.header, steps: { create: data.steps.map((s) => ({ ...s, projectId })) } },
          include: WITH_STEPS,
        });
        await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
        return r;
      });
      return this.out(row, config, me);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Số phân tích vừa được cấp cho người khác, hãy gửi lại.');
      throw error;
    }
  }

  /** Sửa: chỉ người lập, khi NHAP hoặc TRA_LAI (sửa xong trở lại NHAP). Thay toàn bộ bước. */
  @Put('an-toan/phan-tich-rui-ro/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.jhaOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', before.projectId);
    if (before.status !== 'NHAP' && before.status !== 'TRA_LAI') throw new ConflictException('Chỉ sửa được bản nháp hoặc bản bị trả lại. Bản đã duyệt muốn sửa thì lập phiên bản mới.');
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập sửa được phân tích rủi ro.');
    const input = parseInput(UpdateInput, body);
    const config = await safetyConfig(this.prisma);
    const data = await this.headerData(scoped, before.projectId, input, config, input.cacBuoc);
    const after = await scoped.$transaction(async (tx) => {
      await tx.jhaStep.deleteMany({ where: { jhaId: id } });
      const r = await tx.jobHazardAnalysis.update({
        where: { id },
        data: { ...data.header, status: 'NHAP', steps: { create: data.steps.map((s) => ({ ...s, projectId: before.projectId })) } },
        include: WITH_STEPS,
      });
      await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
      return r;
    });
    return this.out(after, config, me);
  }

  /** Gửi duyệt: kiểm theo dòng; chốt mức rủi ro còn lại và việc có cần người duyệt cấp cao hơn (theo cấu hình lúc gửi). */
  @Post('an-toan/phan-tich-rui-ro/:id/gui-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.jhaOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', before.projectId);
    if (before.status !== 'NHAP' && before.status !== 'TRA_LAI') throw new ConflictException(`Phân tích đang ở trạng thái ${before.status}, không gửi duyệt được.`);
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập gửi duyệt được phân tích rủi ro.');
    const config = await safetyConfig(this.prisma);
    const problems = submitProblems(config, before.steps);
    if (before.toDate < todayVietnam()) problems.push('Đến ngày áp dụng đã qua, hãy sửa khoảng ngày trước khi gửi.');
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });
    const residual = residualMax(config, before.steps);
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.jobHazardAnalysis.update({
        where: { id },
        data: { status: 'CHO_DUYET', submittedAt: new Date(), residualLevel: residual, needsSenior: needsSeniorApproval(config, residual), returnReason: null },
        include: WITH_STEPS,
      });
      await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: id, action: 'GUI_DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'CHO_DUYET', mucConLai: residual } });
      return r;
    });
    return this.out(after, config, me);
  }

  @Post('an-toan/phan-tich-rui-ro/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.jhaOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(`Phân tích đang ở trạng thái ${before.status}, không duyệt được.`);
    requireDifferentApprover(before.createdById, me.userId);
    const config = await safetyConfig(this.prisma);
    if (before.needsSenior && !hasRoleAt(me, config.vaiTroDuyetCapCao, before.projectId)) {
      const level = RISK_LEVEL_LABELS[(before.residualLevel ?? 'CAO') as RiskLevel] ?? before.residualLevel;
      throw new ForbiddenException(`Rủi ro còn lại mức ${level}: cần người duyệt cấp cao hơn (vai trò: ${config.vaiTroDuyetCapCao.join(', ')}).`);
    }
    const after = await scoped.$transaction(async (tx) => {
      await tx.jobHazardAnalysis.updateMany({ where: { projectId: before.projectId, seq: before.seq, status: 'DA_DUYET', id: { not: id } }, data: { status: 'HET_HIEU_LUC' } });
      const r = await tx.jobHazardAnalysis.update({ where: { id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() }, include: WITH_STEPS });
      await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_DUYET' } });
      return r;
    });
    return this.out(after, config, me);
  }

  @Post('an-toan/phan-tich-rui-ro/:id/tra-lai')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.jhaOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(`Phân tích đang ở trạng thái ${before.status}, không trả lại được.`);
    const input = parseInput(ReasonInput, body);
    const config = await safetyConfig(this.prisma);
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.jobHazardAnalysis.update({ where: { id }, data: { status: 'TRA_LAI', returnedById: me.userId, returnedAt: new Date(), returnReason: input.lyDo }, include: WITH_STEPS });
      await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: id, action: 'TRA_LAI', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'TRA_LAI', lyDo: input.lyDo } });
      return r;
    });
    return this.out(after, config, me);
  }

  /** Sửa bản đã duyệt = phiên bản mới (NHAP, chép các bước); bản cũ giữ DA_DUYET cho đến khi bản mới được duyệt. */
  @Post('an-toan/phan-tich-rui-ro/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const j = await this.jhaOr404(scoped, id);
    requirePermission(me, 'PHAN_TICH_RUI_RO_LAP', j.projectId);
    if (j.status !== 'DA_DUYET') throw new ConflictException('Chỉ lập phiên bản mới từ bản đã duyệt.');
    const config = await safetyConfig(this.prisma);
    try {
      const row = await scoped.$transaction(async (tx) => {
        const open = await tx.jobHazardAnalysis.findFirst({ where: { projectId: j.projectId, seq: j.seq, status: { in: ['NHAP', 'CHO_DUYET', 'TRA_LAI'] } }, select: { version: true } });
        if (open) throw new ConflictException(`Phân tích ${j.number} đang có phiên bản ${open.version} chưa duyệt.`);
        const max = (await tx.jobHazardAnalysis.aggregate({ where: { projectId: j.projectId, seq: j.seq }, _max: { version: true } }))._max.version ?? j.version;
        const r = await tx.jobHazardAnalysis.create({
          data: {
            projectId: j.projectId, seq: j.seq, number: j.number, version: max + 1, previousId: j.id, workTypeId: j.workTypeId, wbsNodeId: j.wbsNodeId, description: j.description,
            fromDate: j.fromDate, toDate: j.toDate, crewId: j.crewId, partnerId: j.partnerId, templateId: j.templateId, createdById: me.userId,
            steps: {
              create: j.steps.map((s) => ({
                projectId: j.projectId, sortOrder: s.sortOrder, step: s.step, hazardIds: s.hazardIds, hazardText: s.hazardText, likelihoodBefore: s.likelihoodBefore,
                consequenceBefore: s.consequenceBefore, controls: s.controls, likelihoodAfter: s.likelihoodAfter, consequenceAfter: s.consequenceAfter, responsible: s.responsible,
              })),
            },
          },
          include: WITH_STEPS,
        });
        await writeAudit(tx, { entityType: 'JobHazardAnalysis', entityId: r.id, action: 'PHIEN_BAN_MOI', projectId: j.projectId, userId: me.userId, before: { id: j.id, phienBan: j.version }, after: r });
        return r;
      });
      return this.out(row, config, me);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Phiên bản mới vừa được người khác lập, hãy tải lại.');
      throw error;
    }
  }

  // ---------------------------------------------------------------- Mẫu dùng lại (cấu hình toàn công ty)

  @Get('an-toan/mau-phan-tich-rui-ro')
  async templates(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    if (!canAnywhere(me, 'PHAN_TICH_RUI_RO_LAP') && !can(me, 'AN_TOAN_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền xem mẫu phân tích rủi ro.');
    const rows = await this.prisma.jhaTemplate.findMany({ where: all === '1' ? {} : { active: true }, orderBy: { code: 'asc' } });
    return rows.map((t) => this.templateOut(t));
  }

  /** Lưu một phân tích (bản đã duyệt) thành mẫu dùng lại ở mọi dự án. */
  @Post('an-toan/phan-tich-rui-ro/:id/luu-mau')
  async saveTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const scoped = this.prisma.forUser(me);
    const j = await this.jhaOr404(scoped, id);
    if (j.status !== 'DA_DUYET' && j.status !== 'HET_HIEU_LUC') throw new ConflictException('Chỉ lưu thành mẫu từ phân tích đã duyệt.');
    const input = parseInput(TemplateInput, body);
    try {
      const t = await this.prisma.$transaction(async (tx) => {
        const r = await tx.jhaTemplate.create({
          data: { code: input.ma, name: input.ten, workTypeId: j.workTypeId, description: j.description, steps: j.steps.map(fromRow), sourceJhaId: j.id, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'JhaTemplate', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.templateOut(t);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã mẫu ${input.ma} đã có.`);
      throw error;
    }
  }

  @Patch('an-toan/mau-phan-tich-rui-ro/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const before = zUuid.safeParse(id).success ? await this.prisma.jhaTemplate.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy mẫu phân tích rủi ro.');
    const input = parseInput(TemplatePatch, body);
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.jhaTemplate.update({ where: { id }, data: { name: input.ten, active: input.dangDung } });
      await writeAudit(tx, { entityType: 'JhaTemplate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.templateOut(after);
  }

  // ---------------------------------------------------------------- Phần trong

  private templateOut(t: { id: string; code: string; name: string; workTypeId: string | null; description: string | null; steps: unknown; sourceJhaId: string | null; active: boolean }) {
    const parsed = TemplateSteps.safeParse(t.steps);
    return { id: t.id, ma: t.code, ten: t.name, loaiViecId: t.workTypeId, moTa: t.description, cacBuoc: parsed.success ? parsed.data : [], tuPhanTichId: t.sourceJhaId, dangDung: t.active };
  }

  private async headerData(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof UpdateInput> | z.infer<typeof CreateInput>, config: SafetyConfig, steps: StepInputT[]) {
    const workType = await this.prisma.hazardousWorkType.findUnique({ where: { id: input.loaiViecId }, select: { active: true } });
    if (!workType || !workType.active) throw new BadRequestException('Loại việc nguy hiểm không có trong danh mục (hoặc đã ngừng dùng).');
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (input.toDoiId && !(await this.prisma.crew.findUnique({ where: { id: input.toDoiId }, select: { id: true } }))) throw new BadRequestException('Tổ đội không tồn tại.');
    if (input.thauPhuId && !(await this.prisma.partner.findUnique({ where: { id: input.thauPhuId }, select: { id: true } }))) throw new BadRequestException('Thầu phụ không tồn tại.');
    const hazardIds = [...new Set(steps.flatMap((s) => s.moiNguyIds ?? []))];
    if (hazardIds.length && (await this.prisma.hazard.count({ where: { id: { in: hazardIds } } })) !== hazardIds.length) throw new BadRequestException('Có mối nguy không tồn tại trong thư viện.');
    const problems = stepScoreProblems(config, steps.map(toStepLike));
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });
    return {
      header: {
        workTypeId: input.loaiViecId, wbsNodeId: input.hangMucId ?? null, description: input.moTa, fromDate: input.tuNgay, toDate: input.denNgay,
        crewId: input.toDoiId ?? null, partnerId: input.thauPhuId ?? null,
      },
      steps: steps.map((s, i) => ({
        sortOrder: i, step: s.buoc, hazardIds: s.moiNguyIds ?? [], hazardText: s.moiNguyKhac || null, likelihoodBefore: s.khaNangTruoc, consequenceBefore: s.hauQuaTruoc,
        controls: s.bienPhap ?? [], likelihoodAfter: s.khaNangSau ?? null, consequenceAfter: s.hauQuaSau ?? null, responsible: s.nguoiChiuTrachNhiem || null,
      })),
    };
  }

  /** Hết "đến ngày" → HET_HIEU_LUC (docs/56 mục 4.2). Chạy khi đọc, trong lớp lọc phạm vi của người xem. */
  private async expireOverdue(scoped: ScopedPrisma, projectId: string) {
    await scoped.jobHazardAnalysis.updateMany({ where: { projectId, status: 'DA_DUYET', toDate: { lt: todayVietnam() } }, data: { status: 'HET_HIEU_LUC' } });
  }

  /** Phiên bản hiện hành của mỗi phân tích: bản đã duyệt mới nhất, không có thì bản mới nhất. */
  private current(rows: JhaRow[]): JhaRow[] {
    const bySeq = new Map<number, JhaRow>();
    for (const r of rows) {
      const cur = bySeq.get(r.seq);
      if (!cur || (cur.status !== 'DA_DUYET' && r.status === 'DA_DUYET')) bySeq.set(r.seq, r);
    }
    return [...bySeq.values()];
  }

  private out(j: JhaRow, config: SafetyConfig, me: UserContext) {
    const residual = residualMax(config, j.steps);
    const level = (r: { diem: number; muc: RiskLevel } | null) => (r ? { diem: r.diem, muc: r.muc, nhan: RISK_LEVEL_LABELS[r.muc] } : null);
    return {
      id: j.id, duAnId: j.projectId, so: j.number, phienBan: j.version, phienBanTruocId: j.previousId, loaiViecId: j.workTypeId, hangMucId: j.wbsNodeId, moTa: j.description,
      tuNgay: iso(j.fromDate), denNgay: iso(j.toDate), toDoiId: j.crewId, thauPhuId: j.partnerId, mauId: j.templateId, trangThai: j.status,
      mucConLai: residual, nhanMucConLai: residual ? RISK_LEVEL_LABELS[residual] : null,
      canDuyetCapCao: j.status === 'CHO_DUYET' ? j.needsSenior : needsSeniorApproval(config, residual),
      nguoiLapId: j.createdById, guiLuc: j.submittedAt, nguoiDuyetId: j.approvedById, duyetLuc: j.approvedAt, nguoiTraLaiId: j.returnedById, lyDoTraLai: j.returnReason,
      suaDuoc: (j.status === 'NHAP' || j.status === 'TRA_LAI') && j.createdById === me.userId,
      cacBuoc: j.steps.map((s) => {
        const r = stepRisk(config, s);
        return { id: s.id, ...fromRow(s), truoc: level(r.truoc), sau: level(r.sau) };
      }),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async jhaOr404(scoped: ScopedPrisma, id: string): Promise<JhaRow> {
    const j = zUuid.safeParse(id).success ? await scoped.jobHazardAnalysis.findUnique({ where: { id }, include: WITH_STEPS }) : null;
    if (!j) throw new NotFoundException('Không tìm thấy phân tích rủi ro.');
    return j;
  }
}
