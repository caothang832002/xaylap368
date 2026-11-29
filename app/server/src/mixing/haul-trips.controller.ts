// M16-3 (docs/51 mục M16.3, M16.4, M16.5, M16.7 số 7, 8; EQP-04): địa điểm, tuyến và cự ly, chấm chuyến xe theo phiếu cân hoặc thùng
// xe, đối chiếu nhiên liệu theo km, bảng kê tháng xe thuê (đơn vị CHUYEN, M3, TAN, TAN_KM).
// - Địa điểm, tuyến: danh mục toàn công ty; lập / sửa cần CHUYEN_XE_XAC_NHAN (chỉ huy trưởng, phòng thiết bị). Tuyến chỉ thêm dòng
//   mới có hiệu lực từ ngày khi cự ly đổi; chuyến chụp cự ly của tuyến hiệu lực tại ngày chuyến (tìm theo hai chiều điểm đi – điểm đến).
// - Chuyến xe: CHUYEN_XE_GHI ghi; CHUYEN_XE_XAC_NHAN xác nhận (người ghi không tự xác nhận). Theo phiếu cân: khối lượng lấy từ phiếu (tấn,
//   không gõ lại); một phiếu cân chỉ gắn một vé giao hoặc một chuyến (EQP-04, cập nhật có điều kiện trong giao dịch). Theo thùng xe:
//   dung tích thùng của xe (hồ sơ máy) × hệ số đầy — hệ số bắt buộc trên chuyến khi cấu hình chamChuyen không có mặc định (mặc định trống).
// - Dự án của chuyến (phiên tự động quyết, cần 368 xác nhận): dự án của điểm đổ nếu là công trường, không thì dự án của điểm nhận nếu là
//   công trường (chở đất thải từ công trường ra bãi), không thì không thuộc dự án. Bảng HaulTrip không qua lớp lọc phạm vi chung
//   (SCOPE_EXEMPT_MODELS, có lý do); ở đây tự lọc theo dự án người xem có CHUYEN_XE_GHI / CHUYEN_XE_XAC_NHAN.
// - Gửi lại cùng `maYeuCau` (điện thoại khi mạng chập chờn) trả chuyến đã có, không sinh chuyến thứ hai.
// - Đối chiếu nhiên liệu: tổng km = Σ cự ly × 2 nếu tuyến có chiều về (chuyến đã xác nhận), tổng lít = nhật ký nhiên liệu (M13) của xe
//   trong khoảng ngày ở mọi dự án → lít/100 km so định mức của xe (chỉ khi xe đo theo km); lệch quá ngưỡng tiêu hao của M13 thì nhắc.
// - Không có số tiền trên chuyến. Tiền bảng kê xe thuê chỉ người có DON_GIA_NOI_BO_XEM thấy (machine-rentals, supplier-invoices).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { can, canAnywhere, inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { loadMachineConfig } from '../machines/machine-service.js';
import { fuelConsumption } from '../machines/maintenance-calc.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { bodyQuantity, DEFAULT_HAUL_CONFIG, HAUL_SETTING_KEY, HaulConfigInput, haulConfigOf, routeAt, totalKm, type HaulConfig } from './haul-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zPositive = (label: string) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const scaled = parseQuantity(String(value));
    if (scaled === null || scaled <= 0n) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số lớn hơn 0, tối đa 4 chữ số lẻ.` });
      return z.NEVER;
    }
    return scaled;
  });
const zCoord = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^-?\d{1,3}(\.\d{1,7})?$/.test(v), 'Tọa độ phải là số thập phân, tối đa 7 chữ số lẻ.');
const zInstant = (label: string) => z.string().datetime({ offset: true, message: `${label} phải có dạng ngày giờ ISO có múi giờ.` });

const LOCATION_KINDS = ['TRAM', 'MO', 'BAI_THAI', 'KHO', 'CONG_TRUONG'] as const;
const LocationInput = z
  .object({
    ma: z.string().trim().min(1, 'Phải ghi mã địa điểm.').max(50),
    ten: z.string().trim().min(1, 'Phải ghi tên địa điểm.').max(300),
    loai: z.enum(LOCATION_KINDS),
    duAnId: zUuid.nullable().optional(),
    lyTrinh: zText(100),
    viDo: zCoord.nullable().optional(),
    kinhDo: zCoord.nullable().optional(),
  })
  .strict();
const LocationUpdate = z.object({ ten: z.string().trim().min(1).max(300).optional(), lyTrinh: zText(100), viDo: zCoord.nullable().optional(), kinhDo: zCoord.nullable().optional(), dangDung: z.boolean().optional() }).strict();
const RouteInput = z
  .object({
    diemDiId: zUuid,
    diemDenId: zUuid,
    cuLyKm: zPositive('Cự ly'),
    hieuLucTu: zDate,
    coChieuVe: z.boolean().optional(),
    ghiChu: zText(500),
  })
  .strict();
const TripInput = z
  .object({
    /** Mã yêu cầu do máy gửi tạo — gửi lại cùng mã không sinh chuyến thứ hai. */
    maYeuCau: z.string().trim().min(8).max(100).nullable().optional(),
    xeMayId: zUuid,
    taiXeCongNhanId: zUuid.nullable().optional(),
    tenTaiXe: zText(200),
    ngay: zDate,
    gioNhan: zInstant('Giờ nhận').nullable().optional(),
    gioDo: zInstant('Giờ đổ').nullable().optional(),
    diemNhanId: zUuid,
    diemDoId: zUuid,
    vatTuId: zUuid.nullable().optional(),
    cachTinh: z.enum(['PHIEU_CAN', 'THUNG_XE']),
    phieuCanId: zUuid.nullable().optional(),
    /** Hệ số đầy thùng, ví dụ "0,9" (chỉ với cách tính THUNG_XE). */
    heSoDay: zPositive('Hệ số đầy').nullable().optional(),
    veGiaoId: zUuid.nullable().optional(),
    ghiChu: zText(2000),
  })
  .strict();
const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy chuyến.').max(1000) }).strict();
const ListQuery = z.object({ xeMayId: zUuid.optional(), duAnId: zUuid.optional(), tuNgay: zDate.optional(), denNgay: zDate.optional(), trangThai: z.enum(['NHAP', 'DA_XAC_NHAN', 'HUY']).optional() }).strict();
const FuelQuery = z.object({ xeMayId: zUuid, tuNgay: zDate, denNgay: zDate }).strict();

const KIND_LABELS: Record<(typeof LOCATION_KINDS)[number], string> = { TRAM: 'trạm', MO: 'mỏ', BAI_THAI: 'bãi thải', KHO: 'kho', CONG_TRUONG: 'công trường' };
const VIEW_PERMISSIONS: readonly Permission[] = ['CHUYEN_XE_GHI', 'CHUYEN_XE_XAC_NHAN', 'TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'MAY_SUA'];
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const scaledOf = (d: { toFixed(n: number): string } | null | undefined): bigint | null => (d ? BigInt(d.toFixed(4).replace('.', '')) : null);
const qtyText = (d: { toFixed(n: number): string } | null | undefined) => (d ? d.toFixed(4) : null);
const unionSets = (a: ProjectSet, b: ProjectSet): ProjectSet => (a === 'ALL' || b === 'ALL' ? 'ALL' : new Set([...a, ...b]));

export async function haulConfig(prisma: PrismaService): Promise<HaulConfig> {
  return haulConfigOf((await prisma.appSetting.findUnique({ where: { key: HAUL_SETTING_KEY } }))?.value);
}

/** Tập dự án người xem thấy chuyến xe: hợp của CHUYEN_XE_GHI và CHUYEN_XE_XAC_NHAN. */
export function tripProjects(me: UserContext): ProjectSet {
  return unionSets(projectsWith(me, 'CHUYEN_XE_GHI'), projectsWith(me, 'CHUYEN_XE_XAC_NHAN'));
}

type TripRow = NonNullable<Awaited<ReturnType<HaulTripsController['tripRow']>>>;
type Db = Pick<PrismaService, 'haulRoute'>;

/** Tuyến hiệu lực tại ngày giữa hai địa điểm, tìm cả hai chiều. */
export async function routeBetween(db: Db, a: string, b: string, day: Date) {
  const rows = await db.haulRoute.findMany({ where: { OR: [{ fromId: a, toId: b }, { fromId: b, toId: a }] } });
  return routeAt(rows, day);
}

@Controller()
export class HaulTripsController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem chuyến xe, địa điểm.');
  }

  private requireCatalog(me: UserContext): void {
    if (!canAnywhere(me, 'CHUYEN_XE_XAC_NHAN')) throw new ForbiddenException('Bạn không có quyền sửa địa điểm, tuyến, cự ly (cần quyền CHUYEN_XE_XAC_NHAN).');
  }

  // ---------------------------------------------------------------- Cấu hình chamChuyen

  @Get('cau-hinh-cham-chuyen')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireView(me);
    return { ...(await haulConfig(this.prisma)), macDinh: DEFAULT_HAUL_CONFIG };
  }

  @Put('cau-hinh-cham-chuyen')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CHUYEN_XE_XAC_NHAN', null);
    const before = await haulConfig(this.prisma);
    const value = parseInput(HaulConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: HAUL_SETTING_KEY }, create: { key: HAUL_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: HAUL_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Địa điểm

  @Get('dia-diem-van-chuyen')
  async listLocations(@CurrentUser() me: UserContext, @Query('loai') kind?: string, @Query('duAnId') projectId?: string) {
    this.requireView(me);
    const k = kind ? parseInput(z.enum(LOCATION_KINDS), kind) : undefined;
    const p = projectId ? parseInput(zUuid, projectId) : undefined;
    const rows = await this.prisma.haulLocation.findMany({ where: { ...(k ? { kind: k } : {}), ...(p ? { projectId: p } : {}) }, orderBy: { code: 'asc' }, take: 2000 });
    return rows.map((r) => this.locationView(r));
  }

  @Post('dia-diem-van-chuyen')
  async createLocation(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCatalog(me);
    const input = parseInput(LocationInput, body);
    const problems: string[] = [];
    if (input.loai === 'CONG_TRUONG' && !input.duAnId) problems.push('Địa điểm công trường phải gắn dự án.');
    if (input.loai !== 'CONG_TRUONG' && input.duAnId) problems.push('Chỉ địa điểm công trường mới gắn dự án.');
    if (input.lyTrinh && input.loai !== 'CONG_TRUONG') problems.push('Lý trình chỉ ghi cho địa điểm công trường.');
    if ((input.viDo == null) !== (input.kinhDo == null)) problems.push('Tọa độ phải có đủ vĩ độ và kinh độ.');
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) problems.push('Dự án không tồn tại.');
    if (input.duAnId && !can(me, 'CHUYEN_XE_XAC_NHAN', input.duAnId)) problems.push('Bạn không có quyền CHUYEN_XE_XAC_NHAN ở dự án này.');
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.haulLocation.create({
          data: { code: input.ma, name: input.ten, kind: input.loai, projectId: input.duAnId ?? null, chainage: input.lyTrinh ?? null, latitude: input.viDo ?? null, longitude: input.kinhDo ?? null, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'HaulLocation', entityId: created.id, action: 'TAO', projectId: created.projectId, userId: me.userId, after: created });
        return created;
      });
      return this.locationView(row);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException(`Mã địa điểm "${input.ma}" đã có.`);
      throw error;
    }
  }

  @Patch('dia-diem-van-chuyen/:id')
  async updateLocation(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCatalog(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.haulLocation.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy địa điểm.');
    const input = parseInput(LocationUpdate, body);
    if (input.lyTrinh && before.kind !== 'CONG_TRUONG') throw new BadRequestException('Lý trình chỉ ghi cho địa điểm công trường.');
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.haulLocation.update({
        where: { id },
        data: {
          ...(input.ten ? { name: input.ten } : {}),
          ...('lyTrinh' in input ? { chainage: input.lyTrinh ?? null } : {}),
          ...('viDo' in input ? { latitude: input.viDo ?? null } : {}),
          ...('kinhDo' in input ? { longitude: input.kinhDo ?? null } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'HaulLocation', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: updated });
      return updated;
    });
    return this.locationView(row);
  }

  // ---------------------------------------------------------------- Tuyến và cự ly

  @Get('tuyen-van-chuyen')
  async listRoutes(@CurrentUser() me: UserContext, @Query('diemId') pointId?: string) {
    this.requireView(me);
    const p = pointId ? parseInput(zUuid, pointId) : undefined;
    const rows = await this.prisma.haulRoute.findMany({
      where: p ? { OR: [{ fromId: p }, { toId: p }] } : {},
      include: { from: { select: { code: true, name: true } }, to: { select: { code: true, name: true } } },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      take: 2000,
    });
    return rows.map((r) => ({ ...this.routeView(r), diemDi: `${r.from.code} – ${r.from.name}`, diemDen: `${r.to.code} – ${r.to.name}` }));
  }

  /** Thêm tuyến hoặc cự ly mới có hiệu lực từ ngày (dòng cũ giữ nguyên để chuyến cũ vẫn đúng cự ly lúc đó). */
  @Post('tuyen-van-chuyen')
  async createRoute(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCatalog(me);
    const input = parseInput(RouteInput, body);
    if (input.diemDiId === input.diemDenId) throw new BadRequestException('Điểm đi và điểm đến phải khác nhau.');
    const points = await this.prisma.haulLocation.findMany({ where: { id: { in: [input.diemDiId, input.diemDenId] } }, select: { id: true } });
    if (points.length !== 2) throw new BadRequestException('Điểm đi hoặc điểm đến không có trong danh mục địa điểm.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.haulRoute.create({
        data: { fromId: input.diemDiId, toId: input.diemDenId, distanceKm: formatQuantity(input.cuLyKm), effectiveFrom: input.hieuLucTu, roundTrip: input.coChieuVe ?? true, note: input.ghiChu ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'HaulRoute', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return this.routeView(row);
  }

  // ---------------------------------------------------------------- Chuyến xe

  /** Ghi chuyến xe (bài bắt buộc M16 số 7): thùng xe thiếu hệ số đầy thì không lưu; phiếu cân lấy đúng khối lượng phiếu. */
  @Post('chuyen-xe')
  async createTrip(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!canAnywhere(me, 'CHUYEN_XE_GHI')) throw new ForbiddenException('Bạn không có quyền ghi chuyến xe (cần quyền CHUYEN_XE_GHI).');
    const input = parseInput(TripInput, body);
    if (input.maYeuCau) {
      const again = await this.prisma.haulTrip.findUnique({ where: { clientKey: input.maYeuCau }, select: { id: true } });
      if (again) return this.resend(me, again.id, input);
    }
    const prepared = await this.validateTrip(me, input);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const created = await tx.haulTrip.create({
          data: {
            clientKey: input.maYeuCau ?? null, vehicleMachineId: input.xeMayId, driverWorkerId: input.taiXeCongNhanId ?? null, driverName: input.tenTaiXe ?? null, tripDate: input.ngay,
            pickupAt: input.gioNhan ? new Date(input.gioNhan) : null, dumpAt: input.gioDo ? new Date(input.gioDo) : null, fromLocationId: input.diemNhanId, toLocationId: input.diemDoId,
            routeId: prepared.route?.id ?? null, distanceKm: prepared.route ? prepared.route.distanceKm : null, roundTrip: prepared.route?.roundTrip ?? true,
            materialId: input.vatTuId ?? null, method: input.cachTinh, bodyVolume: prepared.bodyVolume === null ? null : formatQuantity(prepared.bodyVolume),
            fillFactor: prepared.fillFactor === null ? null : formatQuantity(prepared.fillFactor), quantity: formatQuantity(prepared.quantity), unit: prepared.unit,
            deliveryTicketId: input.veGiaoId ?? null, projectId: prepared.projectId, note: input.ghiChu ?? null, createdById: me.userId,
          },
        });
        if (input.phieuCanId) {
          // EQP-04: một phiếu cân chỉ gắn một vé giao hoặc một chuyến xe.
          const linked = await tx.weighTicket.updateMany({ where: { id: input.phieuCanId, usedById: null }, data: { usedByKind: 'CHUYEN_XE', usedById: created.id } });
          if (linked.count !== 1) throw new ConflictException('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
          await tx.haulTrip.update({ where: { id: created.id }, data: { weighTicketId: input.phieuCanId } });
        }
        await writeAudit(tx, { entityType: 'HaulTrip', entityId: created.id, action: 'TAO', projectId: prepared.projectId, userId: me.userId, after: created });
        return created.id;
      });
      return { ...this.tripView((await this.tripRow(id))!, prepared.warnings), daCo: false };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const winner = input.maYeuCau ? await this.prisma.haulTrip.findUnique({ where: { clientKey: input.maYeuCau }, select: { id: true } }) : null;
        if (winner) return this.resend(me, winner.id, input);
        throw new ConflictException('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
      }
      throw error;
    }
  }

  /** Cùng mã yêu cầu: cùng xe, cùng ngày thì là gửi lại → trả chuyến cũ; khác thì mã đã dùng cho chuyến khác. */
  private async resend(me: UserContext, id: string, input: z.infer<typeof TripInput>) {
    const row = (await this.tripRow(id))!;
    if (row.vehicleMachineId !== input.xeMayId || iso(row.tripDate) !== iso(input.ngay)) throw new ConflictException('Mã yêu cầu này đã dùng cho một chuyến xe khác.');
    if (!this.canSeeTrip(me, row)) throw new ForbiddenException('Bạn không có quyền xem chuyến xe này.');
    return { ...this.tripView(row, []), daCo: true };
  }

  private async validateTrip(me: UserContext, input: z.infer<typeof TripInput>) {
    const problems: string[] = [];
    const warnings: string[] = [];
    if (input.diemNhanId === input.diemDoId) problems.push('Điểm nhận và điểm đổ phải khác nhau.');
    const [vehicle, points, driver, material, weigh, ticket] = await Promise.all([
      this.prisma.machine.findUnique({ where: { id: input.xeMayId }, select: { id: true, bodyVolume: true, status: true } }),
      this.prisma.haulLocation.findMany({ where: { id: { in: [input.diemNhanId, input.diemDoId] } } }),
      input.taiXeCongNhanId ? this.prisma.worker.findUnique({ where: { id: input.taiXeCongNhanId }, select: { id: true } }) : null,
      input.vatTuId ? this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }) : null,
      input.phieuCanId ? this.prisma.weighTicket.findUnique({ where: { id: input.phieuCanId } }) : null,
      input.veGiaoId ? this.prisma.deliveryTicket.findUnique({ where: { id: input.veGiaoId }, select: { status: true, vehicleMachineId: true } }) : null,
    ]);
    const from = points.find((p) => p.id === input.diemNhanId);
    const to = points.find((p) => p.id === input.diemDoId);
    if (!vehicle) problems.push('Xe không có trong danh mục máy.');
    else if (vehicle.status === 'NGUNG_DUNG') problems.push('Xe đã ngừng dùng.');
    if (!from || !to) problems.push('Điểm nhận hoặc điểm đổ không có trong danh mục địa điểm.');
    else if (!from.active || !to.active) problems.push('Địa điểm đã ngừng dùng.');
    if (input.taiXeCongNhanId && !driver) problems.push('Tài xế không có trong danh mục công nhân.');
    if (input.vatTuId && !material) problems.push('Vật tư không có trong danh mục.');
    if (input.veGiaoId && (!ticket || ticket.status === 'HUY')) problems.push('Vé giao không tồn tại hoặc đã hủy.');
    if (ticket && ticket.vehicleMachineId && ticket.vehicleMachineId !== input.xeMayId) problems.push('Vé giao ghi xe khác với xe của chuyến.');
    let quantity = 0n;
    let unit: 'M3' | 'TAN' = 'TAN';
    let bodyVolume: bigint | null = null;
    let fillFactor: bigint | null = null;
    if (input.cachTinh === 'PHIEU_CAN') {
      if (input.heSoDay != null) problems.push('Chuyến tính theo phiếu cân không ghi hệ số đầy.');
      if (!input.phieuCanId) problems.push('Chuyến tính theo phiếu cân phải chọn phiếu cân.');
      else if (!weigh) problems.push('Phiếu cân không tồn tại.');
      else {
        if (weigh.usedById) problems.push('Phiếu cân này đã gắn với một vé giao hoặc chuyến xe khác.');
        if (weigh.vehicleMachineId && weigh.vehicleMachineId !== input.xeMayId) problems.push('Phiếu cân ghi xe khác với xe của chuyến.');
        // Khối lượng lấy từ phiếu cân (hàng = tổng − bì), không gõ lại. Phiếu cân ngoài trạm ghi theo tấn.
        quantity = scaledOf(weigh.netQuantity)!;
        unit = 'TAN';
      }
    } else {
      if (input.phieuCanId) problems.push('Chuyến tính theo thùng xe không gắn phiếu cân.');
      const config = await haulConfig(this.prisma);
      fillFactor = input.heSoDay ?? (config.heSoDayMacDinhPhanVan === null ? null : BigInt(config.heSoDayMacDinhPhanVan));
      bodyVolume = scaledOf(vehicle?.bodyVolume);
      if (fillFactor === null) problems.push('Chuyến tính theo thùng xe phải nhập hệ số đầy.');
      if (vehicle && bodyVolume === null) problems.push('Xe chưa có dung tích thùng ở hồ sơ máy nên chưa tính được theo thùng xe.');
      if (fillFactor !== null && bodyVolume !== null) {
        quantity = bodyQuantity(bodyVolume, fillFactor);
        unit = 'M3';
      }
    }
    if (problems.length) throw new BadRequestException({ message: 'Dữ liệu không hợp lệ.', chiTiet: problems });
    const projectId = (to!.kind === 'CONG_TRUONG' ? to!.projectId : null) ?? (from!.kind === 'CONG_TRUONG' ? from!.projectId : null);
    if (projectId ? !can(me, 'CHUYEN_XE_GHI', projectId) : !can(me, 'CHUYEN_XE_GHI', null) && !canAnywhere(me, 'CHUYEN_XE_GHI')) {
      throw new ForbiddenException('Bạn không có quyền ghi chuyến xe của dự án này (cần quyền CHUYEN_XE_GHI).');
    }
    const found = await routeBetween(this.prisma, input.diemNhanId, input.diemDoId, input.ngay);
    if (!found) warnings.push('Chưa có tuyến (cự ly) hiệu lực giữa hai điểm tại ngày chuyến: chuyến chưa tính vào tổng km và bảng kê tấn × km.');
    return { quantity, unit, bodyVolume, fillFactor, projectId, warnings, route: found ? { id: found.id, distanceKm: found.distanceKm, roundTrip: found.roundTrip } : null };
  }

  @Get('chuyen-xe')
  async listTrips(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    const set = this.requireTripView(me);
    const q = parseInput(ListQuery, query);
    if (q.duAnId && !inProjectSet(set, q.duAnId)) throw new ForbiddenException('Bạn không có quyền xem chuyến xe của dự án này.');
    const rows = await this.prisma.haulTrip.findMany({
      where: {
        ...(q.xeMayId ? { vehicleMachineId: q.xeMayId } : {}),
        ...(q.duAnId ? { projectId: q.duAnId } : set === 'ALL' ? {} : { OR: [{ projectId: { in: [...set] } }, { projectId: null, createdById: me.userId }] }),
        ...(q.tuNgay || q.denNgay ? { tripDate: { ...(q.tuNgay ? { gte: q.tuNgay } : {}), ...(q.denNgay ? { lte: q.denNgay } : {}) } } : {}),
        ...(q.trangThai ? { status: q.trangThai } : {}),
      },
      include: this.tripInclude(),
      orderBy: [{ tripDate: 'desc' }, { createdAt: 'desc' }],
      take: 2000,
    });
    return rows.map((r) => this.tripView(r, []));
  }

  @Get('chuyen-xe/:id')
  async tripDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireTripView(me);
    const row = zUuid.safeParse(id).success ? await this.tripRow(id) : null;
    if (!row || !this.canSeeTrip(me, row)) throw new NotFoundException('Không tìm thấy chuyến xe.');
    return this.tripView(row, []);
  }

  /** Xác nhận chuyến: CHUYEN_XE_XAC_NHAN ở dự án của chuyến; người ghi không tự xác nhận. Chỉ chuyến đã xác nhận vào bảng kê, tổng km. */
  @Post('chuyen-xe/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = zUuid.safeParse(id).success ? await this.tripRow(id) : null;
    if (!row || !this.canSeeTrip(me, row)) throw new NotFoundException('Không tìm thấy chuyến xe.');
    if (!this.canConfirm(me, row.projectId)) throw new ForbiddenException('Bạn không có quyền xác nhận chuyến xe (cần quyền CHUYEN_XE_XAC_NHAN).');
    if (row.createdById === me.userId) throw new ForbiddenException('Người ghi chuyến không tự xác nhận chuyến của mình.');
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ xác nhận được chuyến đang nháp.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.haulTrip.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_XAC_NHAN', confirmedById: me.userId, confirmedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Chuyến vừa được người khác xác nhận hoặc hủy.');
      await writeAudit(tx, { entityType: 'HaulTrip', entityId: id, action: 'XAC_NHAN', projectId: row.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_XAC_NHAN' } });
    });
    return this.tripView((await this.tripRow(id))!, []);
  }

  /** Hủy chuyến (ghi nhầm): người ghi hủy chuyến nháp của mình; người xác nhận hủy được cả chuyến đã xác nhận. Phiếu cân được trả lại. */
  @Post('chuyen-xe/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const row = zUuid.safeParse(id).success ? await this.tripRow(id) : null;
    if (!row || !this.canSeeTrip(me, row)) throw new NotFoundException('Không tìm thấy chuyến xe.');
    if (row.status === 'HUY') throw new ConflictException('Chuyến đã hủy.');
    const confirmer = this.canConfirm(me, row.projectId);
    if (!confirmer && !(row.status === 'NHAP' && row.createdById === me.userId)) throw new ForbiddenException('Chỉ người ghi (chuyến còn nháp) hoặc người có quyền CHUYEN_XE_XAC_NHAN mới hủy được chuyến.');
    const input = parseInput(CancelInput, body);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.haulTrip.updateMany({ where: { id, status: row.status }, data: { status: 'HUY', cancelReason: input.lyDo, weighTicketId: null } });
      if (changed.count !== 1) throw new ConflictException('Chuyến vừa được người khác xác nhận hoặc hủy.');
      if (row.weighTicketId) await tx.weighTicket.updateMany({ where: { id: row.weighTicketId, usedById: id }, data: { usedByKind: null, usedById: null } });
      await writeAudit(tx, { entityType: 'HaulTrip', entityId: id, action: 'HUY', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'HUY', lyDo: input.lyDo } });
    });
    return this.tripView((await this.tripRow(id))!, []);
  }

  // ---------------------------------------------------------------- Đối chiếu nhiên liệu theo km

  @Get('chuyen-xe-doi-chieu-nhien-lieu')
  async fuelCheck(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireView(me);
    const q = parseInput(FuelQuery, query);
    if (q.denNgay < q.tuNgay) throw new BadRequestException('Ngày cuối trước ngày đầu.');
    const machine = await this.prisma.machine.findUnique({ where: { id: q.xeMayId }, select: { id: true, code: true, name: true, measure: true, fuelNorm: true } });
    if (!machine) throw new NotFoundException('Không tìm thấy xe.');
    const config = await loadMachineConfig(this.prisma);
    return { xeMayId: machine.id, maXe: machine.code, tenXe: machine.name, tuNgay: iso(q.tuNgay), denNgay: iso(q.denNgay), ...(await haulFuelCheck(this.prisma, machine, q.tuNgay, q.denNgay, config.nguongLechTieuHaoPhanTram)) };
  }

  // ---------------------------------------------------------------- Đọc và trình bày

  private requireTripView(me: UserContext): ProjectSet {
    const set = tripProjects(me);
    if (set !== 'ALL' && set.size === 0) throw new ForbiddenException('Bạn không có quyền xem chuyến xe (cần quyền CHUYEN_XE_GHI hoặc CHUYEN_XE_XAC_NHAN).');
    return set;
  }

  private canSeeTrip(me: UserContext, row: { projectId: string | null; createdById: string | null }): boolean {
    const set = tripProjects(me);
    if (row.projectId) return inProjectSet(set, row.projectId);
    return set === 'ALL' || row.createdById === me.userId;
  }

  private canConfirm(me: UserContext, projectId: string | null): boolean {
    return projectId ? can(me, 'CHUYEN_XE_XAC_NHAN', projectId) : can(me, 'CHUYEN_XE_XAC_NHAN', null);
  }

  private tripInclude() {
    return { weighTicket: { select: { number: true } } } as const;
  }

  async tripRow(id: string) {
    return this.prisma.haulTrip.findUnique({ where: { id }, include: this.tripInclude() });
  }

  private tripView(t: TripRow, warnings: string[]) {
    return {
      id: t.id, xeMayId: t.vehicleMachineId, taiXeCongNhanId: t.driverWorkerId, tenTaiXe: t.driverName, ngay: iso(t.tripDate), gioNhan: t.pickupAt, gioDo: t.dumpAt,
      diemNhanId: t.fromLocationId, diemDoId: t.toLocationId, tuyenId: t.routeId, cuLyKm: qtyText(t.distanceKm), coChieuVe: t.roundTrip, vatTuId: t.materialId,
      cachTinh: t.method, phieuCanId: t.weighTicketId, soPhieuCan: t.weighTicket?.number ?? null, dungTichThung: qtyText(t.bodyVolume), heSoDay: qtyText(t.fillFactor),
      khoiLuong: qtyText(t.quantity), donVi: t.unit, veGiaoId: t.deliveryTicketId, duAnId: t.projectId, trangThai: t.status, ghiChu: t.note, lyDoHuy: t.cancelReason,
      nguoiGhiId: t.createdById, ghiLuc: t.createdAt, nguoiXacNhanId: t.confirmedById, xacNhanLuc: t.confirmedAt,
      canhBao: warnings,
    };
  }

  private locationView(l: { id: string; code: string; name: string; kind: (typeof LOCATION_KINDS)[number]; projectId: string | null; chainage: string | null; latitude: { toString(): string } | null; longitude: { toString(): string } | null; active: boolean }) {
    return { id: l.id, ma: l.code, ten: l.name, loai: l.kind, tenLoai: KIND_LABELS[l.kind], duAnId: l.projectId, lyTrinh: l.chainage, viDo: l.latitude?.toString() ?? null, kinhDo: l.longitude?.toString() ?? null, dangDung: l.active };
  }

  private routeView(r: { id: string; fromId: string; toId: string; distanceKm: { toFixed(n: number): string }; effectiveFrom: Date; roundTrip: boolean; note: string | null }) {
    return { id: r.id, diemDiId: r.fromId, diemDenId: r.toId, cuLyKm: r.distanceKm.toFixed(4), hieuLucTu: iso(r.effectiveFrom), coChieuVe: r.roundTrip, ghiChu: r.note };
  }
}

/**
 * Đối chiếu nhiên liệu của một xe theo chuyến (docs/51 mục M16.4): tổng km từ chuyến đã xác nhận, tổng lít từ nhật ký nhiên liệu (M13) ở
 * mọi dự án, lít/100 km so định mức (dùng hàm tiêu hao của M13-5 với cách đo KM). Xe không đo theo km: không so được định mức.
 */
export async function haulFuelCheck(prisma: PrismaService, machine: { id: string; measure: string; fuelNorm: { toFixed(n: number): string } | null }, from: Date, to: Date, thresholdPercent: number) {
  const [trips, fuels] = await Promise.all([
    prisma.haulTrip.findMany({ where: { vehicleMachineId: machine.id, status: 'DA_XAC_NHAN', tripDate: { gte: from, lte: to } }, select: { distanceKm: true, roundTrip: true } }),
    prisma.fuelLog.findMany({ where: { machineId: machine.id, date: { gte: from, lte: to } }, select: { quantity: true } }),
  ]);
  const km = totalKm(trips.map((t) => ({ distanceKm: scaledOf(t.distanceKm), roundTrip: t.roundTrip })));
  const liters = fuels.reduce((a, f) => a + (scaledOf(f.quantity) ?? 0n), 0n);
  const norm = machine.measure === 'KM' ? scaledOf(machine.fuelNorm) : null;
  const result = fuelConsumption({ measure: 'KM', norm, liters, runMinutes: 0, shifts: 0, km: km.km }, thresholdPercent);
  let ghiChu = result.ghiChu;
  if (machine.measure !== 'KM') ghiChu = 'Định mức nhiên liệu của xe không ghi theo lít/100 km (cách đo của xe không phải km) nên không so được.';
  else if (km.km === 0n && norm !== null && norm > 0n) ghiChu = 'Chưa có chuyến đã xác nhận có cự ly trong khoảng này nên chưa tính được.';
  return {
    soChuyen: trips.length, soChuyenThieuCuLy: km.thieuCuLy, tongKm: formatQuantity(km.km), tongLit: formatQuantity(liters),
    thucTe: result.thucTe === null ? null : formatQuantity(result.thucTe), dinhMuc: norm === null ? null : formatQuantity(norm), donVi: result.donVi,
    lechPhanVan: machine.measure === 'KM' ? result.lechPhanVan : null, batThuong: machine.measure === 'KM' ? result.batThuong : false, nguongPhanTram: thresholdPercent, ghiChu,
    cachTinh: 'Tổng km = Σ cự ly tuyến của các chuyến đã xác nhận (× 2 nếu tuyến tính cả chiều về); tổng lít = nhật ký nhiên liệu của xe trong khoảng ngày ở mọi dự án; thực tế = tổng lít × 100 ÷ tổng km.',
  };
}

/**
 * Nhắc tiêu hao nhiên liệu theo chuyến lệch quá ngưỡng (loại MAY_THI_CONG) cho người có CHUYEN_XE_XAC_NHAN: xe đo theo km, có định mức,
 * có chuyến đã xác nhận trong N ngày gần nhất (N, ngưỡng: cấu hình mayThiCong của M13). Dự án của mục = dự án của chuyến gần nhất.
 */
export async function haulFuelReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const set = projectsWith(me, 'CHUYEN_XE_XAC_NHAN');
  if (set !== 'ALL' && set.size === 0) return [];
  const config = await loadMachineConfig(prisma);
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const from = new Date(day.getTime() - (config.soNgayDanhGiaTieuHao - 1) * 86_400_000);
  const recent = await prisma.haulTrip.findMany({ where: { status: 'DA_XAC_NHAN', tripDate: { gte: from, lte: day } }, select: { vehicleMachineId: true, projectId: true, tripDate: true }, orderBy: { tripDate: 'desc' } });
  const lastProject = new Map<string, string | null>();
  for (const t of recent) if (!lastProject.has(t.vehicleMachineId)) lastProject.set(t.vehicleMachineId, t.projectId);
  if (!lastProject.size) return [];
  const machines = await prisma.machine.findMany({ where: { id: { in: [...lastProject.keys()] }, measure: 'KM', fuelNorm: { not: null } }, select: { id: true, code: true, name: true, measure: true, fuelNorm: true } });
  const items = [];
  for (const m of machines) {
    const projectId = lastProject.get(m.id) ?? null;
    if (projectId ? !inProjectSet(set, projectId) : set !== 'ALL') continue;
    const check = await haulFuelCheck(prisma, m, from, day, config.nguongLechTieuHaoPhanTram);
    if (!check.batThuong) continue;
    items.push({
      loai: 'MAY_THI_CONG' as const,
      id: m.id,
      khoaId: `tieu-hao-chuyen:${m.id}:${day.toISOString().slice(0, 7)}`,
      duAnId: projectId,
      moTa: `Tiêu hao nhiên liệu theo chuyến xe của xe ${m.code} – ${m.name} trong ${config.soNgayDanhGiaTieuHao} ngày gần nhất lệch định mức: ${check.ghiChu}`,
      hetHan: day,
      muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, day) },
    });
  }
  return items;
}
