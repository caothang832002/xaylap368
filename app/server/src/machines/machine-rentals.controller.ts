// M13-6 (docs/49 mục 3.3, 4.7, 4.11, 5): hợp đồng thuê máy — ngày nhận, ngày trả dự kiến, ghi trả máy (máy → DA_TRA), đơn giá và mức
// tối thiểu, nhắc trước và quá ngày trả, cảnh báo máy thuê nằm không, giá trị theo chấm công để đối chiếu hóa đơn thuê (M9-4).
// - Lập, sửa, ghi trả: MAY_SUA (phòng thiết bị). Đơn giá thuê: chỉ người có DON_GIA_NOI_BO_XEM ghi và xem (người khác nhận null).
// - Tiền thuê vào sổ chi phí qua hóa đơn nhà cung cấp; M13 không ghi riêng tiền thuê (tránh tính hai lần).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { can, canAnywhere, inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { cameraIdleNote } from '../camera/camera-reconcile.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { parseMeter } from './machine-calc.js';
import { loadMachineConfig, toScaled } from './machine-service.js';
import { dayNumber, idleCost, idleWorkingDays, rentalValue, type DayUsage, type RentalTerms, type RentalUnit } from './rental-calc.js';
import { isHaulUnit, HAUL_RENTAL_UNITS } from '../mixing/haul-calc.js';
import { haulRentalValue, monthRange } from '../mixing/haul-statement.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
type RentalRow = Awaited<ReturnType<PrismaService['machineRental']['findUniqueOrThrow']>>;

const VIEW_PERMISSIONS: readonly Permission[] = ['CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA', 'CONG_NO_NCC_XEM'];
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQty = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const scaled = parseMeter(value);
  if (scaled === null || scaled <= 0n) {
    ctx.addIssue({ code: 'custom', message: 'Mức tối thiểu phải là số dương, tối đa 4 chữ số lẻ.' });
    return z.NEVER;
  }
  return scaled;
});
const MinimumInput = z.object({ soLuong: zQty, theo: z.enum(['NGAY', 'THANG']) }).strict();
const RentalInput = z
  .object({
    mayId: zUuid,
    duAnId: zUuid,
    nhaCungCapId: zUuid,
    soHopDong: zText(200),
    donMuaId: zUuid.nullable().optional(),
    ngayNhan: zDate,
    ngayTraDuKien: zDate,
    donGia: zMoney.nullable().optional(),
    // M16-3 (docs/51 mục M16.4, EQP-04): xe thuê tính theo chuyến xe đã xác nhận — CHUYEN, M3, TAN, TAN_KM.
    donViTinh: z.enum(['GIO', 'CA', 'NGAY', 'THANG', ...HAUL_RENTAL_UNITS]),
    toiThieu: MinimumInput.nullable().optional(),
    gomNguoiLai: z.boolean().optional(),
    gomNhienLieu: z.boolean().optional(),
    ghiChu: zText(1000),
  })
  .strict();
const RentalUpdate = RentalInput.omit({ mayId: true, duAnId: true, nhaCungCapId: true }).partial().strict();
const ReturnInput = z.object({ ngayTra: zDate, ghiChu: zText(1000) }).strict();

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const money = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const ddmmyyyy = (d: Date) => iso(d)!.split('-').reverse().join('/');

export function rentalTerms(r: RentalRow): RentalTerms {
  return {
    unit: r.unit as RentalUnit,
    unitPrice: r.unitPrice,
    minimum: r.minQuantity !== null && r.minPer ? { quantity: toScaled(r.minQuantity)!, per: r.minPer } : null,
    receivedDate: r.receivedDate,
    returnedDate: r.actualReturnDate,
  };
}

/** Giờ chạy, số ca đã duyệt theo ngày của một máy ở một dự án (thẻ đã duyệt, chưa bị đính chính). */
export async function machineUsageByDay(db: Db, machineId: string, projectId: string | null, from: Date, to: Date): Promise<Map<number, DayUsage>> {
  const lines = await (db as PrismaService).timesheetMachineLine.findMany({
    where: { machineId, ...(projectId ? { projectId } : {}), runMinutes: { gt: 0 }, timesheet: { status: 'DA_DUYET', supersededAt: null, date: { gte: from, lte: to } } },
    select: { runMinutes: true, timesheetId: true, timesheet: { select: { date: true } } },
  });
  const map = new Map<number, DayUsage & { sheets: Set<string> }>();
  for (const l of lines) {
    const n = dayNumber(l.timesheet.date);
    const cur = map.get(n) ?? { minutes: 0, shifts: 0, sheets: new Set<string>() };
    cur.minutes += l.runMinutes;
    cur.sheets.add(l.timesheetId);
    cur.shifts = cur.sheets.size;
    map.set(n, cur);
  }
  return new Map([...map].map(([n, u]) => [n, { minutes: u.minutes, shifts: u.shifts }]));
}

/** Giá trị theo chấm công của hợp đồng thuê trong kỳ (dùng ở màn hình thuê và ở đối chiếu hóa đơn nhà cung cấp). */
export async function rentalValueFor(db: Db, rental: RentalRow, from: Date, to: Date) {
  // M16-3: xe thuê theo chuyến / m3 / tấn / tấn × km → bảng kê chuyến xe đã xác nhận thay cho giờ chạy theo chấm công.
  if (isHaulUnit(rental.unit)) return haulRentalValue(db, { ...rental, unit: rental.unit }, from, to);
  const usage = await machineUsageByDay(db, rental.machineId, rental.projectId, from, to);
  return rentalValue(rentalTerms(rental), from, to, usage);
}

/** Số ngày làm việc liên tiếp máy thuê không có giờ chạy đã duyệt (ở bất kỳ dự án nào), tính lùi từ hôm qua. */
async function idleOf(db: Db, rental: RentalRow, at: Date) {
  const from = new Date(Math.max(rental.receivedDate.getTime(), at.getTime() - 400 * 86_400_000));
  const usage = await machineUsageByDay(db, rental.machineId, null, from, at);
  return idleWorkingDays(rental.receivedDate, at, new Set(usage.keys()));
}

type ReminderItem = { loai: 'MAY_THI_CONG'; id: string; khoaId?: string; duAnId: string; moTa: string; hetHan: Date; muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number } };
const unionSets = (a: ProjectSet, b: ProjectSet): ProjectSet => (a === 'ALL' || b === 'ALL' ? 'ALL' : new Set([...a, ...b]));

/**
 * Nhắc máy thuê (docs/49 mục 4.7) cho chỉ huy trưởng và phòng thiết bị của dự án: sắp đến ngày trả dự kiến (trong N ngày), quá ngày trả
 * mà chưa ghi trả, máy thuê nằm không ≥ ngưỡng ngày làm việc (kèm tiền thuê ước tính của những ngày đó với người xem được đơn giá).
 */
export async function rentalReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<ReminderItem[]> {
  const allowed = (['MAY_SUA', 'MAY_SUA_CHUA_XU_LY', 'CHAM_CONG_DUYET'] as Permission[]).map((p) => projectsWith(me, p)).reduce(unionSets);
  if (allowed !== 'ALL' && allowed.size === 0) return [];
  const config = await loadMachineConfig(prisma);
  const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
  const rows = await prisma.forUser(me).machineRental.findMany({ where: { actualReturnDate: null, receivedDate: { lte: at }, ...(allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } }) }, include: { machine: { select: { code: true, name: true } } } });
  const items: ReminderItem[] = [];
  for (const r of rows) {
    if (!inProjectSet(allowed, r.projectId)) continue;
    const what = `máy thuê ${r.machine.code} – ${r.machine.name}`;
    const left = daysBetween(at, r.expectedReturnDate);
    if (left < 0) items.push({ loai: 'MAY_THI_CONG', id: r.id, khoaId: `tra-may:${r.id}`, duAnId: r.projectId, moTa: `Quá ngày trả ${what} (dự kiến ${ddmmyyyy(r.expectedReturnDate)}) mà chưa ghi trả máy`, hetHan: r.expectedReturnDate, muc: { kind: 'QUA_HAN', daysLeft: left } });
    else if (left <= config.soNgayNhacTruocTraMay) items.push({ loai: 'MAY_THI_CONG', id: r.id, khoaId: `tra-may:${r.id}`, duAnId: r.projectId, moTa: `Sắp đến ngày trả ${what} (dự kiến ${ddmmyyyy(r.expectedReturnDate)})`, hetHan: r.expectedReturnDate, muc: { kind: 'MOC', moc: config.soNgayNhacTruocTraMay, daysLeft: left } });
    // M16-3: xe thuê theo chuyến không có giờ chạy trên thẻ chấm công — không cảnh báo "nằm không".
    if (isHaulUnit(r.unit)) continue;
    const idle = await idleOf(prisma, r as RentalRow, at);
    if (idle.soNgay >= config.soNgayMayThueNamKhong) {
      const cost = showMoney ? idleCost(r.unit as RentalUnit, r.unitPrice, idle.soNgay) : null;
      // M24-4 (docs/57 mục 4.4): camera cũng thấy máy nằm không thì NỐI ghi chú vào chính cảnh báo này (không tạo cảnh báo thứ hai).
      // Chỉ người có CAMERA_XEM của dự án mới thấy ghi chú, vì đó là số camera.
      const cameraNote = can(me, 'CAMERA_XEM', r.projectId) ? await cameraIdleNote(prisma, r.machineId, idle.tuNgay!, at) : null;
      items.push({
        loai: 'MAY_THI_CONG', id: r.id, khoaId: `nam-khong:${r.id}:${iso(idle.tuNgay)}`, duAnId: r.projectId,
        moTa: `Máy thuê nằm không: ${what} không có giờ chạy đã duyệt ${idle.soNgay} ngày làm việc liên tiếp (từ ${ddmmyyyy(idle.tuNgay!)})${cost !== null ? `, tiền thuê ước tính ${money(cost)} đồng` : ''}${cameraNote ? `; ${cameraNote}` : ''}`,
        hetHan: idle.tuNgay!, muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, idle.tuNgay!) },
      });
    }
  }
  return items;
}

// Tệp hợp đồng thuê máy đính kèm.
registerAttachable('MachineRental', 'MAY_SUA', async (s, id) => (await s.machineRental.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

@Controller()
export class MachineRentalsController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem hợp đồng thuê máy.');
  }

  private requireEdit(me: UserContext): void {
    if (!canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Bạn không có quyền lập, sửa hợp đồng thuê máy (cần quyền MAY_SUA).');
  }

  @Get('thue-may')
  async list(@CurrentUser() me: UserContext, @Query('duAnId') projectId?: string, @Query('mayId') machineId?: string, @Query('conThue') active?: string) {
    this.requireView(me);
    const rows = await this.prisma.forUser(me).machineRental.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(machineId && zUuid.safeParse(machineId).success ? { machineId } : {}),
        ...(active === '1' || active === 'true' ? { actualReturnDate: null } : {}),
      },
      include: { machine: { select: { code: true, name: true } } },
      orderBy: [{ receivedDate: 'desc' }],
      take: 2000,
    });
    const at = today();
    return Promise.all(rows.map((r) => this.view(me, r as RentalRow & { machine: { code: string; name: string } }, at)));
  }

  @Get('thue-may/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const row = await this.rentalOr404(me, id);
    return this.view(me, row, today());
  }

  /** Lập hợp đồng thuê: máy phải là máy thuê, không trùng thời gian với hợp đồng thuê khác của máy; đơn vị cho thuê là nhà cung cấp. */
  @Post('thue-may')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(RentalInput, body);
    if (input.donGia != null && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) throw new ForbiddenException('Bạn không có quyền ghi đơn giá thuê (cần quyền DON_GIA_NOI_BO_XEM). Hãy lập hợp đồng không có giá; kế toán sẽ ghi giá.');
    const scoped = this.prisma.forUser(me);
    if (!(await scoped.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const machine = await this.prisma.machine.findUnique({ where: { id: input.mayId } });
    const problems: string[] = [];
    if (!machine) throw new NotFoundException('Không tìm thấy máy.');
    if (machine.ownership !== 'THUE') problems.push('Chỉ máy có sở hữu "thuê" mới lập hợp đồng thuê.');
    if (machine.status === 'NGUNG_DUNG') problems.push('Máy đã ngừng dùng.');
    const supplier = await this.prisma.partner.findUnique({ where: { id: input.nhaCungCapId }, select: { roles: true } });
    if (!supplier) problems.push('Không tìm thấy đơn vị cho thuê.');
    else if (!supplier.roles.includes('NHA_CUNG_CAP')) problems.push('Đơn vị cho thuê phải có vai trò nhà cung cấp.');
    if (input.donMuaId && !(await scoped.purchaseOrder.findFirst({ where: { id: input.donMuaId, projectId: input.duAnId, supplierId: input.nhaCungCapId }, select: { id: true } }))) problems.push('Đơn mua phải là đơn của dự án này, cùng đơn vị cho thuê.');
    problems.push(...this.termProblems(input.ngayNhan, input.ngayTraDuKien, input.donViTinh, input.toiThieu ?? null, input.donGia ?? null));
    if (!problems.length) {
      const overlap = await this.prisma.machineRental.findFirst({ where: { machineId: input.mayId, receivedDate: { lte: input.ngayTraDuKien }, OR: [{ actualReturnDate: null }, { actualReturnDate: { gte: input.ngayNhan } }] }, select: { id: true } });
      if (overlap) problems.push('Máy đang có hợp đồng thuê khác trùng thời gian (chưa ghi trả).');
    }
    if (problems.length) throw new BadRequestException({ message: 'Hợp đồng thuê máy chưa hợp lệ.', chiTiet: problems });
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.machineRental.create({
        data: {
          projectId: input.duAnId, machineId: input.mayId, supplierId: input.nhaCungCapId, contractRef: input.soHopDong || null, purchaseOrderId: input.donMuaId ?? null,
          receivedDate: input.ngayNhan, expectedReturnDate: input.ngayTraDuKien, unitPrice: input.donGia ?? null, unit: input.donViTinh,
          minQuantity: input.toiThieu ? formatQuantity(input.toiThieu.soLuong) : null, minPer: input.toiThieu?.theo ?? null,
          includesOperator: input.gomNguoiLai ?? false, includesFuel: input.gomNhienLieu ?? false, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      // Máy thuê về công trường: từ "đã trả" (hợp đồng trước) về "sẵn sàng".
      if (machine!.status === 'DA_TRA') await tx.machine.update({ where: { id: machine!.id }, data: { status: 'SAN_SANG' } });
      await writeAudit(tx, { entityType: 'MachineRental', entityId: row.id, action: 'TAO', projectId: input.duAnId, userId: me.userId, after: { ...row, unitPrice: row.unitPrice === null ? null : 'có' } });
      return row;
    });
    return this.detail(me, created.id);
  }

  @Patch('thue-may/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.rentalOr404(me, id);
    const input = parseInput(RentalUpdate, body);
    const priceOnly = Object.keys(input).every((k) => k === 'donGia');
    if ('donGia' in input && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) throw new ForbiddenException('Bạn không có quyền ghi đơn giá thuê (cần quyền DON_GIA_NOI_BO_XEM).');
    if (!priceOnly) this.requireEdit(me);
    if (before.actualReturnDate && !priceOnly) throw new ConflictException('Máy đã trả: chỉ còn sửa được đơn giá.');
    const received = input.ngayNhan ?? before.receivedDate;
    const expected = input.ngayTraDuKien ?? before.expectedReturnDate;
    const unit = input.donViTinh ?? before.unit;
    const minimum = 'toiThieu' in input ? (input.toiThieu ?? null) : before.minQuantity !== null && before.minPer ? { soLuong: toScaled(before.minQuantity)!, theo: before.minPer } : null;
    const problems = this.termProblems(received, expected, unit, minimum, 'donGia' in input ? (input.donGia ?? null) : null);
    if (problems.length) throw new BadRequestException({ message: 'Hợp đồng thuê máy chưa hợp lệ.', chiTiet: problems });
    await this.prisma.forUser(me).$transaction(async (tx) => {
      const row = await tx.machineRental.update({
        where: { id },
        data: {
          ...('soHopDong' in input ? { contractRef: input.soHopDong || null } : {}),
          ...('donMuaId' in input ? { purchaseOrderId: input.donMuaId ?? null } : {}),
          ...(input.ngayNhan ? { receivedDate: input.ngayNhan } : {}),
          ...(input.ngayTraDuKien ? { expectedReturnDate: input.ngayTraDuKien } : {}),
          ...('donGia' in input ? { unitPrice: input.donGia ?? null } : {}),
          ...(input.donViTinh ? { unit: input.donViTinh } : {}),
          ...('toiThieu' in input ? { minQuantity: input.toiThieu ? formatQuantity(input.toiThieu.soLuong) : null, minPer: input.toiThieu?.theo ?? null } : {}),
          ...(input.gomNguoiLai !== undefined ? { includesOperator: input.gomNguoiLai } : {}),
          ...(input.gomNhienLieu !== undefined ? { includesFuel: input.gomNhienLieu } : {}),
          ...('ghiChu' in input ? { note: input.ghiChu || null } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'MachineRental', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ...before, unitPrice: before.unitPrice === null ? null : 'có' }, after: { ...row, unitPrice: row.unitPrice === null ? null : 'có' } });
    });
    return this.detail(me, id);
  }

  /** Ghi trả máy: ngày trả thực tế, máy chuyển "đã trả". Kết thúc điều động là việc M13-8. */
  @Post('thue-may/:id/tra')
  async returnMachine(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const rental = await this.rentalOr404(me, id);
    const input = parseInput(ReturnInput, body);
    if (rental.actualReturnDate) throw new ConflictException('Máy đã được ghi trả.');
    if (input.ngayTra < rental.receivedDate) throw new BadRequestException('Ngày trả không được trước ngày nhận máy.');
    if (input.ngayTra.getTime() > today().getTime()) throw new BadRequestException('Ngày trả không được sau hôm nay.');
    await this.prisma.forUser(me).$transaction(async (tx) => {
      await tx.machineRental.update({ where: { id }, data: { actualReturnDate: input.ngayTra, returnNote: input.ghiChu || null, returnedById: me.userId } });
      const machine = await tx.machine.findUniqueOrThrow({ where: { id: rental.machineId } });
      if (machine.status !== 'DA_TRA') {
        await tx.machine.update({ where: { id: machine.id }, data: { status: 'DA_TRA' } });
        await writeAudit(tx, { entityType: 'Machine', entityId: machine.id, action: 'DOI_TRANG_THAI', projectId: rental.projectId, userId: me.userId, before: { trangThai: machine.status }, after: { trangThai: 'DA_TRA' } });
      }
      await writeAudit(tx, { entityType: 'MachineRental', entityId: id, action: 'TRA_MAY', projectId: rental.projectId, userId: me.userId, after: { ngayTra: iso(input.ngayTra), ghiChu: input.ghiChu || null } });
    });
    return this.detail(me, id);
  }

  /** Giá trị theo chấm công trong kỳ (số lượng ai xem được hợp đồng cũng thấy; số tiền chỉ người có DON_GIA_NOI_BO_XEM). */
  @Get('thue-may/:id/doi-chieu')
  async reconcile(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tuNgay') fromText?: string, @Query('denNgay') toText?: string) {
    this.requireView(me);
    const rental = await this.rentalOr404(me, id);
    const from = fromText ? zDate.parse(fromText) : rental.receivedDate;
    const to = toText ? zDate.parse(toText) : (rental.actualReturnDate ?? today());
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    return this.valueView(me, await rentalValueFor(this.prisma.forUser(me), rental, from, to), rental);
  }

  /**
   * M16-3 (docs/51 mục M16.4, M16.6; EQP-04): bảng kê tháng của xe thuê theo chuyến — số chuyến, số lượng tính tiền, giá trị; các hóa đơn
   * nhà cung cấp gắn hợp đồng có kỳ thuê nằm trong tháng, kèm giá trị bảng kê của đúng kỳ hóa đơn và chênh. Tiền chỉ người có
   * DON_GIA_NOI_BO_XEM thấy (người khác nhận null).
   */
  @Get('thue-may/:id/bang-ke')
  async monthlyStatement(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('thang') month?: string) {
    this.requireView(me);
    const rental = await this.rentalOr404(me, id);
    if (!isHaulUnit(rental.unit)) throw new BadRequestException('Bảng kê tháng chỉ có cho xe thuê tính theo chuyến, m3, tấn hoặc tấn × km.');
    if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Tháng phải có dạng YYYY-MM.');
    const { from, to } = monthRange(month);
    const scoped = this.prisma.forUser(me);
    const value = await rentalValueFor(scoped, rental, from, to);
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const invoices = await scoped.supplierInvoice.findMany({ where: { machineRentalId: rental.id, status: { not: 'HUY' }, rentalFrom: { lte: to }, rentalTo: { gte: from } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
    const rows = [];
    for (const inv of invoices) {
      const own = await rentalValueFor(scoped, rental, inv.rentalFrom!, inv.rentalTo!);
      rows.push({
        hoaDonId: inv.id, so: inv.number, kyHieu: inv.series, ngay: iso(inv.date), kyThueTu: iso(inv.rentalFrom), kyThueDen: iso(inv.rentalTo), trangThai: inv.status,
        truocThue: showMoney ? inv.amountBeforeTax : null, giaTriBangKe: showMoney ? own.giaTri : null,
        chenh: showMoney && own.giaTri !== null ? inv.amountBeforeTax - own.giaTri : null, giaiTrinh: inv.rentalExplanation,
      });
    }
    return { thang: month, ...this.valueView(me, value, rental), soChuyen: 'soChuyen' in value ? value.soChuyen : 0, hoaDon: rows };
  }

  // ---------------------------------------------------------------- Nội bộ

  private termProblems(received: Date, expected: Date, unit: string, minimum: { soLuong: bigint; theo: string } | null, price: bigint | null): string[] {
    const problems: string[] = [];
    if (expected < received) problems.push('Ngày trả dự kiến không được trước ngày nhận máy.');
    if (price !== null && price < 0n) problems.push('Đơn giá thuê không được âm.');
    if (minimum && unit === 'THANG') problems.push('Thuê theo tháng không ghi mức tối thiểu.');
    if (minimum && unit === 'NGAY' && minimum.theo === 'NGAY') problems.push('Thuê theo ngày: mức tối thiểu ghi theo tháng (ví dụ 26 ngày/tháng).');
    if (minimum && isHaulUnit(unit)) problems.push('Thuê xe theo chuyến, m3, tấn, tấn × km không ghi mức tối thiểu.');
    return problems;
  }

  private async rentalOr404(me: UserContext, id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.forUser(me).machineRental.findUnique({ where: { id }, include: { machine: { select: { code: true, name: true } } } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy hợp đồng thuê máy.');
    return row as RentalRow & { machine: { code: string; name: string } };
  }

  private valueView(me: UserContext, v: Awaited<ReturnType<typeof rentalValueFor>>, rental: RentalRow) {
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    return {
      tuNgay: iso(v.tuNgay), denNgay: iso(v.denNgay), donViTinh: rental.unit, soLuongThucTe: formatQuantity(v.soLuongThucTe), soLuongTinhTien: formatQuantity(v.soLuongTinhTien),
      giaTri: showMoney ? v.giaTri : null, dienGiai: v.dienGiai, duocXemTien: showMoney,
    };
  }

  private async view(me: UserContext, r: RentalRow & { machine: { code: string; name: string } }, at: Date) {
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const config = await loadMachineConfig(this.prisma);
    // M16-3: xe thuê theo chuyến không có giờ chạy trên thẻ chấm công — không đánh giá "nằm không".
    const idle = !r.actualReturnDate && r.receivedDate <= at && !isHaulUnit(r.unit) ? await idleOf(this.prisma, r, at) : { soNgay: 0, tuNgay: null };
    const left = daysBetween(at, r.expectedReturnDate);
    return {
      id: r.id, duAnId: r.projectId, mayId: r.machineId, maMay: r.machine.code, tenMay: r.machine.name, nhaCungCapId: r.supplierId, soHopDong: r.contractRef, donMuaId: r.purchaseOrderId,
      ngayNhan: iso(r.receivedDate), ngayTraDuKien: iso(r.expectedReturnDate), ngayTraThucTe: iso(r.actualReturnDate), ghiChuTra: r.returnNote,
      donGia: showMoney ? r.unitPrice : null, coDonGia: r.unitPrice !== null, donViTinh: r.unit, toiThieu: r.minQuantity !== null ? { soLuong: r.minQuantity.toFixed(4), theo: r.minPer } : null,
      gomNguoiLai: r.includesOperator, gomNhienLieu: r.includesFuel, ghiChu: r.note, duocXemTien: showMoney,
      trangThai: r.actualReturnDate ? 'DA_TRA' : left < 0 ? 'QUA_HAN_TRA' : 'DANG_THUE',
      conNgayDenHanTra: r.actualReturnDate ? null : left,
      namKhong: { soNgay: idle.soNgay, tuNgay: iso(idle.tuNgay), canhBao: idle.soNgay >= config.soNgayMayThueNamKhong, tienUocTinh: showMoney && idle.soNgay ? idleCost(r.unit as RentalUnit, r.unitPrice, idle.soNgay) : null },
    };
  }
}

