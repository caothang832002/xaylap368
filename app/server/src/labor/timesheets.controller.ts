// M13-2 (docs/49 mục 3.2, 4.1–4.4, 4.11, 4.12): thẻ chấm công theo tổ – ngày – ca.
// - Khóa đồng bộ do máy khách sinh: gửi lại cùng khóa trả thẻ đã có, không tạo trùng (như nhật ký M2).
// - Mỗi dự án, ngày, ca, tổ chỉ một thẻ đang hiệu lực; thẻ đã duyệt không sửa đè — đính chính tạo thẻ mới trỏ về thẻ cũ, duyệt lại.
// - Gửi duyệt: kiểm tra chặn theo dòng bằng tiếng Việt (mục 4.2); cảnh báo không chặn; PL-52 chỉ đánh giá khi pháp chế đã nhập ngưỡng.
// - Người lập không tự duyệt (IAM-02); đội trưởng chỉ lập thẻ cho tổ mình là tổ trưởng.
// - Duyệt: quy đổi công theo số phút một công của cấu hình lúc duyệt; M13-9: ghi sổ chi phí M12 nguồn CHAM_CONG, CA_MAY trong cùng
//   giao dịch (đính chính: đảo phần của thẻ cũ rồi ghi thẻ mới — cost/timesheet-cost.ts, cost/cost-posting.ts).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpException, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { checkResult, type RuleCheck } from '../legal/rules.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { equipmentEligibility } from '../deadlines/deadlines-calc.js';
import { dispatchWarnings } from '../machines/dispatch-service.js';
import { meterMismatch, operatorCertificateProblem, parseMeter } from '../machines/machine-calc.js';
import { operatorCertificates } from '../machines/operator-certificates.js';
import { machineConfig } from '../machines/machines.controller.js';
import { laborConfig, shiftConfig } from './labor.controller.js';
import { resolveShift, shiftCodeOf, shiftEndMinutes, shiftLabel, shiftWhere, type ShiftConfig } from './shift-config.js';
import { syncMaintenanceOrders } from '../machines/machine-service.js';
import { syncTimesheetCost } from '../cost/cost-posting.js';
import { hasAnyLimit, overtimeBreaches, overtimeLimitsOf, PL52_NO_THRESHOLD, PL52_RULE_CODE, sheetProblems, workdays } from './timesheet-calc.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { onDailyCostSourceChanged } from '../output/daily-unit-cost.js';
import { briefingWarningsForTimesheet } from '../safety/safety-briefing-calc.js';
import { flagLocation, checkInRadiusM } from './site-check.js';

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

const PL11_MACHINE_RULE = 'PL-11-KIEM-DINH-MAY';
const PL54_RULE = 'PL-54-CHUNG-CHI-VAN-HANH';
const ATTENDANCE = ['CO_MAT', 'VANG_CO_PHEP', 'VANG_KHONG_PHEP', 'NGHI_OM', 'DIEU_DI'] as const;
const zMinutes = z.number().int('Giờ phải ghi bằng số phút nguyên.').min(0, 'Giờ không được âm.').max(1440);
const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ vào, giờ ra phải có dạng HH:MM.');
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const scaled = parseQuantity(String(value).replace(',', '.'));
  if (scaled === null || scaled <= 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số dương, tối đa 4 chữ số lẻ.' });
    return z.NEVER;
  }
  return scaled;
});
const WorkRef = { hangMucId: zUuid.nullable().optional(), dongBoqKey: zUuid.nullable().optional(), congViecTienDoId: zUuid.nullable().optional(), moTa: zText(500) };
const WorkerLine = z.object({ congNhanId: zUuid, coMat: z.enum(ATTENDANCE).optional(), gioVao: zTime.nullable().optional(), gioRa: zTime.nullable().optional(), phutThuong: zMinutes.optional(), phutLamThem: zMinutes.optional(), ghiChu: zText(500) });
const LaborLine = z.object({ congNhanId: zUuid, ...WorkRef, phutThuong: zMinutes.optional(), phutLamThem: zMinutes.optional() });
const QuantityLine = z.object({ ...WorkRef, khoiLuong: zQuantity, donVi: zText(30) });
// M13-4 (docs/49 mục 3.2): giờ máy trên thẻ — máy, người vận hành (công nhân, tùy chọn), dòng công việc (tùy chọn), số đồng hồ đầu
// và cuối ca (tùy chọn), giờ chạy, giờ chờ (có lý do). Giờ ghi bằng phút như dòng công nhân.
const zMeterText = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const scaled = parseMeter(value);
  if (scaled === null) {
    ctx.addIssue({ code: 'custom', message: 'Số đồng hồ phải là số không âm, tối đa 4 chữ số lẻ.' });
    return z.NEVER;
  }
  return scaled;
});
const MachineLine = z.object({
  mayId: zUuid, nguoiVanHanhId: zUuid.nullable().optional(), ...WorkRef, dongHoDau: zMeterText.nullable().optional(), dongHoCuoi: zMeterText.nullable().optional(),
  phutChay: zMinutes.optional(), phutCho: zMinutes.optional(), lyDoCho: zText(200), ghiChu: zText(500),
});
const Content = {
  ghiChu: zText(2000),
  viDo: z.number().min(-90).max(90).nullable().optional(),
  kinhDo: z.number().min(-180).max(180).nullable().optional(),
  congNhan: z.array(WorkerLine).max(300),
  phanBo: z.array(LaborLine).max(3000).optional(),
  khoiLuong: z.array(QuantityLine).max(300).optional(),
  may: z.array(MachineLine).max(100).optional(),
};
const zSyncKey = z.string().min(8).max(100);
// GL-2: `ca` là mã ca của danh mục cấu hình `caLamViec` (CA_1, CA_2, CA_3…) hoặc giá trị cũ CA_NGAY / CA_DEM.
const CreateInput = z.object({ khoaDongBo: zSyncKey, ngay: zDate, ca: z.string().trim().min(1, 'Cần chọn ca.').max(20), toDoiId: zUuid, ...Content });
const UpdateInput = z.object(Content);
const CorrectionInput = z.object({ khoaDongBo: zSyncKey, lyDo: z.string().trim().min(1, 'Phải ghi lý do đính chính.').max(1000), ...Content });
const RejectInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do từ chối.').max(1000) });
const BatchInput = z.object({ ids: z.array(zUuid).min(1).max(200) });
type ContentInput = z.infer<typeof UpdateInput>;

const DETAIL = { workers: { orderBy: { sortOrder: 'asc' } }, laborLines: { orderBy: { sortOrder: 'asc' } }, quantities: { orderBy: { sortOrder: 'asc' } }, machineLines: { orderBy: { sortOrder: 'asc' } } } as const;
type SheetRow = Awaited<ReturnType<ScopedPrisma['timesheet']['findUniqueOrThrow']>> & {
  workers: { workerId: string; attendance: (typeof ATTENDANCE)[number]; timeIn: string | null; timeOut: string | null; regularMinutes: number; overtimeMinutes: number; workdaysRegular: { toFixed(n: number): string } | null; workdaysOvertime: { toFixed(n: number): string } | null; note: string | null }[];
  laborLines: { workerId: string; wbsNodeId: string | null; boqLineKey: string | null; scheduleTaskId: string | null; description: string | null; regularMinutes: number; overtimeMinutes: number }[];
  quantities: { wbsNodeId: string | null; boqLineKey: string | null; scheduleTaskId: string | null; description: string | null; quantity: { toFixed(n: number): string }; unit: string | null }[];
  machineLines: { machineId: string; operatorWorkerId: string | null; wbsNodeId: string | null; boqLineKey: string | null; scheduleTaskId: string | null; description: string | null; meterStart: { toFixed(n: number): string } | null; meterEnd: { toFixed(n: number): string } | null; runMinutes: number; idleMinutes: number; idleReason: string | null; note: string | null }[];
};
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const ddmmyyyy = (d: Date) => iso(d)!.split('-').reverse().join('/');

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

@Controller()
export class TimesheetsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Danh sách, chi tiết

  @Get('du-an/:projectId/cham-cong')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') from?: string, @Query('denNgay') to?: string, @Query('toDoiId') crewId?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const all = this.seesAll(me, projectId);
    if (!all && !can(me, 'CHAM_CONG_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem thẻ chấm công của dự án này.');
    const ledCrews = all ? [] : (await this.prisma.crew.findMany({ where: { leaderUserId: me.userId }, select: { id: true } })).map((c) => c.id);
    const rows = await scoped.timesheet.findMany({
      where: {
        projectId,
        ...(from ? { date: { gte: parseInput(zDate, from), ...(to ? { lte: parseInput(zDate, to) } : {}) } } : to ? { date: { lte: parseInput(zDate, to) } } : {}),
        ...(crewId && zUuid.safeParse(crewId).success ? { crewId } : {}),
        ...(status && ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI'].includes(status) ? { status: status as 'NHAP' } : {}),
        // Chỉ có quyền lập: thấy thẻ mình lập và thẻ của tổ mình là tổ trưởng.
        ...(all ? {} : { OR: [{ authorId: me.userId }, { crewId: { in: ledCrews } }] }),
      },
      include: { _count: { select: { workers: true } }, workers: { select: { regularMinutes: true, overtimeMinutes: true } } },
      orderBy: [{ date: 'desc' }, { shift: 'asc' }, { createdAt: 'asc' }],
      take: 2000,
    });
    const [crews, users, shifts] = await Promise.all([this.crewNames(rows.map((r) => r.crewId)), this.userNames(rows.map((r) => r.authorId)), shiftConfig(this.prisma)]);
    return rows.map((r) => ({
      id: r.id, ngay: iso(r.date), ca: r.shift, maCa: shiftCodeOf(shifts, r), tenCa: shiftLabel(shifts, r), toDoiId: r.crewId, tenToDoi: crews.get(r.crewId) ?? null, trangThai: r.status, nguoiLapId: r.authorId, nguoiLap: users.get(r.authorId) ?? null,
      soCongNhan: r._count.workers, tongPhutThuong: r.workers.reduce((s, w) => s + w.regularMinutes, 0), tongPhutLamThem: r.workers.reduce((s, w) => s + w.overtimeMinutes, 0),
      laDinhChinh: r.correctsTimesheetId !== null, conHieuLuc: r.supersededAt === null, guiLuc: r.submittedAt, duyetLuc: r.approvedAt,
    }));
  }

  @Get('cham-cong/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, me, await this.sheetOr404(scoped, me, id));
  }

  // ---------------------------------------------------------------- Lập, sửa, xóa nháp

  @Post('du-an/:projectId/cham-cong')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CHAM_CONG_LAP', projectId);
    const input = parseInput(CreateInput, body);
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;
    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập thẻ chấm công cho ngày chưa đến.');
    await this.assertCrewAllowed(me, projectId, input.toDoiId);
    const shifts = await shiftConfig(this.prisma);
    const ca = resolveShift(shifts, input.ca);
    const existing = await this.effectiveSheet(scoped, projectId, input.ngay, ca.shiftCode, input.toDoiId, shifts);
    if (existing) {
      const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (again) return again;
      throw new ConflictException({ message: 'Tổ này đã có thẻ chấm công cho ngày và ca này. Hãy mở thẻ đã có để sửa hoặc đính chính.', theDaCoId: existing.id });
    }
    const children = await this.childrenData(scoped, projectId, input);
    // Hai lượt POST song song (cùng khóa đồng bộ, hoặc cùng tổ–ngày–ca) từng làm Prisma ném lỗi ràng buộc
    // duy nhất mà không đổi thành HTTP, nên máy chủ trả 500. Khóa tư vấn theo giao dịch xếp hàng lượt ghi;
    // lỗi trùng còn lại trả 409 hoặc đúng thẻ đã có.
    const lockKey = `${iso(input.ngay)}|${ca.shiftCode}|${input.toDoiId}`;
    try {
      const created = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${projectId}), hashtext(${lockKey}))::text`;
        const dupKey = await tx.timesheet.findUnique({ where: { syncKey: input.khoaDongBo }, select: { id: true } });
        if (dupKey) return null;
        const clash = await tx.timesheet.findFirst({ where: { projectId, date: input.ngay, ...shiftWhere(shifts, ca.shiftCode), crewId: input.toDoiId, correctsTimesheetId: null }, select: { id: true } });
        if (clash) throw new ConflictException({ message: 'Tổ này đã có thẻ chấm công cho ngày và ca này. Hãy mở thẻ đã có để sửa hoặc đính chính.', theDaCoId: clash.id });
        const row = await tx.timesheet.create({
          data: { projectId, date: input.ngay, shift: ca.shift, shiftCode: ca.shiftCode, crewId: input.toDoiId, authorId: me.userId, syncKey: input.khoaDongBo, ...this.headerData(input), ...children },
          include: DETAIL,
        });
        await writeAudit(tx, { entityType: 'Timesheet', entityId: row.id, action: 'TAO', projectId, userId: me.userId, after: row });
        return row;
      });
      if (!created) {
        const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
        if (again) return again;
        throw new ConflictException('Khóa đồng bộ vừa được dùng cho một thẻ khác. Hãy thử lại.');
      }
      return { ...(await this.view(scoped, me, created as SheetRow)), daCo: false };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (isUniqueViolation(error)) {
        const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
        if (again) return again;
        const existing = await this.effectiveSheet(scoped, projectId, input.ngay, ca.shiftCode, input.toDoiId, shifts);
        if (existing) throw new ConflictException({ message: 'Tổ này đã có thẻ chấm công cho ngày và ca này. Hãy mở thẻ đã có để sửa hoặc đính chính.', theDaCoId: existing.id });
        throw new ConflictException('Không lưu được thẻ chấm công vì trùng dữ liệu. Hãy thử lại.');
      }
      throw error;
    }
  }

  /** Sửa nháp: chỉ người lập, khi còn NHAP hoặc bị TU_CHOI (sửa xong trở lại NHAP rồi gửi lại). Thay toàn bộ nội dung; ngày, ca, tổ giữ nguyên. */
  @Put('cham-cong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    const input = parseInput(UpdateInput, body);
    const children = await this.childrenData(scoped, before.projectId, input);
    const after = await scoped.$transaction(async (tx) => {
      await this.clearChildren(tx, id);
      const row = await tx.timesheet.update({ where: { id }, data: { status: 'NHAP', ...this.headerData(input), ...children }, include: DETAIL });
      await writeAudit(tx, { entityType: 'Timesheet', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    return this.view(scoped, me, after as SheetRow);
  }

  @Delete('cham-cong/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    if (before.status !== 'NHAP' || before.round > 0) throw new ConflictException('Thẻ đã gửi duyệt nên không xóa được.');
    await scoped.$transaction(async (tx) => {
      await tx.timesheet.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'Timesheet', entityId: id, action: 'XOA_NHAP', projectId: before.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Gửi duyệt, duyệt, từ chối

  @Post('cham-cong/:id/gui-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    await this.assertValid(before);
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.timesheet.update({ where: { id }, data: { status: 'CHO_DUYET', submittedAt: new Date(), round: { increment: 1 }, rejectReason: null }, include: DETAIL });
      await writeAudit(tx, { entityType: 'Timesheet', entityId: id, action: 'GUI_DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'CHO_DUYET', lanGui: row.round } });
      return row as SheetRow;
    });
    await this.recordOvertimeChecks(scoped, after, me.userId);
    return this.view(scoped, me, after);
  }

  @Post('cham-cong/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const sheet = await this.approveOne(scoped, me, await this.sheetOr404(scoped, me, id));
    return this.view(scoped, me, sheet);
  }

  /** Duyệt nhiều thẻ một lần (mục 4.4): mỗi thẻ kiểm và duyệt riêng; thẻ lỗi không làm hỏng các thẻ khác. */
  @Post('du-an/:projectId/cham-cong/duyet-nhieu')
  async approveMany(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CHAM_CONG_DUYET', projectId);
    const { ids } = parseInput(BatchInput, body);
    const results: { id: string; daDuyet: boolean; loi: string | null }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        const sheet = await scoped.timesheet.findFirst({ where: { id, projectId }, include: DETAIL });
        if (!sheet) throw new NotFoundException('Không tìm thấy thẻ chấm công trong dự án này.');
        await this.approveOne(scoped, me, sheet as SheetRow);
        results.push({ id, daDuyet: true, loi: null });
      } catch (error) {
        const response = (error as { getResponse?: () => unknown }).getResponse?.();
        const message = typeof response === 'object' && response && 'message' in response ? String((response as { message: unknown }).message) : error instanceof Error ? error.message : String(error);
        const details = typeof response === 'object' && response && 'chiTiet' in response ? (response as { chiTiet: string[] }).chiTiet : [];
        results.push({ id, daDuyet: false, loi: [message, ...details].join(' ') });
      }
    }
    return { soDaDuyet: results.filter((r) => r.daDuyet).length, ketQua: results };
  }

  @Post('cham-cong/:id/tu-choi')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const sheet = await this.sheetOr404(scoped, me, id);
    requirePermission(me, 'CHAM_CONG_DUYET', sheet.projectId);
    requireDifferentApprover(sheet.authorId, me.userId);
    if (sheet.status !== 'CHO_DUYET') throw new ConflictException('Thẻ chấm công không ở trạng thái chờ duyệt.');
    const { lyDo } = parseInput(RejectInput, body);
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.timesheet.update({ where: { id }, data: { status: 'TU_CHOI', rejectedById: me.userId, rejectedAt: new Date(), rejectReason: lyDo }, include: DETAIL });
      await writeAudit(tx, { entityType: 'Timesheet', entityId: id, action: 'TU_CHOI', projectId: sheet.projectId, userId: me.userId, before: { trangThai: sheet.status }, after: { trangThai: 'TU_CHOI', lyDo } });
      return row as SheetRow;
    });
    return this.view(scoped, me, after);
  }

  // ---------------------------------------------------------------- Đính chính

  /** Đính chính thẻ ĐÃ DUYỆT: không sửa đè. Tạo thẻ mới trỏ về thẻ cũ, có lý do, chờ duyệt lại; khi thẻ mới được duyệt thì thẻ cũ hết hiệu lực. */
  @Post('cham-cong/:id/dinh-chinh')
  async correct(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const original = await this.sheetOr404(scoped, me, id);
    requirePermission(me, 'CHAM_CONG_LAP', original.projectId);
    await this.assertCrewAllowed(me, original.projectId, original.crewId);
    const input = parseInput(CorrectionInput, body);
    const resent = await this.findBySyncKey(scoped, me, original.projectId, input.khoaDongBo);
    if (resent) return resent;
    if (original.status !== 'DA_DUYET' || original.supersededAt) throw new ConflictException('Chỉ đính chính thẻ đã duyệt còn hiệu lực. Thẻ chưa duyệt thì sửa trực tiếp.');
    const pending = await scoped.timesheet.findFirst({ where: { correctsTimesheetId: id, supersededAt: null, status: { not: 'DA_DUYET' } }, select: { id: true } });
    if (pending) throw new ConflictException({ message: 'Thẻ này đang có bản đính chính chờ xử lý. Hãy sửa bản đó.', banDinhChinhId: pending.id });
    const children = await this.childrenData(scoped, original.projectId, input);
    const draft = { ...original, id: '', correctsTimesheetId: id, workers: children.workers.create, laborLines: children.laborLines.create } as unknown as SheetRow;
    await this.assertValid(draft);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.timesheet.create({
        data: {
          projectId: original.projectId, date: original.date, shift: original.shift, shiftCode: shiftCodeOf(await shiftConfig(this.prisma), original), crewId: original.crewId, authorId: me.userId, syncKey: input.khoaDongBo,
          correctsTimesheetId: id, correctionReason: input.lyDo, status: 'CHO_DUYET', submittedAt: new Date(), round: 1, ...this.headerData(input), ...children,
        },
        include: DETAIL,
      });
      await writeAudit(tx, { entityType: 'Timesheet', entityId: row.id, action: 'DINH_CHINH', projectId: original.projectId, userId: me.userId, before: original, after: row });
      return row as SheetRow;
    });
    await this.recordOvertimeChecks(scoped, created, me.userId);
    return { ...(await this.view(scoped, me, created)), daCo: false };
  }

  // ---------------------------------------------------------------- Nội bộ

  private seesAll(me: UserContext, projectId: string): boolean {
    return can(me, 'CHAM_CONG_XEM', projectId) || can(me, 'CHAM_CONG_DUYET', projectId);
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const found = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!found) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /** Thẻ xem được: qua lớp lọc phạm vi dự án; người chỉ có quyền lập thấy thẻ mình lập, thẻ của tổ mình là tổ trưởng. Không thấy thì 404. */
  private async sheetOr404(scoped: ScopedPrisma, me: UserContext, id: string): Promise<SheetRow> {
    const sheet = zUuid.safeParse(id).success ? ((await scoped.timesheet.findUnique({ where: { id }, include: DETAIL })) as SheetRow | null) : null;
    if (!sheet) throw new NotFoundException('Không tìm thấy thẻ chấm công.');
    if (this.seesAll(me, sheet.projectId)) return sheet;
    if (can(me, 'CHAM_CONG_LAP', sheet.projectId)) {
      if (sheet.authorId === me.userId) return sheet;
      const crew = await this.prisma.crew.findUnique({ where: { id: sheet.crewId }, select: { leaderUserId: true } });
      if (crew?.leaderUserId === me.userId) return sheet;
    }
    throw new NotFoundException('Không tìm thấy thẻ chấm công.');
  }

  private async ownEditable(scoped: ScopedPrisma, me: UserContext, id: string): Promise<SheetRow> {
    const sheet = await this.sheetOr404(scoped, me, id);
    requirePermission(me, 'CHAM_CONG_LAP', sheet.projectId);
    if (sheet.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được sửa, gửi thẻ chấm công của mình.');
    if (sheet.status !== 'NHAP' && sheet.status !== 'TU_CHOI') throw new ConflictException('Thẻ đã gửi duyệt hoặc đã duyệt nên không sửa được. Thẻ đã duyệt thì đính chính.');
    return sheet;
  }

  /**
   * Đội trưởng chỉ lập thẻ cho tổ mình là tổ trưởng: khi quyền lập ở dự án này CHỈ đến từ vai trò đội trưởng. Người có quyền lập qua
   * vai trò khác (chỉ huy trưởng, kỹ thuật hiện trường) lập được cho mọi tổ. Tổ phải còn dùng.
   */
  private async assertCrewAllowed(me: UserContext, projectId: string, crewId: string): Promise<void> {
    const crew = await this.prisma.crew.findUnique({ where: { id: crewId }, select: { active: true, name: true, leaderUserId: true } });
    if (!crew) throw new BadRequestException('Không tìm thấy tổ đội.');
    if (!crew.active) throw new BadRequestException(`Tổ đội "${crew.name}" đã ngừng dùng.`);
    const viaOtherRole = me.roles.some((r) => (r.projectId === null || r.projectId === projectId) && r.role !== 'DOI_TRUONG' && ROLE_PERMISSIONS[r.role].includes('CHAM_CONG_LAP'));
    if (!viaOtherRole && crew.leaderUserId !== me.userId) throw new ForbiddenException(`Bạn chỉ lập được thẻ chấm công cho tổ mình phụ trách; bạn không phải tổ trưởng của "${crew.name}".`);
  }

  /** Thẻ đang hiệu lực của khóa dự án – ngày – ca – tổ: thẻ gốc (không phải bản đính chính) chưa bị thay. */
  private effectiveSheet(scoped: ScopedPrisma, projectId: string, date: Date, shiftCode: string, crewId: string, shifts: ShiftConfig) {
    return scoped.timesheet.findFirst({ where: { projectId, date, ...shiftWhere(shifts, shiftCode), crewId, correctsTimesheetId: null }, select: { id: true } });
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập.
    const existing = await this.prisma.timesheet.findUnique({ where: { syncKey }, select: { id: true, authorId: true, projectId: true } });
    if (!existing) return null;
    if (existing.authorId !== me.userId || existing.projectId !== projectId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một thẻ chấm công khác.');
    const sheet = (await scoped.timesheet.findUniqueOrThrow({ where: { id: existing.id }, include: DETAIL })) as SheetRow;
    return { ...(await this.view(scoped, me, sheet)), daCo: true };
  }

  private headerData(input: ContentInput) {
    return { note: input.ghiChu || null, latitude: input.viDo ?? null, longitude: input.kinhDo ?? null };
  }

  private async clearChildren(tx: Tx, id: string): Promise<void> {
    await tx.timesheetWorker.deleteMany({ where: { timesheetId: id } });
    await tx.timesheetLaborLine.deleteMany({ where: { timesheetId: id } });
    await tx.timesheetQuantity.deleteMany({ where: { timesheetId: id } });
    await tx.timesheetMachineLine.deleteMany({ where: { timesheetId: id } });
  }

  /** Kiểm tham chiếu (công nhân, hạng mục, dòng BOQ, công việc tiến độ thuộc dự án) và dựng dữ liệu dòng. Lỗi gom lại báo một lần. */
  private async childrenData(scoped: ScopedPrisma, projectId: string, input: ContentInput) {
    const problems: string[] = [];
    const labor = input.phanBo ?? [];
    const quantities = input.khoiLuong ?? [];
    const machineLines = input.may ?? [];
    const workerIds = [...new Set([...input.congNhan.map((w) => w.congNhanId), ...labor.map((l) => l.congNhanId), ...machineLines.map((m) => m.nguoiVanHanhId).filter((v): v is string => Boolean(v))])];
    const workers = workerIds.length ? await this.prisma.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, code: true, fullName: true, active: true } }) : [];
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const seen = new Set<string>();
    input.congNhan.forEach((w, i) => {
      const found = workerOf.get(w.congNhanId);
      if (!found) problems.push(`Dòng công nhân ${i + 1}: không tìm thấy công nhân.`);
      else if (!found.active) problems.push(`Dòng công nhân ${i + 1}: ${found.fullName} đã nghỉ (ngừng dùng).`);
      if (seen.has(w.congNhanId)) problems.push(`Dòng công nhân ${i + 1}: công nhân bị lặp trên thẻ.`);
      seen.add(w.congNhanId);
    });
    labor.forEach((l, i) => {
      if (!workerOf.has(l.congNhanId)) problems.push(`Dòng phân bổ ${i + 1}: không tìm thấy công nhân.`);
    });
    // M13-4: máy phải có trong danh mục, đang dùng (không ngừng dùng, chưa trả); giờ chờ phải có lý do; người vận hành là công nhân.
    const machineIds = [...new Set(machineLines.map((m) => m.mayId))];
    const machines = machineIds.length ? await this.prisma.machine.findMany({ where: { id: { in: machineIds } }, select: { id: true, code: true, status: true } }) : [];
    const machineOf = new Map(machines.map((m) => [m.id, m]));
    machineLines.forEach((m, i) => {
      const found = machineOf.get(m.mayId);
      if (!found) problems.push(`Dòng máy ${i + 1}: không tìm thấy máy.`);
      else if (found.status === 'NGUNG_DUNG' || found.status === 'DA_TRA') problems.push(`Dòng máy ${i + 1}: máy ${found.code} đã ${found.status === 'DA_TRA' ? 'trả' : 'ngừng dùng'}.`);
      if (m.nguoiVanHanhId && !workerOf.has(m.nguoiVanHanhId)) problems.push(`Dòng máy ${i + 1}: không tìm thấy người vận hành.`);
      if ((m.phutCho ?? 0) > 0 && !m.lyDoCho) problems.push(`Dòng máy ${i + 1}: có giờ chờ thì phải ghi lý do chờ.`);
      if ((m.phutChay ?? 0) + (m.phutCho ?? 0) === 0) problems.push(`Dòng máy ${i + 1}: chưa có giờ chạy hoặc giờ chờ.`);
    });
    const refs = [...labor, ...quantities];
    refs.forEach((r, i) => {
      if (!r.hangMucId && !r.dongBoqKey && !r.congViecTienDoId) problems.push(`${i < labor.length ? `Dòng phân bổ ${i + 1}` : `Dòng khối lượng ${i - labor.length + 1}`}: phải chọn hạng mục, dòng BOQ hoặc công việc tiến độ.`);
    });
    // Dòng máy không bắt buộc dòng công việc (giờ chờ cả ca), nhưng nếu ghi thì phải thuộc dự án.
    refs.push(...(machineLines as unknown as typeof refs));
    const wbsIds = [...new Set(refs.map((r) => r.hangMucId).filter((v): v is string => Boolean(v)))];
    if (wbsIds.length && (await scoped.wbsNode.count({ where: { projectId, id: { in: wbsIds } } })) !== wbsIds.length) problems.push('Có hạng mục không thuộc dự án này.');
    const lineKeys = [...new Set(refs.map((r) => r.dongBoqKey).filter((v): v is string => Boolean(v)))];
    if (lineKeys.length) {
      const found = await scoped.boqLine.findMany({ where: { projectId, lineKey: { in: lineKeys } }, select: { lineKey: true }, distinct: ['lineKey'] });
      if (found.length !== lineKeys.length) problems.push('Có dòng BOQ không thuộc hợp đồng của dự án này.');
    }
    const taskIds = [...new Set(refs.map((r) => r.congViecTienDoId).filter((v): v is string => Boolean(v)))];
    if (taskIds.length && (await scoped.scheduleTask.count({ where: { projectId, id: { in: taskIds } } })) !== taskIds.length) problems.push('Có công việc tiến độ không thuộc dự án này.');
    if (problems.length) throw new BadRequestException({ message: 'Thẻ chấm công chưa hợp lệ.', chiTiet: problems });
    return {
      workers: {
        create: input.congNhan.map((w, i) => ({
          projectId, workerId: w.congNhanId, attendance: w.coMat ?? 'CO_MAT', timeIn: w.gioVao ?? null, timeOut: w.gioRa ?? null, regularMinutes: w.phutThuong ?? 0, overtimeMinutes: w.phutLamThem ?? 0, note: w.ghiChu || null, sortOrder: i,
        })),
      },
      laborLines: {
        create: labor.map((l, i) => ({
          projectId, workerId: l.congNhanId, wbsNodeId: l.hangMucId ?? null, boqLineKey: l.dongBoqKey ?? null, scheduleTaskId: l.congViecTienDoId ?? null, description: l.moTa || null, regularMinutes: l.phutThuong ?? 0, overtimeMinutes: l.phutLamThem ?? 0, sortOrder: i,
        })),
      },
      quantities: {
        create: quantities.map((q, i) => ({ projectId, wbsNodeId: q.hangMucId ?? null, boqLineKey: q.dongBoqKey ?? null, scheduleTaskId: q.congViecTienDoId ?? null, description: q.moTa || null, quantity: formatQuantity(q.khoiLuong), unit: q.donVi || null, sortOrder: i })),
      },
      machineLines: {
        create: machineLines.map((m, i) => ({
          projectId, machineId: m.mayId, operatorWorkerId: m.nguoiVanHanhId ?? null, wbsNodeId: m.hangMucId ?? null, boqLineKey: m.dongBoqKey ?? null, scheduleTaskId: m.congViecTienDoId ?? null, description: m.moTa || null,
          meterStart: m.dongHoDau == null ? null : formatQuantity(m.dongHoDau), meterEnd: m.dongHoCuoi == null ? null : formatQuantity(m.dongHoCuoi), runMinutes: m.phutChay ?? 0, idleMinutes: m.phutCho ?? 0, idleReason: m.lyDoCho || null, note: m.ghiChu || null, sortOrder: i,
        })),
      },
    };
  }

  /** Lỗi chặn của thẻ (mục 4.2), gồm cả trùng giờ với thẻ khác cùng ngày, cùng ca của cùng công nhân (kể cả ở dự án khác). */
  private async problemsOf(sheet: SheetRow): Promise<string[]> {
    const config = await laborConfig(this.prisma);
    const names = await this.workerNames(sheet.workers.map((w) => w.workerId).concat(sheet.laborLines.map((l) => l.workerId)));
    const nameOf = (id: string) => names.get(id) ?? 'Công nhân';
    const problems = sheetProblems(sheet.workers, sheet.laborLines, config.phutToiDaMotCa, nameOf);
    const busy = sheet.workers.filter((w) => w.regularMinutes + w.overtimeMinutes > 0).map((w) => w.workerId);
    if (busy.length) {
      const exclude = [sheet.id, sheet.correctsTimesheetId].filter((x): x is string => Boolean(x));
      const shifts = await shiftConfig(this.prisma);
      const clashes = await this.prisma.timesheetWorker.findMany({
        where: {
          workerId: { in: busy }, OR: [{ regularMinutes: { gt: 0 } }, { overtimeMinutes: { gt: 0 } }],
          timesheet: { date: sheet.date, ...shiftWhere(shifts, shiftCodeOf(shifts, sheet)), id: { notIn: exclude }, supersededAt: null, status: { in: ['CHO_DUYET', 'DA_DUYET'] } },
        },
        select: { workerId: true },
      });
      for (const workerId of new Set(clashes.map((c) => c.workerId))) problems.push(`${nameOf(workerId)}: đã có giờ ở một thẻ chấm công khác cùng ngày ${ddmmyyyy(sheet.date)}, cùng ca (có thể ở dự án khác).`);
    }
    return problems;
  }

  private async assertValid(sheet: SheetRow): Promise<void> {
    if (!sheet.workers.length) throw new BadRequestException('Thẻ chấm công chưa có công nhân nào.');
    const problems = await this.problemsOf(sheet);
    if (problems.length) throw new BadRequestException({ message: 'Thẻ chấm công chưa gửi duyệt được.', chiTiet: problems });
  }

  private async approveOne(scoped: ScopedPrisma, me: UserContext, sheet: SheetRow): Promise<SheetRow> {
    requirePermission(me, 'CHAM_CONG_DUYET', sheet.projectId);
    requireDifferentApprover(sheet.authorId, me.userId);
    if (sheet.status !== 'CHO_DUYET') throw new ConflictException('Thẻ chấm công không ở trạng thái chờ duyệt.');
    // Kiểm lại lúc duyệt: một thẻ khác của cùng công nhân có thể vừa được duyệt sau khi thẻ này gửi.
    await this.assertValid(sheet);
    const config = await laborConfig(this.prisma);
    const machineCfg = await machineConfig(this.prisma);
    const approved = await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): thẻ có ngày trong tháng đã khóa kỳ quản trị thì không duyệt (thẻ đã duyệt là căn cứ tiền công).
      await assertPeriodsOpen(tx, [sheet.date], 'duyệt');
      const now = new Date();
      const rows = await tx.timesheetWorker.findMany({ where: { timesheetId: sheet.id } });
      for (const w of rows) {
        await tx.timesheetWorker.update({ where: { id: w.id }, data: { workdaysRegular: workdays(w.regularMinutes, config.phutMotCong), workdaysOvertime: workdays(w.overtimeMinutes, config.phutMotCong) } });
      }
      if (sheet.correctsTimesheetId) {
        await tx.timesheet.update({ where: { id: sheet.correctsTimesheetId }, data: { supersededAt: now } });
        await writeAudit(tx, { entityType: 'Timesheet', entityId: sheet.correctsTimesheetId, action: 'HET_HIEU_LUC', projectId: sheet.projectId, userId: me.userId, after: { thayBoi: sheet.id } });
      }
      const row = await tx.timesheet.update({ where: { id: sheet.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: now, minutesPerWorkday: config.phutMotCong, overtimeFactorBp: config.heSoLamThemPhanVan, idleCostRatioBp: machineCfg.tyLeGioChoPhanVan }, include: DETAIL });
      // M13-4 (docs/49 mục 3.3): thẻ đã duyệt có số đồng hồ cuối ca thì thêm một lần ghi đồng hồ (nguồn thẻ chấm công) cho mỗi máy —
      // lấy số lớn nhất của máy đó trên thẻ; thời điểm là cuối ngày của thẻ (ca đêm tính sang sáng hôm sau).
      const ends = new Map<string, bigint>();
      for (const l of sheet.machineLines ?? []) {
        const end = l.meterEnd ? parseMeter(l.meterEnd.toFixed(4)) : null;
        if (end !== null && (!ends.has(l.machineId) || end > ends.get(l.machineId)!)) ends.set(l.machineId, end);
      }
      // Số đồng hồ ghi vào lúc kết thúc ca (giờ Việt Nam) theo danh mục ca (GL-2); ca qua nửa đêm thì sang ngày hôm sau.
      const shifts = await shiftConfig(this.prisma);
      const readAt = new Date(sheet.date.getTime() + shiftEndMinutes(shifts, shiftCodeOf(shifts, sheet)) * 60 * 1000 - 7 * 3600 * 1000);
      for (const [machineId, value] of ends) {
        await tx.machineMeterReading.create({ data: { machineId, readAt, value: formatQuantity(value), source: 'THE_CHAM_CONG', sourceId: sheet.id, userId: me.userId } });
      }
      // M13-9 (docs/49 mục 4.4, 4.9): ghi sổ chi phí — bút toán đảo của thẻ cũ (đã hết hiệu lực) trước, rồi bút toán của thẻ này.
      if (sheet.correctsTimesheetId) await syncTimesheetCost(tx as unknown as ScopedPrisma, sheet.correctsTimesheetId, me.userId);
      await syncTimesheetCost(tx as unknown as ScopedPrisma, sheet.id, me.userId);
      await writeAudit(tx, { entityType: 'Timesheet', entityId: sheet.id, action: 'DUYET', projectId: sheet.projectId, userId: me.userId, before: { trangThai: sheet.status }, after: { trangThai: 'DA_DUYET', phutMotCong: config.phutMotCong } });
      return row as SheetRow;
    });
    // M13-5 (docs/49 mục 4.6): số đồng hồ mới của máy trên thẻ có thể làm kế hoạch bảo dưỡng theo giờ máy đến hạn.
    const machineIds = [...new Set((sheet.machineLines ?? []).map((l) => l.machineId))];
    if (machineIds.length) await syncMaintenanceOrders(this.prisma, todayVietnam(), me.userId, machineIds);
    // M21-5 (docs/54 mục 4.4): thẻ được duyệt (kể cả đính chính — thẻ cũ hết hiệu lực) → tính lại giá thành ngày của các ngày liên quan.
    const replaced = sheet.correctsTimesheetId ? await this.prisma.timesheet.findUnique({ where: { id: sheet.correctsTimesheetId }, select: { date: true } }) : null;
    await onDailyCostSourceChanged(this.prisma, sheet.projectId, [sheet.date, replaced?.date]);
    return approved;
  }

  /** PL-52: chỉ đánh giá khi pháp chế đã nhập ngưỡng; tham số trống thì không đánh giá (trả thông báo "chưa có ngưỡng"). */
  private async overtimeStatus(sheet: SheetRow): Promise<{ checks: RuleCheck[]; coNguong: boolean; thongBao: string | null; vuot: { congNhanId: string; hoTen: string; noiDung: string[] }[] }> {
    const rule = await this.rules.findRule(PL52_RULE_CODE, { date: sheet.date, fundingSource: null });
    const limits = overtimeLimitsOf(rule?.params);
    if (!rule || !hasAnyLimit(limits)) return { checks: [], coNguong: false, thongBao: PL52_NO_THRESHOLD, vuot: [] };
    const workers = sheet.workers.filter((w) => w.overtimeMinutes > 0);
    const names = await this.workerNames(workers.map((w) => w.workerId));
    const year = sheet.date.getUTCFullYear();
    const month = sheet.date.getUTCMonth();
    const exclude = [sheet.id, sheet.correctsTimesheetId].filter((x): x is string => Boolean(x));
    const others = workers.length
      ? await this.prisma.timesheetWorker.findMany({
          where: { workerId: { in: workers.map((w) => w.workerId) }, overtimeMinutes: { gt: 0 }, timesheet: { id: { notIn: exclude }, status: 'DA_DUYET', supersededAt: null, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } } },
          select: { workerId: true, overtimeMinutes: true, timesheet: { select: { date: true } } },
        })
      : [];
    const vuot: { congNhanId: string; hoTen: string; noiDung: string[] }[] = [];
    for (const w of workers) {
      const mine = others.filter((o) => o.workerId === w.workerId);
      const sum = (pred: (d: Date) => boolean) => w.overtimeMinutes + mine.filter((o) => pred(o.timesheet.date)).reduce((s, o) => s + o.overtimeMinutes, 0);
      const breaches = overtimeBreaches({ day: sum((d) => d.getTime() === sheet.date.getTime()), month: sum((d) => d.getUTCMonth() === month), year: sum(() => true) }, limits);
      if (breaches.length) vuot.push({ congNhanId: w.workerId, hoTen: names.get(w.workerId) ?? 'Công nhân', noiDung: breaches });
    }
    const checks = vuot.length
      ? vuot.map((v) => checkResult(PL52_RULE_CODE, rule, true, `${v.hoTen}: ${v.noiDung.join('; ')}`, { congNhanId: v.congNhanId }))
      : [checkResult(PL52_RULE_CODE, rule, false, 'Giờ làm thêm trên thẻ không vượt ngưỡng đã nhập.')];
    return { checks, coNguong: true, thongBao: null, vuot };
  }

  private async recordOvertimeChecks(scoped: ScopedPrisma, sheet: SheetRow, userId: string): Promise<void> {
    const status = await this.overtimeStatus(sheet);
    // M13-4: kèm kết quả PL-11 (kiểm định máy), PL-54 (chứng chỉ người vận hành) — đều chỉ cảnh báo.
    const machine = await this.machineStatus(sheet);
    const checks = [...status.checks, ...machine.checks];
    if (checks.length) await this.rules.record(scoped, { projectId: sheet.projectId, entityType: 'Timesheet', entityId: sheet.id }, checks, userId);
  }

  /** Cảnh báo không chặn: hạng mục đang có lệnh dừng thi công (PL-08); cảnh báo máy (M13-4); không được điều động (M13-8). */
  private async warnings(scoped: ScopedPrisma, sheet: SheetRow): Promise<string[]> {
    const out: string[] = [];
    const wbsIds = [...new Set([...sheet.laborLines, ...sheet.quantities].map((l) => l.wbsNodeId).filter((v): v is string => Boolean(v)))];
    if (wbsIds.length) {
      const stops = await scoped.stopWorkOrder.findMany({ where: { projectId: sheet.projectId, status: 'DANG_DUNG', wbsNodeId: { in: wbsIds } }, select: { wbsNodeId: true } });
      if (stops.length) {
        const nodes = await scoped.wbsNode.findMany({ where: { id: { in: stops.map((s) => s.wbsNodeId!) } }, select: { code: true, name: true } });
        for (const n of nodes) out.push(`Hạng mục ${n.code} ${n.name} đang có lệnh dừng thi công (PL-08) mà vẫn có giờ công.`);
      }
    }
    out.push(...(await this.machineStatus(sheet)).canhBao);
    // M13-8 (docs/49 mục 4.2, kiểm thử 6): công nhân, tổ, máy không có điều động đã xác nhận về dự án ngày thẻ (chỉ đối tượng đã dùng điều động).
    const workerIds = sheet.workers.filter((w) => w.attendance === 'CO_MAT').map((w) => w.workerId);
    const machineIds = [...new Set((sheet.machineLines ?? []).map((l) => l.machineId))];
    const [crew, workers, machines] = await Promise.all([
      sheet.crewId ? this.prisma.crew.findUnique({ where: { id: sheet.crewId }, select: { code: true, name: true } }) : null,
      workerIds.length ? this.prisma.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, fullName: true } }) : [],
      machineIds.length ? this.prisma.machine.findMany({ where: { id: { in: machineIds } }, select: { id: true, code: true } }) : [],
    ]);
    out.push(
      ...(await dispatchWarnings(
        this.prisma,
        { projectId: sheet.projectId, date: sheet.date, crewId: sheet.crewId, workerIds, machineIds },
        { crew: crew ? `${crew.code} – ${crew.name}` : null, workers: new Map(workers.map((w) => [w.id, w.fullName])), machines: new Map(machines.map((m) => [m.id, m.code])) },
      )),
    );
    // M23-2 (docs/56 mục 4.1, mục 10): có mặt mà chưa dự họp an toàn đầu ca; người mới chưa phổ biến nội quy dự án — chỉ cảnh báo.
    out.push(...(await briefingWarningsForTimesheet(this.prisma, { projectId: sheet.projectId, date: sheet.date, workerIds }, new Map(workers.map((w) => [w.id, w.fullName])))));
    return out;
  }

  /**
   * M13-4 (docs/49 mục 4.2): cảnh báo của giờ máy — không chặn. Máy hỏng, đang sửa mà có giờ chạy; máy thuộc diện kiểm định mà
   * chưa có, không đạt, hết hạn kiểm định tại ngày thẻ (PL-11); người vận hành không có chứng chỉ loại máy hoặc hết hạn (đề xuất
   * PL-54); giờ chạy lệch số đồng hồ quá mức cấu hình. Kết quả pháp lý (PL-11, PL-54) ghi vào LegalCheckResult khi gửi duyệt.
   */
  private async machineStatus(sheet: SheetRow): Promise<{ canhBao: string[]; checks: RuleCheck[] }> {
    const lines = sheet.machineLines ?? [];
    if (!lines.length) return { canhBao: [], checks: [] };
    const ids = [...new Set(lines.map((l) => l.machineId))];
    const operatorIds = [...new Set(lines.map((l) => l.operatorWorkerId).filter((v): v is string => Boolean(v)))];
    const [machines, inspections, operators, config, pl11, pl54] = await Promise.all([
      this.prisma.machine.findMany({ where: { id: { in: ids } } }),
      this.prisma.equipmentInspection.findMany({ where: { machineId: { in: ids } } }),
      operatorIds.length ? this.prisma.worker.findMany({ where: { id: { in: operatorIds } }, select: { id: true, fullName: true, employeeId: true } }) : [],
      machineConfig(this.prisma),
      this.rules.findRule(PL11_MACHINE_RULE, { date: sheet.date, fundingSource: null }),
      this.rules.findRule(PL54_RULE, { date: sheet.date, fundingSource: null }),
    ]);
    const machineOf = new Map(machines.map((m) => [m.id, m]));
    const operatorOf = new Map(operators.map((o) => [o.id, o]));
    // PL-54 (CHUA-DOI-CHIEU, chỉ cảnh báo): chứng chỉ vận hành máy đọc một nguồn — bảng chứng chỉ chung (theo công nhân và hồ sơ nhân viên
    // đã nối). M23-6b chuyển dữ liệu cũ ở Worker.certificates về bảng này.
    const operatorCerts = await operatorCertificates(this.prisma, operators);
    const certificatesOf = (o: (typeof operators)[number]) => operatorCerts.get(o.id) ?? [];
    const canhBao: string[] = [];
    const checks: RuleCheck[] = [];
    const runOf = (id: string) => lines.filter((l) => l.machineId === id).reduce((s, l) => s + l.runMinutes, 0);
    for (const id of ids) {
      const m = machineOf.get(id);
      if (!m) continue;
      const name = `Máy ${m.code} – ${m.name}`;
      const run = runOf(id);
      if (run > 0 && (m.status === 'HONG' || m.status === 'DANG_SUA')) canhBao.push(`${name} đang ${m.status === 'HONG' ? 'hỏng' : 'sửa'} mà có giờ chạy trên thẻ.`);
      if (run > 0 && m.requiresInspection) {
        const eligible = equipmentEligibility(m, inspections.filter((i) => i.machineId === id), sheet.date);
        if (!eligible.duDieuKienSuDung) {
          const text = `${name}: ${eligible.lyDo.join(' ')} Không đủ điều kiện sử dụng mà có giờ chạy (PL-11, chỉ cảnh báo).`;
          canhBao.push(text);
          checks.push(checkResult(PL11_MACHINE_RULE, pl11, true, text, { mayId: id }));
        } else checks.push(checkResult(PL11_MACHINE_RULE, pl11, false, `${name}: còn hạn kiểm định.`, { mayId: id }));
      }
    }
    lines.forEach((l, i) => {
      const m = machineOf.get(l.machineId);
      if (!m) return;
      const mismatch = meterMismatch({ meterStart: l.meterStart ? parseMeter(l.meterStart.toFixed(4)) : null, meterEnd: l.meterEnd ? parseMeter(l.meterEnd.toFixed(4)) : null, runMinutes: l.runMinutes }, m.measure, config.phutLechDongHoChoPhep);
      if (mismatch) canhBao.push(`Dòng máy ${i + 1} (${m.code}): ${mismatch}.`);
      if (l.operatorWorkerId && l.runMinutes > 0) {
        const op = operatorOf.get(l.operatorWorkerId);
        const problem = op ? operatorCertificateProblem(certificatesOf(op), m.machineType, sheet.date) : null;
        if (op && problem) {
          const text = `${op.fullName} vận hành máy ${m.code}: ${problem} (PL-54, chỉ cảnh báo).`;
          canhBao.push(text);
          checks.push(checkResult(PL54_RULE, pl54, true, text, { mayId: m.id, congNhanId: op.id }));
        } else if (op) checks.push(checkResult(PL54_RULE, pl54, false, `${op.fullName} có chứng chỉ vận hành loại máy ${m.machineType}.`, { mayId: m.id, congNhanId: op.id }));
      }
    });
    canhBao.push(...(await this.preShiftCheckWarnings(sheet, ids, machineOf)));
    return { canhBao, checks };
  }

  /**
   * M23-6b (docs/56 mục 10; docs/49): máy trên thẻ có phiếu kiểm tra an toàn (gắn máy, đã gửi) cùng ngày, cùng dự án mà có mục không đạt
   * → cảnh báo trên thẻ, không chặn duyệt.
   */
  private async preShiftCheckWarnings(sheet: SheetRow, machineIds: readonly string[], machineOf: ReadonlyMap<string, { code: string; name: string }>): Promise<string[]> {
    if (!machineIds.length) return [];
    // Ngày thẻ theo giờ Việt Nam: [00:00, 24:00) +07.
    const from = new Date(sheet.date.getTime() - 7 * 3600_000);
    const to = new Date(from.getTime() + 24 * 3600_000);
    const failed = await this.prisma.fieldInspection.findMany({
      where: { projectId: sheet.projectId, machineId: { in: [...machineIds] }, status: 'DA_GUI', inspectedAt: { gte: from, lt: to }, results: { some: { result: 'KHONG_DAT' } } },
      select: { machineId: true, number: true }, orderBy: { inspectedAt: 'asc' },
    });
    return failed.map((i) => {
      const m = machineOf.get(i.machineId!);
      return `Máy ${m ? `${m.code} – ${m.name}` : ''}: phiếu kiểm tra ${i.number} cùng ngày có mục không đạt (kiểm tra trước ca — chỉ cảnh báo).`;
    });
  }

  private async view(scoped: ScopedPrisma, me: UserContext, sheet: SheetRow) {
    const config = await laborConfig(this.prisma);
    const perDay = sheet.minutesPerWorkday ?? config.phutMotCong;
    const ids = [...sheet.workers.map((w) => w.workerId), ...sheet.laborLines.map((l) => l.workerId)];
    const shiftCfg = await shiftConfig(this.prisma);
    const [workers, crews, users, corrections, legal, overtime, warnings] = await Promise.all([
      ids.length ? this.prisma.worker.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, code: true, fullName: true, trade: true } }) : [],
      this.crewNames([sheet.crewId]),
      this.userNames([sheet.authorId, sheet.approvedById, sheet.rejectedById].filter((x): x is string => Boolean(x))),
      sheet.id ? scoped.timesheet.findMany({ where: { correctsTimesheetId: sheet.id }, select: { id: true, status: true, correctionReason: true } }) : [],
      sheet.id ? scoped.legalCheckResult.findMany({ where: { entityType: 'Timesheet', entityId: sheet.id }, orderBy: { checkedAt: 'desc' } }) : [],
      this.overtimeStatus(sheet),
      this.warnings(scoped, sheet),
    ]);
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const editable = sheet.authorId === me.userId && (sheet.status === 'NHAP' || sheet.status === 'TU_CHOI');
    return {
      id: sheet.id, duAnId: sheet.projectId, ngay: iso(sheet.date), ca: sheet.shift, maCa: shiftCodeOf(shiftCfg, sheet), tenCa: shiftLabel(shiftCfg, sheet), toDoiId: sheet.crewId, tenToDoi: crews.get(sheet.crewId) ?? null, trangThai: sheet.status, lanGui: sheet.round,
      nguoiLapId: sheet.authorId, nguoiLap: users.get(sheet.authorId) ?? null, guiLuc: sheet.submittedAt,
      nguoiDuyet: sheet.approvedById ? (users.get(sheet.approvedById) ?? null) : null, duyetLuc: sheet.approvedAt,
      nguoiTuChoi: sheet.rejectedById ? (users.get(sheet.rejectedById) ?? null) : null, lyDoTuChoi: sheet.rejectReason,
      dinhChinhChoId: sheet.correctsTimesheetId, lyDoDinhChinh: sheet.correctionReason, conHieuLuc: sheet.supersededAt === null, dinhChinhBoi: corrections,
      ghiChu: sheet.note, viDo: sheet.latitude?.toString() ?? null, kinhDo: sheet.longitude?.toString() ?? null, khoaDongBo: sheet.syncKey,
      phutMotCong: perDay, congDaChot: sheet.minutesPerWorkday !== null,
      congNhan: sheet.workers.map((w) => ({
        congNhanId: w.workerId, ma: workerOf.get(w.workerId)?.code ?? null, hoTen: workerOf.get(w.workerId)?.fullName ?? null, nghe: workerOf.get(w.workerId)?.trade ?? null,
        coMat: w.attendance, gioVao: w.timeIn, gioRa: w.timeOut, phutThuong: w.regularMinutes, phutLamThem: w.overtimeMinutes, ghiChu: w.note,
        // Công: đã chốt khi duyệt thì lấy số đã lưu; chưa duyệt thì tính tạm theo cấu hình hiện tại.
        congThuong: w.workdaysRegular?.toFixed(4) ?? workdays(w.regularMinutes, perDay), congLamThem: w.workdaysOvertime?.toFixed(4) ?? workdays(w.overtimeMinutes, perDay),
      })),
      phanBo: sheet.laborLines.map((l) => ({ congNhanId: l.workerId, hoTen: workerOf.get(l.workerId)?.fullName ?? null, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, congViecTienDoId: l.scheduleTaskId, moTa: l.description, phutThuong: l.regularMinutes, phutLamThem: l.overtimeMinutes })),
      khoiLuong: sheet.quantities.map((q) => ({ hangMucId: q.wbsNodeId, dongBoqKey: q.boqLineKey, congViecTienDoId: q.scheduleTaskId, moTa: q.description, khoiLuong: q.quantity.toFixed(4), donVi: q.unit })),
      may: await this.machineLineViews(sheet),
      // Lỗi chặn hiện ngay khi còn sửa được, để người lập biết trước khi bấm gửi.
      loi: editable ? await this.problemsOf(sheet) : [],
      canhBao: [...warnings, ...(await this.locationWarnings(scoped, sheet)), ...overtime.vuot.map((v) => `${v.hoTen}: ${v.noiDung.join('; ')} (PL-52, chỉ cảnh báo)`)],
      gioLamThem: { coNguong: overtime.coNguong, thongBao: overtime.thongBao },
      // GY-0053: cách ghi chi phí của tổ (M13-9, docs/49 mục 4.9). KHONG_GHI (tổ khoán, tổ thầu phụ) thì thẻ duyệt xong không sinh bút
      // toán nhân công — giao diện ghi rõ để người dùng không chờ Sổ chi phí tăng. Chỉ để hiện, không đổi cách ghi sổ.
      cheDoChiPhiToDoi: (await this.prisma.crew.findUnique({ where: { id: sheet.crewId }, select: { costMode: true } }))?.costMode ?? null,
      kiemTraPhapLy: legal.map((r) => ({ maQuyTac: r.ruleCode, phienBan: r.ruleVersion, ketQua: r.outcome, noiDung: r.message, luc: r.checkedAt })),
    };
  }

  /** Tọa độ lúc lập thẻ (nếu có) so với tâm công trường: chỉ cảnh báo, không chặn. */
  private async locationWarnings(scoped: ScopedPrisma, sheet: SheetRow): Promise<string[]> {
    const latitude = sheet.latitude === null || sheet.latitude === undefined ? null : Number(sheet.latitude);
    const longitude = sheet.longitude === null || sheet.longitude === undefined ? null : Number(sheet.longitude);
    if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const project = await scoped.project.findUnique({ where: { id: sheet.projectId }, select: { siteLatitude: true, siteLongitude: true, siteRadiusM: true } });
    if (!project) return [];
    const flag = flagLocation({
      latitude,
      longitude,
      siteLatitude: project.siteLatitude === null ? null : Number(project.siteLatitude),
      siteLongitude: project.siteLongitude === null ? null : Number(project.siteLongitude),
      radiusM: checkInRadiusM(await laborConfig(this.prisma), project.siteRadiusM),
    });
    return flag.canhBao ? [flag.canhBao] : [];
  }

  private async machineLineViews(sheet: SheetRow) {
    const lines = sheet.machineLines ?? [];
    if (!lines.length) return [];
    const [machines, operators] = await Promise.all([
      this.prisma.machine.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.machineId))] } }, select: { id: true, code: true, name: true, measure: true } }),
      this.workerNames(lines.map((l) => l.operatorWorkerId).filter((v): v is string => Boolean(v))),
    ]);
    const machineOf = new Map(machines.map((m) => [m.id, m]));
    return lines.map((l) => ({
      mayId: l.machineId, maMay: machineOf.get(l.machineId)?.code ?? null, tenMay: machineOf.get(l.machineId)?.name ?? null, cachDo: machineOf.get(l.machineId)?.measure ?? null,
      nguoiVanHanhId: l.operatorWorkerId, nguoiVanHanh: l.operatorWorkerId ? (operators.get(l.operatorWorkerId) ?? null) : null,
      hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, congViecTienDoId: l.scheduleTaskId, moTa: l.description,
      dongHoDau: l.meterStart?.toFixed(4) ?? null, dongHoCuoi: l.meterEnd?.toFixed(4) ?? null, phutChay: l.runMinutes, phutCho: l.idleMinutes, lyDoCho: l.idleReason, ghiChu: l.note,
    }));
  }

  private async workerNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    return new Map((await this.prisma.worker.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } })).map((w) => [w.id, w.fullName]));
  }

  private async crewNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    return new Map((await this.prisma.crew.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  }

  private async userNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    return new Map((await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  }
}
