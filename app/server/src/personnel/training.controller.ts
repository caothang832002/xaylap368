// M19-7b (docs/52 mục 3.7, 4.9, 5; kiểm thử M19 số 16 — phần đào tạo): khóa đào tạo, kế hoạch năm, buổi, người học, xác nhận kết quả.
// Quyền:
// - Khóa, kế hoạch năm: sửa cần DAO_TAO_SUA toàn công ty; xem khóa: mọi tài khoản nội bộ; xem kế hoạch: DAO_TAO_SUA hoặc
//   NHAN_SU_HO_SO_XEM toàn công ty.
// - Buổi, người học, kết quả: DAO_TAO_SUA toàn công ty, hoặc DAO_TAO_SUA theo dự án với buổi tại dự án đó (chỉ huy trưởng — docs/52
//   mục 5). Xem buổi: như sửa, hoặc NHAN_SU_HO_SO_XEM toàn công ty. Người không xem được nhận "không tìm thấy".
// Quy tắc:
// - Người học: đúng một trong nhân viên hoặc công nhân M13 (CHECK trong cơ sở dữ liệu). Công nhân đã nối hồ sơ nhân viên
//   (Worker.employeeId) thì ghi theo nhân viên để một người không vào buổi hai lần. Công nhân thầu phụ không có hồ sơ vẫn ghi được.
// - Xác nhận kết quả: người xác nhận khác người học; buổi chưa bắt đầu thì chưa ghi kết quả; đạt phải có mặt. Đã xác nhận ĐẠT thì
//   không sửa (đã sinh chứng chỉ, đánh giá).
// - Người đạt (có hồ sơ nhân viên): mỗi năng lực khóa bồi dưỡng sinh một đánh giá năng lực (cấp theo khóa, ngày buổi, người đánh giá là
//   người xác nhận, thực chứng DAO_TAO trỏ người học) — chỉ khi cấp hiện tại thấp hơn cấp của khóa (không hạ cấp người đã cao hơn);
//   khóa có cấp chứng chỉ thì sinh EmployeeCertificate nguồn DAO_TAO, hạn = ngày buổi + số tháng hiệu lực (training-calc.ts).
//   Người đạt không có hồ sơ nhân viên: chỉ ghi kết quả (chứng chỉ ghi ở hồ sơ công nhân nếu cần — việc tay).
// - Tiền (kinh phí dự kiến, chi phí thực tế): số nguyên đồng.
// - Huấn luyện an toàn lao động theo luật (PL-08, nhóm đối tượng, chu kỳ) KHÔNG đặt ở đây — DS-9/M23-6 dùng lại các bảng này.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { TrainingPlanStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { currentLevels } from './competency-calc.js';
import { nhanSuConfig } from './hr-config.js';
import { planVersusActual, trainingCertificateExpiry, vnDay } from './training-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zCode = z.string().trim().regex(/^[A-Z0-9_.-]{1,40}$/, 'Mã chỉ gồm chữ in hoa không dấu, số, gạch dưới, gạch ngang, dấu chấm (tối đa 40 ký tự).');
const zInstant = z.string().datetime({ offset: true }).transform((v) => new Date(v));

const CourseInput = z
  .object({
    ma: zCode,
    ten: z.string().trim().min(1).max(300),
    loai: z.string().trim().min(1).max(40),
    nangLuc: z.array(z.object({ nangLucId: zUuid, cap: z.number().int().min(1).max(10) }).strict()).max(30).default([]),
    loaiChungChi: zText(40),
    loaiMay: zText(100),
    soThangHieuLuc: z.number().int().min(1).max(600).nullable().optional(),
    thoiLuongGio: z.number().int().min(0).max(10_000).nullable().optional(),
  })
  .strict();
const CourseUpdate = CourseInput.omit({ ma: true }).extend({ dangDung: z.boolean().optional() }).strict();

const PlanInput = z
  .object({
    nam: z.number().int().min(2000).max(2100),
    khoaId: zUuid,
    chucDanhId: zUuid.nullable().optional(),
    donViId: zUuid.nullable().optional(),
    nhanVienIds: z.array(zUuid).max(500).default([]),
    soNguoiDuKien: z.number().int().min(0).max(100_000),
    quyDuKien: z.number().int().min(1).max(4),
    kinhPhiDuKien: zMoney.default(0n),
    trangThai: z.nativeEnum(TrainingPlanStatus).default('DU_KIEN'),
    ghiChu: zText(1000),
  })
  .strict();

const SessionInput = z
  .object({
    khoaId: zUuid,
    keHoachId: zUuid.nullable().optional(),
    tu: zInstant,
    den: zInstant,
    diaDiem: zText(300),
    duAnId: zUuid.nullable().optional(),
    giangVienNhanVienId: zUuid.nullable().optional(),
    giangVien: zText(200),
    donViToChucId: zUuid.nullable().optional(),
    chiPhiThucTe: zMoney.default(0n),
    ghiChu: zText(2000),
  })
  .strict();

const LearnersInput = z.object({ nhanVienIds: z.array(zUuid).max(500).default([]), congNhanIds: z.array(zUuid).max(500).default([]) }).strict();

const ResultsInput = z
  .object({
    ketQua: z
      .array(z.object({ nguoiHocId: zUuid, coMat: z.boolean(), ketQua: z.enum(['DAT', 'KHONG_DAT', 'CHUA_CO']), diem: z.number().int().min(0).max(100).nullable().optional() }).strict())
      .min(1)
      .max(500),
  })
  .strict();

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

type SessionRow = Prisma.TrainingSessionGetPayload<{ include: { course: true } }>;

@Controller()
export class TrainingController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Khóa đào tạo

  @Get('dao-tao/khoa')
  async courses(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const rows = await this.prisma.trainingCourse.findMany({ include: { competencies: { include: { competency: { select: { code: true, name: true } } } } }, orderBy: { code: 'asc' } });
    return rows.map((c) => this.courseView(c));
  }

  @Post('dao-tao/khoa')
  async createCourse(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCompany(me);
    const input = parseInput(CourseInput, body);
    if (await this.prisma.trainingCourse.findUnique({ where: { code: input.ma } })) throw new ConflictException(`Mã khóa ${input.ma} đã có.`);
    await this.validateCourse(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.trainingCourse.create({ data: { code: input.ma, ...this.courseData(input), createdById: me.userId, competencies: { create: input.nangLuc.map((x) => ({ competencyId: x.nangLucId, level: x.cap })) } } });
      await writeAudit(tx, { entityType: 'TrainingCourse', entityId: c.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...c, nangLuc: input.nangLuc } });
      return c;
    });
    return this.courseView(await this.courseOr404(row.id));
  }

  @Put('dao-tao/khoa/:id')
  async updateCourse(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCompany(me);
    const before = await this.courseOr404(id);
    const input = parseInput(CourseUpdate, body);
    await this.validateCourse(input);
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.trainingCourse.update({ where: { id: before.id }, data: { ...this.courseData(input), ...(input.dangDung === undefined ? {} : { active: input.dangDung }) } });
      await tx.trainingCourseCompetency.deleteMany({ where: { courseId: before.id } });
      for (const x of input.nangLuc) await tx.trainingCourseCompetency.create({ data: { courseId: before.id, competencyId: x.nangLucId, level: x.cap } });
      await writeAudit(tx, { entityType: 'TrainingCourse', entityId: c.id, action: 'SUA', projectId: null, userId: me.userId, before, after: { ...c, nangLuc: input.nangLuc } });
    });
    return this.courseView(await this.courseOr404(before.id));
  }

  // ---------------------------------------------------------------- Kế hoạch năm

  @Get('dao-tao/ke-hoach')
  async plan(@CurrentUser() me: UserContext, @Query('nam') nam?: string) {
    this.requirePlanView(me);
    const year = this.year(nam);
    const rows = await this.prisma.trainingPlanLine.findMany({ where: { year }, include: { course: { select: { code: true, name: true } } }, orderBy: [{ plannedQuarter: 'asc' }, { createdAt: 'asc' }] });
    return { nam: year, dong: rows.map((r) => this.planView(r)) };
  }

  @Post('dao-tao/ke-hoach')
  async createPlan(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCompany(me);
    const input = parseInput(PlanInput, body);
    await this.validatePlan(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.trainingPlanLine.create({ data: { ...this.planData(input), createdById: me.userId }, include: { course: { select: { code: true, name: true } } } });
      await writeAudit(tx, { entityType: 'TrainingPlanLine', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
      return r;
    });
    return this.planView(row);
  }

  @Put('dao-tao/ke-hoach/:id')
  async updatePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCompany(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.trainingPlanLine.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy dòng kế hoạch đào tạo.');
    const input = parseInput(PlanInput, body);
    await this.validatePlan(input);
    if (input.nam !== before.year && (await this.prisma.trainingSession.findFirst({ where: { planLineId: before.id }, select: { id: true } }))) {
      throw new ConflictException('Dòng kế hoạch đã có buổi thực hiện — không đổi năm được.');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.trainingPlanLine.update({ where: { id: before.id }, data: this.planData(input), include: { course: { select: { code: true, name: true } } } });
      await writeAudit(tx, { entityType: 'TrainingPlanLine', entityId: r.id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.planView(row);
  }

  /** Kế hoạch năm so với thực hiện theo quý (docs/52 mục 4.9). */
  @Get('dao-tao/ke-hoach/thuc-hien')
  async planReport(@CurrentUser() me: UserContext, @Query('nam') nam?: string) {
    this.requirePlanView(me);
    const year = this.year(nam);
    const from = new Date(Date.UTC(year, 0, 1) - 7 * 3_600_000);
    const to = new Date(Date.UTC(year + 1, 0, 1) - 7 * 3_600_000);
    const [lines, sessions] = await Promise.all([
      this.prisma.trainingPlanLine.findMany({ where: { year }, include: { course: { select: { code: true, name: true } } } }),
      this.prisma.trainingSession.findMany({ where: { startAt: { gte: from, lt: to } }, select: { id: true, planLineId: true, startAt: true, actualCost: true, _count: { select: { attendances: { where: { present: true } } } } } }),
    ]);
    const sessionLikes = sessions.map((s) => ({ planLineId: s.planLineId, startAt: s.startAt, actualCost: s.actualCost, presentCount: s._count.attendances }));
    const summary = planVersusActual(lines, sessionLikes);
    return {
      nam: year,
      ...summary,
      theoDong: lines.map((l) => {
        const mine = sessionLikes.filter((s) => s.planLineId === l.id);
        return { ...this.planView(l), soBuoi: mine.length, soNguoiDaHoc: mine.reduce((n, s) => n + s.presentCount, 0), kinhPhiThucTe: mine.reduce((n, s) => n + s.actualCost, 0n).toString() };
      }),
    };
  }

  // ---------------------------------------------------------------- Buổi đào tạo

  @Get('dao-tao/buoi')
  async sessions(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.denyExternal(me);
    const q = parseInput(z.object({ khoaId: zUuid.optional(), duAnId: zUuid.optional(), nam: z.string().regex(/^\d{4}$/).optional() }).strict(), query);
    const where: Prisma.TrainingSessionWhereInput = { ...(q.khoaId ? { courseId: q.khoaId } : {}), ...(q.duAnId ? { projectId: q.duAnId } : {}) };
    if (q.nam) {
      const y = Number(q.nam);
      where.startAt = { gte: new Date(Date.UTC(y, 0, 1) - 7 * 3_600_000), lt: new Date(Date.UTC(y + 1, 0, 1) - 7 * 3_600_000) };
    }
    if (!this.companyViewer(me)) {
      const set = projectsWith(me, 'DAO_TAO_SUA');
      if (set === 'ALL') {
        where.projectId = q.duAnId ?? { not: null };
      } else {
        const ids = [...set].filter((id) => !q.duAnId || id === q.duAnId);
        where.projectId = { in: ids };
      }
    }
    const rows = await this.prisma.trainingSession.findMany({ where, include: { course: true, _count: { select: { attendances: true } } }, orderBy: { startAt: 'desc' }, take: 1000 });
    return rows.map((s) => ({ ...this.sessionView(s), soNguoiHoc: s._count.attendances }));
  }

  @Post('dao-tao/buoi')
  async createSession(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    const input = parseInput(SessionInput, body);
    this.requireSessionEdit(me, input.duAnId ?? null);
    await this.validateSession(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const s = await tx.trainingSession.create({ data: { ...this.sessionData(input), createdById: me.userId }, include: { course: true } });
      await writeAudit(tx, { entityType: 'TrainingSession', entityId: s.id, action: 'TAO', projectId: s.projectId, userId: me.userId, after: s });
      return s;
    });
    return this.sessionView(row);
  }

  @Get('dao-tao/buoi/:id')
  async session(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const s = await this.visibleSession(me, id);
    const attendances = await this.prisma.trainingAttendance.findMany({
      where: { sessionId: s.id },
      include: { employee: { select: { code: true, fullName: true } }, worker: { select: { code: true, fullName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...this.sessionView(s),
      nguoiHoc: attendances.map((a) => ({
        id: a.id, nhanVienId: a.employeeId, congNhanId: a.workerId, ma: a.employee?.code ?? a.worker?.code ?? null, hoTen: a.employee?.fullName ?? a.worker?.fullName ?? null,
        coMat: a.present, ketQua: a.result, diem: a.score, chungChiId: a.certificateId, nguoiXacNhanId: a.confirmedById, xacNhanLuc: a.confirmedAt,
      })),
    };
  }

  @Put('dao-tao/buoi/:id')
  async updateSession(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.editableSession(me, id);
    const input = parseInput(SessionInput, body);
    this.requireSessionEdit(me, input.duAnId ?? null);
    await this.validateSession(input);
    if (input.khoaId !== before.courseId || input.tu.getTime() !== before.startAt.getTime()) {
      if (await this.prisma.trainingAttendance.findFirst({ where: { sessionId: before.id, result: 'DAT', confirmedAt: { not: null } }, select: { id: true } })) {
        throw new ConflictException('Buổi đã có người được xác nhận đạt (đã sinh chứng chỉ, đánh giá) — không đổi khóa hay ngày buổi được.');
      }
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const s = await tx.trainingSession.update({ where: { id: before.id }, data: this.sessionData(input), include: { course: true } });
      await writeAudit(tx, { entityType: 'TrainingSession', entityId: s.id, action: 'SUA', projectId: s.projectId, userId: me.userId, before, after: s });
      return s;
    });
    return this.sessionView(row);
  }

  // ---------------------------------------------------------------- Người học, kết quả

  @Post('dao-tao/buoi/:id/nguoi-hoc')
  async addLearners(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const s = await this.editableSession(me, id);
    const input = parseInput(LearnersInput, body);
    if (!input.nhanVienIds.length && !input.congNhanIds.length) throw new BadRequestException('Chọn ít nhất một người học.');
    const employees = await this.prisma.employee.findMany({ where: { id: { in: input.nhanVienIds } }, select: { id: true } });
    if (employees.length !== new Set(input.nhanVienIds).size) throw new BadRequestException('Có nhân viên không tìm thấy.');
    const workers = await this.prisma.worker.findMany({ where: { id: { in: input.congNhanIds } }, select: { id: true, employeeId: true } });
    if (workers.length !== new Set(input.congNhanIds).size) throw new BadRequestException('Có công nhân không tìm thấy.');
    // Công nhân đã nối hồ sơ nhân viên: ghi theo nhân viên.
    const people = [
      ...new Set(input.nhanVienIds.map((x) => `E:${x}`)),
      ...new Set(workers.map((w) => (w.employeeId ? `E:${w.employeeId}` : `W:${w.id}`))),
    ];
    const unique = [...new Set(people)];
    const existing = await this.prisma.trainingAttendance.findMany({ where: { sessionId: s.id }, select: { employeeId: true, workerId: true } });
    const have = new Set(existing.map((a) => (a.employeeId ? `E:${a.employeeId}` : `W:${a.workerId}`)));
    const fresh = unique.filter((k) => !have.has(k));
    await this.prisma.$transaction(async (tx) => {
      for (const k of fresh) {
        const [kind, ref] = k.split(':') as ['E' | 'W', string];
        await tx.trainingAttendance.create({ data: { sessionId: s.id, ...(kind === 'E' ? { employeeId: ref } : { workerId: ref }) } });
      }
      await writeAudit(tx, { entityType: 'TrainingSession', entityId: s.id, action: 'THEM_NGUOI_HOC', projectId: s.projectId, userId: me.userId, after: { them: fresh } });
    });
    return { daThem: fresh.length, daCo: unique.length - fresh.length };
  }

  @Delete('dao-tao/nguoi-hoc/:id')
  async removeLearner(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const a = zUuid.safeParse(id).success ? await this.prisma.trainingAttendance.findUnique({ where: { id } }) : null;
    if (!a) throw new NotFoundException('Không tìm thấy người học.');
    const s = await this.editableSession(me, a.sessionId);
    if (a.confirmedAt) throw new ConflictException('Người học đã có kết quả xác nhận — không xóa được.');
    await this.prisma.$transaction(async (tx) => {
      await tx.trainingAttendance.delete({ where: { id: a.id } });
      await writeAudit(tx, { entityType: 'TrainingAttendance', entityId: a.id, action: 'XOA', projectId: s.projectId, userId: me.userId, before: a });
    });
    return { ok: true };
  }

  /** Xác nhận kết quả (docs/52 mục 4.9): người đạt có hồ sơ nhân viên → đánh giá năng lực DAO_TAO và chứng chỉ (nếu khóa có cấp). */
  @Post('dao-tao/buoi/:id/ket-qua')
  async confirmResults(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const s = await this.editableSession(me, id);
    const input = parseInput(ResultsInput, body);
    if (s.startAt.getTime() > Date.now()) throw new BadRequestException('Buổi đào tạo chưa diễn ra — chưa ghi kết quả được.');
    const ids = input.ketQua.map((x) => x.nguoiHocId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Một người học chỉ ghi một kết quả.');
    const rows = await this.prisma.trainingAttendance.findMany({
      where: { id: { in: ids }, sessionId: s.id },
      include: { employee: { select: { id: true, userId: true } }, worker: { select: { employeeId: true, employee: { select: { id: true, userId: true } } } } },
    });
    if (rows.length !== ids.length) throw new BadRequestException('Có người học không thuộc buổi này.');
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems: string[] = [];
    for (const [i, x] of input.ketQua.entries()) {
      const a = byId.get(x.nguoiHocId)!;
      const person = a.employee ?? a.worker?.employee ?? null;
      if (person?.userId && person.userId === me.userId) throw new ForbiddenException('Người xác nhận kết quả không tự xác nhận kết quả học của mình.');
      if (a.result === 'DAT' && a.confirmedAt) problems.push(`Dòng ${i + 1}: đã xác nhận đạt — không sửa được.`);
      if (x.ketQua === 'DAT' && !x.coMat) problems.push(`Dòng ${i + 1}: người vắng mặt không ghi đạt được.`);
    }
    if (problems.length) throw new BadRequestException({ message: 'Kết quả đào tạo chưa hợp lệ.', chiTiet: problems });

    const cfg = await nhanSuConfig(this.prisma);
    const course = await this.prisma.trainingCourse.findUniqueOrThrow({ where: { id: s.courseId }, include: { competencies: { include: { competency: { select: { levels: true, active: true } } } } } });
    const sessionDay = vnDay(s.startAt);
    const expiry = course.certType ? trainingCertificateExpiry(s.startAt, course.certValidityMonths) : null;
    const certTypeKnown = course.certType ? cfg.loaiChungChi.some((t) => t.ma === course.certType) : false;
    const now = new Date();
    const notes: string[] = [];
    let certificates = 0;
    let assessments = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const x of input.ketQua) {
        const a = byId.get(x.nguoiHocId)!;
        await tx.trainingAttendance.update({ where: { id: a.id }, data: { present: x.coMat, result: x.ketQua, score: x.diem ?? null, confirmedById: x.ketQua === 'CHUA_CO' ? null : me.userId, confirmedAt: x.ketQua === 'CHUA_CO' ? null : now } });
        if (x.ketQua !== 'DAT') continue;
        const employeeId = a.employeeId ?? a.worker?.employeeId ?? null;
        if (!employeeId) {
          notes.push('Người học không có hồ sơ nhân viên: chỉ ghi kết quả, không sinh chứng chỉ, đánh giá năng lực.');
          continue;
        }
        const history = await tx.competencyAssessment.findMany({ where: { employeeId, assessedOn: { lte: sessionDay } }, select: { competencyId: true, level: true, assessedOn: true, createdAt: true } });
        const levels = currentLevels(history);
        for (const cc of course.competencies) {
          if (!cc.competency.active || cc.level > cc.competency.levels) continue;
          if ((levels.get(cc.competencyId)?.level ?? 0) >= cc.level) continue;
          const assessment = await tx.competencyAssessment.create({ data: { employeeId, competencyId: cc.competencyId, level: cc.level, assessedOn: sessionDay, assessorId: me.userId, note: `Đạt khóa đào tạo ${course.code} – ${course.name}.` } });
          await tx.competencyEvidence.create({ data: { assessmentId: assessment.id, kind: 'DAO_TAO', refId: a.id, note: null } });
          assessments += 1;
        }
        if (course.certType && certTypeKnown) {
          const cert = await tx.employeeCertificate.create({
            data: { employeeId, certType: course.certType, machineType: course.certMachineType, issuer: `Khóa đào tạo ${course.code}`, issueDate: sessionDay, expiryDate: expiry, source: 'DAO_TAO', note: `Sinh từ buổi đào tạo ngày ${day(sessionDay)}.`, createdById: me.userId },
          });
          await tx.trainingAttendance.update({ where: { id: a.id }, data: { certificateId: cert.id } });
          certificates += 1;
        } else if (course.certType) {
          notes.push(`Loại chứng chỉ "${course.certType}" của khóa không còn trong cấu hình — không sinh chứng chỉ.`);
        }
      }
      await writeAudit(tx, { entityType: 'TrainingSession', entityId: s.id, action: 'XAC_NHAN_KET_QUA', projectId: s.projectId, userId: me.userId, after: { ketQua: input.ketQua, soChungChi: certificates, soDanhGia: assessments } });
    }, { timeout: 30_000, maxWait: 30_000 });
    return { soDong: input.ketQua.length, soChungChiSinhRa: certificates, soDanhGiaSinhRa: assessments, ngayBuoi: day(sessionDay), hanChungChi: day(expiry), ghiChu: [...new Set(notes)] };
  }

  // ---------------------------------------------------------------- Nội bộ

  private denyExternal(me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireCompany(me: UserContext) {
    if (me.external || !can(me, 'DAO_TAO_SUA', null)) throw new ForbiddenException('Chỉ người có quyền đào tạo toàn công ty (DAO_TAO_SUA) sửa được khóa, kế hoạch đào tạo.');
  }

  private companyViewer(me: UserContext) {
    return !me.external && (can(me, 'DAO_TAO_SUA', null) || can(me, 'NHAN_SU_HO_SO_XEM', null));
  }

  private requirePlanView(me: UserContext) {
    if (!this.companyViewer(me)) throw new ForbiddenException('Bạn không có quyền xem kế hoạch đào tạo (cần DAO_TAO_SUA hoặc NHAN_SU_HO_SO_XEM toàn công ty).');
  }

  private requireSessionEdit(me: UserContext, projectId: string | null) {
    if (me.external || !can(me, 'DAO_TAO_SUA', projectId)) {
      throw new ForbiddenException(projectId ? 'Bạn không có quyền đào tạo ở dự án này.' : 'Buổi đào tạo không thuộc dự án cần quyền đào tạo toàn công ty.');
    }
  }

  private year(nam?: string): number {
    const y = nam ? Number(nam) : new Date().getUTCFullYear();
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new BadRequestException('Năm không hợp lệ.');
    return y;
  }

  private async courseOr404(id: string) {
    const c = zUuid.safeParse(id).success ? await this.prisma.trainingCourse.findUnique({ where: { id }, include: { competencies: { include: { competency: { select: { code: true, name: true } } } } } }) : null;
    if (!c) throw new NotFoundException('Không tìm thấy khóa đào tạo.');
    return c;
  }

  private async sessionOr404(id: string): Promise<SessionRow> {
    const s = zUuid.safeParse(id).success ? await this.prisma.trainingSession.findUnique({ where: { id }, include: { course: true } }) : null;
    if (!s) throw new NotFoundException('Không tìm thấy buổi đào tạo.');
    return s;
  }

  private async visibleSession(me: UserContext, id: string): Promise<SessionRow> {
    this.denyExternal(me);
    const s = await this.sessionOr404(id);
    if (this.companyViewer(me) || (s.projectId && can(me, 'DAO_TAO_SUA', s.projectId))) return s;
    throw new NotFoundException('Không tìm thấy buổi đào tạo.');
  }

  private async editableSession(me: UserContext, id: string): Promise<SessionRow> {
    const s = await this.visibleSession(me, id);
    this.requireSessionEdit(me, s.projectId);
    return s;
  }

  private async validateCourse(input: z.infer<typeof CourseUpdate>) {
    const cfg = await nhanSuConfig(this.prisma);
    const problems: string[] = [];
    if (!cfg.loaiKhoaDaoTao.some((t) => t.ma === input.loai)) problems.push(`Loại khóa "${input.loai}" không có trong cấu hình.`);
    const certType = input.loaiChungChi ? cfg.loaiChungChi.find((t) => t.ma === input.loaiChungChi) : undefined;
    if (input.loaiChungChi && !certType) problems.push(`Loại chứng chỉ "${input.loaiChungChi}" không có trong cấu hình.`);
    if (certType?.hanhNghe) problems.push('Chứng chỉ hành nghề hoạt động xây dựng do cơ quan có thẩm quyền cấp — khóa đào tạo không sinh loại này.');
    if (certType?.vanHanhMay && !input.loaiMay) problems.push('Chứng chỉ vận hành máy phải ghi loại máy.');
    if (input.loaiMay && !certType?.vanHanhMay) problems.push('Chỉ chứng chỉ vận hành máy mới ghi loại máy.');
    if (!input.loaiChungChi && input.soThangHieuLuc) problems.push('Khóa không cấp chứng chỉ thì không ghi số tháng hiệu lực.');
    const ids = input.nangLuc.map((x) => x.nangLucId);
    if (new Set(ids).size !== ids.length) problems.push('Một năng lực chỉ ghi một lần.');
    const comps = new Map((await this.prisma.competency.findMany({ where: { id: { in: ids } } })).map((c) => [c.id, c]));
    for (const [i, x] of input.nangLuc.entries()) {
      const c = comps.get(x.nangLucId);
      if (!c || !c.active) problems.push(`Năng lực ${i + 1}: chọn năng lực đang dùng trong khung.`);
      else if (x.cap > c.levels) problems.push(`Năng lực ${i + 1}: cấp đạt phải từ 1 đến ${c.levels}.`);
    }
    if (problems.length) throw new BadRequestException({ message: 'Khóa đào tạo chưa hợp lệ.', chiTiet: problems });
  }

  private courseData(input: z.infer<typeof CourseUpdate>) {
    return { name: input.ten, kind: input.loai, certType: input.loaiChungChi, certMachineType: input.loaiMay, certValidityMonths: input.loaiChungChi ? (input.soThangHieuLuc ?? null) : null, durationHours: input.thoiLuongGio ?? null };
  }

  private async validatePlan(input: z.infer<typeof PlanInput>) {
    const problems: string[] = [];
    if (!(await this.prisma.trainingCourse.findUnique({ where: { id: input.khoaId }, select: { id: true } }))) problems.push('Không tìm thấy khóa đào tạo.');
    if (input.chucDanhId && !(await this.prisma.jobTitle.findUnique({ where: { id: input.chucDanhId }, select: { id: true } }))) problems.push('Không tìm thấy chức danh.');
    if (input.donViId && !(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) problems.push('Không tìm thấy đơn vị.');
    const people = [...new Set(input.nhanVienIds)];
    if (people.length && (await this.prisma.employee.count({ where: { id: { in: people } } })) !== people.length) problems.push('Có nhân viên trong danh sách không tìm thấy.');
    if (input.kinhPhiDuKien < 0n) problems.push('Kinh phí dự kiến không âm.');
    if (problems.length) throw new BadRequestException({ message: 'Kế hoạch đào tạo chưa hợp lệ.', chiTiet: problems });
  }

  private planData(input: z.infer<typeof PlanInput>) {
    return {
      year: input.nam, courseId: input.khoaId, targetJobTitleId: input.chucDanhId ?? null, targetOrgUnitId: input.donViId ?? null, targetEmployeeIds: [...new Set(input.nhanVienIds)],
      plannedCount: input.soNguoiDuKien, plannedQuarter: input.quyDuKien, plannedBudget: input.kinhPhiDuKien, status: input.trangThai, note: input.ghiChu,
    };
  }

  private async validateSession(input: z.infer<typeof SessionInput>) {
    const problems: string[] = [];
    if (input.den.getTime() < input.tu.getTime()) problems.push('Giờ kết thúc không được trước giờ bắt đầu.');
    const course = await this.prisma.trainingCourse.findUnique({ where: { id: input.khoaId }, select: { id: true, active: true } });
    if (!course || !course.active) problems.push('Chọn khóa đào tạo đang dùng.');
    if (input.keHoachId) {
      const line = await this.prisma.trainingPlanLine.findUnique({ where: { id: input.keHoachId }, select: { courseId: true, year: true, status: true } });
      if (!line) problems.push('Không tìm thấy dòng kế hoạch.');
      else {
        if (line.courseId !== input.khoaId) problems.push('Dòng kế hoạch thuộc khóa khác.');
        if (line.year !== vnDay(input.tu).getUTCFullYear()) problems.push('Buổi phải diễn ra trong năm của dòng kế hoạch.');
        if (line.status === 'HUY') problems.push('Dòng kế hoạch đã hủy.');
      }
    }
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) problems.push('Không tìm thấy dự án.');
    if (input.giangVienNhanVienId && !(await this.prisma.employee.findUnique({ where: { id: input.giangVienNhanVienId }, select: { id: true } }))) problems.push('Không tìm thấy nhân viên giảng viên.');
    if (input.donViToChucId && !(await this.prisma.partner.findUnique({ where: { id: input.donViToChucId }, select: { id: true } }))) problems.push('Không tìm thấy đơn vị tổ chức.');
    if (input.chiPhiThucTe < 0n) problems.push('Chi phí thực tế không âm.');
    if (problems.length) throw new BadRequestException({ message: 'Buổi đào tạo chưa hợp lệ.', chiTiet: problems });
  }

  private sessionData(input: z.infer<typeof SessionInput>) {
    return {
      courseId: input.khoaId, planLineId: input.keHoachId ?? null, startAt: input.tu, endAt: input.den, location: input.diaDiem, projectId: input.duAnId ?? null,
      instructorEmployeeId: input.giangVienNhanVienId ?? null, instructorName: input.giangVien, partnerId: input.donViToChucId ?? null, actualCost: input.chiPhiThucTe, note: input.ghiChu,
    };
  }

  private courseView(c: Prisma.TrainingCourseGetPayload<{ include: { competencies: { include: { competency: { select: { code: true; name: true } } } } } }>) {
    return {
      id: c.id, ma: c.code, ten: c.name, loai: c.kind, loaiChungChi: c.certType, loaiMay: c.certMachineType, soThangHieuLuc: c.certValidityMonths, thoiLuongGio: c.durationHours, dangDung: c.active,
      nangLuc: c.competencies.map((x) => ({ nangLucId: x.competencyId, ma: x.competency.code, ten: x.competency.name, cap: x.level })),
    };
  }

  private planView(r: Prisma.TrainingPlanLineGetPayload<{ include: { course: { select: { code: true; name: true } } } }>) {
    return {
      id: r.id, nam: r.year, khoa: { id: r.courseId, ma: r.course.code, ten: r.course.name }, chucDanhId: r.targetJobTitleId, donViId: r.targetOrgUnitId,
      nhanVienIds: Array.isArray(r.targetEmployeeIds) ? r.targetEmployeeIds : [], soNguoiDuKien: r.plannedCount, quyDuKien: r.plannedQuarter, kinhPhiDuKien: r.plannedBudget.toString(), trangThai: r.status, ghiChu: r.note,
    };
  }

  private sessionView(s: SessionRow) {
    return {
      id: s.id, khoa: { id: s.courseId, ma: s.course.code, ten: s.course.name }, keHoachId: s.planLineId, tu: s.startAt, den: s.endAt, ngay: day(vnDay(s.startAt)), diaDiem: s.location, duAnId: s.projectId,
      giangVienNhanVienId: s.instructorEmployeeId, giangVien: s.instructorName, donViToChucId: s.partnerId, chiPhiThucTe: s.actualCost.toString(), ghiChu: s.note,
    };
  }
}
