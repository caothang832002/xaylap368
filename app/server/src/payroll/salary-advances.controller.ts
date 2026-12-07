// M19-5 (docs/52 mục 3.5, 4.6): tạm ứng lương — lập (LUONG_LAP), trình và duyệt qua M14 loại DE_NGHI_CHI (đã dành sẵn), trừ vào kỳ lương
// của tháng `truVaoThang` (tự gợi ý: tháng của ngày tạm ứng nếu kỳ lương tháng đó chưa chốt, không thì tháng kế tiếp chưa chốt).
// - Người lập không lập tạm ứng cho chính mình; người lập, người trình không duyệt (bộ duyệt M14 loại trừ).
// - Số tiền chỉ người có LUONG_XEM và chính nhân viên thấy.
// - Kỳ lương tính lại thì lấy tạm ứng DA_DUYET chưa trừ có tháng trừ ≤ tháng của kỳ; chốt kỳ thì chuyển DA_TRU (hủy chốt thì trả lại).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { SELF_DECIDE_COMMENT } from '../approvals/approval-service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { monthText, parseMonth } from '../accounting/management-period.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { suggestDeductMonth } from './payroll-calc.js';

const zMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Tháng phải có dạng YYYY-MM.');
const AdvanceInput = z.object({
  nhanVienId: zUuid,
  ngay: zDate,
  soTien: zMoney,
  lyDo: z.string().trim().min(1, 'Cần lý do tạm ứng.').max(1000),
  truVaoThang: zMonth.nullable().optional(),
});
const DecideInput = z.object({ yKien: z.string().trim().max(1000).nullable().optional(), thayCho: zUuid.nullable().optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
const ListQuery = z.object({ nhanVienId: zUuid.optional(), trangThai: z.enum(['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'DA_TRU', 'HUY']).optional() });

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

type AdvanceRow = Awaited<ReturnType<PrismaService['salaryAdvance']['findUniqueOrThrow']>> & { employee: { code: string; fullName: string; userId: string | null } };

@Controller()
export class SalaryAdvancesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('tam-ung-luong')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const q = parseInput(ListQuery, query);
    const all = this.canViewAll(me);
    const own = all ? null : await this.prisma.employee.findFirst({ where: { userId: me.userId }, select: { id: true } });
    if (!all && !own) throw new ForbiddenException('Bạn không có quyền xem tạm ứng lương.');
    const rows = await this.prisma.salaryAdvance.findMany({
      where: { ...(all ? (q.nhanVienId ? { employeeId: q.nhanVienId } : {}) : { employeeId: own!.id }), ...(q.trangThai ? { status: q.trangThai } : {}) },
      include: { employee: { select: { code: true, fullName: true, userId: true } } },
      orderBy: [{ date: 'desc' }],
      take: 2000,
    });
    return rows.map((r) => this.view(me, r));
  }

  /**
   * M19-10 (docs/52 mục 6.5): chọn nhân viên khi lập tạm ứng lương — người lập lương (kế toán) không cần quyền xem hồ sơ nhân sự. Chỉ trả mã,
   * họ tên của nhân viên chưa nghỉ việc (không lương, không dữ liệu riêng tư), bỏ chính người đang lập (không tạm ứng cho mình).
   */
  @Get('tam-ung-luong/nhan-vien')
  async pickEmployees(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireMaker(me);
    const q = parseInput(z.object({ q: z.string().trim().max(100).optional() }), query ?? {});
    const rows = await this.prisma.employee.findMany({
      where: {
        status: { not: 'DA_NGHI' },
        // userId null (chưa nối tài khoản) vẫn phải hiện — NOT { userId } của SQL loại cả hàng null.
        AND: [{ OR: [{ userId: null }, { userId: { not: me.userId } }] }, ...(q.q ? [{ OR: [{ fullName: { contains: q.q, mode: 'insensitive' as const } }, { code: { contains: q.q, mode: 'insensitive' as const } }] }] : [])],
      },
      select: { id: true, code: true, fullName: true },
      orderBy: [{ code: 'asc' }],
      take: 50,
    });
    return rows.map((r) => ({ id: r.id, ma: r.code, hoTen: r.fullName }));
  }

  @Post('tam-ung-luong')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireMaker(me);
    const input = parseInput(AdvanceInput, body);
    if (input.soTien <= 0n) throw new BadRequestException('Số tiền tạm ứng phải lớn hơn 0.');
    const employee = await this.prisma.employee.findUnique({ where: { id: input.nhanVienId }, select: { id: true, userId: true, code: true } });
    if (!employee) throw new NotFoundException('Không tìm thấy nhân viên.');
    if (employee.userId && employee.userId === me.userId) throw new ForbiddenException('Bạn không lập tạm ứng lương cho chính mình.');
    const deductMonth = input.truVaoThang ? parseMonth(input.truVaoThang)! : await this.suggestedMonth(employee.id, input.ngay);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.salaryAdvance.create({ data: { employeeId: employee.id, date: input.ngay, amount: input.soTien, reason: input.lyDo, deductMonth, createdById: me.userId }, include: { employee: { select: { code: true, fullName: true, userId: true } } } });
      await writeAudit(tx, { entityType: 'SalaryAdvance', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { nhanVienId: employee.id, ngay: day(input.ngay), truVaoThang: day(deductMonth) } });
      return created;
    });
    return this.view(me, row);
  }

  @Put('tam-ung-luong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireMaker(me);
    const current = await this.find(id);
    if (current.status !== 'NHAP' && current.status !== 'TU_CHOI') throw new ConflictException('Chỉ sửa được tạm ứng nháp hoặc bị từ chối.');
    const input = parseInput(AdvanceInput, body);
    if (input.nhanVienId !== current.employeeId) throw new BadRequestException('Không đổi được nhân viên của tạm ứng.');
    if (input.soTien <= 0n) throw new BadRequestException('Số tiền tạm ứng phải lớn hơn 0.');
    const deductMonth = input.truVaoThang ? parseMonth(input.truVaoThang)! : await this.suggestedMonth(current.employeeId, input.ngay);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.salaryAdvance.update({ where: { id: current.id }, data: { date: input.ngay, amount: input.soTien, reason: input.lyDo, deductMonth, status: 'NHAP' }, include: { employee: { select: { code: true, fullName: true, userId: true } } } });
      await writeAudit(tx, { entityType: 'SalaryAdvance', entityId: current.id, action: 'SUA', projectId: null, userId: me.userId, after: { ngay: day(input.ngay), truVaoThang: day(deductMonth) } });
      return updated;
    });
    return this.view(me, row);
  }

  @Post('tam-ung-luong/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireMaker(me);
    const current = await this.find(id);
    if (current.status !== 'NHAP') throw new ConflictException('Chỉ trình được tạm ứng nháp.');
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.salaryAdvance.update({ where: { id: current.id }, data: { status: 'CHO_DUYET', submittedAt: new Date() } });
      const started = await startDocumentApproval(tx, this.prisma, me, 'DE_NGHI_CHI', current.id, this.docInfo(current));
      // M32-15: bậc "đội tự quyết" (chỉ khi chứng từ thuộc dự án — tạm ứng lương không thuộc dự án nên thực tế không vào nhánh này).
      if (started.phien.status === 'DA_DUYET') await tx.salaryAdvance.update({ where: { id: current.id }, data: { status: 'DA_DUYET', decidedById: current.createdById, decidedAt: new Date(), decisionNote: SELF_DECIDE_COMMENT } });
      await writeAudit(tx, { entityType: 'SalaryAdvance', entityId: current.id, action: 'TRINH', projectId: null, userId: me.userId });
      return started;
    });
    return { ...this.view(me, await this.find(current.id)), canhBaoDuyet: out.canhBao };
  }

  @Post('tam-ung-luong/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'DUYET', parseInput(DecideInput, body ?? {}));
  }

  @Post('tam-ung-luong/:id/tu-choi')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'TRA_LAI', parseInput(DecideInput, body ?? {}));
  }

  /** Hủy tạm ứng chưa trừ vào kỳ lương nào (nháp, chờ duyệt, đã duyệt). */
  @Post('tam-ung-luong/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireMaker(me);
    const input = parseInput(ReasonInput, body);
    const current = await this.find(id);
    if (!['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI'].includes(current.status)) throw new ConflictException('Tạm ứng đã trừ vào kỳ lương hoặc đã hủy — không hủy được.');
    await this.prisma.$transaction(async (tx) => {
      if (current.status === 'CHO_DUYET') await cancelDocumentApproval(tx, me, 'DE_NGHI_CHI', current.id, input.lyDo);
      await tx.salaryAdvance.update({ where: { id: current.id }, data: { status: 'HUY', decisionNote: input.lyDo } });
      await writeAudit(tx, { entityType: 'SalaryAdvance', entityId: current.id, action: 'HUY', projectId: null, userId: me.userId, before: { trangThai: current.status }, after: { lyDo: input.lyDo } });
    });
    return this.view(me, await this.find(current.id));
  }

  private async decide(me: UserContext, id: string, decision: 'DUYET' | 'TRA_LAI', input: z.infer<typeof DecideInput>) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const current = await this.find(id);
    if (current.status !== 'CHO_DUYET') throw new ConflictException('Tạm ứng không ở trạng thái chờ duyệt.');
    await this.prisma.$transaction(async (tx) => {
      const r = await decideDocumentApproval(tx, this.prisma, me, 'DE_NGHI_CHI', current.id, { decision, comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, legacy: { info: this.docInfo(current), submittedById: current.createdById, submittedAt: current.submittedAt } });
      if (r.status === 'DA_DUYET') await tx.salaryAdvance.update({ where: { id: current.id }, data: { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.yKien ?? null } });
      if (r.status === 'TRA_LAI') await tx.salaryAdvance.update({ where: { id: current.id }, data: { status: 'TU_CHOI', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.yKien ?? null } });
      await writeAudit(tx, { entityType: 'SalaryAdvance', entityId: current.id, action: decision, projectId: null, userId: me.userId, after: { phienDuyet: r.status } });
    });
    return this.view(me, await this.find(current.id));
  }

  private docInfo(r: { id: string; amount: bigint; createdById: string | null; employee: { code: string } }) {
    return { projectId: null, contractId: null, amount: r.amount, days: null, creatorId: r.createdById, title: `Tạm ứng lương ${r.employee.code}` };
  }

  /** Tháng gợi ý: bỏ qua các tháng mà kỳ lương có người này đã chốt hoặc đã chi. */
  private async suggestedMonth(employeeId: string, date: Date): Promise<Date> {
    const closed = await this.prisma.payrollLine.findMany({ where: { employeeId, period: { status: { in: ['DA_CHOT', 'DA_CHI'] } } }, select: { period: { select: { month: true } } } });
    return suggestDeductMonth(date, new Set(closed.map((c) => c.period.month.toISOString().slice(0, 7))));
  }

  private view(me: UserContext, r: AdvanceRow) {
    const own = r.employee.userId !== null && r.employee.userId === me.userId;
    const salary = (!me.external && can(me, 'LUONG_XEM', null)) || own;
    return {
      id: r.id, nhanVienId: r.employeeId, ma: r.employee.code, hoTen: r.employee.fullName, ngay: day(r.date), soTien: salary ? r.amount.toString() : null, lyDo: r.reason,
      trangThai: r.status, truVaoThang: r.deductMonth.toISOString().slice(0, 7), truVaoThangChu: monthText(r.deductMonth), daTruVaoKy: r.deductedPeriodId, nguoiLapId: r.createdById,
      trinhLuc: r.submittedAt, nguoiQuyetDinhId: r.decidedById, quyetDinhLuc: r.decidedAt, yKien: r.decisionNote,
    };
  }

  private async find(id: string): Promise<AdvanceRow> {
    const row = await this.prisma.salaryAdvance.findUnique({ where: { id: parseInput(zUuid, id) }, include: { employee: { select: { code: true, fullName: true, userId: true } } } });
    if (!row) throw new NotFoundException('Không tìm thấy tạm ứng lương.');
    return row;
  }

  private canViewAll(me: UserContext): boolean {
    return !me.external && (can(me, 'LUONG_XEM', null) || can(me, 'LUONG_LAP', null) || can(me, 'LUONG_CHOT', null));
  }

  private requireMaker(me: UserContext): void {
    if (me.external || !can(me, 'LUONG_LAP', null)) throw new ForbiddenException('Chỉ người lập lương (toàn công ty) làm được việc này.');
  }
}
