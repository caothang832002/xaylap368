// M13-4 (docs/49 mục 3.3, 4.11, 4.12, 5): hồ sơ máy thi công toàn công ty, đơn giá giờ máy có hiệu lực, đồng hồ giờ máy, kiểm định gắn
// máy (dùng lại bảng kiểm định và cách tính "đủ điều kiện sử dụng" của M7 — PL-11, chỉ cảnh báo), cấu hình mayThiCong.
// - Máy là danh mục toàn công ty (không theo dự án). Xem: người có một trong các quyền chấm công, máy, điều phối, đơn giá nội bộ ở ít
//   nhất một dự án. Lọc "chỉ máy đang hoặc sắp điều động về dự án mình" cần bảng điều động (M13-8) — trước đó thấy cả danh mục
//   (không có số tiền).
// - Đơn giá giờ máy: chỉ người có DON_GIA_NOI_BO_XEM xem, sửa; người khác nhận null (docs/49 mục 4.11).
// - Đồng hồ: chỉ thêm, không sửa; số nhỏ hơn số trước thì ghi kèm cảnh báo; thay đồng hồ ghi kèm lý do, tính lại từ mốc mới.
// - Kiểm định của máy ghi vào bảng kiểm định của M7 với machineId, theo dự án nơi máy đang làm lúc kiểm định (để nhắc hạn đi qua lớp
//   lọc phạm vi dự án). Dự án của máy theo điều động là việc M13-8.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { equipmentEligibility } from '../deadlines/deadlines-calc.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { syncMaintenanceOrders } from './machine-service.js';
import { DEFAULT_MACHINE_CONFIG, MACHINE_SETTING_KEY, MachineConfigInput, machineConfigOf, machineRateAt, meterWarning, parseMeter, type MachineConfig } from './machine-calc.js';

const VIEW_PERMISSIONS: readonly Permission[] = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'];
const STATUSES = ['SAN_SANG', 'DANG_LAM', 'HONG', 'DANG_SUA', 'NGUNG_DUNG', 'DA_TRA'] as const;
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zMeter = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const scaled = parseMeter(value);
  if (scaled === null) {
    ctx.addIssue({ code: 'custom', message: 'Số đồng hồ phải là số không âm, tối đa 4 chữ số lẻ.' });
    return z.NEVER;
  }
  return scaled;
});

const MachineInput = z
  .object({
    ma: z.string().trim().min(1, 'Phải ghi mã máy.').max(50),
    ten: z.string().trim().min(1, 'Phải ghi tên máy.').max(300),
    loaiMay: z.string().trim().min(1, 'Phải chọn loại máy.').max(100),
    hang: zText(100),
    doi: z.number().int().min(1950).max(2100).nullable().optional(),
    bienSo: zText(50),
    soKhungSoMay: zText(100),
    soHuu: z.enum(['CUA_368', 'THUE']),
    cachDo: z.enum(['GIO_MAY', 'CA', 'KM']).optional(),
    dinhMucNhienLieu: z.union([z.string(), z.number()]).nullable().optional(),
    /** M16-3 (docs/51 mục M16.3): dung tích thùng xe (m3) — dùng cho chuyến xe tính theo thùng xe. */
    dungTichThung: z.union([z.string(), z.number()]).nullable().optional(),
    nhienLieuVatTuId: zUuid.nullable().optional(),
    canKiemDinh: z.boolean().optional(),
    ghiChu: zText(1000),
  })
  .strict();
const MachineUpdate = MachineInput.omit({ ma: true }).partial().extend({ trangThai: z.enum(STATUSES).optional() }).strict();
const RateInput = z.object({ tuNgay: zDate, soTien: zMoney, donVi: z.enum(['GIO', 'CA']), daGomNhienLieu: z.boolean().optional(), ghiChu: zText(1000) }).strict();
const MeterInput = z
  .object({
    soDongHo: zMeter,
    thoiDiem: z.string().datetime({ offset: true }).optional(),
    thayDongHo: z.boolean().optional(),
    lyDo: zText(500),
  })
  .strict();
const InspectionInput = z
  .object({
    duAnId: zUuid,
    loaiKiemDinh: z.string().trim().min(1, 'Phải ghi loại kiểm định.').max(200),
    soGiayChungNhan: z.string().trim().min(1, 'Phải ghi số giấy chứng nhận hoặc biên bản kiểm định.').max(100),
    toChucKiemDinh: z.string().trim().min(1, 'Phải ghi tổ chức kiểm định.').max(300),
    ngayKiemDinh: zDate,
    hanKiemDinh: zDate,
    ketQua: z.enum(['DAT', 'KHONG_DAT']),
    ghiChu: zText(2000),
  })
  .strict();

type MachineRow = Awaited<ReturnType<PrismaService['machine']['findUniqueOrThrow']>>;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export async function machineConfig(prisma: PrismaService): Promise<MachineConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: MACHINE_SETTING_KEY } });
  return machineConfigOf(row?.value);
}

/** Số đồng hồ mới nhất kể từ lần thay đồng hồ gần nhất (null nếu chưa có). */
export async function lastMeter(prisma: PrismaService, machineId: string): Promise<{ value: bigint; readAt: Date } | null> {
  const row = await prisma.machineMeterReading.findFirst({ where: { machineId }, orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }] });
  return row ? { value: BigInt(row.value.toFixed(4).replace('.', '')), readAt: row.readAt } : null;
}

@Controller()
export class MachinesController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem danh mục máy thi công.');
  }

  private requireEdit(me: UserContext): void {
    if (!canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Bạn không có quyền sửa hồ sơ máy (cần quyền MAY_SUA).');
  }

  private requireRates(me: UserContext): void {
    if (!canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) throw new ForbiddenException('Bạn không có quyền xem, sửa đơn giá nội bộ (cần quyền DON_GIA_NOI_BO_XEM).');
  }

  // ---------------------------------------------------------------- Cấu hình mayThiCong

  @Get('cau-hinh-may-thi-cong')
  async getConfig() {
    return { ...(await machineConfig(this.prisma)), macDinh: DEFAULT_MACHINE_CONFIG };
  }

  @Put('cau-hinh-may-thi-cong')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'MAY_CAU_HINH', null);
    const before = await machineConfig(this.prisma);
    const value = parseInput(MachineConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: MACHINE_SETTING_KEY }, create: { key: MACHINE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: MACHINE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Hồ sơ máy

  @Get('may')
  async list(@CurrentUser() me: UserContext, @Query('loai') type?: string, @Query('trangThai') status?: string, @Query('tim') search?: string) {
    this.requireView(me);
    const q = search?.trim();
    const rows = await this.prisma.machine.findMany({
      where: {
        ...(type ? { machineType: type } : {}),
        ...(status && (STATUSES as readonly string[]).includes(status) ? { status: status as (typeof STATUSES)[number] } : {}),
        ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }, { plateNumber: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { code: 'asc' },
      take: 5000,
    });
    return this.views(me, rows);
  }

  @Get('may/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const row = await this.machineOr404(id);
    const [view] = await this.views(me, [row]);
    const [meters, inspections, rates] = await Promise.all([
      this.prisma.machineMeterReading.findMany({ where: { machineId: id }, orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }], take: 50 }),
      // Kiểm định qua lớp lọc phạm vi: người theo dự án chỉ thấy lần kiểm định ghi ở dự án mình.
      this.prisma.forUser(me).equipmentInspection.findMany({ where: { machineId: id }, orderBy: [{ inspectedDate: 'desc' }, { createdAt: 'desc' }] }),
      canAnywhere(me, 'DON_GIA_NOI_BO_XEM') ? this.prisma.machineRate.findMany({ where: { machineId: id }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] }) : null,
    ]);
    return {
      ...view,
      dongHo: meters.map((m) => ({ id: m.id, thoiDiem: m.readAt, soDongHo: m.value.toFixed(4), nguon: m.source, thayDongHo: m.isReset, lyDo: m.reason, canhBao: m.warning })),
      kiemDinh: inspections.map((i) => ({ id: i.id, duAnId: i.projectId, loaiKiemDinh: i.inspectionType, soGiayChungNhan: i.certificateNumber, toChucKiemDinh: i.inspectorName, ngayKiemDinh: iso(i.inspectedDate), hanKiemDinh: iso(i.expiryDate), ketQua: i.result, ghiChu: i.note })),
      donGia: rates ? rates.map((r) => this.rateView(r)) : null,
    };
  }

  @Post('may')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(MachineInput, body);
    await this.validate(input);
    if (await this.prisma.machine.findUnique({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException('Mã máy đã có trong danh mục.');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.machine.create({ data: { code: input.ma, ...this.dataOf(input), createdById: me.userId } as never });
      await writeAudit(tx, { entityType: 'Machine', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row as MachineRow;
    });
    return (await this.views(me, [created]))[0];
  }

  /** Sửa hồ sơ, đổi trạng thái. Máy của 368 không có trạng thái "đã trả"; máy tự chuyển hỏng/đang sửa theo lệnh sửa chữa (M13-5, machine-service.controller.ts). */
  @Patch('may/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.machineOr404(id);
    const input = parseInput(MachineUpdate, body);
    await this.validate(input);
    const ownership = input.soHuu ?? before.ownership;
    if (input.trangThai === 'DA_TRA' && ownership !== 'THUE') throw new BadRequestException('Chỉ máy thuê mới có trạng thái "đã trả".');
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.machine.update({ where: { id }, data: { ...this.dataOf(input), ...(input.trangThai ? { status: input.trangThai } : {}) } as never });
      await writeAudit(tx, { entityType: 'Machine', entityId: id, action: input.trangThai && input.trangThai !== before.status ? 'DOI_TRANG_THAI' : 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row as MachineRow;
    });
    return (await this.views(me, [after]))[0];
  }

  // ---------------------------------------------------------------- Đơn giá giờ máy

  @Get('may/:id/don-gia')
  async rates(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireRates(me);
    await this.machineOr404(id);
    const rows = await this.prisma.machineRate.findMany({ where: { machineId: id }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((r) => this.rateView(r));
  }

  /** Thêm đơn giá có hiệu lực từ ngày (đồng/giờ hoặc đồng/ca). Không sửa đè: đổi giá thì thêm dòng mới. "Đã gồm nhiên liệu" mặc định không. */
  @Post('may/:id/don-gia')
  async createRate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRates(me);
    const machine = await this.machineOr404(id);
    const input = parseInput(RateInput, body);
    if (input.soTien <= 0n) throw new BadRequestException('Đơn giá phải lớn hơn 0.');
    if (machine.measure === 'CA' && input.donVi === 'GIO') throw new BadRequestException('Máy chấm theo ca thì đơn giá ghi đồng/ca.');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.machineRate.create({ data: { machineId: id, effectiveFrom: input.tuNgay, amount: input.soTien, unit: input.donVi, includesFuel: input.daGomNhienLieu ?? false, note: input.ghiChu || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'MachineRate', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    return this.rateView(created);
  }

  /** Xóa dòng nhập nhầm: chỉ dòng chưa đến ngày hiệu lực (dòng đã hiệu lực có thể đã dùng để tính chi phí). */
  @Delete('don-gia-may/:id')
  async deleteRate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireRates(me);
    const row = zUuid.safeParse(id).success ? await this.prisma.machineRate.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy dòng đơn giá giờ máy.');
    if (row.effectiveFrom.getTime() <= today().getTime()) throw new ConflictException('Dòng đơn giá đã có hiệu lực nên không xóa được; hãy thêm dòng mới với ngày hiệu lực mới.');
    await this.prisma.$transaction(async (tx) => {
      await tx.machineRate.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'MachineRate', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before: row });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Đồng hồ giờ máy

  /** Ghi số đồng hồ bằng tay (người có quyền báo hỏng, ghi đồng hồ hoặc sửa hồ sơ máy). Chỉ thêm, không sửa. */
  @Post('may/:id/dong-ho')
  async addMeter(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'MAY_BAO_HONG') && !canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Bạn không có quyền ghi số đồng hồ máy.');
    const machine = await this.machineOr404(id);
    if (machine.measure === 'CA') throw new BadRequestException('Máy chấm theo ca không có đồng hồ.');
    const input = parseInput(MeterInput, body);
    if (input.thayDongHo && !input.lyDo) throw new BadRequestException('Thay đồng hồ phải ghi lý do.');
    const at = input.thoiDiem ? new Date(input.thoiDiem) : new Date();
    if (at.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm ghi đồng hồ không được ở tương lai.');
    const previous = await lastMeter(this.prisma, id);
    const warning = meterWarning(previous?.value ?? null, input.soDongHo, input.thayDongHo ?? false);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.machineMeterReading.create({ data: { machineId: id, readAt: at, value: formatQuantity(input.soDongHo), source: 'NHAP_TAY', isReset: input.thayDongHo ?? false, reason: input.lyDo || null, warning, userId: me.userId } });
      await writeAudit(tx, { entityType: 'Machine', entityId: id, action: 'GHI_DONG_HO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    // M13-5: số đồng hồ mới có thể làm kế hoạch bảo dưỡng theo giờ máy đến hạn.
    await syncMaintenanceOrders(this.prisma, today(), me.userId, [id]);
    return { id: created.id, thoiDiem: created.readAt, soDongHo: created.value.toFixed(4), nguon: created.source, thayDongHo: created.isReset, lyDo: created.reason, canhBao: warning };
  }

  // ---------------------------------------------------------------- Kiểm định của máy (bảng của M7)

  /** Ghi một lần kiểm định của máy (thêm dòng mới, không sửa đè), theo dự án nơi máy đang làm lúc kiểm định. */
  @Post('may/:id/kiem-dinh')
  async inspect(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const machine = await this.machineOr404(id);
    const input = parseInput(InspectionInput, body);
    const scoped = this.prisma.forUser(me);
    if (!(await scoped.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (input.hanKiemDinh < input.ngayKiemDinh) throw new BadRequestException('Hạn kiểm định phải từ ngày kiểm định trở đi.');
    if (daysBetween(input.ngayKiemDinh, today()) < 0) throw new BadRequestException('Ngày kiểm định không được sau hôm nay.');
    await scoped.$transaction(async (tx) => {
      const row = await tx.equipmentInspection.create({
        data: {
          projectId: input.duAnId, machineId: id, inspectionType: input.loaiKiemDinh, certificateNumber: input.soGiayChungNhan, inspectorName: input.toChucKiemDinh,
          inspectedDate: input.ngayKiemDinh, expiryDate: input.hanKiemDinh, result: input.ketQua, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'Machine', entityId: id, action: 'KIEM_DINH', projectId: input.duAnId, userId: me.userId, after: { ...row, ghiChu: `${input.loaiKiemDinh}: ${input.ketQua === 'DAT' ? 'đạt' : 'không đạt'}` } });
    });
    return this.detail(me, machine.id);
  }

  // ---------------------------------------------------------------- Nội bộ

  private async machineOr404(id: string): Promise<MachineRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.machine.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy máy.');
    return row;
  }

  private async validate(input: Partial<z.infer<typeof MachineInput>>): Promise<void> {
    const problems: string[] = [];
    const config = await machineConfig(this.prisma);
    if (input.loaiMay && !config.danhMucLoaiMay.includes(input.loaiMay)) problems.push(`Loại máy "${input.loaiMay}" chưa có trong danh mục loại máy (cấu hình máy thi công).`);
    if (input.dinhMucNhienLieu != null && input.dinhMucNhienLieu !== '' && parseMeter(input.dinhMucNhienLieu) === null) problems.push('Định mức tiêu hao nhiên liệu phải là số không âm, tối đa 4 chữ số lẻ.');
    if (input.dungTichThung != null && input.dungTichThung !== '' && !((parseMeter(input.dungTichThung) ?? 0n) > 0n)) problems.push('Dung tích thùng xe phải là số lớn hơn 0, tối đa 4 chữ số lẻ.');
    if (input.nhienLieuVatTuId && !(await this.prisma.material.findUnique({ where: { id: input.nhienLieuVatTuId }, select: { id: true } }))) problems.push('Không tìm thấy vật tư nhiên liệu trong danh mục vật tư.');
    if (problems.length) throw new BadRequestException({ message: 'Hồ sơ máy chưa hợp lệ.', chiTiet: problems });
  }

  private dataOf(input: Partial<z.infer<typeof MachineInput>>) {
    const has = (k: keyof z.infer<typeof MachineInput>) => k in input;
    const norm = input.dinhMucNhienLieu;
    return {
      ...(has('ten') ? { name: input.ten } : {}),
      ...(has('loaiMay') ? { machineType: input.loaiMay } : {}),
      ...(has('hang') ? { brand: input.hang || null } : {}),
      ...(has('doi') ? { modelYear: input.doi ?? null } : {}),
      ...(has('bienSo') ? { plateNumber: input.bienSo || null } : {}),
      ...(has('soKhungSoMay') ? { serialNumber: input.soKhungSoMay || null } : {}),
      ...(has('soHuu') ? { ownership: input.soHuu } : {}),
      ...(has('cachDo') ? { measure: input.cachDo } : {}),
      ...(has('dinhMucNhienLieu') ? { fuelNorm: norm == null || norm === '' ? null : formatQuantity(parseMeter(norm)!) } : {}),
      ...(has('dungTichThung') ? { bodyVolume: input.dungTichThung == null || input.dungTichThung === '' ? null : formatQuantity(parseMeter(input.dungTichThung)!) } : {}),
      ...(has('nhienLieuVatTuId') ? { fuelMaterialId: input.nhienLieuVatTuId ?? null } : {}),
      ...(has('canKiemDinh') ? { requiresInspection: input.canKiemDinh ?? false } : {}),
      ...(has('ghiChu') ? { note: input.ghiChu || null } : {}),
    };
  }

  private rateView(r: { id: string; effectiveFrom: Date; amount: bigint; unit: string; includesFuel: boolean; note: string | null; createdAt: Date }) {
    return { id: r.id, tuNgay: iso(r.effectiveFrom), soTien: r.amount, donVi: r.unit, daGomNhienLieu: r.includesFuel, ghiChu: r.note, ghiLuc: r.createdAt };
  }

  /** Danh sách máy: không có tiền với người không có DON_GIA_NOI_BO_XEM (null). Kiểm định tính như thiết bị của M7 (PL-11). */
  private async views(me: UserContext, rows: readonly MachineRow[]) {
    const showRates = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const ids = rows.map((r) => r.id);
    const at = today();
    const [rates, inspections, meters] = await Promise.all([
      showRates && ids.length ? this.prisma.machineRate.findMany({ where: { machineId: { in: ids } } }) : [],
      // Tính "đủ điều kiện sử dụng" theo mọi lần kiểm định của máy (máy đi nhiều dự án); chỉ trả kết luận, không trả lần kiểm định của dự án khác.
      ids.length ? this.prisma.equipmentInspection.findMany({ where: { machineId: { in: ids } } }) : [],
      ids.length ? this.prisma.machineMeterReading.findMany({ where: { machineId: { in: ids } }, orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }], distinct: ['machineId'] }) : [],
    ]);
    const meterOf = new Map(meters.map((m) => [m.machineId, m]));
    return rows.map((r) => {
      const rate = showRates ? machineRateAt(rates.filter((x) => x.machineId === r.id), at) : null;
      const mine = inspections.filter((i) => i.machineId === r.id);
      const eligibility = equipmentEligibility({ requiresInspection: r.requiresInspection }, mine, at);
      const valid = mine.filter((i) => i.result === 'DAT').map((i) => i.expiryDate).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      const meter = meterOf.get(r.id);
      return {
        id: r.id, ma: r.code, ten: r.name, loaiMay: r.machineType, hang: r.brand, doi: r.modelYear, bienSo: r.plateNumber, soKhungSoMay: r.serialNumber, soHuu: r.ownership, cachDo: r.measure,
        dinhMucNhienLieu: r.fuelNorm?.toFixed(4) ?? null, dungTichThung: r.bodyVolume?.toFixed(4) ?? null, nhienLieuVatTuId: r.fuelMaterialId, canKiemDinh: r.requiresInspection, trangThai: r.status, ghiChu: r.note,
        dongHoHienTai: meter ? meter.value.toFixed(4) : null, dongHoLuc: meter?.readAt ?? null,
        kiemDinhConHanDen: iso(valid), dieuKienSuDung: eligibility,
        duocXemDonGia: showRates, donGiaHienHanh: rate ? rate.amount : null, donViDonGia: rate ? rate.unit : null, donGiaGomNhienLieu: rate ? rate.includesFuel : null,
      };
    });
  }
}
