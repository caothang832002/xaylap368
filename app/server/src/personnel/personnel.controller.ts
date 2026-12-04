// PL-09, PL-43 (đề xuất), docs/40 mục 3, 4.9 — nhân sự chủ chốt.
// Phần mềm chỉ đề xuất cảnh báo (lưu kèm mã, phiên bản quy tắc); kết luận DAT/KHONG_DAT do người có trách nhiệm
// (quyền NHAN_SU_DANH_GIA) ghi, người lập hồ sơ không tự kết luận.
// M19-3: dòng có employeeId (nối từ điều động nhân viên) đọc dữ liệu từ hồ sơ; dòng chưa nối đọc cột chữ cũ.
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { CapabilityGrade, Education, KeyRole } from '../generated/prisma/enums.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { keyPersonnelFacts } from './employee-dispatch.js';
import { checkKeyPersonnel, PL09_CODE } from './pl09.js';

const zGrade = z.enum(Object.values(CapabilityGrade) as [CapabilityGrade, ...CapabilityGrade[]]);

const PersonnelInput = z.object({
  hoTen: z.string().min(1),
  vaiTro: z.enum(Object.values(KeyRole) as [KeyRole, ...KeyRole[]]),
  quyetDinhGiao: z.string().nullable().optional(),
  trinhDo: z.enum(Object.values(Education) as [Education, ...Education[]]).nullable().optional(),
  chuyenNganh: z.string().nullable().optional(),
  soThangKinhNghiem: z.number().int().min(0).nullable().optional(),
  congTrinhDaLam: z.array(z.object({ ten: z.string(), loai: z.string().optional(), cap: z.string().optional(), vaiTro: z.string().optional() })).optional(),
  linhVucChungChi: z.string().nullable().optional(),
  hangChungChi: zGrade.nullable().optional(),
  soChungChi: z.string().nullable().optional(),
  hanChungChi: zDate.nullable().optional(),
  hangNangLucDanhGia: zGrade.nullable().optional(),
  hangYeuCau: zGrade.nullable().optional(),
  nguoiTrongHoSoDuThau: z.string().nullable().optional(),
  // M23-1 (docs/56 mục 3.1; docs/40): tài khoản của người này (người phụ trách an toàn nhận nhắc, duyệt) và khoảng ngày giữ vị trí.
  // Không gửi thì giữ nguyên khi sửa (form cũ chưa có các ô này).
  taiKhoanId: zUuid.nullable().optional(),
  tuNgay: zDate.nullable().optional(),
  denNgay: zDate.nullable().optional(),
});

const AssessInput = z.object({ ketLuan: z.enum(['DAT', 'KHONG_DAT']), chungCu: z.string().min(1, 'Cần ghi chứng cứ đánh giá.') });

function data(input: z.infer<typeof PersonnelInput>) {
  return {
    personName: input.hoTen,
    role: input.vaiTro,
    assignmentDecision: input.quyetDinhGiao ?? null,
    education: input.trinhDo ?? null,
    major: input.chuyenNganh ?? null,
    experienceMonths: input.soThangKinhNghiem ?? null,
    pastProjects: input.congTrinhDaLam ?? undefined,
    certField: input.linhVucChungChi ?? null,
    certGrade: input.hangChungChi ?? null,
    certNumber: input.soChungChi ?? null,
    certExpiry: input.hanChungChi ?? null,
    assessedGrade: input.hangNangLucDanhGia ?? null,
    requiredGrade: input.hangYeuCau ?? null,
    bidPersonName: input.nguoiTrongHoSoDuThau ?? null,
    userId: input.taiKhoanId,
    fromDate: input.tuNgay,
    toDate: input.denNgay,
  };
}

@Controller()
export class PersonnelController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  @Get('du-an/:projectId/nhan-su')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const people = await scoped.keyPersonnel.findMany({ where: { projectId }, orderBy: [{ role: 'asc' }, { personName: 'asc' }] });
    const out = [];
    for (const p of people) out.push({ ...p, canhBao: await this.evaluate(scoped, p) });
    return out;
  }

  @Post('du-an/:projectId/nhan-su')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAN_SU_SUA', projectId);
    const input = parseInput(PersonnelInput, body);
    await this.assertAssignment(input, null);
    return scoped.$transaction(async (tx) => {
      const person = await tx.keyPersonnel.create({ data: { ...data(input), projectId, createdById: me.userId } });
      const checks = await this.evaluate(tx as unknown as ScopedPrisma, person);
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId, entityType: 'KeyPersonnel', entityId: person.id }, checks, me.userId);
      await writeAudit(tx, { entityType: 'KeyPersonnel', entityId: person.id, action: 'TAO', projectId, userId: me.userId, after: person });
      return { ...person, canhBao: checks };
    });
  }

  @Patch('nhan-su/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.personOr404(scoped, id);
    requirePermission(me, 'NHAN_SU_SUA', before.projectId);
    const input = parseInput(PersonnelInput, body);
    await this.assertAssignment(input, before);
    return scoped.$transaction(async (tx) => {
      // Dữ liệu đổi thì kết luận cũ không còn giá trị: đưa về chờ đánh giá.
      const after = await tx.keyPersonnel.update({ where: { id }, data: { ...data(input), assessment: 'CHO_DANH_GIA', assessorId: null, assessedAt: null } });
      const checks = await this.evaluate(tx as unknown as ScopedPrisma, after);
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'KeyPersonnel', entityId: id }, checks, me.userId);
      await writeAudit(tx, { entityType: 'KeyPersonnel', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return { ...after, canhBao: checks };
    });
  }

  /** Người có trách nhiệm ghi kết luận DAT / KHONG_DAT kèm chứng cứ. */
  @Post('nhan-su/:id/danh-gia')
  async assess(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.personOr404(scoped, id);
    requirePermission(me, 'NHAN_SU_DANH_GIA', before.projectId);
    requireDifferentApprover(before.createdById, me.userId);
    const input = parseInput(AssessInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.keyPersonnel.update({
        where: { id },
        data: { assessment: input.ketLuan, assessorId: me.userId, assessedAt: new Date(), evidence: input.chungCu },
      });
      await writeAudit(tx, { entityType: 'KeyPersonnel', entityId: id, action: 'DANH_GIA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Cảnh báo theo PL-09 (quy tắc tra tại ngày hôm nay) và PL-43. */
  private async evaluate(scoped: ScopedPrisma, p: Awaited<ReturnType<ScopedPrisma['keyPersonnel']['findUniqueOrThrow']>>) {
    const project = await scoped.project.findUnique({ where: { id: p.projectId } });
    const now = today();
    const rule = await this.rules.findRule(PL09_CODE, { date: now, fundingSource: project?.fundingSource ?? null, workType: project?.workType ?? null });
    // M19-3 (docs/52 mục 4.3): dòng đã nối hồ sơ nhân viên thì PL-09, PL-43 đọc họ tên, trình độ, kinh nghiệm từ hồ sơ.
    return checkKeyPersonnel(rule, await keyPersonnelFacts(this.prisma, p, now), now);
  }

  /** M23-1: tài khoản phải tồn tại, đang hoạt động, không phải tài khoản ngoài; từ ngày không sau đến ngày. */
  private async assertAssignment(input: z.infer<typeof PersonnelInput>, before: { fromDate: Date | null; toDate: Date | null } | null) {
    if (input.taiKhoanId) {
      const user = await this.prisma.user.findUnique({ where: { id: input.taiKhoanId }, select: { active: true, external: true } });
      if (!user || !user.active) throw new BadRequestException('Tài khoản được chọn không tồn tại hoặc đã khóa.');
      if (user.external) throw new BadRequestException('Không gán tài khoản ngoài làm nhân sự chủ chốt của 368.');
    }
    const from = input.tuNgay === undefined ? (before?.fromDate ?? null) : input.tuNgay;
    const to = input.denNgay === undefined ? (before?.toDate ?? null) : input.denNgay;
    if (from && to && from.getTime() > to.getTime()) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async personOr404(scoped: ScopedPrisma, id: string) {
    const person = zUuid.safeParse(id).success ? await scoped.keyPersonnel.findUnique({ where: { id } }) : null;
    if (!person) throw new NotFoundException('Không tìm thấy nhân sự.');
    return person;
  }
}
