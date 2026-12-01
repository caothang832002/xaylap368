// M19-4 (docs/52 mục 3.4, 4.4, 5; PL-52, PL-58 — CHUA-DOI-CHIEU): chấm công văn phòng và ban chỉ huy, ngày lễ, đơn nghỉ, phép năm,
// bảng công tháng hợp nhất (đọc thẻ chấm công M13 đã duyệt, không chấm hai lần), chốt và mở lại.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02):
// - Lịch: ngày làm việc trong tuần dùng lại cấu hình lịch `tienDo` của M12 (không tạo loại lịch thứ hai); ngày lễ do phòng nhân sự
//   nhập ở bảng Holiday (có tên, có hưởng lương) — M12 chỉ có danh sách ngày nghỉ không tên của tiến độ nên không dùng thay được.
//   Lịch riêng theo đơn vị hoặc dự án để việc sau khi 368 cần.
// - Người chấm: CHAM_CONG_VP_LAP gán toàn công ty (phòng nhân sự) chấm mọi người; gán theo dự án (chỉ huy trưởng) chỉ chấm dòng
//   của dự án đó cho người đang được điều động về dự án tại ngày đó (ResourceAssignment NHAN_VIEN, M19-3).
// - Đơn nghỉ: chính nhân viên hoặc người chấm toàn công ty lập. Duyệt: quản lý trực tiếp (managerId) hoặc NGHI_PHEP_DUYET toàn công ty;
//   không ai tự duyệt đơn của mình. Đơn đã duyệt tự điền chấm công nguồn DON_NGHI (thay dòng nhập tay cùng ngày); ngày đã có thẻ M13
//   đã duyệt thì bỏ qua. Muốn đổi thì hủy đơn (dòng DON_NGHI không sửa tay).
// - Bảng công đã chốt: chấm công của người trong phạm vi tháng đó không sửa; sửa = mở lại có lý do hoặc điều chỉnh tháng sau.
// - Kỳ quản trị đã khóa (M15-3): không sửa chấm công, không mở lại bảng công của tháng đó (kiểm soát nội bộ — chặn).
// - PL-52: dùng đúng quy tắc PL-52-GIO-LAM-THEM đã nạp ở M13-2 (không tạo quy tắc thứ hai); cộng giờ làm thêm của chấm công văn phòng
//   và thẻ M13; tham số trống thì không đánh giá; chỉ cảnh báo.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { assertPeriodsOpen, lockedPeriodProblem, monthText, parseMonth } from '../accounting/management-period.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { hasAnyLimit, overtimeBreaches, overtimeLimitsOf, PL52_NO_THRESHOLD, PL52_RULE_CODE } from '../labor/timesheet-calc.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { scheduleConfig } from '../schedule/schedule-queries.js';
import {
  bpText,
  dayType,
  decimalToBp,
  FULL_BP,
  isoDay,
  leaveBalance,
  leaveDays,
  missingWorkdays,
  monthEnd,
  overBalanceWarning,
  overtimeTotalsAt,
  rangesOverlap,
  sumBp,
  summarizeMonth,
  workingDaysOfMonth,
  type HrCalendar,
  type OfficeDay,
  type SheetDay,
} from './attendance-calc.js';
import { nhanSuConfig, type AttendanceSymbol } from './hr-config.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải có dạng YYYY-MM.');

const HolidayInput = z.object({ ngay: zDate, ten: z.string().trim().min(1, 'Cần tên ngày lễ.').max(200), huongLuong: z.boolean().optional() });
const BalanceInput = z.object({
  duocHuongPhanVan: z.number().int().min(0).max(366 * FULL_BP),
  chuyenSangPhanVan: z.number().int().min(0).max(366 * FULL_BP).optional(),
  canCu: z.string().trim().min(1, 'Cần ghi căn cứ số ngày phép.').max(500),
});
const EntryInput = z.object({
  nhanVienId: zUuid,
  ngay: zDate,
  kyHieu: z.string().trim().min(1, 'Cần ký hiệu công.').max(40),
  phutLamThem: z.number().int().min(0).max(24 * 60).optional(),
  duAnId: zUuid.nullable().optional(),
  ghiChu: zText(500),
});
const FillInput = z.object({ nhanVienId: zUuid, thang: zMonth, kyHieu: z.string().trim().max(40).optional(), duAnId: zUuid.nullable().optional() });
const LeaveInput = z.object({
  nhanVienId: zUuid,
  kyHieu: z.string().trim().min(1, 'Cần loại nghỉ.').max(40),
  tuNgay: zDate,
  denNgay: zDate,
  nuaNgayDau: z.boolean().optional(),
  nuaNgayCuoi: z.boolean().optional(),
  lyDo: zText(1000),
  tepId: zUuid.nullable().optional(),
});
const DecisionInput = z.object({ yKien: zText(1000) });
const RejectInput = z.object({ yKien: z.string().trim().min(1, 'Từ chối phải ghi ý kiến.').max(1000) });
const ScopeInput = z
  .object({ thang: zMonth, donViId: zUuid.optional(), duAnId: zUuid.optional() })
  .refine((v) => Boolean(v.donViId) !== Boolean(v.duAnId), 'Chọn một phạm vi: đơn vị hoặc dự án.');
const CloseInput = z
  .object({ thang: zMonth, donViId: zUuid.optional(), duAnId: zUuid.optional(), lyDo: zText(1000) })
  .refine((v) => Boolean(v.donViId) !== Boolean(v.duAnId), 'Chọn một phạm vi: đơn vị hoặc dự án.');
const ReopenInput = z.object({ lyDo: z.string().trim().min(1, 'Mở lại bảng công phải ghi lý do.').max(1000) });

type Db = PrismaService | Prisma.TransactionClient;
interface EmployeeLite {
  id: string;
  code: string;
  fullName: string;
  orgUnitId: string;
  managerId: string | null;
  userId: string | null;
  joinDate: Date | null;
  leaveDate: Date | null;
}
const EMPLOYEE_SELECT = { id: true, code: true, fullName: true, orgUnitId: true, managerId: true, userId: true, joinDate: true, leaveDate: true } as const;
const ASSIGNED = ['XAC_NHAN', 'DANG_O', 'KET_THUC'] as const;

const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const day = (d: Date | null | undefined) => (d ? isoDay(d) : null);
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

@Controller()
export class AttendanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Danh mục: ký hiệu công, ngày lễ, phép năm

  @Get('cham-cong-vp/ky-hieu')
  async symbols(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return (await nhanSuConfig(this.prisma)).kyHieuCong;
  }

  /** PL-58 (CHUA-DOI-CHIEU): phần mềm không nạp sẵn ngày lễ; phòng nhân sự nhập hằng năm. */
  @Get('ngay-le')
  async holidays(@CurrentUser() me: UserContext, @Query('nam') nam?: string) {
    this.denyExternal(me);
    const year = /^\d{4}$/.test(nam ?? '') ? Number(nam) : new Date().getUTCFullYear();
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } }, orderBy: { date: 'asc' } });
    return { nam: year, doiChieu: 'CHUA-DOI-CHIEU', ghiChu: 'Phần mềm không nạp sẵn danh sách ngày lễ (PL-58); phòng nhân sự nhập theo văn bản hằng năm.', ngayLe: rows.map((h) => ({ id: h.id, ngay: day(h.date), ten: h.name, huongLuong: h.paid })) };
  }

  @Post('ngay-le')
  async addHoliday(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireApprover(me);
    const input = parseInput(HolidayInput, body);
    if (await this.prisma.holiday.findUnique({ where: { date: input.ngay } })) throw new ConflictException('Ngày này đã có trong danh sách ngày lễ.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.holiday.create({ data: { date: input.ngay, name: input.ten, paid: input.huongLuong ?? true, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Holiday', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { ngay: day(created.date), ten: created.name, huongLuong: created.paid } });
      return created;
    });
    return { id: row.id, ngay: day(row.date), ten: row.name, huongLuong: row.paid };
  }

  @Delete('ngay-le/:id')
  async removeHoliday(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireApprover(me);
    const row = await this.prisma.holiday.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy ngày lễ.');
    await this.prisma.$transaction(async (tx) => {
      await tx.holiday.delete({ where: { id: row.id } });
      await writeAudit(tx, { entityType: 'Holiday', entityId: row.id, action: 'XOA', projectId: null, userId: me.userId, before: { ngay: day(row.date), ten: row.name } });
    });
    return { ok: true };
  }

  @Get('nhan-vien/:id/phep-nam')
  async balance(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('nam') nam?: string) {
    const employee = await this.employee(id);
    this.requireViewEmployee(me, employee);
    const year = /^\d{4}$/.test(nam ?? '') ? Number(nam) : new Date().getUTCFullYear();
    return this.balanceView(this.prisma, employee.id, year);
  }

  /** Phòng nhân sự nhập số ngày được hưởng có căn cứ (phần mềm không tự tính theo thâm niên). */
  @Put('nhan-vien/:id/phep-nam/:nam')
  async setBalance(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('nam') nam: string, @Body() body: unknown) {
    this.requireApprover(me);
    const employee = await this.employee(id);
    if (!/^\d{4}$/.test(nam)) throw new BadRequestException('Năm không hợp lệ.');
    const year = Number(nam);
    const input = parseInput(BalanceInput, body);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.leaveBalance.findUnique({ where: { employeeId_year: { employeeId: employee.id, year } } });
      const data = { entitledBp: input.duocHuongPhanVan, carriedBp: input.chuyenSangPhanVan ?? 0, basis: input.canCu, updatedById: me.userId };
      const row = await tx.leaveBalance.upsert({ where: { employeeId_year: { employeeId: employee.id, year } }, create: { employeeId: employee.id, year, ...data }, update: data });
      await writeAudit(tx, { entityType: 'LeaveBalance', entityId: row.id, action: before ? 'SUA' : 'TAO', projectId: null, userId: me.userId, before: before ? { duocHuong: before.entitledBp, chuyenSang: before.carriedBp, canCu: before.basis } : null, after: { duocHuong: row.entitledBp, chuyenSang: row.carriedBp, canCu: row.basis } });
    });
    return this.balanceView(this.prisma, employee.id, year);
  }

  // ---------------------------------------------------------------- Chấm công ngày

  /** Lưới tháng của một nhân viên: chấm công văn phòng + công từ thẻ M13 đã duyệt (chỉ đọc) + loại ngày theo lịch. */
  @Get('cham-cong-vp')
  async grid(@CurrentUser() me: UserContext, @Query('nhanVienId') nhanVienId: string, @Query('thang') thang: string) {
    const employee = await this.employee(nhanVienId);
    this.requireViewEmployee(me, employee);
    const month = this.month(thang);
    const [cal, symbols] = await Promise.all([this.calendar(), this.symbolList()]);
    const end = monthEnd(month);
    const entries = await this.prisma.attendanceEntry.findMany({ where: { employeeId: employee.id, date: { gte: month, lte: end } }, orderBy: { date: 'asc' } });
    const sheets = await this.sheetDays(this.prisma, [employee.id], month, end);
    const summary = summarizeMonth(month, cal, symbols, this.officeDays(entries), sheets.get(employee.id) ?? []);
    return {
      nhanVien: { id: employee.id, ma: employee.code, hoTen: employee.fullName },
      thang,
      congChuan: bpText(summary.standardBp),
      ngay: summary.days.map((d) => {
        const entry = entries.find((e) => day(e.date) === d.ngay);
        return { ...d, cong: bpText(d.cong), loaiNgay: dayType(d.ngay, cal), id: entry?.id ?? null, phutLamThem: entry?.overtimeMinutes ?? 0, duAnId: entry?.projectId ?? null, ghiChu: entry?.note ?? null, chiDoc: d.nguon === 'THE_CHAM_CONG' || d.nguon === 'DON_NGHI' };
      }),
    };
  }

  /** Ghi (hoặc sửa) chấm công một ngày. Trả kèm cảnh báo PL-52 (chỉ cảnh báo). */
  @Put('cham-cong-vp')
  async upsertEntry(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(EntryInput, body);
    const employee = await this.employee(input.nhanVienId);
    const projectId = input.duAnId ?? null;
    await this.requireKeeper(me, employee, projectId, input.ngay);
    const symbol = (await this.symbolList()).find((s) => s.ma === input.kyHieu);
    if (!symbol) throw new BadRequestException(`Ký hiệu công "${input.kyHieu}" không có trong cấu hình nhân sự.`);
    await this.assertEditable(employee, projectId, [input.ngay]);
    if ((await this.sheetDays(this.prisma, [employee.id], input.ngay, input.ngay)).get(employee.id)?.length) {
      throw new ConflictException(`Ngày ${input.ngay.toISOString().slice(0, 10)} đã có công từ thẻ chấm công công trường đã duyệt — không chấm văn phòng trùng ngày.`);
    }
    const existing = await this.prisma.attendanceEntry.findUnique({ where: { employeeId_date: { employeeId: employee.id, date: input.ngay } } });
    if (existing?.source === 'DON_NGHI') throw new ConflictException('Ngày này được điền từ đơn nghỉ đã duyệt — muốn đổi thì hủy đơn nghỉ.');
    const data = { symbol: symbol.ma, unitsBp: symbol.congPhanVan, overtimeMinutes: input.phutLamThem ?? 0, projectId, note: input.ghiChu, source: 'NHAP_TAY' as const, leaveRequestId: null };
    const row = await this.prisma.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [input.ngay], 'ghi');
      const saved = existing
        ? await tx.attendanceEntry.update({ where: { id: existing.id }, data })
        : await tx.attendanceEntry.create({ data: { ...data, employeeId: employee.id, date: input.ngay, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'AttendanceEntry', entityId: saved.id, action: existing ? 'SUA' : 'TAO', projectId, userId: me.userId, before: existing ? { kyHieu: existing.symbol, phutLamThem: existing.overtimeMinutes } : null, after: { nhanVienId: employee.id, ngay: day(saved.date), kyHieu: saved.symbol, phutLamThem: saved.overtimeMinutes } });
      return saved;
    });
    return { id: row.id, ngay: day(row.date), kyHieu: row.symbol, cong: bpText(row.unitsBp), phutLamThem: row.overtimeMinutes, nguon: row.source, pl52: await this.pl52(employee.id, input.ngay) };
  }

  @Delete('cham-cong-vp/:id')
  async removeEntry(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.prisma.attendanceEntry.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy dòng chấm công.');
    const employee = await this.employee(row.employeeId);
    await this.requireKeeper(me, employee, row.projectId, row.date);
    if (row.source === 'DON_NGHI') throw new ConflictException('Ngày này được điền từ đơn nghỉ đã duyệt — muốn đổi thì hủy đơn nghỉ.');
    await this.assertEditable(employee, row.projectId, [row.date]);
    await this.prisma.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [row.date], 'xóa');
      await tx.attendanceEntry.delete({ where: { id: row.id } });
      await writeAudit(tx, { entityType: 'AttendanceEntry', entityId: row.id, action: 'XOA', projectId: row.projectId, userId: me.userId, before: { nhanVienId: row.employeeId, ngay: day(row.date), kyHieu: row.symbol } });
    });
    return { ok: true };
  }

  /** Điền nhanh "cả tháng đi làm theo lịch": chỉ ngày làm việc còn trống (không đè ngày đã chấm, ngày có thẻ M13, ngày lễ). */
  @Post('cham-cong-vp/dien-ca-thang')
  async fillMonth(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(FillInput, body);
    const employee = await this.employee(input.nhanVienId);
    const month = this.month(input.thang);
    const projectId = input.duAnId ?? null;
    await this.requireKeeper(me, employee, projectId, month);
    const symbols = await this.symbolList();
    const symbol = input.kyHieu ? symbols.find((s) => s.ma === input.kyHieu) : symbols.find((s) => s.loai === 'DI_LAM' && s.congPhanVan === FULL_BP);
    if (!symbol) throw new BadRequestException('Không tìm thấy ký hiệu công "đi làm" trong cấu hình nhân sự.');
    await this.assertEditable(employee, projectId, [month]);
    const cal = await this.calendar();
    const end = monthEnd(month);
    const taken = new Set((await this.prisma.attendanceEntry.findMany({ where: { employeeId: employee.id, date: { gte: month, lte: end } }, select: { date: true } })).map((e) => day(e.date)!));
    for (const s of (await this.sheetDays(this.prisma, [employee.id], month, end)).get(employee.id) ?? []) taken.add(s.ngay);
    const days = missingWorkdays(month, cal, taken, employee.joinDate, employee.leaveDate);
    await this.prisma.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [month], 'ghi');
      if (days.length) await tx.attendanceEntry.createMany({ data: days.map((d) => ({ employeeId: employee.id, date: utc(d), symbol: symbol.ma, unitsBp: symbol.congPhanVan, projectId, source: 'NHAP_TAY' as const, createdById: me.userId })) });
      await writeAudit(tx, { entityType: 'AttendanceEntry', entityId: employee.id, action: 'DIEN_CA_THANG', projectId, userId: me.userId, after: { thang: input.thang, kyHieu: symbol.ma, soNgay: days.length } });
    });
    return { soNgayDaDien: days.length, ngay: days };
  }

  /** PL-52: giờ làm thêm tháng, năm của một nhân viên, cộng chấm công văn phòng và thẻ M13 (chỉ cảnh báo). */
  @Get('cham-cong-vp/lam-them')
  async overtime(@CurrentUser() me: UserContext, @Query('nhanVienId') nhanVienId: string, @Query('ngay') ngay?: string) {
    const employee = await this.employee(nhanVienId);
    this.requireViewEmployee(me, employee);
    const at = ngay ? parseInput(zDate, ngay) : new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    return this.pl52(employee.id, at);
  }

  // ---------------------------------------------------------------- Đơn nghỉ

  @Get('don-nghi')
  async leaves(@CurrentUser() me: UserContext, @Query('nhanVienId') nhanVienId?: string, @Query('trangThai') trangThai?: string) {
    this.denyExternal(me);
    const where: Prisma.LeaveRequestWhereInput = {};
    if (trangThai) where.status = parseInput(z.enum(['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'HUY']), trangThai);
    if (nhanVienId) {
      const employee = await this.employee(nhanVienId);
      this.requireViewEmployee(me, employee);
      where.employeeId = employee.id;
    } else if (!this.seesAllAttendance(me)) {
      // Không có quyền toàn công ty: đơn của mình và đơn của người mình quản lý trực tiếp.
      const mine = await this.prisma.employee.findMany({ where: { OR: [{ userId: me.userId }, { manager: { userId: me.userId } }] }, select: { id: true } });
      where.employeeId = { in: mine.map((e) => e.id) };
    }
    const rows = await this.prisma.leaveRequest.findMany({ where, orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }], take: 500 });
    // M19-9 (docs/52 mục 6.4): kèm mã, họ tên người nghỉ; đơn chờ duyệt kèm số phép còn lại của năm ngày bắt đầu (người được xem danh sách
    // là chính người đó, quản lý trực tiếp hoặc người xem chấm công toàn công ty — đều được xem số phép khi duyệt).
    const people = new Map((await this.prisma.employee.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.employeeId))] } }, select: { id: true, code: true, fullName: true } })).map((e) => [e.id, e]));
    return Promise.all(
      rows.map(async (r) => ({
        ...this.leaveView(r),
        nhanVien: { ma: people.get(r.employeeId)?.code ?? null, hoTen: people.get(r.employeeId)?.fullName ?? null },
        phepConLai: r.status === 'CHO_DUYET' ? (await this.balanceView(this.prisma, r.employeeId, r.fromDate.getUTCFullYear())).conLai : null,
      })),
    );
  }

  @Get('don-nghi/:id')
  async leave(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.leaveRow(id);
    const employee = await this.employee(row.employeeId);
    if (!this.canViewEmployee(me, employee) && !(await this.isManager(me, employee))) throw new ForbiddenException('Bạn không có quyền xem đơn nghỉ này.');
    return this.leaveView(row);
  }

  @Post('don-nghi')
  async createLeave(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(LeaveInput, body);
    const employee = await this.employee(input.nhanVienId);
    if (!this.isSelf(me, employee) && !this.keepsAll(me)) throw new ForbiddenException('Chỉ chính nhân viên hoặc người chấm công toàn công ty lập đơn nghỉ.');
    const symbol = (await this.symbolList()).find((s) => s.ma === input.kyHieu);
    if (!symbol || (symbol.loai !== 'NGHI_CO_LUONG' && symbol.loai !== 'NGHI_KHONG_LUONG')) throw new BadRequestException('Loại nghỉ phải là ký hiệu công loại nghỉ (có lương hoặc không lương).');
    if (input.denNgay < input.tuNgay) throw new BadRequestException('Đến ngày phải sau hoặc bằng từ ngày.');
    if (input.tepId) {
      const file = await this.prisma.employeeFile.findUnique({ where: { id: input.tepId }, select: { employeeId: true } });
      if (!file || file.employeeId !== employee.id) throw new BadRequestException('Tệp kèm phải là tệp hồ sơ của chính nhân viên.');
    }
    const cal = await this.calendar();
    const days = leaveDays(input.tuNgay, input.denNgay, input.nuaNgayDau ?? false, input.nuaNgayCuoi ?? false, cal);
    if (!days.length) throw new BadRequestException('Khoảng ngày nghỉ không có ngày làm việc nào theo lịch.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.leaveRequest.create({
        data: { employeeId: employee.id, symbol: symbol.ma, fromDate: input.tuNgay, toDate: input.denNgay, halfStart: input.nuaNgayDau ?? false, halfEnd: input.nuaNgayCuoi ?? false, reason: input.lyDo, employeeFileId: input.tepId ?? null, daysBp: sumBp(days), createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'LeaveRequest', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { nhanVienId: employee.id, kyHieu: created.symbol, tuNgay: day(created.fromDate), denNgay: day(created.toDate), soNgay: bpText(created.daysBp) } });
      return created;
    });
    return this.leaveView(row);
  }

  @Post('don-nghi/:id/gui')
  async submitLeave(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.leaveRow(id);
    const employee = await this.employee(row.employeeId);
    if (!this.isSelf(me, employee) && !this.keepsAll(me) && row.createdById !== me.userId) throw new ForbiddenException('Bạn không gửi được đơn nghỉ này.');
    if (row.status !== 'NHAP' && row.status !== 'TU_CHOI') throw new ConflictException('Chỉ gửi duyệt đơn nháp hoặc đơn bị từ chối.');
    await this.assertNoOverlap(this.prisma, row);
    const warning = await this.balanceWarning(row);
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.leaveRequest.update({ where: { id: row.id }, data: { status: 'CHO_DUYET', overBalance: warning !== null } });
      await writeAudit(tx, { entityType: 'LeaveRequest', entityId: row.id, action: 'GUI', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'CHO_DUYET', vuotPhep: warning !== null } });
      return saved;
    });
    return { ...this.leaveView(updated), canhBao: warning ? [warning] : [] };
  }

  /** Duyệt: tự điền chấm công nguồn DON_NGHI. Vượt phép chỉ cảnh báo, vẫn duyệt được (ghi "vượt phép"). */
  @Post('don-nghi/:id/duyet')
  async approveLeave(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(DecisionInput, body ?? {});
    const row = await this.leaveRow(id);
    const employee = await this.employee(row.employeeId);
    await this.requireLeaveApprover(me, employee);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Chỉ duyệt đơn đang chờ duyệt.');
    const cal = await this.calendar();
    const days = leaveDays(row.fromDate, row.toDate, row.halfStart, row.halfEnd, cal);
    const sheetDays = new Set(((await this.sheetDays(this.prisma, [employee.id], row.fromDate, row.toDate)).get(employee.id) ?? []).map((s) => s.ngay));
    const fill = days.filter((d) => !sheetDays.has(d.ngay));
    await this.assertEditable(employee, null, fill.map((d) => utc(d.ngay)));
    const warning = await this.balanceWarning(row);
    const updated = await this.prisma.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, fill.map((d) => utc(d.ngay)), 'ghi');
      await this.assertNoOverlap(tx, row);
      for (const d of fill) {
        const data = { symbol: row.symbol, unitsBp: d.phanVan, overtimeMinutes: 0, projectId: null, source: 'DON_NGHI' as const, leaveRequestId: row.id, note: null };
        await tx.attendanceEntry.upsert({ where: { employeeId_date: { employeeId: employee.id, date: utc(d.ngay) } }, create: { ...data, employeeId: employee.id, date: utc(d.ngay), createdById: me.userId }, update: data });
      }
      const saved = await tx.leaveRequest.update({ where: { id: row.id }, data: { status: 'DA_DUYET', overBalance: warning !== null, approverId: me.userId, decidedAt: new Date(), decisionNote: input.yKien } });
      await writeAudit(tx, { entityType: 'LeaveRequest', entityId: row.id, action: 'DUYET', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'DA_DUYET', vuotPhep: warning !== null, ngayDaDien: fill.map((d) => d.ngay) } });
      return saved;
    });
    return { ...this.leaveView(updated), ngayDaDien: fill.map((d) => d.ngay), canhBao: warning ? [warning] : [] };
  }

  @Post('don-nghi/:id/tu-choi')
  async rejectLeave(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(RejectInput, body);
    const row = await this.leaveRow(id);
    await this.requireLeaveApprover(me, await this.employee(row.employeeId));
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Chỉ từ chối đơn đang chờ duyệt.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.leaveRequest.update({ where: { id: row.id }, data: { status: 'TU_CHOI', approverId: me.userId, decidedAt: new Date(), decisionNote: input.yKien } });
      await writeAudit(tx, { entityType: 'LeaveRequest', entityId: row.id, action: 'TU_CHOI', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'TU_CHOI', yKien: input.yKien } });
      return saved;
    });
    return this.leaveView(updated);
  }

  /** Hủy đơn: đơn đã duyệt thì gỡ các ngày DON_NGHI đã điền (tháng đã khóa, bảng công đã chốt thì không hủy được). */
  @Post('don-nghi/:id/huy')
  async cancelLeave(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(DecisionInput, body ?? {});
    const row = await this.leaveRow(id);
    const employee = await this.employee(row.employeeId);
    if (!this.isSelf(me, employee) && !this.keepsAll(me) && row.createdById !== me.userId) throw new ForbiddenException('Bạn không hủy được đơn nghỉ này.');
    if (row.status === 'HUY') throw new ConflictException('Đơn đã hủy.');
    const filled = row.status === 'DA_DUYET' ? await this.prisma.attendanceEntry.findMany({ where: { leaveRequestId: row.id, source: 'DON_NGHI' }, select: { id: true, date: true } }) : [];
    await this.assertEditable(employee, null, filled.map((f) => f.date));
    const updated = await this.prisma.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, filled.map((f) => f.date), 'hủy');
      if (filled.length) await tx.attendanceEntry.deleteMany({ where: { id: { in: filled.map((f) => f.id) } } });
      const saved = await tx.leaveRequest.update({ where: { id: row.id }, data: { status: 'HUY', decisionNote: input.yKien ?? row.decisionNote } });
      await writeAudit(tx, { entityType: 'LeaveRequest', entityId: row.id, action: 'HUY', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'HUY', ngayDaGo: filled.map((f) => day(f.date)) } });
      return saved;
    });
    return this.leaveView(updated);
  }

  // ---------------------------------------------------------------- Bảng công tháng

  /** Xem trước bảng công hợp nhất và các mục còn thiếu trước khi chốt. */
  @Get('bang-cong/kiem-tra')
  async preview(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    const input = parseInput(ScopeInput, query);
    this.requirePeriodViewer(me, input.duAnId ?? null);
    const month = this.month(input.thang);
    const scope = await this.scope(input);
    const period = await this.prisma.attendancePeriod.findUnique({ where: { month_scopeKey: { month, scopeKey: scope.key } } });
    const built = await this.build(month, scope.employees);
    return { thang: input.thang, phamVi: scope.label, trangThai: period?.status ?? 'MO', bangCongId: period?.id ?? null, ...built };
  }

  /** Chốt: CHAM_CONG_VP_DUYET toàn công ty. Còn mục thiếu thì phải ghi lý do. Chụp dòng mới (lần chốt mới); bộ cũ giữ nguyên. */
  @Post('bang-cong/chot')
  async close(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireApprover(me);
    const input = parseInput(CloseInput, body);
    const month = this.month(input.thang);
    const scope = await this.scope(input);
    const built = await this.build(month, scope.employees);
    const missing = built.thieu.ngayChuaCham.length + built.thieu.donNghiChoDuyet.length + built.thieu.theChuaDuyet.length;
    if (missing > 0 && !input.lyDo) throw new BadRequestException({ message: 'Còn mục thiếu (ngày chưa chấm, đơn nghỉ chờ duyệt, thẻ chấm công chưa duyệt) — chốt phải ghi lý do.', thieu: built.thieu });
    const period = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.attendancePeriod.findUnique({ where: { month_scopeKey: { month, scopeKey: scope.key } } });
      if (existing?.status === 'DA_CHOT') throw new ConflictException('Bảng công tháng này đã chốt.');
      const round = (existing?.round ?? 0) + 1;
      const data = { status: 'DA_CHOT' as const, round, closedById: me.userId, closedAt: new Date(), closeReason: missing > 0 ? input.lyDo : null };
      const saved = existing
        ? await tx.attendancePeriod.update({ where: { id: existing.id }, data })
        : await tx.attendancePeriod.create({ data: { ...data, month, scopeKey: scope.key, orgUnitId: input.donViId ?? null, projectId: input.duAnId ?? null } });
      for (const r of built.raw) {
        await tx.attendanceSummary.create({
          data: { periodId: saved.id, round, employeeId: r.employeeId, actualBp: r.s.actualBp, paidLeave: r.s.paidLeave, unpaidBp: r.s.unpaidBp, overtimeRegularMin: r.s.overtimeRegularMin, overtimeRestDayMin: r.s.overtimeRestDayMin, overtimeHolidayMin: r.s.overtimeHolidayMin, standardBp: r.s.standardBp, days: r.s.days as unknown as Prisma.InputJsonValue },
        });
      }
      await writeAudit(tx, { entityType: 'AttendancePeriod', entityId: saved.id, action: 'CHOT', projectId: input.duAnId ?? null, userId: me.userId, before: existing ? { trangThai: existing.status, lan: existing.round } : null, after: { trangThai: 'DA_CHOT', lan: round, soNguoi: built.raw.length, lyDo: data.closeReason } });
      return saved;
    });
    return this.periodView(period.id);
  }

  /** Mở lại có lý do; kỳ quản trị (M15-3) của tháng đã khóa thì không mở lại được. */
  @Post('bang-cong/:id/mo-lai')
  async reopen(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireApprover(me);
    const input = parseInput(ReopenInput, body);
    const period = await this.prisma.attendancePeriod.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!period) throw new NotFoundException('Không tìm thấy bảng công.');
    if (period.status !== 'DA_CHOT') throw new ConflictException('Bảng công chưa chốt.');
    const locked = await lockedPeriodProblem(this.prisma, [period.month], 'mở lại');
    if (locked) throw new ConflictException({ message: `Kỳ quản trị tháng ${monthText(period.month)} đã khóa: không mở lại bảng công của tháng này. Điều chỉnh ở bảng công tháng sau.`, kyQuanTriKhoa: locked.months });
    await this.prisma.$transaction(async (tx) => {
      await tx.attendancePeriod.update({ where: { id: period.id }, data: { status: 'MO', reopenedById: me.userId, reopenedAt: new Date(), reopenReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'AttendancePeriod', entityId: period.id, action: 'MO_LAI', projectId: period.projectId, userId: me.userId, before: { trangThai: period.status, lan: period.round }, after: { trangThai: 'MO', lyDo: input.lyDo } });
    });
    return this.periodView(period.id);
  }

  @Get('bang-cong/:id')
  async period(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.prisma.attendancePeriod.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy bảng công.');
    this.requirePeriodViewer(me, row.projectId);
    return this.periodView(row.id);
  }

  // ---------------------------------------------------------------- Phần dùng chung

  private async periodView(id: string) {
    const p = await this.prisma.attendancePeriod.findUniqueOrThrow({ where: { id } });
    const rows = p.round > 0 ? await this.prisma.attendanceSummary.findMany({ where: { periodId: p.id, round: p.round } }) : [];
    const names = new Map((await this.prisma.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId) } }, select: { id: true, code: true, fullName: true } })).map((e) => [e.id, e]));
    return {
      id: p.id,
      thang: p.month.toISOString().slice(0, 7),
      donViId: p.orgUnitId,
      duAnId: p.projectId,
      trangThai: p.status,
      lanChot: p.round,
      chotLuc: p.closedAt,
      lyDoChot: p.closeReason,
      moLaiLuc: p.reopenedAt,
      lyDoMoLai: p.reopenReason,
      dong: rows
        .map((r) => ({
          nhanVienId: r.employeeId,
          ma: names.get(r.employeeId)?.code ?? null,
          hoTen: names.get(r.employeeId)?.fullName ?? null,
          congThucTe: bpText(r.actualBp),
          nghiCoLuong: Object.fromEntries(Object.entries(r.paidLeave as Record<string, number>).map(([k, v]) => [k, bpText(v)])),
          congKhongLuong: bpText(r.unpaidBp),
          phutLamThemThuong: r.overtimeRegularMin,
          phutLamThemNgayNghi: r.overtimeRestDayMin,
          phutLamThemNgayLe: r.overtimeHolidayMin,
          congChuan: bpText(r.standardBp),
          ngay: r.days,
        }))
        .sort((a, b) => (a.ma ?? '').localeCompare(b.ma ?? '')),
    };
  }

  /** Bảng hợp nhất của các nhân viên trong phạm vi + mục thiếu (ngày chưa chấm, đơn chờ duyệt, thẻ M13 chưa duyệt) + PL-52. */
  private async build(month: Date, employees: EmployeeLite[]) {
    const end = monthEnd(month);
    const ids = employees.map((e) => e.id);
    const [cal, symbols] = await Promise.all([this.calendar(), this.symbolList()]);
    const entries = ids.length ? await this.prisma.attendanceEntry.findMany({ where: { employeeId: { in: ids }, date: { gte: month, lte: end } } }) : [];
    const sheets = await this.sheetDays(this.prisma, ids, month, end);
    const pendingLeaves = ids.length ? await this.prisma.leaveRequest.findMany({ where: { employeeId: { in: ids }, status: 'CHO_DUYET', fromDate: { lte: end }, toDate: { gte: month } } }) : [];
    const workers = ids.length ? await this.prisma.worker.findMany({ where: { employeeId: { in: ids } }, select: { id: true, employeeId: true } }) : [];
    const pendingSheets = workers.length
      ? await this.prisma.timesheetWorker.findMany({ where: { workerId: { in: workers.map((w) => w.id) }, timesheet: { status: { in: ['NHAP', 'CHO_DUYET'] }, date: { gte: month, lte: end } } }, select: { workerId: true, timesheet: { select: { id: true, date: true, status: true } } } })
      : [];
    const raw = employees.map((e) => {
      const mine = entries.filter((x) => x.employeeId === e.id);
      const sheet = sheets.get(e.id) ?? [];
      const s = summarizeMonth(month, cal, symbols, this.officeDays(mine), sheet);
      const covered = new Set([...mine.map((x) => day(x.date)!), ...sheet.map((x) => x.ngay)]);
      return { employeeId: e.id, e, s, missing: missingWorkdays(month, cal, covered, e.joinDate, e.leaveDate) };
    });
    const workerOwner = new Map(workers.map((w) => [w.id, w.employeeId!]));
    const name = (id: string) => employees.find((e) => e.id === id)?.fullName ?? '';
    const pl52 = [];
    for (const e of employees) {
      const status = await this.pl52(e.id, end);
      if (status.vuot.length) pl52.push({ nhanVienId: e.id, hoTen: e.fullName, noiDung: status.vuot });
    }
    return {
      congChuan: bpText(workingDaysOfMonth(month, cal).length * FULL_BP),
      dong: raw.map((r) => ({
        nhanVienId: r.employeeId,
        ma: r.e.code,
        hoTen: r.e.fullName,
        congThucTe: bpText(r.s.actualBp),
        nghiCoLuong: Object.fromEntries(Object.entries(r.s.paidLeave).map(([k, v]) => [k, bpText(v)])),
        congKhongLuong: bpText(r.s.unpaidBp),
        phutLamThemThuong: r.s.overtimeRegularMin,
        phutLamThemNgayNghi: r.s.overtimeRestDayMin,
        phutLamThemNgayLe: r.s.overtimeHolidayMin,
        // M19-9 (docs/52 mục 6.3): ô từng ngày cho lưới tháng — ô từ thẻ M13, từ đơn nghỉ là chỉ đọc.
        ngay: r.s.days.map((d) => ({ ngay: d.ngay, kyHieu: d.kyHieu, cong: bpText(d.cong), nguon: d.nguon, loaiNgay: dayType(d.ngay, cal), chiDoc: d.nguon === 'THE_CHAM_CONG' || d.nguon === 'DON_NGHI' })),
      })),
      thieu: {
        ngayChuaCham: raw.filter((r) => r.missing.length).map((r) => ({ nhanVienId: r.employeeId, hoTen: r.e.fullName, ngay: r.missing })),
        donNghiChoDuyet: pendingLeaves.map((l) => ({ id: l.id, nhanVienId: l.employeeId, hoTen: name(l.employeeId), tuNgay: day(l.fromDate), denNgay: day(l.toDate) })),
        theChuaDuyet: pendingSheets.map((p) => ({ theId: p.timesheet.id, ngay: day(p.timesheet.date), trangThai: p.timesheet.status, nhanVienId: workerOwner.get(p.workerId) ?? null, hoTen: name(workerOwner.get(p.workerId) ?? '') })),
      },
      pl52,
      raw,
    };
  }

  /** Phạm vi bảng công: đơn vị (nhân viên thuộc đơn vị còn làm trong tháng) hoặc dự án (người được điều động về dự án trong tháng). */
  private async scope(input: { thang: string; donViId?: string; duAnId?: string }): Promise<{ key: string; label: string; employees: EmployeeLite[] }> {
    const month = this.month(input.thang);
    const end = monthEnd(month);
    const working = { AND: [{ OR: [{ joinDate: null }, { joinDate: { lte: end } }] }, { OR: [{ leaveDate: null }, { leaveDate: { gte: month } }] }] };
    if (input.donViId) {
      const unit = await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true, name: true } });
      if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
      const employees = await this.prisma.employee.findMany({ where: { orgUnitId: unit.id, ...working }, select: EMPLOYEE_SELECT, orderBy: { code: 'asc' } });
      return { key: `DV:${unit.id}`, label: `Đơn vị ${unit.name}`, employees };
    }
    const project = await this.prisma.project.findUnique({ where: { id: input.duAnId! }, select: { id: true, name: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const assigned = await this.prisma.resourceAssignment.findMany({ where: { projectId: project.id, kind: 'NHAN_VIEN', status: { in: [...ASSIGNED] }, fromDate: { lte: end }, OR: [{ toDate: null }, { toDate: { gte: month } }] }, select: { employeeId: true } });
    const ids = [...new Set(assigned.map((a) => a.employeeId).filter((x): x is string => Boolean(x)))];
    const employees = ids.length ? await this.prisma.employee.findMany({ where: { id: { in: ids }, ...working }, select: EMPLOYEE_SELECT, orderBy: { code: 'asc' } }) : [];
    return { key: `DA:${project.id}`, label: `Ban chỉ huy dự án ${project.name}`, employees };
  }

  /** Công từ thẻ chấm công M13 đã duyệt còn hiệu lực (chỉ đọc), theo nhân viên đã nối Worker. */
  private async sheetDays(db: Db, employeeIds: string[], from: Date, to: Date): Promise<Map<string, SheetDay[]>> {
    const out = new Map<string, SheetDay[]>();
    if (!employeeIds.length) return out;
    const workers = await db.worker.findMany({ where: { employeeId: { in: employeeIds } }, select: { id: true, employeeId: true } });
    if (!workers.length) return out;
    const rows = await db.timesheetWorker.findMany({
      where: { workerId: { in: workers.map((w) => w.id) }, timesheet: { status: 'DA_DUYET', supersededAt: null, date: { gte: from, lte: to } } },
      select: { workerId: true, overtimeMinutes: true, workdaysRegular: true, timesheet: { select: { date: true } } },
    });
    const owner = new Map(workers.map((w) => [w.id, w.employeeId!]));
    for (const r of rows) {
      const emp = owner.get(r.workerId)!;
      const list = out.get(emp) ?? [];
      list.push({ ngay: day(r.timesheet.date)!, phanVan: decimalToBp(r.workdaysRegular?.toString()), phutLamThem: r.overtimeMinutes });
      out.set(emp, list);
    }
    return out;
  }

  /** PL-52 (CHUA-DOI-CHIEU, chỉ cảnh báo): cùng quy tắc M13-2; cộng giờ làm thêm chấm công văn phòng và thẻ M13 trong ngày, tháng, năm. */
  private async pl52(employeeId: string, at: Date): Promise<{ coNguong: boolean; thongBao: string | null; phutLamThem: { ngay: number; thang: number; nam: number }; vuot: string[] }> {
    const yearFrom = new Date(Date.UTC(at.getUTCFullYear(), 0, 1));
    const yearTo = new Date(Date.UTC(at.getUTCFullYear(), 11, 31));
    const office = await this.prisma.attendanceEntry.findMany({ where: { employeeId, date: { gte: yearFrom, lte: yearTo }, overtimeMinutes: { gt: 0 } }, select: { date: true, overtimeMinutes: true } });
    const sheets = (await this.sheetDays(this.prisma, [employeeId], yearFrom, yearTo)).get(employeeId) ?? [];
    const totals = overtimeTotalsAt(at, office.map((o) => ({ ngay: day(o.date)!, phut: o.overtimeMinutes })), sheets.map((x) => ({ ngay: x.ngay, phut: x.phutLamThem })));
    const phutLamThem = { ngay: totals.day, thang: totals.month, nam: totals.year };
    const rule = await this.rules.findRule(PL52_RULE_CODE, { date: at, fundingSource: null });
    const limits = overtimeLimitsOf(rule?.params);
    if (!rule || !hasAnyLimit(limits)) return { coNguong: false, thongBao: PL52_NO_THRESHOLD, phutLamThem, vuot: [] };
    return { coNguong: true, thongBao: null, phutLamThem, vuot: overtimeBreaches(totals, limits).map((x) => `${x} (PL-52, chỉ cảnh báo)`) };
  }

  private officeDays(entries: { date: Date; symbol: string; unitsBp: number; overtimeMinutes: number; source: 'NHAP_TAY' | 'DON_NGHI' | 'NHAP_TEP' }[]): OfficeDay[] {
    return entries.map((e) => ({ ngay: day(e.date)!, kyHieu: e.symbol, phanVan: e.unitsBp, phutLamThem: e.overtimeMinutes, nguon: e.source }));
  }

  private async calendar(): Promise<HrCalendar> {
    const config = await scheduleConfig(this.prisma);
    const holidays = await this.prisma.holiday.findMany({ select: { date: true, paid: true } });
    return { workdays: new Set(config.ngayLamViec), holidays: new Map(holidays.map((h) => [day(h.date)!, h.paid])) };
  }

  private async symbolList(): Promise<AttendanceSymbol[]> {
    return (await nhanSuConfig(this.prisma)).kyHieuCong;
  }

  private month(value: string): Date {
    const m = typeof value === 'string' ? parseMonth(value) : null;
    if (!m) throw new BadRequestException('Tháng phải có dạng YYYY-MM.');
    return m;
  }

  private async balanceView(db: Db, employeeId: string, year: number) {
    const row = await db.leaveBalance.findUnique({ where: { employeeId_year: { employeeId, year } } });
    const symbols = (await this.symbolList()).filter((s) => s.truPhepNam).map((s) => s.ma);
    const used = await db.attendanceEntry.aggregate({ where: { employeeId, symbol: { in: symbols }, date: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } }, _sum: { unitsBp: true } });
    const view = leaveBalance(row?.entitledBp ?? 0, row?.carriedBp ?? 0, used._sum.unitsBp ?? 0);
    return { nam: year, daNhap: row !== null, canCu: row?.basis ?? null, duocHuong: bpText(view.duocHuong), chuyenSang: bpText(view.chuyenSang), daDung: bpText(view.daDung), conLai: bpText(view.conLai), conLaiPhanVan: view.conLai };
  }

  /** Vượt phép: chỉ với ký hiệu trừ phép năm; so với số còn lại của năm ngày bắt đầu. */
  private async balanceWarning(row: { employeeId: string; symbol: string; fromDate: Date; daysBp: number }): Promise<string | null> {
    const symbol = (await this.symbolList()).find((s) => s.ma === row.symbol);
    if (!symbol?.truPhepNam) return null;
    const balance = await this.balanceView(this.prisma, row.employeeId, row.fromDate.getUTCFullYear());
    return overBalanceWarning(row.daysBp, balance.conLaiPhanVan);
  }

  private async assertNoOverlap(db: Db, row: { id: string; employeeId: string; fromDate: Date; toDate: Date }): Promise<void> {
    const others = await db.leaveRequest.findMany({ where: { employeeId: row.employeeId, status: 'DA_DUYET', id: { not: row.id } }, select: { fromDate: true, toDate: true } });
    const hit = others.find((o) => rangesOverlap({ from: row.fromDate, to: row.toDate }, { from: o.fromDate, to: o.toDate }));
    if (hit) throw new ConflictException(`Đơn nghỉ chồng ngày với đơn đã duyệt từ ${day(hit.fromDate)} đến ${day(hit.toDate)}.`);
  }

  /** Bảng công đã chốt của đơn vị nhân viên (hoặc dự án của dòng) trong tháng đó: không sửa — mở lại có lý do hoặc điều chỉnh tháng sau. */
  private async assertEditable(employee: EmployeeLite, projectId: string | null, dates: Date[]): Promise<void> {
    if (!dates.length) return;
    const months = [...new Map(dates.map((d) => [d.toISOString().slice(0, 7), monthStart(d)])).values()];
    const keys = [`DV:${employee.orgUnitId}`, ...(projectId ? [`DA:${projectId}`] : [])];
    const closed = await this.prisma.attendancePeriod.findFirst({ where: { month: { in: months }, scopeKey: { in: keys }, status: 'DA_CHOT' } });
    if (closed) throw new ConflictException(`Bảng công tháng ${monthText(closed.month)} đã chốt: không sửa chấm công. Mở lại bảng công (có lý do) hoặc điều chỉnh ở tháng sau.`);
  }

  private async leaveRow(id: string) {
    const row = await this.prisma.leaveRequest.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy đơn nghỉ.');
    return row;
  }

  private leaveView(r: { id: string; employeeId: string; symbol: string; fromDate: Date; toDate: Date; halfStart: boolean; halfEnd: boolean; reason: string | null; employeeFileId: string | null; status: string; daysBp: number; overBalance: boolean; approverId: string | null; decidedAt: Date | null; decisionNote: string | null }) {
    return { id: r.id, nhanVienId: r.employeeId, kyHieu: r.symbol, tuNgay: day(r.fromDate), denNgay: day(r.toDate), nuaNgayDau: r.halfStart, nuaNgayCuoi: r.halfEnd, lyDo: r.reason, tepId: r.employeeFileId, trangThai: r.status, soNgay: bpText(r.daysBp), vuotPhep: r.overBalance, nguoiDuyetId: r.approverId, duyetLuc: r.decidedAt, yKien: r.decisionNote };
  }

  private async employee(id: string): Promise<EmployeeLite> {
    const row = await this.prisma.employee.findUnique({ where: { id: parseInput(zUuid, id) }, select: EMPLOYEE_SELECT });
    if (!row) throw new NotFoundException('Không tìm thấy nhân viên.');
    return row;
  }

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private isSelf(me: UserContext, employee: EmployeeLite): boolean {
    return !me.external && employee.userId !== null && employee.userId === me.userId;
  }

  private keepsAll(me: UserContext): boolean {
    return !me.external && can(me, 'CHAM_CONG_VP_LAP', null);
  }

  private seesAllAttendance(me: UserContext): boolean {
    return !me.external && (can(me, 'CHAM_CONG_VP_LAP', null) || can(me, 'CHAM_CONG_VP_DUYET', null) || can(me, 'NHAN_SU_HO_SO_XEM', null));
  }

  private canViewEmployee(me: UserContext, employee: EmployeeLite): boolean {
    return this.seesAllAttendance(me) || this.isSelf(me, employee);
  }

  private requireViewEmployee(me: UserContext, employee: EmployeeLite): void {
    this.denyExternal(me);
    if (!this.canViewEmployee(me, employee)) throw new ForbiddenException('Bạn không có quyền xem chấm công của nhân viên này.');
  }

  private requireApprover(me: UserContext): void {
    this.denyExternal(me);
    if (!can(me, 'CHAM_CONG_VP_DUYET', null)) throw new ForbiddenException('Cần quyền chốt bảng công (CHAM_CONG_VP_DUYET) gán toàn công ty.');
  }

  private requirePeriodViewer(me: UserContext, projectId: string | null): void {
    this.denyExternal(me);
    if (this.seesAllAttendance(me)) return;
    if (projectId && can(me, 'CHAM_CONG_VP_LAP', projectId)) return;
    throw new ForbiddenException('Bạn không có quyền xem bảng công này.');
  }

  /** Người chấm: toàn công ty chấm mọi người; theo dự án chỉ chấm dòng của dự án đó cho người đang được điều động về dự án. */
  private async requireKeeper(me: UserContext, employee: EmployeeLite, projectId: string | null, date: Date): Promise<void> {
    this.denyExternal(me);
    if (this.keepsAll(me)) return;
    if (projectId && can(me, 'CHAM_CONG_VP_LAP', projectId)) {
      const from = monthStart(date);
      const assigned = await this.prisma.resourceAssignment.findFirst({ where: { projectId, kind: 'NHAN_VIEN', employeeId: employee.id, status: { in: [...ASSIGNED] }, fromDate: { lte: monthEnd(from) }, OR: [{ toDate: null }, { toDate: { gte: from } }] } });
      if (assigned) return;
      throw new ForbiddenException('Nhân viên này không được điều động về dự án — chỉ huy trưởng chỉ chấm công ban chỉ huy dự án mình.');
    }
    throw new ForbiddenException('Bạn không có quyền chấm công văn phòng (CHAM_CONG_VP_LAP).');
  }

  private async isManager(me: UserContext, employee: EmployeeLite): Promise<boolean> {
    if (!employee.managerId || me.external) return false;
    const manager = await this.prisma.employee.findUnique({ where: { id: employee.managerId }, select: { userId: true } });
    return manager?.userId === me.userId;
  }

  /** Quản lý trực tiếp, hoặc NGHI_PHEP_DUYET toàn công ty. Không tự duyệt đơn của mình. */
  private async requireLeaveApprover(me: UserContext, employee: EmployeeLite): Promise<void> {
    this.denyExternal(me);
    if (this.isSelf(me, employee)) throw new ForbiddenException('Không tự duyệt đơn nghỉ của mình.');
    if (can(me, 'NGHI_PHEP_DUYET', null) || (await this.isManager(me, employee))) return;
    throw new ForbiddenException('Chỉ quản lý trực tiếp hoặc người có quyền duyệt nghỉ phép (NGHI_PHEP_DUYET) duyệt đơn này.');
  }
}
