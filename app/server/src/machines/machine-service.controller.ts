// M13-5 (docs/49 mục 3.3, 4.5, 4.6, 4.11, 5): nhiên liệu, kế hoạch bảo dưỡng, lệnh sửa chữa và bảo dưỡng của máy thi công.
// - Nhiên liệu: lần đổ từ kho tự tạo khi ghi sổ phiếu xuất đối tượng MAY_THI_CONG (stock-vouchers.controller.ts); ở đây ghi lần đổ
//   ngoài (cây xăng — chỉ số lít để đối chiếu; số tiền chỉ lưu, không ghi sổ chi phí, che với người không có DON_GIA_NOI_BO_XEM) và xem
//   tiêu hao thực tế so định mức (phép chia do phần mềm chọn để đối chiếu, không phải định mức nhà nước).
// - Kế hoạch bảo dưỡng: MAY_SUA (phòng thiết bị). Đến hạn thì tự tạo lệnh BAO_DUONG (machine-service.ts).
// - Lệnh sửa chữa: ai có MAY_BAO_HONG ở dự án đều báo hỏng được (kèm ảnh qua tệp đính kèm, đối tượng WorkOrder). Mức DUNG_MAY thì máy
//   chuyển HONG ngay. MAY_SUA_CHUA_XU_LY duyệt, giao, cập nhật, đóng. XONG bắt buộc ghi kết quả và số đồng hồ (máy có đồng hồ).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { can, canAnywhere, projectsWith, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { meterWarning, parseMeter } from './machine-calc.js';
import { loadMachineConfig, machineConsumption, nextWorkOrderNumber, planMachineStates, syncMaintenanceOrders, toScaled } from './machine-service.js';
import { lastMeter } from './machines.controller.js';
import { downtimeMinutes, OPEN_WORK_ORDER_STATUSES, restoredMachineStatus, transitionProblem, WORK_ORDER_STATUS_LABELS, type WorkOrderStatus } from './maintenance-calc.js';

const VIEW_PERMISSIONS: readonly Permission[] = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'];
const STATUSES = ['MOI', 'DA_DUYET', 'DANG_SUA', 'CHO_PHU_TUNG', 'XONG', 'DONG', 'HUY'] as const;
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zScaled = (label: string) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const scaled = parseMeter(value);
    if (scaled === null) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số không âm, tối đa 4 chữ số lẻ.` });
      return z.NEVER;
    }
    return scaled;
  });

const FuelInput = z
  .object({
    duAnId: zUuid,
    ngay: zDate,
    soLit: zScaled('Số lít'),
    soChungTu: zText(200),
    soTien: zMoney.nullable().optional(),
    soDongHo: zScaled('Số đồng hồ').nullable().optional(),
    ghiChu: zText(1000),
  })
  .strict();
const PlanInput = z
  .object({
    mayId: zUuid.nullable().optional(),
    loaiMay: z.string().trim().min(1).max(100).nullable().optional(),
    ten: z.string().trim().min(1, 'Phải ghi tên việc bảo dưỡng.').max(300),
    chuKyGio: zScaled('Chu kỳ giờ máy').nullable().optional(),
    chuKyNgay: z.number().int().min(1).max(3650).nullable().optional(),
    baoTruocGio: zScaled('Báo trước (giờ)').nullable().optional(),
    baoTruocNgay: z.number().int().min(0).max(3650).nullable().optional(),
    lanGanNhatDongHo: zScaled('Số đồng hồ lần làm gần nhất').nullable().optional(),
    lanGanNhatNgay: zDate.nullable().optional(),
    ghiChu: zText(1000),
  })
  .strict();
const PlanUpdate = PlanInput.omit({ mayId: true, loaiMay: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();
const ReportInput = z
  .object({
    mayId: zUuid,
    duAnId: zUuid.nullable().optional(),
    moTa: z.string().trim().min(1, 'Phải mô tả hỏng hóc.').max(2000),
    mucDo: z.enum(['DUNG_MAY', 'VAN_CHAY']),
  })
  .strict();
const TransitionInput = z
  .object({
    trangThai: z.enum(STATUSES),
    nguoiDuocGiaoId: zUuid.nullable().optional(),
    donViSuaId: zUuid.nullable().optional(),
    tenNguoiSua: zText(300),
    soDongHo: zScaled('Số đồng hồ').nullable().optional(),
    ketQua: zText(2000),
    chiPhiNgoai: zMoney.nullable().optional(),
    soChungTuChiPhi: zText(200),
    ghiChu: zText(1000),
  })
  .strict();

type WorkOrderRow = Awaited<ReturnType<PrismaService['workOrder']['findUniqueOrThrow']>>;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const meterText = (v: { toFixed(d: number): string } | null) => (v ? v.toFixed(4) : null);

// Ảnh hỏng hóc, biên bản sửa chữa đính vào lệnh; ảnh hóa đơn đổ ngoài đính vào lần đổ (docs/49 mục 3.3).
registerAttachable('WorkOrder', 'MAY_BAO_HONG', async (s, id) => (await s.workOrder.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);
registerAttachable('FuelLog', 'MAY_BAO_HONG', async (s, id) => (await s.fuelLog.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

@Controller()
export class MachineServiceController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem máy thi công.');
  }

  private async machineOr404(id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.machine.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy máy.');
    return row;
  }

  // ---------------------------------------------------------------- Nhiên liệu

  /** Lần đổ của máy trong khoảng ngày (mặc định 30 ngày gần nhất) và tiêu hao thực tế so định mức. Chỉ lần đổ của dự án mình được xem. */
  @Get('may/:id/nhien-lieu')
  async fuel(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tuNgay') fromText?: string, @Query('denNgay') toText?: string, @Query('duAnId') projectId?: string) {
    this.requireView(me);
    const machine = await this.machineOr404(id);
    const to = toText ? zDate.parse(toText) : today();
    const from = fromText ? zDate.parse(fromText) : new Date(to.getTime() - 29 * 86_400_000);
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    const scoped = this.prisma.forUser(me);
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const rows = await scoped.fuelLog.findMany({ where: { machineId: id, date: { gte: from, lte: to }, ...(projectId ? { projectId } : {}) }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] });
    const config = await loadMachineConfig(this.prisma);
    // Tiêu hao tính theo phạm vi người xem: một dự án được chọn, hoặc mọi dự án nếu người xem thấy mọi dự án; còn lại theo từng dự án mình thấy.
    const visible = projectsWith(me, 'DU_AN_XEM');
    const scopeProject = projectId ?? (visible === 'ALL' ? null : undefined);
    const consumption = scopeProject !== undefined ? await machineConsumption(scoped, machine, scopeProject, from, to, config.nguongLechTieuHaoPhanTram) : null;
    return {
      mayId: id,
      tuNgay: iso(from),
      denNgay: iso(to),
      lanDo: rows.map((f) => ({
        id: f.id, duAnId: f.projectId, ngay: iso(f.date), soLit: f.quantity.toFixed(4), nguon: f.source, phieuKhoId: f.stockVoucherId, dongPhieuKhoId: f.stockVoucherLineId, soChungTu: f.documentRef,
        soTien: showMoney ? f.amount : null, soDongHo: meterText(f.meterValue), ghiChu: f.note, ghiLuc: f.createdAt,
      })),
      tieuHao: consumption ? this.consumptionView(consumption) : null,
      ghiChuTieuHao: 'Tiêu hao thực tế = tổng lít ÷ tổng giờ chạy (hoặc ÷ số ca, ÷ km × 100) trên thẻ chấm công đã duyệt cùng khoảng — phép chia do phần mềm chọn để đối chiếu, không phải định mức nhà nước.',
      duocXemTien: showMoney,
    };
  }

  /** Ghi lần đổ ngoài (cây xăng). Tiền không ghi sổ chi phí ở đây (đi qua hóa đơn nhà cung cấp hoặc ghi tay sổ chi phí) để tránh trùng. */
  @Post('may/:id/nhien-lieu')
  async addFuel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const machine = await this.machineOr404(id);
    const input = parseInput(FuelInput, body);
    if (!can(me, 'MAY_BAO_HONG', input.duAnId)) throw new ForbiddenException('Bạn không có quyền ghi nhiên liệu ở dự án này (cần quyền MAY_BAO_HONG).');
    const scoped = this.prisma.forUser(me);
    if (!(await scoped.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (input.soLit <= 0n) throw new BadRequestException('Số lít phải lớn hơn 0.');
    if (input.ngay.getTime() > today().getTime()) throw new BadRequestException('Ngày đổ không được sau hôm nay.');
    if (input.soTien != null && input.soTien < 0n) throw new BadRequestException('Số tiền không được âm.');
    if (input.soDongHo != null && machine.measure === 'CA') throw new BadRequestException('Máy chấm theo ca không có đồng hồ.');
    if (machine.status === 'NGUNG_DUNG' || machine.status === 'DA_TRA') throw new BadRequestException('Máy đã ngừng dùng hoặc đã trả.');
    let warning: string | null = null;
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.fuelLog.create({
        data: { projectId: input.duAnId, machineId: id, date: input.ngay, quantity: formatQuantity(input.soLit), source: 'NGOAI', documentRef: input.soChungTu || null, amount: input.soTien ?? null, meterValue: input.soDongHo != null ? formatQuantity(input.soDongHo) : null, note: input.ghiChu || null, createdById: me.userId },
      });
      if (input.soDongHo != null) {
        const previous = await lastMeter(tx as unknown as PrismaService, id);
        warning = meterWarning(previous?.value ?? null, input.soDongHo, false);
        await tx.machineMeterReading.create({ data: { machineId: id, readAt: new Date(), value: formatQuantity(input.soDongHo), source: 'NHIEN_LIEU', sourceId: row.id, warning, userId: me.userId } });
      }
      await writeAudit(tx, { entityType: 'FuelLog', entityId: row.id, action: 'TAO', projectId: input.duAnId, userId: me.userId, after: row });
      return row;
    });
    if (input.soDongHo != null) await syncMaintenanceOrders(this.prisma, today(), me.userId, [id]);
    return { id: created.id, duAnId: created.projectId, ngay: iso(created.date), soLit: created.quantity.toFixed(4), nguon: created.source, soTien: canAnywhere(me, 'DON_GIA_NOI_BO_XEM') ? created.amount : null, soDongHo: meterText(created.meterValue), canhBaoDongHo: warning };
  }

  private consumptionView(c: Awaited<ReturnType<typeof machineConsumption>>) {
    return {
      tuNgay: iso(c.tuNgay), denNgay: iso(c.denNgay), donVi: c.donVi, tongLit: formatQuantity(c.tongLit), phutChay: c.phutChay, soCa: c.soCa, soKm: formatQuantity(c.soKm),
      thucTe: c.thucTe !== null ? formatQuantity(c.thucTe) : null, dinhMuc: c.dinhMuc !== null ? formatQuantity(c.dinhMuc) : null,
      lechPhanTram: c.lechPhanVan !== null ? c.lechPhanVan / 100 : null, batThuong: c.batThuong, ghiChu: c.ghiChu,
    };
  }

  // ---------------------------------------------------------------- Kế hoạch bảo dưỡng

  /** Kế hoạch (lọc theo máy) kèm trạng thái từng máy áp dụng: lần làm gần nhất, còn bao nhiêu giờ/ngày, lệnh đang mở. */
  @Get('bao-duong')
  async plans(@CurrentUser() me: UserContext, @Query('mayId') machineId?: string) {
    this.requireView(me);
    const machine = machineId ? await this.machineOr404(machineId) : null;
    const rows = await this.prisma.maintenancePlan.findMany({ where: machine ? { OR: [{ machineId: machine.id }, { machineType: machine.machineType }] } : {}, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
    const states = await planMachineStates(this.prisma, today(), { planIds: rows.map((r) => r.id), ...(machine ? { machineIds: [machine.id] } : {}) });
    return rows.map((r) => ({
      ...this.planView(r),
      mayApDung: states.filter((s) => s.plan.id === r.id).map((s) => ({
        mayId: s.machine.id, maMay: s.machine.code, tenMay: s.machine.name, trangThai: s.state.trangThai, lyDo: s.state.lyDo,
        gioDaChay: s.state.gioDaChay !== null ? formatQuantity(s.state.gioDaChay) : null, soNgay: s.state.soNgay, conGio: s.state.conGio !== null ? formatQuantity(s.state.conGio) : null, conNgay: s.state.conNgay,
        lanGanNhat: { soDongHo: s.state.lanGanNhat.soDongHo !== null ? formatQuantity(s.state.lanGanNhat.soDongHo) : null, ngay: iso(s.state.lanGanNhat.ngay), nguon: s.state.lanGanNhat.nguon },
        lenhMoId: s.state.lenhMoId,
      })),
    }));
  }

  @Post('bao-duong')
  async createPlan(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Bạn không có quyền lập kế hoạch bảo dưỡng (cần quyền MAY_SUA).');
    const input = parseInput(PlanInput, body);
    if (Boolean(input.mayId) === Boolean(input.loaiMay)) throw new BadRequestException('Kế hoạch gắn một máy hoặc một loại máy (chọn đúng một).');
    if (input.mayId) await this.machineOr404(input.mayId);
    if (input.loaiMay && !(await loadMachineConfig(this.prisma)).danhMucLoaiMay.includes(input.loaiMay)) throw new BadRequestException(`Loại máy "${input.loaiMay}" chưa có trong danh mục loại máy.`);
    if (!input.chuKyGio && !input.chuKyNgay) throw new BadRequestException('Phải ghi chu kỳ theo giờ máy hoặc theo ngày (hoặc cả hai).');
    if (input.loaiMay && (input.lanGanNhatDongHo != null || input.lanGanNhatNgay)) throw new BadRequestException('Kế hoạch theo loại máy không ghi lần làm gần nhất (mỗi máy tính riêng từ lệnh bảo dưỡng).');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenancePlan.create({ data: { machineId: input.mayId ?? null, machineType: input.loaiMay ?? null, ...this.planData(input), name: input.ten, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'MaintenancePlan', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    await syncMaintenanceOrders(this.prisma, today(), me.userId);
    return this.planView(created);
  }

  @Patch('bao-duong/:id')
  async updatePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Bạn không có quyền sửa kế hoạch bảo dưỡng (cần quyền MAY_SUA).');
    const before = zUuid.safeParse(id).success ? await this.prisma.maintenancePlan.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy kế hoạch bảo dưỡng.');
    const input = parseInput(PlanUpdate, body);
    const hours = 'chuKyGio' in input ? input.chuKyGio : toScaled(before.intervalHours);
    const days = 'chuKyNgay' in input ? input.chuKyNgay : before.intervalDays;
    if (!hours && !days) throw new BadRequestException('Phải ghi chu kỳ theo giờ máy hoặc theo ngày (hoặc cả hai).');
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.maintenancePlan.update({ where: { id }, data: { ...this.planData(input), ...(input.dangDung !== undefined ? { active: input.dangDung } : {}) } });
      await writeAudit(tx, { entityType: 'MaintenancePlan', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    await syncMaintenanceOrders(this.prisma, today(), me.userId);
    return this.planView(after);
  }

  /** Quét mọi kế hoạch, tạo lệnh bảo dưỡng cho cặp kế hoạch × máy đã đến hạn mà chưa có lệnh mở (cũng chạy hằng ngày cùng lượt gửi nhắc). */
  @Post('bao-duong/quet')
  async scan(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'MAY_SUA') && !canAnywhere(me, 'MAY_SUA_CHUA_XU_LY')) throw new ForbiddenException('Bạn không có quyền quét kế hoạch bảo dưỡng.');
    const created = await syncMaintenanceOrders(this.prisma, today(), me.userId);
    return { soLenhMoi: created.length, lenh: created.map((c) => ({ id: c.id, soLenh: c.number, mayId: c.machineId, keHoachId: c.planId })) };
  }

  private planData(input: Partial<z.infer<typeof PlanInput>>) {
    const has = (k: keyof z.infer<typeof PlanInput>) => k in input;
    const q = (v: bigint | null | undefined) => (v == null ? null : formatQuantity(v));
    return {
      ...(has('ten') ? { name: input.ten } : {}),
      ...(has('chuKyGio') ? { intervalHours: input.chuKyGio ? q(input.chuKyGio) : null } : {}),
      ...(has('chuKyNgay') ? { intervalDays: input.chuKyNgay ?? null } : {}),
      ...(has('baoTruocGio') ? { warnHours: q(input.baoTruocGio) } : {}),
      ...(has('baoTruocNgay') ? { warnDays: input.baoTruocNgay ?? null } : {}),
      ...(has('lanGanNhatDongHo') ? { lastDoneMeter: q(input.lanGanNhatDongHo) } : {}),
      ...(has('lanGanNhatNgay') ? { lastDoneDate: input.lanGanNhatNgay ?? null } : {}),
      ...(has('ghiChu') ? { note: input.ghiChu || null } : {}),
    };
  }

  private planView(r: Awaited<ReturnType<PrismaService['maintenancePlan']['findFirstOrThrow']>>) {
    return {
      id: r.id, mayId: r.machineId, loaiMay: r.machineType, ten: r.name, chuKyGio: meterText(r.intervalHours), chuKyNgay: r.intervalDays, baoTruocGio: meterText(r.warnHours), baoTruocNgay: r.warnDays,
      baoTruocMacDinh: r.warnHours === null || r.warnDays === null ? '10% chu kỳ' : null, lanGanNhatDongHo: meterText(r.lastDoneMeter), lanGanNhatNgay: iso(r.lastDoneDate), dangDung: r.active, ghiChu: r.note,
    };
  }

  // ---------------------------------------------------------------- Lệnh sửa chữa, bảo dưỡng

  @Get('lenh-sua-chua')
  async orders(@CurrentUser() me: UserContext, @Query('trangThai') status?: string, @Query('mayId') machineId?: string, @Query('duAnId') projectId?: string, @Query('loai') kind?: string) {
    this.requireView(me);
    const statuses = (status ?? '').split(',').filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s));
    const rows = await this.prisma.forUser(me).workOrder.findMany({
      where: {
        ...(statuses.length ? { status: { in: statuses } } : {}),
        ...(machineId && zUuid.safeParse(machineId).success ? { machineId } : {}),
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(kind === 'SUA_CHUA' || kind === 'BAO_DUONG' ? { kind } : {}),
      },
      include: { machine: { select: { code: true, name: true } } },
      orderBy: [{ reportedAt: 'desc' }],
      take: 2000,
    });
    return rows.map((o) => this.orderView(me, o));
  }

  @Get('lenh-sua-chua/:id')
  async order(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const scoped = this.prisma.forUser(me);
    const row = zUuid.safeParse(id).success ? await scoped.workOrder.findUnique({ where: { id }, include: { machine: { select: { code: true, name: true } }, events: { orderBy: { at: 'asc' } } } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lệnh sửa chữa.');
    // Phụ tùng: dòng phiếu xuất đã ghi sổ gắn lệnh (đối tượng MAY_THI_CONG). Giá trị chỉ người xem được giá kho / đơn giá nội bộ thấy.
    const parts = await scoped.stockVoucherLine.findMany({ where: { workOrderId: id, voucher: { status: 'DA_GHI_SO' } }, include: { voucher: { select: { id: true, number: true, date: true, kind: true } } }, orderBy: { sortOrder: 'asc' } });
    const materials = new Map((await this.prisma.material.findMany({ where: { id: { in: [...new Set(parts.map((p) => p.materialId))] } }, select: { id: true, code: true, name: true, unit: true } })).map((m) => [m.id, m]));
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    return {
      ...this.orderView(me, row),
      lichSu: row.events.map((e) => ({ tuTrangThai: e.fromStatus, sangTrangThai: e.toStatus, nguoiId: e.userId, luc: e.at, ghiChu: e.note })),
      phuTung: parts.map((p) => ({ phieuId: p.voucher.id, soPhieu: p.voucher.number, ngay: iso(p.voucher.date), vatTuId: p.materialId, maVatTu: materials.get(p.materialId)?.code ?? '', tenVatTu: materials.get(p.materialId)?.name ?? '', donVi: materials.get(p.materialId)?.unit ?? '', soLuong: p.quantity.toFixed(4), giaTri: showMoney ? p.value : null })),
    };
  }

  /** Báo hỏng (từ điện thoại; ảnh đính kèm sau qua tệp đính kèm). Mức DUNG_MAY: máy chuyển HONG ngay, bắt đầu tính thời gian dừng máy. */
  @Post('lenh-sua-chua')
  async report(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(ReportInput, body);
    const projectId = input.duAnId ?? null;
    if (projectId ? !can(me, 'MAY_BAO_HONG', projectId) && !can(me, 'MAY_SUA_CHUA_XU_LY', projectId) : projectsWith(me, 'MAY_SUA_CHUA_XU_LY') !== 'ALL') {
      throw new ForbiddenException(projectId ? 'Bạn không có quyền báo hỏng máy ở dự án này (cần quyền MAY_BAO_HONG).' : 'Báo hỏng phải chọn dự án nơi máy đang ở.');
    }
    const machine = await this.machineOr404(input.mayId);
    if (machine.status === 'NGUNG_DUNG' || machine.status === 'DA_TRA') throw new BadRequestException('Máy đã ngừng dùng hoặc đã trả nên không báo hỏng được.');
    const scoped = this.prisma.forUser(me);
    if (projectId && !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const now = new Date();
    const stops = input.mucDo === 'DUNG_MAY';
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Machine" WHERE id = ${machine.id}::uuid FOR UPDATE`;
      const fresh = await tx.machine.findUniqueOrThrow({ where: { id: machine.id } });
      const { seq, number } = await nextWorkOrderNumber(tx);
      const row = await tx.workOrder.create({
        data: {
          projectId, seq, number, machineId: machine.id, kind: 'SUA_CHUA', description: input.moTa, severity: input.mucDo, status: 'MOI', statusChangedAt: now, reportedById: me.userId, reportedAt: now,
          downtimeFrom: stops ? now : null, machineStatusBefore: fresh.status === 'HONG' || fresh.status === 'DANG_SUA' ? null : fresh.status,
        },
      });
      await tx.workOrderEvent.create({ data: { projectId, workOrderId: row.id, toStatus: 'MOI', userId: me.userId, at: now, note: stops ? 'Báo hỏng — dừng máy' : 'Báo hỏng — máy vẫn chạy' } });
      if (stops && fresh.status !== 'HONG' && fresh.status !== 'DANG_SUA') {
        await tx.machine.update({ where: { id: machine.id }, data: { status: 'HONG' } });
        await writeAudit(tx, { entityType: 'Machine', entityId: machine.id, action: 'DOI_TRANG_THAI', projectId, userId: me.userId, before: { trangThai: fresh.status }, after: { trangThai: 'HONG', lenh: number } });
      }
      await writeAudit(tx, { entityType: 'WorkOrder', entityId: row.id, action: 'BAO_HONG', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.order(me, created.id);
  }

  /**
   * Chuyển trạng thái lệnh (MAY_SUA_CHUA_XU_LY): duyệt, giao người (thợ của 368 hoặc đơn vị sửa ngoài), bắt đầu sửa (máy → DANG_SUA),
   * chờ phụ tùng, xong (bắt buộc kết quả và số đồng hồ; máy về đúng trạng thái; lệnh bảo dưỡng cập nhật lần làm gần nhất), đóng, hủy.
   */
  @Post('lenh-sua-chua/:id/chuyen')
  async transition(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = zUuid.safeParse(id).success ? await scoped.workOrder.findUnique({ where: { id } }) : null;
    if (!order) throw new NotFoundException('Không tìm thấy lệnh sửa chữa.');
    if (!can(me, 'MAY_SUA_CHUA_XU_LY', order.projectId)) throw new ForbiddenException('Bạn không có quyền xử lý lệnh sửa chữa (cần quyền MAY_SUA_CHUA_XU_LY).');
    const input = parseInput(TransitionInput, body);
    const to = input.trangThai as WorkOrderStatus;
    const problem = transitionProblem(order.status as WorkOrderStatus, to);
    if (problem) throw new ConflictException(problem);
    const machine = await this.machineOr404(order.machineId);
    const problems: string[] = [];
    if (input.nguoiDuocGiaoId && !(await this.prisma.user.findUnique({ where: { id: input.nguoiDuocGiaoId }, select: { id: true } }))) problems.push('Không tìm thấy người được giao.');
    if (input.donViSuaId && !(await this.prisma.partner.findUnique({ where: { id: input.donViSuaId }, select: { id: true } }))) problems.push('Không tìm thấy đơn vị sửa ngoài trong danh mục đối tác.');
    if (to === 'XONG') {
      if (!input.ketQua) problems.push('Lệnh xong phải ghi kết quả sửa chữa, bảo dưỡng.');
      if (machine.measure !== 'CA' && input.soDongHo == null) problems.push('Lệnh xong phải ghi số đồng hồ của máy.');
    }
    if (input.soDongHo != null && machine.measure === 'CA') problems.push('Máy chấm theo ca không có đồng hồ.');
    if (input.chiPhiNgoai != null && input.chiPhiNgoai < 0n) problems.push('Chi phí ngoài không được âm.');
    if ((input.chiPhiNgoai != null || input.soChungTuChiPhi) && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM') && !canAnywhere(me, 'MAY_SUA_CHUA_XU_LY')) problems.push('Bạn không có quyền ghi chi phí.');
    if (problems.length) throw new BadRequestException({ message: 'Chưa chuyển trạng thái được.', chiTiet: problems });
    const now = new Date();
    let meterWarn: string | null = null;
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Machine" WHERE id = ${machine.id}::uuid FOR UPDATE`;
      const fresh = (await tx.workOrder.findUniqueOrThrow({ where: { id } })) as WorkOrderRow;
      const again = transitionProblem(fresh.status as WorkOrderStatus, to);
      if (again) throw new ConflictException(again);
      const current = await tx.machine.findUniqueOrThrow({ where: { id: machine.id } });
      const data: Record<string, unknown> = { status: to, statusChangedAt: now };
      if ('nguoiDuocGiaoId' in input) data.assigneeUserId = input.nguoiDuocGiaoId ?? null;
      if ('donViSuaId' in input) data.assigneePartnerId = input.donViSuaId ?? null;
      if ('tenNguoiSua' in input) data.assigneeName = input.tenNguoiSua || null;
      if (input.chiPhiNgoai !== undefined) data.externalCost = input.chiPhiNgoai;
      if ('soChungTuChiPhi' in input) data.externalDocRef = input.soChungTuChiPhi || null;
      if (to === 'DANG_SUA' && !fresh.startedAt) data.startedAt = now;
      let machineTo: string | null = null;
      if (to === 'DANG_SUA' && current.status !== 'DANG_SUA' && current.status !== 'NGUNG_DUNG' && current.status !== 'DA_TRA') {
        machineTo = 'DANG_SUA';
        if (!fresh.machineStatusBefore && current.status !== 'HONG') data.machineStatusBefore = current.status;
      }
      if (to === 'XONG') {
        data.finishedAt = now;
        data.result = input.ketQua;
        if (input.soDongHo != null) data.finishMeter = formatQuantity(input.soDongHo);
      }
      await tx.workOrder.update({ where: { id }, data });
      await tx.workOrderEvent.create({ data: { projectId: fresh.projectId, workOrderId: id, fromStatus: fresh.status, toStatus: to, userId: me.userId, at: now, note: input.ghiChu || (to === 'XONG' ? input.ketQua : null) || null } });
      if (to === 'XONG' && input.soDongHo != null) {
        const previous = await lastMeter(tx as unknown as PrismaService, machine.id);
        meterWarn = meterWarning(previous?.value ?? null, input.soDongHo, false);
        await tx.machineMeterReading.create({ data: { machineId: machine.id, readAt: now, value: formatQuantity(input.soDongHo), source: 'SUA_CHUA', sourceId: id, warning: meterWarn, userId: me.userId } });
      }
      if (to === 'XONG' && fresh.kind === 'BAO_DUONG' && fresh.planId) {
        const plan = await tx.maintenancePlan.findUnique({ where: { id: fresh.planId } });
        if (plan?.machineId) await tx.maintenancePlan.update({ where: { id: plan.id }, data: { lastDoneDate: today(), lastDoneMeter: input.soDongHo != null ? formatQuantity(input.soDongHo) : plan.lastDoneMeter } });
      }
      // Lệnh không còn giữ máy (xong, hủy): máy về đúng trạng thái nếu không còn lệnh nào khác đang dừng máy hoặc đang sửa.
      if (to === 'XONG' || to === 'HUY') {
        const holding = await tx.workOrder.count({ where: { machineId: machine.id, id: { not: id }, OR: [{ status: 'DANG_SUA' }, { severity: 'DUNG_MAY', status: { in: [...OPEN_WORK_ORDER_STATUSES] } }] } });
        if (!holding) {
          const restored = restoredMachineStatus(current.status as never, (fresh.machineStatusBefore ?? (data.machineStatusBefore as never) ?? null) as never);
          if (restored !== current.status) machineTo = restored;
        }
      }
      if (machineTo && machineTo !== current.status) {
        await tx.machine.update({ where: { id: machine.id }, data: { status: machineTo as never } });
        await writeAudit(tx, { entityType: 'Machine', entityId: machine.id, action: 'DOI_TRANG_THAI', projectId: fresh.projectId, userId: me.userId, before: { trangThai: current.status }, after: { trangThai: machineTo, lenh: fresh.number } });
      }
      await writeAudit(tx, { entityType: 'WorkOrder', entityId: id, action: 'DOI_TRANG_THAI', projectId: fresh.projectId, userId: me.userId, before: { trangThai: fresh.status }, after: { trangThai: to } });
    });
    if (to === 'XONG') await syncMaintenanceOrders(this.prisma, today(), me.userId, [machine.id]);
    return { ...(await this.order(me, id)), canhBaoDongHo: meterWarn };
  }

  private orderView(me: UserContext, o: WorkOrderRow & { machine: { code: string; name: string } }) {
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    return {
      id: o.id, soLenh: o.number, duAnId: o.projectId, mayId: o.machineId, maMay: o.machine.code, tenMay: o.machine.name, loai: o.kind, keHoachId: o.planId, moTa: o.description, mucDo: o.severity,
      trangThai: o.status, nhanTrangThai: WORK_ORDER_STATUS_LABELS[o.status as WorkOrderStatus], doiTrangThaiLuc: o.statusChangedAt, nguoiBaoId: o.reportedById, baoLuc: o.reportedAt,
      nguoiDuocGiaoId: o.assigneeUserId, donViSuaId: o.assigneePartnerId, tenNguoiSua: o.assigneeName, batDauLuc: o.startedAt, xongLuc: o.finishedAt, soDongHoLucXong: meterText(o.finishMeter), ketQua: o.result,
      chiPhiNgoai: showMoney ? o.externalCost : null, soChungTuChiPhi: o.externalDocRef, duocXemTien: showMoney,
      phutDungMay: o.status === 'HUY' ? 0 : downtimeMinutes(o, new Date()), dangDungMay: Boolean(o.downtimeFrom) && !o.finishedAt && o.status !== 'HUY',
    };
  }
}
