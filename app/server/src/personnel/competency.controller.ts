// M19-7 (docs/52 mục 3.6, 4.7, 5; kiểm thử M19 số 16 — phần năng lực): khung năng lực, yêu cầu theo chức danh, chứng chỉ nhân viên,
// đánh giá năng lực có thực chứng, khoảng thiếu.
// Quyền:
// - Khung năng lực, yêu cầu chức danh: sửa cần NHAN_SU_CAU_HINH (toàn công ty); xem: mọi tài khoản nội bộ (không có dữ liệu cá nhân).
// - Chứng chỉ: lập, sửa, xóa cần NHAN_SU_HO_SO_SUA (toàn công ty); xem: NHAN_SU_HO_SO_XEM / NHAN_SU_HO_SO_SUA / NANG_LUC_DANH_GIA (toàn
//   công ty), quản lý trực tiếp hoặc chính nhân viên. Người không xem được nhận "không tìm thấy" (không lộ có hồ sơ hay không).
// - Đánh giá: NANG_LUC_DANH_GIA (toàn công ty) hoặc quản lý trực tiếp (Employee.managerId) — người đánh giá KHÔNG tự đánh giá mình; đạt
//   từ cấp nhanSu.capCanThucChung trở lên (mặc định 3) bắt buộc có ít nhất một thực chứng; thực chứng phải thuộc đúng nhân viên. Đánh
//   giá chỉ thêm (sai thì ghi đánh giá mới).
// - Thực chứng DAO_TAO (M19-7b): người học của buổi đào tạo, thuộc đúng nhân viên (trực tiếp hoặc qua công nhân đã nối hồ sơ) và đã
//   được xác nhận ĐẠT.
// - Khoảng thiếu năng lực kèm khóa đào tạo bồi dưỡng năng lực đó đến đủ cấp (M19-7b, docs/52 mục 4.7).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { CapabilityGrade, CompetencyGroup, JobRequirementKind, WorkGrade } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assessmentProblems, certificateStatus, competencyGaps, currentLevels, type RequirementLike } from './competency-calc.js';
import { loadProfiles } from './competency-read.js';
import { nhanSuConfig, type NhanSuConfig } from './hr-config.js';

const enumOf = <T extends Record<string, string>>(e: T) => z.enum(Object.values(e) as [T[keyof T], ...T[keyof T][]]);
const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zCode = z.string().trim().regex(/^[A-Z0-9_.-]{1,40}$/, 'Mã chỉ gồm chữ in hoa không dấu, số, gạch dưới, gạch ngang, dấu chấm (tối đa 40 ký tự).');

const CompetencyInput = z
  .object({
    ma: zCode,
    ten: z.string().trim().min(1).max(200),
    nhom: enumOf(CompetencyGroup),
    soCap: z.number().int().min(1).max(10).default(4),
    moTaCap: z.array(z.string().trim().max(1000)).max(10).default([]),
  })
  .strict();
const CompetencyUpdate = CompetencyInput.omit({ ma: true }).extend({ dangDung: z.boolean().optional() }).strict();

const RequirementInput = z
  .object({
    loai: enumOf(JobRequirementKind),
    nangLucId: zUuid.nullable().optional(),
    capToiThieu: z.number().int().min(1).max(10).nullable().optional(),
    loaiChungChi: z.string().trim().max(40).nullable().optional(),
    hangToiThieu: enumOf(CapabilityGrade).nullable().optional(),
    soThangToiThieu: z.number().int().min(0).max(1200).nullable().optional(),
    loaiCongTrinh: zText(60),
    capCongTrinh: enumOf(WorkGrade).nullable().optional(),
    soCongTrinhToiThieu: z.number().int().min(1).max(100).nullable().optional(),
    ghiChu: zText(500),
  })
  .strict();
const RequirementsInput = z.object({ yeuCau: z.array(RequirementInput).max(100) }).strict();

const CertificateInput = z
  .object({
    loai: z.string().trim().min(1).max(40),
    linhVuc: zText(300),
    hang: enumOf(CapabilityGrade).nullable().optional(),
    loaiMay: zText(100),
    so: zText(100),
    noiCap: zText(300),
    ngayCap: zDate.nullable().optional(),
    ngayHetHan: zDate.nullable().optional(),
    tepId: zUuid.nullable().optional(),
    ghiChu: zText(1000),
  })
  .strict();

const EVIDENCE_KINDS = ['CONG_TRINH', 'CHUNG_CHI', 'DAO_TAO', 'TEP', 'GHI_CHU'] as const;
const AssessmentInput = z
  .object({
    nangLucId: zUuid,
    cap: z.number().int(),
    ngay: zDate,
    ghiChu: zText(2000),
    thucChung: z.array(z.object({ loai: z.enum(EVIDENCE_KINDS), maThamChieu: zUuid.nullable().optional(), ghiChu: zText(1000) }).strict()).max(20).default([]),
  })
  .strict();

const GapQuery = z.object({ donViId: zUuid.optional(), chucDanhId: zUuid.optional() }).strict();

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

type CertificateRow = Awaited<ReturnType<PrismaService['employeeCertificate']['findUniqueOrThrow']>>;

@Controller()
export class CompetencyController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Khung năng lực

  @Get('nang-luc')
  async competencies(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const rows = await this.prisma.competency.findMany({ orderBy: [{ group: 'asc' }, { code: 'asc' }] });
    return rows.map((c) => this.competencyView(c));
  }

  @Post('nang-luc')
  async createCompetency(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireConfig(me);
    const input = parseInput(CompetencyInput, body);
    if (await this.prisma.competency.findUnique({ where: { code: input.ma } })) throw new ConflictException(`Mã năng lực ${input.ma} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.competency.create({ data: { code: input.ma, name: input.ten, group: input.nhom, levels: input.soCap, levelDescriptions: input.moTaCap.slice(0, input.soCap), createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Competency', entityId: c.id, action: 'TAO', projectId: null, userId: me.userId, after: c });
      return c;
    });
    return this.competencyView(row);
  }

  @Put('nang-luc/:id')
  async updateCompetency(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireConfig(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.competency.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy năng lực.');
    const input = parseInput(CompetencyUpdate, body);
    const maxUsed = await this.prisma.competencyAssessment.aggregate({ where: { competencyId: id }, _max: { level: true } });
    const maxReq = await this.prisma.jobTitleRequirement.aggregate({ where: { competencyId: id }, _max: { minLevel: true } });
    const maxCourse = await this.prisma.trainingCourseCompetency.aggregate({ where: { competencyId: id }, _max: { level: true } });
    const used = Math.max(maxUsed._max.level ?? 0, maxReq._max.minLevel ?? 0, maxCourse._max.level ?? 0);
    if (input.soCap < used) throw new ConflictException(`Không giảm số cấp xuống ${input.soCap}: đã có đánh giá, yêu cầu hoặc khóa đào tạo ở cấp ${used}.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.competency.update({ where: { id }, data: { name: input.ten, group: input.nhom, levels: input.soCap, levelDescriptions: input.moTaCap.slice(0, input.soCap), ...(input.dangDung === undefined ? {} : { active: input.dangDung }) } });
      await writeAudit(tx, { entityType: 'Competency', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: c });
      return c;
    });
    return this.competencyView(row);
  }

  // ---------------------------------------------------------------- Yêu cầu theo chức danh

  @Get('chuc-danh/:id/yeu-cau')
  async requirements(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.denyExternal(me);
    const title = await this.titleOr404(id);
    const cfg = await nhanSuConfig(this.prisma);
    return { chucDanh: { id: title.id, ma: title.code, ten: title.name }, ghiChu: 'Yêu cầu nội bộ của 368. Yêu cầu theo luật cho chỉ huy trưởng vẫn kiểm theo quy tắc PL-09 ở nhân sự chủ chốt của dự án.', yeuCau: (await this.requirementRows(title.id, cfg)).map((r) => this.requirementView(r)) };
  }

  /** Thay toàn bộ danh sách yêu cầu của một chức danh. */
  @Put('chuc-danh/:id/yeu-cau')
  async setRequirements(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireConfig(me);
    const title = await this.titleOr404(id);
    const input = parseInput(RequirementsInput, body);
    const cfg = await nhanSuConfig(this.prisma);
    const competencies = new Map((await this.prisma.competency.findMany({ where: { id: { in: input.yeuCau.map((r) => r.nangLucId).filter((x): x is string => Boolean(x)) } } })).map((c) => [c.id, c]));
    const problems: string[] = [];
    const data = input.yeuCau.map((r, i) => {
      const at = `Dòng ${i + 1}`;
      if (r.loai === 'NANG_LUC') {
        const c = r.nangLucId ? competencies.get(r.nangLucId) : undefined;
        if (!c) problems.push(`${at}: chọn năng lực có trong khung.`);
        else if (!r.capToiThieu || r.capToiThieu > c.levels) problems.push(`${at}: cấp tối thiểu phải từ 1 đến ${c.levels}.`);
        return { kind: r.loai, competencyId: r.nangLucId ?? null, minLevel: r.capToiThieu ?? null };
      }
      if (r.loai === 'CHUNG_CHI') {
        const type = cfg.loaiChungChi.find((t) => t.ma === r.loaiChungChi);
        if (!type) problems.push(`${at}: loại chứng chỉ không có trong cấu hình.`);
        else if (r.hangToiThieu && !type.hanhNghe) problems.push(`${at}: chỉ chứng chỉ hành nghề mới có hạng.`);
        return { kind: r.loai, certType: r.loaiChungChi ?? null, minGrade: r.hangToiThieu ?? null };
      }
      if (r.loai === 'KINH_NGHIEM') {
        if (r.soThangToiThieu === null || r.soThangToiThieu === undefined) problems.push(`${at}: ghi số tháng kinh nghiệm tối thiểu.`);
        return { kind: r.loai, minMonths: r.soThangToiThieu ?? null };
      }
      return { kind: r.loai, workTypeCode: r.loaiCongTrinh, workGrade: r.capCongTrinh ?? null, minCount: r.soCongTrinhToiThieu ?? 1 };
    });
    if (problems.length) throw new BadRequestException({ message: 'Yêu cầu chức danh chưa hợp lệ.', chiTiet: problems });
    const before = await this.prisma.jobTitleRequirement.findMany({ where: { jobTitleId: title.id }, orderBy: { sortOrder: 'asc' } });
    await this.prisma.$transaction(async (tx) => {
      await tx.jobTitleRequirement.deleteMany({ where: { jobTitleId: title.id } });
      for (let i = 0; i < data.length; i += 1) await tx.jobTitleRequirement.create({ data: { ...data[i]!, jobTitleId: title.id, note: input.yeuCau[i]!.ghiChu, sortOrder: i } });
      await writeAudit(tx, { entityType: 'JobTitle', entityId: title.id, action: 'SUA_YEU_CAU', projectId: null, userId: me.userId, before, after: data });
    });
    return this.requirements(me, title.id);
  }

  // ---------------------------------------------------------------- Chứng chỉ

  @Get('nhan-vien/:id/chung-chi')
  async certificates(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const e = await this.visibleEmployee(me, id);
    const cfg = await nhanSuConfig(this.prisma);
    const rows = await this.prisma.employeeCertificate.findMany({ where: { employeeId: e.id }, orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((r) => this.certificateView(r, cfg));
  }

  @Post('nhan-vien/:id/chung-chi')
  async createCertificate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireHrEdit(me);
    const e = await this.employeeOr404(id);
    const input = parseInput(CertificateInput, body);
    const cfg = await nhanSuConfig(this.prisma);
    await this.validateCertificate(e.id, input, cfg);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.employeeCertificate.create({ data: { ...this.certificateData(input), employeeId: e.id, source: 'NHAP_TAY', createdById: me.userId } });
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: c.id, action: 'TAO', projectId: null, userId: me.userId, after: c });
      return c;
    });
    return this.certificateView(row, cfg);
  }

  @Patch('chung-chi/:id')
  async updateCertificate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireHrEdit(me);
    const before = await this.certificateOr404(id);
    const input = parseInput(CertificateInput, body);
    const cfg = await nhanSuConfig(this.prisma);
    await this.validateCertificate(before.employeeId, input, cfg);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.employeeCertificate.update({ where: { id: before.id }, data: this.certificateData(input) });
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: c.id, action: 'SUA', projectId: null, userId: me.userId, before, after: c });
      return c;
    });
    return this.certificateView(row, cfg);
  }

  @Delete('chung-chi/:id')
  async removeCertificate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireHrEdit(me);
    const before = await this.certificateOr404(id);
    if (before.source !== 'NHAP_TAY') throw new ConflictException('Chứng chỉ sinh từ khóa đào tạo không xóa tay được.');
    if (await this.prisma.competencyEvidence.findFirst({ where: { kind: 'CHUNG_CHI', refId: before.id }, select: { id: true } })) throw new ConflictException('Chứng chỉ đang là thực chứng của một đánh giá năng lực — không xóa được.');
    await this.prisma.$transaction(async (tx) => {
      await tx.employeeCertificate.delete({ where: { id: before.id } });
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: before.id, action: 'XOA', projectId: null, userId: me.userId, before });
    });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Đánh giá năng lực

  @Get('nhan-vien/:id/nang-luc')
  async employeeCompetencies(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const e = await this.visibleEmployee(me, id);
    const rows = await this.prisma.competencyAssessment.findMany({ where: { employeeId: e.id }, include: { evidence: true, competency: { select: { id: true, code: true, name: true, levels: true } } }, orderBy: [{ assessedOn: 'desc' }, { createdAt: 'desc' }] });
    const current = currentLevels(rows);
    const view = (r: (typeof rows)[number]) => ({
      id: r.id, nangLuc: { id: r.competency.id, ma: r.competency.code, ten: r.competency.name, soCap: r.competency.levels }, cap: r.level, ngay: day(r.assessedOn), nguoiDanhGiaId: r.assessorId, ghiChu: r.note,
      thucChung: r.evidence.map((x) => ({ loai: x.kind, maThamChieu: x.refId, ghiChu: x.note })),
    });
    return { nhanVienId: e.id, hienTai: rows.filter((r) => current.get(r.competencyId) === r).map(view), lichSu: rows.map(view) };
  }

  @Post('nhan-vien/:id/danh-gia')
  async assess(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const e = await this.employeeOr404(id);
    const company = can(me, 'NANG_LUC_DANH_GIA', null);
    const manager = e.managerId ? await this.prisma.employee.findUnique({ where: { id: e.managerId }, select: { userId: true } }) : null;
    if (!company && !(manager?.userId && manager.userId === me.userId)) throw new ForbiddenException('Chỉ người có quyền đánh giá năng lực (toàn công ty) hoặc quản lý trực tiếp mới đánh giá được.');
    if (e.userId === me.userId) throw new ForbiddenException('Người đánh giá không tự đánh giá năng lực của mình.');
    const input = parseInput(AssessmentInput, body);
    const competency = await this.prisma.competency.findUnique({ where: { id: input.nangLucId } });
    if (!competency || !competency.active) throw new BadRequestException('Không tìm thấy năng lực đang dùng trong khung.');
    const cfg = await nhanSuConfig(this.prisma);
    const problems = assessmentProblems({ level: input.cap, evidenceCount: input.thucChung.length }, { levels: competency.levels, name: competency.name }, cfg.capCanThucChung);
    problems.push(...(await this.evidenceProblems(e.id, input.thucChung)));
    if (problems.length) throw new BadRequestException({ message: 'Đánh giá năng lực chưa hợp lệ.', chiTiet: problems });
    const row = await this.prisma.$transaction(async (tx) => {
      const a = await tx.competencyAssessment.create({ data: { employeeId: e.id, competencyId: competency.id, level: input.cap, assessedOn: input.ngay, assessorId: me.userId, note: input.ghiChu } });
      for (const x of input.thucChung) await tx.competencyEvidence.create({ data: { assessmentId: a.id, kind: x.loai, refId: x.maThamChieu ?? null, note: x.ghiChu } });
      await writeAudit(tx, { entityType: 'CompetencyAssessment', entityId: a.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...a, thucChung: input.thucChung } });
      return a;
    });
    return { id: row.id, nhanVienId: e.id, nangLucId: competency.id, cap: row.level, ngay: day(row.assessedOn), soThucChung: input.thucChung.length };
  }

  // ---------------------------------------------------------------- Khoảng thiếu

  @Get('nhan-vien/:id/khoang-thieu')
  async employeeGaps(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const e = await this.visibleEmployee(me, id);
    const cfg = await nhanSuConfig(this.prisma);
    const at = today();
    const full = await this.prisma.employee.findUniqueOrThrow({ where: { id: e.id }, select: { jobTitleId: true, jobTitle: { select: { id: true, code: true, name: true } } } });
    if (!full.jobTitleId) return { nhanVienId: e.id, chucDanh: null, thieu: [], ghiChu: 'Nhân viên chưa có chức danh nên chưa có yêu cầu để so.' };
    const reqs = await this.requirementRows(full.jobTitleId, cfg);
    const profile = (await loadProfiles(this.prisma, [e.id], at)).get(e.id)!;
    const gaps = competencyGaps(reqs, profile, at);
    // M19-7b: kèm khóa đào tạo đang dùng bồi dưỡng năng lực thiếu đến đủ cấp yêu cầu.
    const wanted = gaps.filter((g) => g.nangLucId).map((g) => g.nangLucId!);
    const links = wanted.length ? await this.prisma.trainingCourseCompetency.findMany({ where: { competencyId: { in: wanted }, course: { active: true } }, include: { course: { select: { id: true, code: true, name: true } } } }) : [];
    const minLevelOf = new Map(reqs.filter((r) => r.kind === 'NANG_LUC' && r.competencyId).map((r) => [r.id, r.minLevel ?? 0]));
    const thieu = gaps.map((g) => ({
      ...g,
      khoaDaoTao: g.nangLucId ? links.filter((l) => l.competencyId === g.nangLucId && l.level >= (minLevelOf.get(g.yeuCauId) ?? 0)).map((l) => ({ id: l.course.id, ma: l.course.code, ten: l.course.name, capDat: l.level })) : [],
    }));
    return { nhanVienId: e.id, chucDanh: full.jobTitle ? { id: full.jobTitle.id, ma: full.jobTitle.code, ten: full.jobTitle.name } : null, ngay: day(at), soYeuCau: reqs.length, thieu };
  }

  /** Bảng thiếu theo đơn vị, chức danh (để lập kế hoạch đào tạo): người đang làm có chức danh có yêu cầu. */
  @Get('nang-luc/khoang-thieu')
  async gapTable(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    if (me.external || !(can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null) || can(me, 'NANG_LUC_DANH_GIA', null))) throw new ForbiddenException('Bạn không có quyền xem bảng thiếu năng lực (cần quyền xem hồ sơ nhân viên toàn công ty).');
    const q = parseInput(GapQuery, query);
    const cfg = await nhanSuConfig(this.prisma);
    const at = today();
    const employees = await this.prisma.employee.findMany({
      where: { status: { in: ['THU_VIEC', 'CHINH_THUC'] }, jobTitleId: q.chucDanhId ?? { not: null }, ...(q.donViId ? { orgUnitId: q.donViId } : {}), jobTitle: { requirements: { some: {} } } },
      select: { id: true, code: true, fullName: true, orgUnitId: true, jobTitleId: true },
      orderBy: { code: 'asc' },
      take: 2000,
    });
    const profiles = await loadProfiles(this.prisma, employees.map((x) => x.id), at);
    const reqByTitle = new Map<string, RequirementLike[]>();
    for (const titleId of new Set(employees.map((x) => x.jobTitleId!))) reqByTitle.set(titleId, await this.requirementRows(titleId, cfg));
    const people = employees.map((x) => ({ nhanVienId: x.id, ma: x.code, hoTen: x.fullName, donViId: x.orgUnitId, chucDanhId: x.jobTitleId, thieu: competencyGaps(reqByTitle.get(x.jobTitleId!) ?? [], profiles.get(x.id)!, at) }));
    // Gộp theo yêu cầu: bao nhiêu người thiếu (để biết nên mở khóa nào).
    const byReq = new Map<string, { yeuCauId: string; loai: string; canCo: string; nangLucId: string | null; soNguoiThieu: number }>();
    for (const p of people) for (const g of p.thieu) {
      const cur = byReq.get(g.yeuCauId) ?? { yeuCauId: g.yeuCauId, loai: g.loai, canCo: g.canCo, nangLucId: g.nangLucId, soNguoiThieu: 0 };
      cur.soNguoiThieu += 1;
      byReq.set(g.yeuCauId, cur);
    }
    return { ngay: day(at), soNguoi: people.length, soNguoiDu: people.filter((p) => !p.thieu.length).length, theoYeuCau: [...byReq.values()].sort((a, b) => b.soNguoiThieu - a.soNguoiThieu), nguoi: people.filter((p) => p.thieu.length) };
  }

  // ---------------------------------------------------------------- Nội bộ

  private denyExternal(me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireConfig(me: UserContext) {
    if (me.external || !can(me, 'NHAN_SU_CAU_HINH', null)) throw new ForbiddenException('Chỉ người cấu hình nhân sự (toàn công ty) sửa được khung năng lực, yêu cầu chức danh.');
  }

  private requireHrEdit(me: UserContext) {
    if (me.external || !can(me, 'NHAN_SU_HO_SO_SUA', null)) throw new ForbiddenException('Bạn không có quyền lập, sửa chứng chỉ nhân viên (cần NHAN_SU_HO_SO_SUA).');
  }

  private async titleOr404(id: string) {
    const t = zUuid.safeParse(id).success ? await this.prisma.jobTitle.findUnique({ where: { id } }) : null;
    if (!t) throw new NotFoundException('Không tìm thấy chức danh.');
    return t;
  }

  private async employeeOr404(id: string) {
    const e = zUuid.safeParse(id).success ? await this.prisma.employee.findUnique({ where: { id }, select: { id: true, userId: true, managerId: true } }) : null;
    if (!e) throw new NotFoundException('Không tìm thấy nhân viên.');
    return e;
  }

  private async visibleEmployee(me: UserContext, id: string) {
    this.denyExternal(me);
    const e = await this.employeeOr404(id);
    if (can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null) || can(me, 'NANG_LUC_DANH_GIA', null) || e.userId === me.userId) return e;
    const manager = e.managerId ? await this.prisma.employee.findUnique({ where: { id: e.managerId }, select: { userId: true } }) : null;
    if (manager?.userId && manager.userId === me.userId) return e;
    throw new NotFoundException('Không tìm thấy nhân viên.');
  }

  private async certificateOr404(id: string): Promise<CertificateRow & { employeeId: string }> {
    const c = zUuid.safeParse(id).success ? await this.prisma.employeeCertificate.findUnique({ where: { id } }) : null;
    // M23-6: thẻ của công nhân (không có hồ sơ nhân viên) quản lý ở phần an toàn (src/safety/safety-training.controller.ts).
    if (!c || !c.employeeId) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    return c as CertificateRow & { employeeId: string };
  }

  private async validateCertificate(employeeId: string, input: z.infer<typeof CertificateInput>, cfg: NhanSuConfig) {
    const problems: string[] = [];
    const type = cfg.loaiChungChi.find((t) => t.ma === input.loai);
    if (!type) problems.push(`Loại chứng chỉ "${input.loai}" không có trong cấu hình.`);
    if (type && input.hang && !type.hanhNghe) problems.push('Chỉ chứng chỉ hành nghề hoạt động xây dựng mới có hạng.');
    if (type && input.loaiMay && !type.vanHanhMay) problems.push('Chỉ chứng chỉ vận hành máy mới ghi loại máy.');
    if (input.ngayCap && input.ngayHetHan && input.ngayHetHan < input.ngayCap) problems.push('Ngày hết hạn không được trước ngày cấp.');
    if (input.tepId && !(await this.prisma.employeeFile.findFirst({ where: { id: input.tepId, employeeId }, select: { id: true } }))) problems.push('Tệp đính kèm không thuộc hồ sơ của nhân viên này.');
    if (problems.length) throw new BadRequestException({ message: 'Chứng chỉ chưa hợp lệ.', chiTiet: problems });
  }

  private certificateData(input: z.infer<typeof CertificateInput>) {
    return { certType: input.loai, field: input.linhVuc, grade: input.hang ?? null, machineType: input.loaiMay, number: input.so, issuer: input.noiCap, issueDate: input.ngayCap ?? null, expiryDate: input.ngayHetHan ?? null, fileId: input.tepId ?? null, note: input.ghiChu };
  }

  private certificateView(r: CertificateRow, cfg: NhanSuConfig) {
    const status = certificateStatus(r.expiryDate, today(), cfg.baoTruocHetHanChungChiNgay);
    return {
      id: r.id, nhanVienId: r.employeeId, loai: r.certType, tenLoai: cfg.loaiChungChi.find((t) => t.ma === r.certType)?.ten ?? r.certType, linhVuc: r.field, hang: r.grade, loaiMay: r.machineType,
      so: r.number, noiCap: r.issuer, ngayCap: day(r.issueDate), ngayHetHan: day(r.expiryDate), nguon: r.source, tepId: r.fileId, ghiChu: r.note,
      trangThai: status, nhanTrangThai: status === 'HET_HAN' ? 'Hết hạn' : status === 'SAP_HET_HAN' ? 'Sắp hết hạn' : 'Còn hạn',
    };
  }

  /** Thực chứng phải thuộc đúng nhân viên được đánh giá. */
  private async evidenceProblems(employeeId: string, items: z.infer<typeof AssessmentInput>['thucChung']): Promise<string[]> {
    const out: string[] = [];
    for (const [i, x] of items.entries()) {
      const at = `Thực chứng ${i + 1}`;
      if (x.loai === 'GHI_CHU') {
        if (!x.ghiChu) out.push(`${at}: ghi nội dung thực chứng.`);
        continue;
      }
      if (!x.maThamChieu) {
        out.push(`${at}: chọn bản ghi làm thực chứng.`);
        continue;
      }
      const found =
        x.loai === 'CONG_TRINH' ? await this.prisma.employeeProjectHistory.findFirst({ where: { id: x.maThamChieu, employeeId }, select: { id: true } })
        : x.loai === 'CHUNG_CHI' ? await this.prisma.employeeCertificate.findFirst({ where: { id: x.maThamChieu, employeeId }, select: { id: true } })
        : x.loai === 'DAO_TAO' ? await this.prisma.trainingAttendance.findFirst({ where: { id: x.maThamChieu, result: 'DAT', confirmedAt: { not: null }, OR: [{ employeeId }, { worker: { employeeId } }] }, select: { id: true } })
        : await this.prisma.employeeFile.findFirst({ where: { id: x.maThamChieu, employeeId }, select: { id: true } });
      if (!found) out.push(`${at}: bản ghi không thuộc hồ sơ của nhân viên này.`);
    }
    return out;
  }

  private async requirementRows(jobTitleId: string, cfg: NhanSuConfig): Promise<(RequirementLike & { note: string | null; competencyLevels: number | null })[]> {
    const rows = await this.prisma.jobTitleRequirement.findMany({ where: { jobTitleId }, include: { competency: { select: { name: true, levels: true } } }, orderBy: { sortOrder: 'asc' } });
    return rows.map((r) => ({
      id: r.id, kind: r.kind, competencyId: r.competencyId, competencyName: r.competency?.name ?? null, competencyLevels: r.competency?.levels ?? null, minLevel: r.minLevel, certType: r.certType,
      certTypeName: r.certType ? (cfg.loaiChungChi.find((t) => t.ma === r.certType)?.ten ?? r.certType) : null, minGrade: r.minGrade, minMonths: r.minMonths, workTypeCode: r.workTypeCode, workGrade: r.workGrade, minCount: r.minCount, note: r.note,
    }));
  }

  private requirementView(r: RequirementLike & { note: string | null }) {
    return {
      id: r.id, loai: r.kind, nangLucId: r.competencyId, tenNangLuc: r.competencyName ?? null, capToiThieu: r.minLevel, loaiChungChi: r.certType, tenLoaiChungChi: r.certTypeName ?? null, hangToiThieu: r.minGrade,
      soThangToiThieu: r.minMonths, loaiCongTrinh: r.workTypeCode, capCongTrinh: r.workGrade, soCongTrinhToiThieu: r.minCount, ghiChu: r.note,
    };
  }

  private competencyView(c: { id: string; code: string; name: string; group: string; levels: number; levelDescriptions: unknown; active: boolean }) {
    return { id: c.id, ma: c.code, ten: c.name, nhom: c.group, soCap: c.levels, moTaCap: Array.isArray(c.levelDescriptions) ? c.levelDescriptions : [], dangDung: c.active };
  }
}
